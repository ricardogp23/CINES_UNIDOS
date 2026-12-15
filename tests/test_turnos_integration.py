from __future__ import annotations

from fastapi.testclient import TestClient

from sqlalchemy.orm import Session

from app.models.operaciones import Sala
from app.models.personal import Empleado


def test_turno_solapado_rechazado_con_400(
    client: TestClient,
    sala_base: Sala,
    empleado_acomodador: Empleado,
) -> None:
    resp_ok = client.post(
        "/v1/turnos",
        json={
            "empleado_id": empleado_acomodador.id,
            "sala_id": sala_base.id,
            "fecha_inicio": "2025-01-10T08:00:00Z",
            "fecha_fin": "2025-01-10T12:00:00Z",
        },
    )
    assert resp_ok.status_code == 201

    resp_overlap = client.post(
        "/v1/turnos",
        json={
            "empleado_id": empleado_acomodador.id,
            "sala_id": sala_base.id,
            "fecha_inicio": "2025-01-10T11:00:00Z",
            "fecha_fin": "2025-01-10T15:00:00Z",
        },
    )
    assert resp_overlap.status_code == 400
    assert "Conflicto de horario" in resp_overlap.json()["detail"]


def test_turnos_contiguos_permitidos(
    client: TestClient,
    sala_base: Sala,
    empleado_acomodador: Empleado,
) -> None:
    r1 = client.post(
        "/v1/turnos",
        json={
            "empleado_id": empleado_acomodador.id,
            "sala_id": sala_base.id,
            "fecha_inicio": "2025-01-10T08:00:00Z",
            "fecha_fin": "2025-01-10T12:00:00Z",
        },
    )
    assert r1.status_code == 201

    r2 = client.post(
        "/v1/turnos",
        json={
            "empleado_id": empleado_acomodador.id,
            "sala_id": sala_base.id,
            "fecha_inicio": "2025-01-10T12:00:00Z",
            "fecha_fin": "2025-01-10T16:00:00Z",
        },
    )
    assert r2.status_code == 201
    assert r2.json()["estado"] == "programado"


def test_turno_empleado_inactivo_rechazado_con_400(
    client: TestClient,
    sala_base: Sala,
    empleado_inactivo: Empleado,
) -> None:
    resp = client.post(
        "/v1/turnos",
        json={
            "empleado_id": empleado_inactivo.id,
            "sala_id": sala_base.id,
            "fecha_inicio": "2025-01-10T08:00:00Z",
            "fecha_fin": "2025-01-10T12:00:00Z",
        },
    )
    assert resp.status_code == 400
    assert "inactivo" in resp.json()["detail"].lower()


def test_turno_por_area_carameleria_y_edicion(
    client: TestClient,
    sala_base: Sala,
    empleado_acomodador: Empleado,
) -> None:
    assert sala_base.cine_id is not None
    r_create = client.post(
        "/v1/turnos",
        json={
            "empleado_id": empleado_acomodador.id,
            "cine_id": sala_base.cine_id,
            "area": "carameleria",
            "notas": "Turno apertura barra 1",
            "fecha_inicio": "2025-02-03T13:00:00Z",
            "fecha_fin": "2025-02-03T21:00:00Z",
        },
    )
    assert r_create.status_code == 201
    creado = r_create.json()
    assert creado["area"] == "carameleria"
    assert creado["sala_id"] is None
    assert creado["cine_id"] == sala_base.cine_id

    r_edit = client.patch(
        f"/v1/turnos/{creado['id']}",
        json={
            "area": "taquilla",
            "notas": "Reubicado a taquilla",
            "fecha_inicio": "2025-02-03T14:00:00Z",
            "fecha_fin": "2025-02-03T22:00:00Z",
        },
    )
    assert r_edit.status_code == 200
    editado = r_edit.json()
    assert editado["area"] == "taquilla"
    assert editado["notas"] == "Reubicado a taquilla"


