"""
Endpoints de Tareas Programadas Cloud (Supabase pg_cron + pg_net -> FastAPI).
Replica la arquitectura endurecida de Venelectronics:
  - Autenticación por X-Cron-Secret (hmac.compare_digest) o JWT de rol gerente/sistema.
  - Lock en memoria anti-duplicados + registro inmutable en tabla cron_ejecuciones_log.
  - Cron 01:00 AM VET: Sincronización Tasa BCV con reintentos y verificación explícita en BD.
  - Cron 06:00 AM VET: Guardrail BCV + PDF Ejecutivo Diario ReportLab + envío HTML/PDF por Brevo/SMTP.
"""

from __future__ import annotations

import hmac
import json
import logging
import threading
import time
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import decode_access_token
from app.db.session import get_db
from app.models.enums import RolEmpleado
from app.models.finanzas import CronEjecucionLog, TasaCambioBcv
from app.models.personal import Empleado
from app.services.bcv_service import get_tasa_bcv_from_db
from app.services.report_mailer import (
    _get_db_config,
    get_google_bridge_url,
    parse_recipients,
    send_daily_executive_email,
)
from app.services.reportes.ejecutivo_diario_pdf import build_reporte_ejecutivo_diario
from app.services.simulacion_erp_service import ejecutar_simulacion_operativa_diaria

logger = logging.getLogger("cines_unidos.cron")
router = APIRouter(prefix="/cron", tags=["Tareas Programadas Cloud (Supabase pg_cron)"])

TZ_VE = timezone(timedelta(hours=-4))
_BCV_LOCK = threading.Lock()
_REPORT_LOCK = threading.Lock()
_SIMULACION_LOCK = threading.Lock()


def _authorize_cron(
    request: Request,
    x_cron_secret: str | None = Header(default=None, alias="X-Cron-Secret"),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """Autoriza mediante X-Cron-Secret (Supabase Vault/pg_net) o JWT de gerente/sistema."""
    configured = settings.cron_secret.strip()
    if configured and x_cron_secret and hmac.compare_digest(x_cron_secret.strip(), configured):
        return {"auth": "cron_secret", "actor": "supabase_pg_cron"}

    auth_header = request.headers.get("Authorization") or ""
    if auth_header.lower().startswith("bearer "):
        token = auth_header.split(" ", 1)[1].strip()
        try:
            payload = decode_access_token(token)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Token de acceso inválido o expirado.",
            ) from exc
        sub = payload.get("sub")
        if sub is None:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token sin sujeto.")
        emp = db.get(Empleado, int(sub))
        if emp is None or not emp.activo:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Usuario inválido o inactivo.")
        if emp.rol not in (RolEmpleado.GERENTE, RolEmpleado.GERENTE_CORPORATIVO, RolEmpleado.SISTEMA):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Solo un administrador (gerente o sistema) o Supabase Cron puede ejecutar tareas programadas.",
            )
        return {"auth": "admin_jwt", "actor": emp.email}

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Autenticación requerida (X-Cron-Secret o Bearer JWT de administrador).",
    )


def _registrar_log(
    db: Session,
    *,
    job_name: str,
    estado: str,
    verificado: bool,
    origen: str,
    detalle: dict[str, Any] | None = None,
    error: str | None = None,
    duracion_ms: int | None = None,
    iniciado_en: datetime | None = None,
) -> CronEjecucionLog:
    now_utc = datetime.now(timezone.utc)
    fecha_ve = now_utc.astimezone(TZ_VE).date()
    log = CronEjecucionLog(
        job_name=job_name,
        fecha_operativa=fecha_ve,
        estado=estado,
        verificado=verificado,
        origen=origen,
        detalle_json=json.dumps(detalle, ensure_ascii=False, default=str) if detalle else None,
        error=error[:2000] if error else None,
        duracion_ms=duracion_ms,
        iniciado_en=iniciado_en or now_utc,
        finalizado_en=now_utc,
    )
    db.add(log)
    db.commit()
    db.refresh(log)
    return log


