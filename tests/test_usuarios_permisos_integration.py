from __future__ import annotations

from fastapi.testclient import TestClient

from app.models.personal import Empleado


def test_crear_usuario_con_password_temporal_y_cambio_obligatorio(
    client: TestClient,
    raw_client: TestClient,
) -> None:
    r_create = client.post(
        "/v1/usuarios",
        json={
            "nombre": "Laura Nueva",
            "email": "laura.nueva@cinesunidos.com",
            "rol": "acomodador",
        },
    )
    assert r_create.status_code == 201
    created = r_create.json()
    assert created["debe_cambiar_password"] is True
    temp_pwd = created["password_temporal"]
    assert temp_pwd is not None and len(temp_pwd) >= 8

    # Login devuelve flag debe_cambiar_password=True
    r_login = raw_client.post(
        "/v1/auth/login",
        json={"email": "laura.nueva@cinesunidos.com", "password": temp_pwd},
    )
    assert r_login.status_code == 200
    assert r_login.json()["debe_cambiar_password"] is True
    token = r_login.json()["access_token"]

    # Cambio obligatorio limpia el flag
    r_change = raw_client.post(
        "/v1/auth/cambiar-password-obligatorio",
        headers={"Authorization": f"Bearer {token}"},
        json={"password_nueva": "ClaveDefinitiva2026!"},
    )
    assert r_change.status_code == 200

    r_login2 = raw_client.post(
        "/v1/auth/login",
        json={"email": "laura.nueva@cinesunidos.com", "password": "ClaveDefinitiva2026!"},
    )
    assert r_login2.status_code == 200
    assert r_login2.json()["debe_cambiar_password"] is False


def test_override_positivo_y_negativo_se_aplican_en_endpoints(
    client: TestClient,
    raw_client: TestClient,
    empleado_acomodador: Empleado,
) -> None:
    # Login del acomodador
    r_login = raw_client.post(
        "/v1/auth/login",
        json={"email": empleado_acomodador.email, "password": "Acomodador123!"},
    )
    assert r_login.status_code == 200
    headers_acom = {"Authorization": f"Bearer {r_login.json()['access_token']}"}

    # Antes del override: acomodador NO puede crear productos (403)
    r_denied = raw_client.post(
        "/v1/productos",
        headers=headers_acom,
        json={
            "nombre": "Nachos Override",
            "categoria": "cotufas",
            "precio": "6.00",
            "stock_actual": 20,
            "stock_minimo": 5,
        },
    )
    assert r_denied.status_code == 403

    # Admin otorga override productos:crear=True y revoca incidencias:crear=False
    r_put = client.put(
        f"/v1/usuarios/{empleado_acomodador.id}/permisos",
        json={
            "overrides": [
                {"modulo": "productos", "accion": "crear", "permitido": True},
                {"modulo": "incidencias", "accion": "crear", "permitido": False},
            ]
        },
    )
    assert r_put.status_code == 200
    efectivos = r_put.json()["permisos_efectivos"]
    assert "crear" in efectivos["productos"]
    assert "crear" not in efectivos["incidencias"]

    # Ahora el acomodador SÍ puede crear productos (201)
    r_allowed = raw_client.post(
        "/v1/productos",
        headers=headers_acom,
        json={
            "nombre": "Nachos Override",
            "categoria": "cotufas",
            "precio": "6.00",
            "stock_actual": 20,
            "stock_minimo": 5,
        },
    )
    assert r_allowed.status_code == 201


def test_resetear_password_genera_temporal_y_marca_flag(
    client: TestClient,
    raw_client: TestClient,
    empleado_acomodador: Empleado,
) -> None:
    r_reset = client.post(f"/v1/usuarios/{empleado_acomodador.id}/reset-password")
    assert r_reset.status_code == 200
    body = r_reset.json()
    assert body["debe_cambiar_password"] is True
    assert len(body["password_temporal"]) >= 8

    # Login con nueva temporal funciona y reporta debe_cambiar_password=True
    r_login = raw_client.post(
        "/v1/auth/login",
        json={"email": empleado_acomodador.email, "password": body["password_temporal"]},
    )
    assert r_login.status_code == 200
    assert r_login.json()["debe_cambiar_password"] is True


def test_no_se_puede_desactivar_al_ultimo_gerente_ni_revocar_ultimo_admin(
    client: TestClient,
    empleado_gerente: Empleado,
) -> None:
    # No puede desactivarse a sí mismo
    r_self = client.patch(
        f"/v1/usuarios/{empleado_gerente.id}/estado",
        json={"activo": False},
    )
    assert r_self.status_code == 400

    # No puede revocarse usuarios:admin al último administrador activo
    r_revoke = client.put(
        f"/v1/usuarios/{empleado_gerente.id}/permisos",
        json={"overrides": [{"modulo": "usuarios", "accion": "admin", "permitido": False}]},
    )
    assert r_revoke.status_code == 400
    assert "último administrador" in r_revoke.json()["detail"].lower()

    # Crear segundo usuario (supervisor con override usuarios:admin) y verificar que tampoco puede desactivar al último gerente
    r_sup = client.post(
        "/v1/usuarios",
        json={
            "nombre": "Sup Admin",
            "email": "sup.admin@cinesunidos.com",
            "rol": "supervisor",
            "password": "SupPassword123!",
            "permisos": [{"modulo": "usuarios", "accion": "admin", "permitido": True}],
        },
    )
    assert r_sup.status_code == 201

    r_login_sup = client.post(
        "/v1/auth/login",
        json={"email": "sup.admin@cinesunidos.com", "password": "SupPassword123!"},
    )
    assert r_login_sup.status_code == 200
    sup_headers = {"Authorization": f"Bearer {r_login_sup.json()['access_token']}"}

    r_deact_last_gerente = client.patch(
        f"/v1/usuarios/{empleado_gerente.id}/estado",
        headers=sup_headers,
        json={"activo": False},
    )
    assert r_deact_last_gerente.status_code == 400
    assert "último gerente" in r_deact_last_gerente.json()["detail"].lower()


def test_catalogo_permisos_devuelve_todos_los_modulos(client: TestClient) -> None:
    resp = client.get("/v1/permisos/catalogo")
    assert resp.status_code == 200
    catalogo = resp.json()
    for modulo in (
        "incidencias",
        "activos",
        "ordenes",
        "empleados",
        "turnos",
        "productos",
        "movimientos",
        "ingesta_pos",
        "usuarios",
        "sedes",
    ):
        assert modulo in catalogo
        assert len(catalogo[modulo]) > 0
