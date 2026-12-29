from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone
from io import BytesIO
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.models.auditoria import AuditLogSistema
from app.models.operaciones import Cine
from app.models.personal import Empleado
from app.schemas.auditoria import (
    AuditLogItemRead,
    AuditLogListResponse,
    AuditLogModuloCount,
    AuditLogResumenRead,
)

VET_TZ = timezone(timedelta(hours=-4))

SENSITIVE_KEYS = {
    "password",
    "password_nueva",
    "password_actual",
    "password_temporal",
    "password_hash",
    "token",
    "access_token",
    "secret",
    "authorization",
    "api_key",
}


def sanitizar_detalle(data: Any, depth: int = 0) -> Any:
    """Elimina contraseñas, tokens o secretos antes de persistir en audit_log_sistema."""
    if depth > 4:
        return "[truncado]"
    if isinstance(data, dict):
        clean: dict[str, Any] = {}
        for k, v in list(data.items())[:30]:
            if str(k).lower() in SENSITIVE_KEYS:
                clean[str(k)] = "***"
            else:
                clean[str(k)] = sanitizar_detalle(v, depth + 1)
        return clean
    if isinstance(data, list):
        return [sanitizar_detalle(x, depth + 1) for x in data[:20]]
    if isinstance(data, str) and len(data) > 240:
        return data[:240] + "…"
    return data


def inferir_contexto_auditoria(
    method: str, path: str, status_code: int
) -> tuple[str, str, str | None, str | None, str, str]:
    """Clasifica (modulo, accion, entidad, entidad_id, severidad, resumen_base) desde ruta HTTP."""
    clean = path.strip("/")
    parts = clean.split("/")
    # Esperado: v1/<segmento>/...
    seg = parts[1] if len(parts) > 1 and parts[0] == "v1" else (parts[0] if parts else "sistema")
    rest = parts[2:] if len(parts) > 2 and parts[0] == "v1" else parts[1:]

    modulo_map = {
        "auth": "auth",
        "usuarios": "usuarios",
        "permisos": "permisos",
        "cartelera": "cartelera",
        "facturacion": "facturacion",
        "productos": "productos",
        "combos": "productos",
        "movimientos": "movimientos",
        "inventario": "movimientos",
        "compras": "compras",
        "mermas": "mermas",
        "eventos": "eventos",
        "incidencias": "incidencias",
        "turnos": "turnos",
        "empleados": "turnos",
        "sedes": "configuracion",
        "salas": "configuracion",
        "checklists": "checklists",
        "reclamos": "reclamos",
        "bitacora": "bitacora",
        "bcv": "configuracion",
        "integracion": "pos",
        "vista": "cartelera",
    }
    modulo = modulo_map.get(seg, seg[:40] or "sistema")

    entidad = rest[0] if rest and not rest[0].isdigit() else seg
    entidad_id = next((p for p in rest if p.isdigit()), None)

    verb_label = {
        "POST": "Creación / Registro",
        "PUT": "Actualización completa",
        "PATCH": "Modificación",
        "DELETE": "Eliminación",
    }.get(method.upper(), method.upper())

    path_lower = path.lower()
    if status_code == 403:
        accion = "acceso_denegado"
        severidad = "alta"
        resumen = f"Intento bloqueado (403) en {modulo} ({method.upper()} {path})"
    elif status_code == 401 and "login" in path_lower:
        accion = "login_fallido"
        severidad = "media"
        resumen = "Intento de inicio de sesión fallido"
    elif "login" in path_lower:
        accion = "login"
        severidad = "info"
        resumen = "Inicio de sesión exitoso"
    elif "cambiar-password" in path_lower or "reset-password" in path_lower:
        accion = "cambio_clave"
        severidad = "alta"
        resumen = f"Cambio o reseteo de contraseña (usuario #{entidad_id or 'propio'})"
    elif modulo == "usuarios" and "permisos" in path_lower:
        accion = "cambiar_permisos"
        severidad = "critica"
        resumen = f"Actualización de permisos granulares de usuario #{entidad_id or '?'}"
    elif modulo == "usuarios" and "estado" in path_lower:
        accion = "cambiar_estado_usuario"
        severidad = "alta"
        resumen = f"Cambio de estado activo/inactivo de usuario #{entidad_id or '?'}"
    elif modulo == "usuarios" and method.upper() == "POST":
        accion = "crear_usuario"
        severidad = "alta"
        resumen = "Creación de nueva cuenta de usuario"
    elif modulo == "usuarios" and method.upper() == "PATCH":
        accion = "editar_usuario"
        severidad = "alta"
        resumen = f"Edición de perfil/alcance de usuario #{entidad_id or '?'}"
    elif "reversar" in path_lower:
        accion = "reversar_documento"
        severidad = "critica"
        resumen = f"Reverso contable de documento #{entidad_id or '?'}"
    elif "conteo-fisico" in path_lower:
        accion = "conteo_fisico"
        severidad = "alta"
        resumen = "Aplicación de ajuste por conteo físico de inventario"
    elif modulo == "cartelera" and "funciones" in path_lower and method.upper() == "POST":
        accion = "programar_funcion"
        severidad = "media"
        resumen = "Programación de nueva función en cartelera"
    elif modulo == "cartelera" and "estado" in path_lower:
        accion = "actualizar_funcion"
        severidad = "media"
        resumen = f"Cambio de estado de función #{entidad_id or '?'}"
    elif modulo == "compras" and "estado" in path_lower:
        accion = "estado_orden_compra"
        severidad = "alta"
        resumen = f"Cambio de estado en orden de compra #{entidad_id or '?'}"
    elif modulo == "configuracion":
        accion = f"{method.lower()}_{entidad}"
        severidad = "alta"
        resumen = f"{verb_label} en configuración maestra ({entidad}{' #' + entidad_id if entidad_id else ''})"
    elif method.upper() == "DELETE":
        accion = f"eliminar_{entidad}"
        severidad = "alta"
        resumen = f"Eliminación en {modulo} ({entidad}{' #' + entidad_id if entidad_id else ''})"
    else:
        accion = f"{method.lower()}_{entidad}"[:80]
        severidad = "info" if status_code < 400 else "media"
        resumen = f"{verb_label} en {modulo} ({entidad}{' #' + entidad_id if entidad_id else ''})"

    return modulo, accion, entidad, entidad_id, severidad, resumen[:320]


