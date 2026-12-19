"""Puebla los últimos 14 días de auditorías realistas de Apertura y Cierre en las 20 sedes."""

from __future__ import annotations

import random
from datetime import datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.session import SessionLocal
from app.models.checklist import (
    ChecklistAuditoria,
    ChecklistPlantillaItem,
    ChecklistRespuesta,
)
from app.models.operaciones import Cine
from app.models.personal import Empleado
from app.services.checklist_service import ChecklistService

TZ_VE = timezone(timedelta(hours=-4))

HALLAZGOS_OBS = {
    "cuarto_frio": "Temperatura sobre 4 °C por puerta mal sellada; se notificó a mantenimiento de refrigeración.",
    "proyeccion_audio": "Alerta preventiva de horas de lámpara en sala principal; requiere calibración.",
    "salas_limpieza": "Temperatura de sala ligeramente elevada (24.5 °C); se ajustó setpoint del chiller.",
    "carameleria_bebidas": "Presión de CO₂ baja al inicio del turno; cilindro reemplazado en barra.",
    "taquilla_caja": "Terminal punto de venta #2 con intermitencia de línea; operado con respaldo.",
    "seguridad_energia": "Nivel de gasoil en 54%; programada recarga con proveedor de planta.",
}


def seed_checklists_14_dias(db: Session, *, dias: int = 14) -> dict[str, int]:
    svc = ChecklistService(db)
    svc.ensure_plantilla_seeded()

    sedes = list(db.execute(select(Cine).where(Cine.activo.is_(True)).order_by(Cine.id.asc())).scalars().all())
    admin = db.execute(select(Empleado).order_by(Empleado.id.asc()).limit(1)).scalars().first()
    plantilla_ap = list(
        db.execute(
            select(ChecklistPlantillaItem)
            .where(ChecklistPlantillaItem.tipo_turno == "apertura", ChecklistPlantillaItem.activo.is_(True))
            .order_by(ChecklistPlantillaItem.orden.asc())
        )
        .scalars()
        .all()
    )
    plantilla_ci = list(
        db.execute(
            select(ChecklistPlantillaItem)
            .where(ChecklistPlantillaItem.tipo_turno == "cierre", ChecklistPlantillaItem.activo.is_(True))
            .order_by(ChecklistPlantillaItem.orden.asc())
        )
        .scalars()
        .all()
    )

    rng = random.Random(20261219)
    hoy = datetime.now(TZ_VE).date()
    creadas = 0
    respuestas_creadas = 0

    for offset in range(dias - 1, -1, -1):
        fecha_op = hoy - timedelta(days=offset)
        turnos = ("apertura", "cierre") if offset > 0 else ("apertura",)
        for turno in turnos:
            items = plantilla_ap if turno == "apertura" else plantilla_ci
            for sede in sedes:
                exists = db.execute(
                    select(ChecklistAuditoria.id).where(
                        ChecklistAuditoria.cine_id == sede.id,
                        ChecklistAuditoria.fecha_operativa == fecha_op,
                        ChecklistAuditoria.tipo_turno == turno,
                    )
                ).first()
                if exists:
                    continue

                # Perfil realista: sedes líderes ~96-100%, resto ~88-96%
                base_fail_prob = 0.035 if sede.id <= 6 else 0.065
                hora_base = 10 if turno == "apertura" else 23
                ts_done = datetime(
                    fecha_op.year,
                    fecha_op.month,
                    fecha_op.day,
                    hora_base,
                    rng.randint(5, 42),
                    tzinfo=TZ_VE,
                ).astimezone(timezone.utc)

                aud = ChecklistAuditoria(
                    cine_id=sede.id,
                    fecha_operativa=fecha_op,
                    tipo_turno=turno,
                    estado="completado",
                    responsable_id=admin.id if admin else None,
                    responsable_nombre=f"Gerente de Turno · {sede.nombre}",
                    total_items=len(items),
                    iniciado_at=ts_done - timedelta(minutes=18),
                    completado_at=ts_done,
                )
                db.add(aud)
                db.flush()

                ok_c = 0
                falla_c = 0
                crit_c = 0

                for it in items:
                    falla = rng.random() < base_fail_prob
                    val_num: Decimal | None = None
                    fuera = False
                    obs: str | None = None

                    if it.requiere_valor_numerico and it.rango_min is not None and it.rango_max is not None:
                        rmin = float(it.rango_min)
                        rmax = float(it.rango_max)
                        if falla:
                            val_num = Decimal(f"{rmax + rng.uniform(1.1, 2.4):.1f}")
                            fuera = True
                        else:
                            val_num = Decimal(f"{rng.uniform(rmin + (rmax - rmin) * 0.2, rmax - (rmax - rmin) * 0.15):.1f}")

                    if falla:
                        falla_c += 1
                        if it.es_critico:
                            crit_c += 1
                        obs = HALLAZGOS_OBS.get(it.area, "Desvío detectado durante inspección; acción correctiva en curso.")
                    else:
                        ok_c += 1

                    db.add(
                        ChecklistRespuesta(
                            auditoria_id=aud.id,
                            plantilla_item_id=it.id,
                            estado="falla" if falla else "ok",
                            valor_medido=val_num,
                            fuera_de_rango=fuera,
                            observacion=obs,
                        )
                    )
                    respuestas_creadas += 1

                aud.items_ok = ok_c
                aud.items_falla = falla_c
                aud.items_criticos_falla = crit_c
                aud.score_cumplimiento = Decimal(f"{(ok_c / len(items)) * 100:.2f}") if items else Decimal("100.00")
                aud.estado = "con_hallazgos" if falla_c > 0 else "completado"
                aud.observaciones_generales = (
                    "Jornada con hallazgos registrados y seguimiento activo."
                    if falla_c > 0
                    else "Operación conforme al estándar Cines Unidos."
                )
                creadas += 1

    db.commit()
    return {"auditorias_creadas": creadas, "respuestas_creadas": respuestas_creadas}


if __name__ == "__main__":
    db = SessionLocal()
    try:
        res = seed_checklists_14_dias(db)
        print("SEED CHECKLISTS OK:", res)
    finally:
        db.close()