def _verificar_tasa_bcv_en_bd(db: Session, fecha_esperada_ve: datetime) -> dict[str, Any]:
    """Comprueba en PostgreSQL que la tabla tasa_cambio_bcv tiene tasa positiva actualizada hoy."""
    hoy_ve = fecha_esperada_ve.date()
    reg = (
        db.execute(select(TasaCambioBcv).order_by(TasaCambioBcv.fecha.desc(), TasaCambioBcv.id.desc()).limit(1))
        .scalars()
        .first()
    )
    if reg is None:
        return {"verificado": False, "motivo": "tabla_tasa_cambio_bcv_vacia"}

    actualizado_ve = reg.actualizado_en.astimezone(TZ_VE).date() if reg.actualizado_en else None
    tasa_ok = float(reg.tasa_usd) > 0
    actualizado_hoy = actualizado_ve == hoy_ve or reg.fecha >= hoy_ve
    verificado = bool(tasa_ok and actualizado_hoy)

    return {
        "verificado": verificado,
        "registro_id": reg.id,
        "fecha_valor": reg.fecha.isoformat(),
        "tasa_usd": float(reg.tasa_usd),
        "tasa_eur": float(reg.tasa_eur) if reg.tasa_eur else None,
        "fuente": reg.fuente,
        "actualizado_en": reg.actualizado_en.isoformat() if reg.actualizado_en else None,
        "actualizado_hoy_ve": actualizado_hoy,
    }


def _ensure_today_bcv(db: Session, *, origen: str) -> dict[str, Any]:
    """Guardrail previo al reporte 6AM: si no hubo sync verificado hoy, fuerza actualización."""
    now_ve = datetime.now(TZ_VE)
    check = _verificar_tasa_bcv_en_bd(db, now_ve)
    if check["verificado"]:
        return {"synced_now": False, **check}
    try:
        snap = get_tasa_bcv_from_db(db, force_refresh=True)
        check_after = _verificar_tasa_bcv_en_bd(db, now_ve)
        _registrar_log(
            db,
            job_name="bcv_1am",
            estado="exitoso" if check_after["verificado"] else "fallido",
            verificado=check_after["verificado"],
            origen=f"{origen}:guardrail_6am",
            detalle={"en_vivo": snap.en_vivo, **check_after},
        )
        return {"synced_now": True, "en_vivo": snap.en_vivo, **check_after}
    except Exception as exc:
        logger.warning("Guardrail BCV previo a 6AM falló (continúa con última tasa): %s", exc)
        return {"synced_now": False, "error": str(exc), **check}