def registrar_evento_auditoria(
    db: Session,
    *,
    modulo: str,
    accion: str,
    resumen: str,
    metodo_http: str = "POST",
    ruta: str = "/v1/sistema",
    status_code: int = 200,
    severidad: str = "info",
    usuario: Empleado | None = None,
    usuario_nombre: str | None = None,
    usuario_email: str | None = None,
    usuario_rol: str | None = None,
    cine_id: int | None = None,
    entidad: str | None = None,
    entidad_id: str | int | None = None,
    ip_origen: str | None = None,
    detalle: dict[str, Any] | None = None,
) -> AuditLogSistema:
    """Inserta un evento inmutable en audit_log_sistema."""
    entry = AuditLogSistema(
        usuario_id=usuario.id if usuario else None,
        usuario_nombre=usuario.nombre if usuario else (usuario_nombre or "Sistema"),
        usuario_email=usuario.email if usuario else (usuario_email or "sistema@cines.local"),
        usuario_rol=usuario.rol.value if usuario else (usuario_rol or "sistema"),
        cine_id=cine_id if cine_id is not None else (usuario.cine_id if usuario else None),
        modulo=modulo[:40],
        accion=accion[:80],
        entidad=entidad[:60] if entidad else None,
        entidad_id=str(entidad_id)[:64] if entidad_id is not None else None,
        severidad=severidad[:16],
        metodo_http=metodo_http.upper()[:10],
        ruta=ruta[:220],
        status_code=status_code,
        ip_origen=ip_origen[:64] if ip_origen else None,
        resumen=resumen[:320],
        detalle_json=sanitizar_detalle(detalle) if detalle else None,
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)
    return entry


