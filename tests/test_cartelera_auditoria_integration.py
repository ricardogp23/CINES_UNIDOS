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
    # Sembrar 2 funciones en formatos oficiales VE (una finalizada y otra programada)
    f1 = FuncionVista(
        vista_session_id="TST-IV-001",
        cine_id=cine_base.id,
        sala_id=sala_base.id,
        vista_screen_number="1",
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
        origen="vista_pos",
    )
    f2 = FuncionVista(
        vista_session_id="TST-2D-002",
        cine_id=cine_base.id,
        sala_id=sala_base.id,
        vista_screen_number="1",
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
        estado="finalizada",
        origen="vista_pos",
    )
    db_session.add_all([f1, f2])
    db_session.commit()

    # 1. Tarifas y metas por formato oficial VE (tabla tarifas_formatos_ve)
    r_cfg = sistema_client.get("/v1/cartelera/formatos-config")
    assert r_cfg.status_code == 200
    assert len(r_cfg.json()) == 6

    r_cfg_upd = sistema_client.put(
        "/v1/cartelera/formatos-config/Infinity%20Vision%20Atmos",
        json={"meta_revpas_usd": 4.10, "buffer_limpieza_min": 15},
    )
    assert r_cfg_upd.status_code == 200
    assert Decimal(str(r_cfg_upd.json()["meta_revpas_usd"])) == Decimal("4.10")

    # 2. Catálogo maestro de películas (tabla peliculas_cartelera)
    r_pel = sistema_client.post(
        "/v1/cartelera/peliculas",
        json={
            "titulo": "Duna: Parte Tres",
            "codigo_vista": "F-DUNE3",
            "duracion_minutos": 135,
            "clasificacion_ve": "B",
            "distribuidora": "Warner Bros.",
            "genero": "Ciencia Ficción",
            "formatos_habilitados": ["Infinity Vision", "Dolby Atmos"],
            "idiomas_habilitados": ["SUB", "DOB"],
            "estado": "estreno",
        },
    )
    assert r_pel.status_code == 201
    pel_id = r_pel.json()["id"]

    # Duplicado en catálogo -> 409
    r_pel_dup = sistema_client.post(
        "/v1/cartelera/peliculas",
        json={
            "titulo": "Duna: Parte Tres",
            "codigo_vista": "F-DUNE3",
            "duracion_minutos": 135,
            "clasificacion_ve": "B",
        },
    )
    assert r_pel_dup.status_code == 409

    # 3. Rentabilidad por formato con cumplimiento de meta RevPAS
    r_rent = sistema_client.get(
        "/v1/cartelera/rentabilidad",
        params={"fecha_desde": hoy.isoformat(), "fecha_hasta": hoy.isoformat()},
    )
    assert r_rent.status_code == 200
    body = r_rent.json()
    assert body["kpis"]["total_funciones"] == 2
    assert body["kpis"]["formato_mas_rentable"] == "Infinity Vision Atmos"
    iva_fmt = next(x for x in body["por_formato"] if x["formato"] == "Infinity Vision Atmos")
    assert iva_fmt["cumple_meta_revpas"] is True  # 1152/200 = 5.76 >= 4.10
    assert any(p["recomendacion"] == "mantener_ampliar" for p in body["decisiones_peliculas"])

    # 4. Buffer de aseo (15 min): Werwulf termina 15:00 -> programar a 15:05 debe dar 409
    r_buffer = sistema_client.post(
        "/v1/cartelera/funciones",
        json={
            "cine_id": cine_base.id,
            "sala_id": sala_base.id,
            "pelicula_id": pel_id,
            "pelicula_titulo": "Duna: Parte Tres",
            "formato": "Infinity Vision",
            "idioma": "SUB",
            "fecha": hoy.isoformat(),
            "hora_inicio_vet": "15:05",
            "duracion_minutos": 135,
        },
    )
    assert r_buffer.status_code == 409
    assert "aseo" in r_buffer.json()["detail"].lower()

    # 5. Programar nueva función en horario libre respetando buffer (15:30 - 17:45 VET)
    r_prog = sistema_client.post(
        "/v1/cartelera/funciones",
        json={
            "cine_id": cine_base.id,
            "sala_id": sala_base.id,
            "pelicula_id": pel_id,
            "pelicula_titulo": "Duna: Parte Tres",
            "formato": "Infinity Vision",
            "idioma": "SUB",
            "fecha": hoy.isoformat(),
            "hora_inicio_vet": "15:30",
            "duracion_minutos": 135,
            "notas_programacion": "Función de estreno con trailers largos",
        },
    )
    assert r_prog.status_code == 201
    nueva_id = r_prog.json()["id"]
    assert r_prog.json()["pelicula_id"] == pel_id
    assert r_prog.json()["origen"] == "crm_manual"
    assert r_prog.json()["hora_fin_vet"] == "17:45"

    # 6. Editar / reprogramar función (15:45 - 18:00 VET)
    r_edit = sistema_client.put(
        f"/v1/cartelera/funciones/{nueva_id}",
        json={"hora_inicio_vet": "15:45", "formato": "Dolby Atmos", "idioma": "DOB"},
    )
    assert r_edit.status_code == 200
    assert r_edit.json()["hora_vet"] == "15:45"
    assert r_edit.json()["formato"] == "Dolby Atmos"

    # 7. Cancelar función, ocupar su franja con otra, e intentar reactivarla -> debe bloquear con 409!
    r_cancel = sistema_client.patch(
        f"/v1/cartelera/funciones/{nueva_id}/estado",
        json={"estado": "cancelada"},
    )
    assert r_cancel.status_code == 200
    assert r_cancel.json()["estado"] == "cancelada"

    r_reemplazo = sistema_client.post(
        "/v1/cartelera/funciones",
        json={
            "cine_id": cine_base.id,
            "sala_id": sala_base.id,
            "pelicula_titulo": "Reemplazo Tarde",
            "formato": "2D",
            "idioma": "ESP",
            "fecha": hoy.isoformat(),
            "hora_inicio_vet": "16:00",
            "duracion_minutos": 120,
        },
    )
    assert r_reemplazo.status_code == 201
    reemplazo_id = r_reemplazo.json()["id"]

    r_reactivar_fail = sistema_client.patch(
        f"/v1/cartelera/funciones/{nueva_id}/estado",
        json={"estado": "programada"},
    )
    assert r_reactivar_fail.status_code == 409

    # 8. Bloqueo al cancelar función ya finalizada -> 409
    r_cancel_fin = sistema_client.patch(
        f"/v1/cartelera/funciones/{f2.id}/estado",
        json={"estado": "cancelada"},
    )
    assert r_cancel_fin.status_code == 409

    # 9. Eliminar función manual sin boletos -> 204; eliminar función VISTA POS -> 409
    r_del_vista = sistema_client.delete(f"/v1/cartelera/funciones/{f1.id}")
    assert r_del_vista.status_code == 409

    r_del_manual = sistema_client.delete(f"/v1/cartelera/funciones/{reemplazo_id}")
    assert r_del_manual.status_code == 204

    # 10. Conflicto contra Evento B2B confirmado -> 409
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

    # 11. Programar en sala inactiva -> 400
    sala_inactiva = Sala(
        cine_id=cine_base.id,
        nombre="Sala Remodelación",
        capacidad=100,
        activa=False,
    )
    db_session.add(sala_inactiva)
    db_session.commit()
    r_inactiva = sistema_client.post(
        "/v1/cartelera/funciones",
        json={
            "cine_id": cine_base.id,
            "sala_id": sala_inactiva.id,
            "pelicula_titulo": "Test Inactiva",
            "formato": "2D",
            "idioma": "SUB",
            "fecha": hoy.isoformat(),
            "hora_inicio_vet": "12:00",
            "duracion_minutos": 100,
        },
    )
    assert r_inactiva.status_code == 400

    # 12. Export Excel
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
    r_user = sistema_client.post(
        "/v1/usuarios",
        json={
            "nombre": "Auditado Test",
            "email": "auditado.test@cinesunidos.com",
            "rol": "finanzas_bi",
        },
    )
    assert r_user.status_code == 201

    r_login = raw_client.post(
        "/v1/auth/login",
        json={"email": empleado_acomodador.email, "password": "Acomodador123!"},
    )
    assert r_login.status_code == 200
    headers_acom = {"Authorization": f"Bearer {r_login.json()['access_token']}"}
    r_403 = raw_client.get("/v1/auditoria", headers=headers_acom)
    assert r_403.status_code == 403

    r_aud = sistema_client.get("/v1/auditoria")
    assert r_aud.status_code == 200
    data = r_aud.json()
    assert data["total"] >= 2
    acciones = [it["accion"] for it in data["items"]]
    assert "crear_usuario" in acciones
    assert "acceso_denegado" in acciones
    assert data["resumen"]["accesos_denegados_403"] >= 1

    # Verificar que el payload real se capturó y que la contraseña en login se sanitizó
    ev_crear = next(it for it in data["items"] if it["accion"] == "crear_usuario")
    assert ev_crear["detalle_json"] is not None
    assert ev_crear["detalle_json"]["payload"]["email"] == "auditado.test@cinesunidos.com"
    assert ev_crear["detalle_json"]["payload"]["rol"] == "finanzas_bi"
    assert "respuesta" in ev_crear["detalle_json"]

    ev_login = next(it for it in data["items"] if it["accion"] == "login")
    assert ev_login["detalle_json"]["payload"]["password"] == "***"
    assert ev_login["usuario_email"] == empleado_acomodador.email

    r_xlsx = sistema_client.get("/v1/auditoria/export/excel")
    assert r_xlsx.status_code == 200
    assert len(r_xlsx.content) > 1000
