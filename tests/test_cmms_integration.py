from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.enums import TipoActivo
from app.models.mantenimiento import Activo, OrdenDeTrabajo
from app.models.operaciones import Sala
from app.models.personal import Empleado


def test_generar_preventivas_dos_veces_no_duplica_ordenes(
    client: TestClient,
    db_session: Session,
    sala_base: Sala,
) -> None:
    en_3_dias = datetime.now(timezone.utc) + timedelta(days=3)
    activo = Activo(
        sala_id=sala_base.id,
        tipo=TipoActivo.PROYECTOR,
        modelo="Barco SP4K-25B",
        horas_uso=1000,
        proximo_mantenimiento=en_3_dias,
    )
    db_session.add(activo)
    db_session.commit()
    db_session.refresh(activo)

    r1 = client.post("/v1/ordenes/generar-preventivas")
    assert r1.status_code == 201
    assert r1.json()["ordenes_creadas"] == 1
    assert r1.json()["activos_omitidos"] == 0

    r2 = client.post("/v1/ordenes/generar-preventivas")
    assert r2.status_code == 201
    assert r2.json()["ordenes_creadas"] == 0
    assert r2.json()["activos_omitidos"] == 1

    total_ordenes = db_session.scalar(
        select(func.count())
        .select_from(OrdenDeTrabajo)
        .where(OrdenDeTrabajo.activo_id == activo.id)
    )
    assert total_ordenes == 1


def test_completar_orden_actualiza_proximo_mantenimiento_y_horas(
    client: TestClient,
    db_session: Session,
    sala_base: Sala,
    empleado_tecnico: Empleado,
) -> None:
    fecha_inicial = datetime.now(timezone.utc) + timedelta(days=2)
    activo = Activo(
        sala_id=sala_base.id,
        tipo=TipoActivo.SONIDO,
        modelo="Dolby CP950",
        horas_uso=500,
        proximo_mantenimiento=fecha_inicial,
    )
    db_session.add(activo)
    db_session.commit()
    db_session.refresh(activo)

    gen = client.post("/v1/ordenes/generar-preventivas")
    assert gen.status_code == 201
    orden_id = gen.json()["ordenes"][0]["id"]

    r_asig = client.put(
        f"/v1/ordenes/{orden_id}/asignar-tecnico",
        json={"tecnico_id": empleado_tecnico.id},
    )
    assert r_asig.status_code == 200
    assert r_asig.json()["estado"] == "asignada"

    r_proc = client.patch(
        f"/v1/ordenes/{orden_id}/estado",
        json={"estado": "en_proceso"},
    )
    assert r_proc.status_code == 200

    r_comp = client.patch(
        f"/v1/ordenes/{orden_id}/estado",
        json={"estado": "completada", "horas_adicionales": 15},
    )
    assert r_comp.status_code == 200
    assert r_comp.json()["estado"] == "completada"

    db_session.expire_all()
    activo_actualizado = db_session.get(Activo, activo.id)
    assert activo_actualizado is not None
    assert activo_actualizado.horas_uso == 515
    assert activo_actualizado.proximo_mantenimiento is not None
    assert activo_actualizado.proximo_mantenimiento > fecha_inicial + timedelta(days=80)