class AuditoriaService:
    def __init__(self, db: Session) -> None:
        self.db = db

    def _build_filters(
        self,
        *,
        modulo: str | None = None,
        severidad: str | None = None,
        usuario_id: int | None = None,
        cine_id: int | None = None,
        fecha_desde: date | None = None,
        fecha_hasta: date | None = None,
        q: str | None = None,
    ) -> list[Any]:
        filters: list[Any] = []
        if modulo:
            filters.append(AuditLogSistema.modulo == modulo.strip().lower())
        if severidad:
            filters.append(AuditLogSistema.severidad == severidad.strip().lower())
        if usuario_id:
            filters.append(AuditLogSistema.usuario_id == usuario_id)
        if cine_id:
            filters.append(AuditLogSistema.cine_id == cine_id)
        if fecha_desde:
            ini = datetime.combine(fecha_desde, time.min, tzinfo=VET_TZ).astimezone(timezone.utc)
            filters.append(AuditLogSistema.created_at >= ini)
        if fecha_hasta:
            fin = datetime.combine(fecha_hasta + timedelta(days=1), time.min, tzinfo=VET_TZ).astimezone(timezone.utc)
            filters.append(AuditLogSistema.created_at < fin)
        if q and q.strip():
            like = f"%{q.strip().lower()}%"
            filters.append(
                or_(
                    func.lower(AuditLogSistema.resumen).like(like),
                    func.lower(AuditLogSistema.usuario_nombre).like(like),
                    func.lower(AuditLogSistema.usuario_email).like(like),
                    func.lower(AuditLogSistema.accion).like(like),
                    func.lower(AuditLogSistema.ruta).like(like),
                )
            )
        return filters

    def listar(
        self,
        *,
        modulo: str | None = None,
        severidad: str | None = None,
        usuario_id: int | None = None,
        cine_id: int | None = None,
        fecha_desde: date | None = None,
        fecha_hasta: date | None = None,
        q: str | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> AuditLogListResponse:
        filters = self._build_filters(
            modulo=modulo,
            severidad=severidad,
            usuario_id=usuario_id,
            cine_id=cine_id,
            fecha_desde=fecha_desde,
            fecha_hasta=fecha_hasta,
            q=q,
        )

        # Resumen agregado sobre el conjunto filtrado
        all_rows = self.db.execute(
            select(
                AuditLogSistema.modulo,
                AuditLogSistema.severidad,
                AuditLogSistema.status_code,
                AuditLogSistema.usuario_email,
            ).where(*filters)
        ).all()

        total = len(all_rows)
        criticos = 0
        altos = 0
        denegados_403 = 0
        usuarios_set: set[str] = set()
        mod_counts: dict[str, list[int]] = defaultdict(lambda: [0, 0])

        for mod, sev, sc, email in all_rows:
            usuarios_set.add(email)
            mod_counts[mod][0] += 1
            if sev == "critica":
                criticos += 1
                mod_counts[mod][1] += 1
            elif sev == "alta":
                altos += 1
                mod_counts[mod][1] += 1
            if sc == 403:
                denegados_403 += 1

        por_modulo = [
            AuditLogModuloCount(modulo=m, total=vals[0], criticos_altos=vals[1])
            for m, vals in sorted(mod_counts.items(), key=lambda kv: (-kv[1][0], kv[0]))
        ]

        resumen = AuditLogResumenRead(
            total_eventos=total,
            eventos_criticos=criticos,
            eventos_altos=altos,
            accesos_denegados_403=denegados_403,
            usuarios_distintos=len(usuarios_set),
            por_modulo=por_modulo,
        )

        rows = list(
            self.db.scalars(
                select(AuditLogSistema)
                .where(*filters)
                .order_by(AuditLogSistema.created_at.desc(), AuditLogSistema.id.desc())
                .limit(limit)
                .offset(offset)
            ).all()
        )

        sede_map = {
            c.id: c.nombre
            for c in self.db.scalars(select(Cine)).all()
        }

        items = [
            AuditLogItemRead(
                id=r.id,
                created_at=r.created_at,
                usuario_id=r.usuario_id,
                usuario_nombre=r.usuario_nombre,
                usuario_email=r.usuario_email,
                usuario_rol=r.usuario_rol,
                cine_id=r.cine_id,
                sede_nombre=sede_map.get(r.cine_id) if r.cine_id else None,
                modulo=r.modulo,
                accion=r.accion,
                entidad=r.entidad,
                entidad_id=r.entidad_id,
                severidad=r.severidad,
                metodo_http=r.metodo_http,
                ruta=r.ruta,
                status_code=r.status_code,
                ip_origen=r.ip_origen,
                resumen=r.resumen,
                detalle_json=r.detalle_json,
            )
            for r in rows
        ]

        return AuditLogListResponse(
            total=total,
            limit=limit,
            offset=offset,
            resumen=resumen,
            items=items,
        )

    def exportar_excel(
        self,
        *,
        modulo: str | None = None,
        severidad: str | None = None,
        usuario_id: int | None = None,
        cine_id: int | None = None,
        fecha_desde: date | None = None,
        fecha_hasta: date | None = None,
        q: str | None = None,
    ) -> bytes:
        data = self.listar(
            modulo=modulo,
            severidad=severidad,
            usuario_id=usuario_id,
            cine_id=cine_id,
            fecha_desde=fecha_desde,
            fecha_hasta=fecha_hasta,
            q=q,
            limit=1000,
            offset=0,
        )
        wb = Workbook()
        ws = wb.active
        ws.title = "Auditoria Sistema"

        headers = [
            "ID",
            "Fecha (VET)",
            "Usuario",
            "Email",
            "Rol",
            "Sede",
            "Módulo",
            "Acción",
            "Severidad",
            "HTTP",
            "Ruta",
            "Estado",
            "IP",
            "Resumen",
        ]
        header_fill = PatternFill("solid", fgColor="4A1520")
        header_font = Font(bold=True, color="FFFFFF")

        ws.append(headers)
        for col_idx in range(1, len(headers) + 1):
            cell = ws.cell(row=1, column=col_idx)
            cell.fill = header_fill
            cell.font = header_font
            cell.alignment = Alignment(horizontal="center", vertical="center")

        for item in data.items:
            fecha_vet = item.created_at.astimezone(VET_TZ).strftime("%d/%m/%Y %H:%M:%S")
            ws.append(
                [
                    item.id,
                    fecha_vet,
                    item.usuario_nombre,
                    item.usuario_email,
                    item.usuario_rol,
                    item.sede_nombre or "Corporativo",
                    item.modulo,
                    item.accion,
                    item.severidad,
                    item.metodo_http,
                    item.ruta,
                    item.status_code,
                    item.ip_origen or "",
                    item.resumen,
                ]
            )

        widths = [8, 20, 24, 28, 20, 20, 14, 22, 12, 8, 34, 8, 16, 48]
        for idx, w in enumerate(widths, start=1):
            ws.column_dimensions[ws.cell(row=1, column=idx).column_letter].width = w

        buf = BytesIO()
        wb.save(buf)
        return buf.getvalue()
