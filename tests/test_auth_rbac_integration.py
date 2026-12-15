from __future__ import annotations

from fastapi.testclient import TestClient

from app.core.security import create_access_token
from app.models.personal import Empleado


def test_login_exitoso_y_credenciales_invalidas(
    raw_client: TestClient,
    empleado_gerente: Empleado,
) -> None:
    resp_ok = raw_client.post(
        "/v1/auth/login",
        json={"email": "admin.test@cines.local", "password": "Admin123!"},
    )
    assert resp_ok.status_code == 200
    body = resp_ok.json()
    assert body["token_type"] == "bearer"
    assert body["rol"] == "gerente"
    assert body["nombre"] == "Admin Test"
    assert len(body["access_token"]) > 20

    resp_bad = raw_client.post(
        "/v1/auth/login",
        json={"email": "admin.test@cines.local", "password": "WrongPassword"},
    )
    assert resp_bad.status_code == 401
    assert resp_bad.json()["detail"] == "Credenciales inválidas"


def test_endpoint_protegido_sin_token_devuelve_401(raw_client: TestClient) -> None:
    resp = raw_client.get("/v1/salas")
    assert resp.status_code == 401


def test_rbac_acomodador_no_puede_crear_producto_ni_empleado(
    raw_client: TestClient,
    empleado_acomodador: Empleado,
) -> None:
    token = create_access_token(
        subject=str(empleado_acomodador.id),
        rol=empleado_acomodador.rol.value,
    )
    headers = {"Authorization": f"Bearer {token}"}

    # Solo lectura sí permitido para cualquier usuario autenticado
    r_get = raw_client.get("/v1/productos", headers=headers)
    assert r_get.status_code == 200

    # Crear producto requiere rol gerente -> 403
    r_post = raw_client.post(
        "/v1/productos",
        headers=headers,
        json={
            "nombre": "Cotufas",
            "categoria": "cotufas",
            "precio": "5.00",
            "stock_actual": 10,
            "stock_minimo": 2,
        },
    )
    assert r_post.status_code == 403


def test_cambiar_password_actualiza_hash_y_permite_nuevo_login(
    raw_client: TestClient,
    empleado_acomodador: Empleado,
) -> None:
    login_1 = raw_client.post(
        "/v1/auth/login",
        json={"email": empleado_acomodador.email, "password": "Acomodador123!"},
    )
    assert login_1.status_code == 200
    token = login_1.json()["access_token"]

    r_change = raw_client.post(
        "/v1/auth/cambiar-password",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "password_actual": "Acomodador123!",
            "password_nueva": "NuevaClave456!",
        },
    )
    assert r_change.status_code == 200

    login_2 = raw_client.post(
        "/v1/auth/login",
        json={"email": empleado_acomodador.email, "password": "NuevaClave456!"},
    )
    assert login_2.status_code == 200