def test_turnos_lote_y_copiar_semana(
    client: TestClient,
    sala_base: Sala,
    empleado_acomodador: Empleado,
) -> None:
    assert sala_base.cine_id is not None
    r_lote = client.post(
        "/v1/turnos/lote",
        json={
            "turnos": [
                {
                    "empleado_id": empleado_acomodador.id,
                    "cine_id": sala_base.cine_id,
                    "sala_id": sala_base.id,
                    "area": "sala",
                    "fecha_inicio": "2025-03-03T13:00:00Z",
                    "fecha_fin": "2025-03-03T21:00:00Z",
                },
                {
                    "empleado_id": empleado_acomodador.id,
                    "cine_id": sala_base.cine_id,
                    "area": "lobby",
                    "fecha_inicio": "2025-03-04T13:00:00Z",
                    "fecha_fin": "2025-03-04T21:00:00Z",
                },
                {
                    "empleado_id": empleado_acomodador.id,
                    "cine_id": sala_base.cine_id,
                    "area": "lobby",
                    "fecha_inicio": "2025-03-04T15:00:00Z",
                    "fecha_fin": "2025-03-04T22:00:00Z",
                },
            ]
        },
    )
    assert r_lote.status_code == 201
    lote = r_lote.json()
    assert len(lote["creados"]) == 2
    assert len(lote["errores"]) == 1

    r_copy = client.post(
        "/v1/turnos/copiar-semana",
        json={
            "cine_id": sala_base.cine_id,
            "semana_origen_inicio": "2025-03-03",
            "semana_destino_inicio": "2025-03-10",
        },
    )
    assert r_copy.status_code == 201
    copia = r_copy.json()
    assert copia["creados"] == 2
    assert copia["omitidos_solapamiento"] == 0


def test_turno_administracion_y_multiples_salas(
    client: TestClient,
    db_session: Session,
    sala_base: Sala,
    empleado_acomodador: Empleado,
) -> None:
    assert sala_base.cine_id is not None
    sala_extra = Sala(
        cine_id=sala_base.cine_id,
        nombre="Sala 2 MultiTest",
        capacidad=120,
        activa=True,
    )
    db_session.add(sala_extra)
    db_session.commit()
    db_session.refresh(sala_extra)

    # 1) Turno de Administración para toda la sede (sin sala fija)
    r_admin = client.post(
        "/v1/turnos",
        json={
            "empleado_id": empleado_acomodador.id,
            "cine_id": sala_base.cine_id,
            "area": "administracion",
            "fecha_inicio": "2025-04-01T13:00:00Z",
            "fecha_fin": "2025-04-01T21:00:00Z",
        },
    )
    assert r_admin.status_code == 201
    t_admin = r_admin.json()
    assert t_admin["area"] == "administracion"
    assert t_admin["sala_id"] is None
    assert t_admin["sala_ids"] == []

    # 2) Turno de Mantenimiento asignado a varias salas simultáneamente
    r_multi = client.post(
        "/v1/turnos",
        json={
            "empleado_id": empleado_acomodador.id,
            "cine_id": sala_base.cine_id,
            "area": "mantenimiento",
            "sala_ids": [sala_base.id, sala_extra.id],
            "notas": "Revisión de proyectores y aires",
            "fecha_inicio": "2025-04-02T13:00:00Z",
            "fecha_fin": "2025-04-02T21:00:00Z",
        },
    )
    assert r_multi.status_code == 201
    t_multi = r_multi.json()
    assert t_multi["area"] == "mantenimiento"
    assert set(t_multi["sala_ids"]) == {sala_base.id, sala_extra.id}

    # 3) Copiar semana preserva todas las salas asignadas
    r_copy = client.post(
        "/v1/turnos/copiar-semana",
        json={
            "cine_id": sala_base.cine_id,
            "semana_origen_inicio": "2025-03-31",
            "semana_destino_inicio": "2025-04-07",
        },
    )
    assert r_copy.status_code == 201
    copiados = r_copy.json()["turnos"]
    multi_copiado = next(t for t in copiados if t["area"] == "mantenimiento")
    assert set(multi_copiado["sala_ids"]) == {sala_base.id, sala_extra.id}
