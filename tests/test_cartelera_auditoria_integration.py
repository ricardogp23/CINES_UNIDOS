from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models.eventos import EventoB2B
from app.models.operaciones import Cine, Sala
from app.models.personal import Empleado
from app.models.pos import FuncionVista

VET_TZ = timezone(timedelta(hours=-4))


def test_cartelera_rentabilidad_y_programacion_anti_choques(
    sistema_client: TestClient,
    db_session: Session,
    cine_base: Cine,
    sala_base: Sala,
) -> None:
    hoy = date(2026, 12, 29)
    # Sembrar 2 funciones en formatos oficiales VE
    f1 = FuncionVista(
        vista_session_id="TST-IV-001",
        cine_id=cine_base.id,
        sala_id=sala_base.id,
        vista_screen_number=str(sala_base.id),
        vista_film_code="F-AVGD",
        pelicula_titulo="Avengers: Doomsday",
        formato="Infinity Vision Atmos",
        idioma="SUB",
        inicio_utc=datetime.combine(hoy, time(19, 0), tzinfo=VET_TZ).astimezone(timezone.utc),
        fin_utc=datetime.combine(hoy, time(21, 30), tzinfo=VET_TZ).astimezone(timezone.utc),
        capacidad_sala=200,
        boletos_vendidos=160,
        recaudacion_usd=Decimal("1152.00"),
        recaudacion_bs=Decimal("1093500.00"),
        estado="programada",
    )
    f2 = FuncionVista(
        vista_session_id="TST-2D-002",
        cine_id=cine_base.id,
        sala_id=sala_base.id,
        vista_screen_number=str(sala_base.id),
        vista_film_code="F-WERW",
        pelicula_titulo="Werwulf",
        formato="2D",
        idioma="SUB",
        inicio_utc=datetime.combine(hoy, time(13, 0), tzinfo=VET_TZ).astimezone(timezone.utc),
        fin_utc=datetime.combine(hoy, time(15, 0), tzinfo=VET_TZ).astimezone(timezone.utc),
        capacidad_sala=200,
        boletos_vendidos=30,
        recaudacion_usd=Decimal("156.00"),
        recaudacion_bs=Decimal("148000.00"),
        estado="programada",
    )
    db_session.add_all([f1, f2])
    db_session.commit()

    # 1. Rentabilidad por formato y decisiones
    r_rent = sistema_client.get(
        "/v1/cartelera/rentabilidad",
        params={"fecha_desde": hoy.isoformat(), "fecha_hasta": hoy.isoformat()},
    )
    assert r_rent.status_code == 200
    body = r_rent.json()
    assert body["kpis"]["total_funciones"] == 2
    assert body["kpis"]["formato_mas_rentable"] == "Infinity Vision Atmos"
    assert len(body["por_formato"]) == 2
    assert any(p["recomendacion"] == "mantener_ampliar" for p in body["decisiones_peliculas"])

    # 2. Programar nueva función en horario libre (16:00 VET)
    r_prog = sistema_client.post(
        "/v1/cartelera/funciones",
        json={
            "cine_id": cine_base.id,
            "sala_id": sala_base.id,
            "pelicula_titulo": "Duna: Parte Tres",
            "formato": "Infinity Vision",
            "idioma": "SUB",
            "fecha": hoy.isoformat(),
            "hora_inicio_vet": "16:00",
            "duracion_minutos": 135,
        },
    )
    assert r_prog.status_code == 201
    nueva_id = r_prog.json()["id"]
    assert r_prog.json()["formato"] == "Infinity Vision"

    # 3. Intentar solapar función en la misma sala (19:30 VET choca con Avengers 19:00-21:30) -> 409
    r_choque = sistema_client.post(
        "/v1/cartelera/funciones",
        json={
            "cine_id": cine_base.id,
            "sala_id": sala_base.id,
            "pelicula_titulo": "Choque Test",
            "formato": "Dolby Atmos",
            "idioma": "DOB",
            "fecha": hoy.isoformat(),
            "hora_inicio_vet": "19:30",
            "duracion_minutos": 120,
        },
    )
    assert r_choque.status_code == 409

    # 4. Conflicto contra Evento B2B confirmado en la misma sala -> 409
    ev = EventoB2B(
        codigo="EVT-TEST-01",
        cine_id=cine_base.id,
        sala_id=sala_base.id,
        tipo_evento="premiere",
        estado="confirmado",
        titulo_evento="Avant Premiere Test",
        cliente_nombre="Cliente Test",
        fecha_evento=hoy,
        hora_inicio="09:00",
        hora_fin="11:30",
        asistentes_estimados=150,
    )
    db_session.add(ev)
    db_session.commit()

    r_choque_b2b = sistema_client.post(
        "/v1/cartelera/funciones",
        json={
            "cine_id": cine_base.id,
            "sala_id": sala_base.id,
            "pelicula_titulo": "Matinee Choque",
            "formato": "2D",
            "idioma": "ESP",
            "fecha": hoy.isoformat(),
            "hora_inicio_vet": "10:00",
            "duracion_minutos": 100,
        },
    )
    assert r_choque_b2b.status_code == 409
    assert "Evento B2B" in r_choque_b2b.json()["detail"]

    # 5. Cancelar función programada
    r_cancel = sistema_client.patch(
        f"/v1/cartelera/funciones/{nueva_id}/estado",
        json={"estado": "cancelada"},
    )
    assert r_cancel.status_code == 200
    assert r_cancel.json()["estado"] == "cancelada"

    # 6. Export Excel
    r_xlsx = sistema_client.get(
        "/v1/cartelera/export/excel",
        params={"fecha_desde": hoy.isoformat(), "fecha_hasta": hoy.isoformat()},
    )
    assert r_xlsx.status_code == 200
    assert len(r_xlsx.content) > 1000


def test_auditoria_registra_mutaciones_y_accesos_denegados(
    sistema_client: TestClient,
    raw_client: TestClient,
    empleado_acomodador: Empleado,
) -> None:
    # 1. Ejecutar mutación (crear usuario) -> debe quedar registrada en audit_log_sistema
    r_user = sistema_client.post(
        "/v1/usuarios",
        json={
            "nombre": "Auditado Test",
            "email": "auditado.test@cinesunidos.com",
            "rol": "finanzas_bi",
        },
    )
    assert r_user.status_code == 201

    # 2. Provocar 403 con acomodador intentando ver /v1/auditoria
    r_login = raw_client.post(
        "/v1/auth/login",
        json={"email": empleado_acomodador.email, "password": "Acomodador123!"},
    )
    assert r_login.status_code == 200
    headers_acom = {"Authorization": f"Bearer {r_login.json()['access_token']}"}
    r_403 = raw_client.get("/v1/auditoria", headers=headers_acom)
    assert r_403.status_code == 403

    # 3. Superusuario consulta /v1/auditoria y ve tanto la creación como el 403
    r_aud = sistema_client.get("/v1/auditoria")
    assert r_aud.status_code == 200
    data = r_aud.json()
    assert data["total"] >= 2
    acciones = [it["accion"] for it in data["items"]]
    assert "crear_usuario" in acciones
    assert "acceso_denegado" in acciones
    assert data["resumen"]["accesos_denegados_403"] >= 1

    # 4. Export Excel de auditoría
    r_xlsx = sistema_client.get("/v1/auditoria/export/excel")
    assert r_xlsx.status_code == 200
    assert len(r_xlsx.content) > 1000