@router.post("/bcv-sync")
def ejecutar_cron_bcv_1am(
    reintentos: int = Query(default=3, ge=1, le=5),
    auth: dict[str, str] = Depends(_authorize_cron),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """
    Cron 01:00 AM VET (y reintento 01:15 AM VET):
    Sincroniza la tasa oficial BCV (USD/EUR), verifica en PostgreSQL que efectivamente quedó
    actualizada hoy y registra auditoría en cron_ejecuciones_log.
    """
    if not _BCV_LOCK.acquire(blocking=False):
        return {"status": "omitido", "detail": "Sincronización BCV ya en curso."}

    t0 = time.perf_counter()
    iniciado = datetime.now(timezone.utc)
    now_ve = iniciado.astimezone(TZ_VE)
    last_error: str | None = None
    snap = None

    try:
        for intento in range(1, reintentos + 1):
            try:
                snap = get_tasa_bcv_from_db(db, force_refresh=True)
                if snap.en_vivo and snap.tasa_usd > 0:
                    break
            except Exception as exc:
                last_error = str(exc)
                logger.warning("Intento %d/%d de sync BCV falló: %s", intento, reintentos, exc)
            if intento < reintentos:
                time.sleep(2)

        verif = _verificar_tasa_bcv_en_bd(db, now_ve)
        verificado = bool(verif["verificado"] and (snap is not None and snap.en_vivo))
        estado = "exitoso" if verificado else ("reintento" if verif["verificado"] else "fallido")
        dur_ms = int((time.perf_counter() - t0) * 1000)

        detalle = {
            "intentos_max": reintentos,
            "en_vivo": snap.en_vivo if snap else False,
            **verif,
        }
        log = _registrar_log(
            db,
            job_name="bcv_1am",
            estado=estado,
            verificado=verificado,
            origen=auth["actor"],
            detalle=detalle,
            error=last_error,
            duracion_ms=dur_ms,
            iniciado_en=iniciado,
        )
        return {
            "log_id": log.id,
            "job": "bcv_1am",
            "estado": estado,
            "verificado": verificado,
            "duracion_ms": dur_ms,
            "detalle": detalle,
        }
    finally:
        _BCV_LOCK.release()


@router.post("/reporte-ejecutivo-6am")
def ejecutar_cron_reporte_6am(
    force: bool = Query(default=False, description="Permitir reenvío aunque ya se haya enviado hoy"),
    dry_run: bool = Query(default=False, description="Generar PDF y validar sin enviar correo"),
    destinatarios: str | None = Query(default=None, description="Override opcional de correos separados por coma"),
    auth: dict[str, str] = Depends(_authorize_cron),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """
    Cron 06:00 AM VET:
    1. Garantiza tasa BCV actualizada del día.
    2. Genera el Reporte Ejecutivo Diario PDF (ReportLab) + cuerpo HTML estilo Venelectronics.
    3. Envía el correo (Brevo HTTPS API o SMTP TLS) con control anti-duplicados diario.
    """
    if not _REPORT_LOCK.acquire(blocking=False):
        return {"status": "omitido", "detail": "Generación/envío de reporte 6AM ya en curso."}

    t0 = time.perf_counter()
    iniciado = datetime.now(timezone.utc)
    hoy_ve = iniciado.astimezone(TZ_VE).date()

    try:
        # Idempotencia diaria (evita correos duplicados si el cron dispara 2 veces)
        if not force and not dry_run:
            ya_enviado = (
                db.execute(
                    select(CronEjecucionLog)
                    .where(
                        CronEjecucionLog.job_name == "reporte_ejecutivo_6am",
                        CronEjecucionLog.fecha_operativa == hoy_ve,
                        CronEjecucionLog.estado == "exitoso",
                        CronEjecucionLog.verificado.is_(True),
                    )
                    .limit(1)
                )
                .scalars()
                .first()
            )
            if ya_enviado is not None:
                return {
                    "job": "reporte_ejecutivo_6am",
                    "estado": "omitido",
                    "detail": f"Reporte diario ya enviado hoy ({hoy_ve.isoformat()}, log #{ya_enviado.id}). Use force=true para reenviar.",
                }

        bcv_guard = _ensure_today_bcv(db, origen=auth["actor"])
        bundle = build_reporte_ejecutivo_diario(db)

        if dry_run:
            dur_ms = int((time.perf_counter() - t0) * 1000)
            log = _registrar_log(
                db,
                job_name="reporte_ejecutivo_6am",
                estado="dry_run",
                verificado=True,
                origen=auth["actor"],
                detalle={"bcv_guard": bcv_guard, "metricas": bundle.metricas},
                duracion_ms=dur_ms,
                iniciado_en=iniciado,
            )
            return {
                "log_id": log.id,
                "job": "reporte_ejecutivo_6am",
                "estado": "dry_run",
                "verificado": True,
                "duracion_ms": dur_ms,
                "bcv_guard": bcv_guard,
                "metricas": bundle.metricas,
            }

        override_list = parse_recipients(destinatarios, db=db) if destinatarios else None
        mail_result = send_daily_executive_email(bundle, recipients_override=override_list, db=db)
        dur_ms = int((time.perf_counter() - t0) * 1000)
        detalle = {
            "bcv_guard": bcv_guard,
            "mail": mail_result,
            "metricas": bundle.metricas,
        }
        log = _registrar_log(
            db,
            job_name="reporte_ejecutivo_6am",
            estado="exitoso",
            verificado=True,
            origen=auth["actor"],
            detalle=detalle,
            duracion_ms=dur_ms,
            iniciado_en=iniciado,
        )
        return {
            "log_id": log.id,
            "job": "reporte_ejecutivo_6am",
            "estado": "exitoso",
            "verificado": True,
            "duracion_ms": dur_ms,
            "detalle": detalle,
        }
    except Exception as exc:
        dur_ms = int((time.perf_counter() - t0) * 1000)
        logger.exception("Error en cron reporte_ejecutivo_6am: %s", exc)
        _registrar_log(
            db,
            job_name="reporte_ejecutivo_6am",
            estado="fallido",
            verificado=False,
            origen=auth["actor"],
            error=str(exc),
            duracion_ms=dur_ms,
            iniciado_en=iniciado,
        )
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error al generar/enviar el reporte ejecutivo diario: {exc}",
        ) from exc
    finally:
        _REPORT_LOCK.release()


@router.get("/reporte-ejecutivo-6am/preview-pdf")
def previsualizar_pdf_ejecutivo_6am(
    _: dict[str, str] = Depends(_authorize_cron),
    db: Session = Depends(get_db),
) -> Response:
    """Descarga inmediata del PDF Ejecutivo Diario de las 06:00 AM para validación visual."""
    bundle = build_reporte_ejecutivo_diario(db, autor="Cines Unidos · Vista Previa Administrativa")
    return Response(
        content=bundle.pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{bundle.pdf_filename}"'},
    )


@router.post("/simular-operacion-11pm")
def ejecutar_cron_simulacion_11pm(
    force: bool = Query(default=False, description="Ejecutar aunque ya haya corrido hoy"),
    auth: dict[str, str] = Depends(_authorize_cron),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """
    Cron 11:00 PM VET:
    Genera movimientos operativos ERP aleatorios en múltiples sedes (recepciones 101,
    surtidos 311 a barra/cuarto frío, salidas POS 261, mermas 551, recepciones 305 y
    nuevas transferencias 303 en TRN-CIRCUITO) para visibilidad en el reporte de las 6:00 AM.
    Puede pausarse sin redeploy fijando sistema_configuracion.simulacion_11pm_enabled = 'false'.
    """
    if not _SIMULACION_LOCK.acquire(blocking=False):
        return {"status": "omitido", "detail": "Simulación operativa 11PM ya en ejecución."}

    t0 = time.perf_counter()
    iniciado = datetime.now(timezone.utc)
    hoy_ve = iniciado.astimezone(TZ_VE).date()

    try:
        flag = _get_db_config(db, "simulacion_11pm_enabled").lower()
        if not force and flag in ("false", "0", "no", "off"):
            return {
                "job": "simulacion_erp_11pm",
                "estado": "omitido",
                "detail": "Simulación nocturna desactivada vía sistema_configuracion (simulacion_11pm_enabled=false).",
            }

        if not force:
            ya_corrio = (
                db.execute(
                    select(CronEjecucionLog)
                    .where(
                        CronEjecucionLog.job_name == "simulacion_erp_11pm",
                        CronEjecucionLog.fecha_operativa == hoy_ve,
                        CronEjecucionLog.estado == "exitoso",
                        CronEjecucionLog.verificado.is_(True),
                    )
                    .limit(1)
                )
                .scalars()
                .first()
            )
            if ya_corrio is not None:
                return {
                    "job": "simulacion_erp_11pm",
                    "estado": "omitido",
                    "detail": f"Simulación nocturna ya ejecutada hoy ({hoy_ve.isoformat()}, log #{ya_corrio.id}). Use force=true para repetir.",
                }

        resumen = ejecutar_simulacion_operativa_diaria(db)
        dur_ms = int((time.perf_counter() - t0) * 1000)
        ok = resumen.get("total_documentos_creados", 0) > 0
        log = _registrar_log(
            db,
            job_name="simulacion_erp_11pm",
            estado="exitoso" if ok else "fallido",
            verificado=ok,
            origen=auth["actor"],
            detalle=resumen,
            duracion_ms=dur_ms,
            iniciado_en=iniciado,
        )
        return {
            "log_id": log.id,
            "job": "simulacion_erp_11pm",
            "estado": log.estado,
            "verificado": ok,
            "duracion_ms": dur_ms,
            "resumen": resumen,
        }
    except Exception as exc:
        dur_ms = int((time.perf_counter() - t0) * 1000)
        logger.exception("Error en cron simulacion_erp_11pm: %s", exc)
        _registrar_log(
            db,
            job_name="simulacion_erp_11pm",
            estado="fallido",
            verificado=False,
            origen=auth["actor"],
            error=str(exc),
            duracion_ms=dur_ms,
            iniciado_en=iniciado,
        )
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error al ejecutar simulación operativa ERP 11PM: {exc}",
        ) from exc
    finally:
        _SIMULACION_LOCK.release()


@router.get("/status")
def estado_tareas_programadas(
    limit: int = Query(default=20, ge=1, le=100),
    _: dict[str, str] = Depends(_authorize_cron),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Devuelve el estado de verificación BCV de hoy y las últimas corridas registradas."""
    now_ve = datetime.now(TZ_VE)
    bcv_estado = _verificar_tasa_bcv_en_bd(db, now_ve)
    logs = list(
        db.execute(select(CronEjecucionLog).order_by(CronEjecucionLog.id.desc()).limit(limit))
        .scalars()
        .all()
    )
    return {
        "fecha_hora_ve": now_ve.isoformat(),
        "bcv_hoy": bcv_estado,
        "destinatarios_configurados": len(parse_recipients(db=db)),
        "transporte_correo": "google_mail_bridge"
        if get_google_bridge_url(db)
        else (
            "resend_https"
            if settings.resend_api_key.strip()
            else (
                "brevo_https"
                if settings.brevo_api_key.strip()
                else ("smtp_tls" if (settings.smtp_user and settings.smtp_password) else "sin_configurar")
            )
        ),
        "historial": [
            {
                "id": l.id,
                "job_name": l.job_name,
                "fecha_operativa": l.fecha_operativa.isoformat(),
                "estado": l.estado,
                "verificado": l.verificado,
                "origen": l.origen,
                "duracion_ms": l.duracion_ms,
                "error": l.error,
                "iniciado_en": l.iniciado_en.isoformat() if l.iniciado_en else None,
                "finalizado_en": l.finalizado_en.isoformat() if l.finalizado_en else None,
                "detalle": json.loads(l.detalle_json) if l.detalle_json else None,
            }
            for l in logs
        ],
    }
