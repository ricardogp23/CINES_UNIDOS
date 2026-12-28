from __future__ import annotations

from decimal import Decimal

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.security import create_access_token, hash_password
from app.models.enums import CategoriaProducto, RolEmpleado
from app.models.inventario import Producto
from app.models.operaciones import Cine, Incidencia, Sala
from app.models.personal import Empleado


def _auth_headers(empleado: Empleado) -> dict[str, str]:
    token = create_access_token(subject=str(empleado.id), rol=empleado.rol.value)
    return {"Authorization": f"Bearer {token}"}


def test_login_me_y_crud_usuarios_alcance_sede_vs_corporativo(
    client: TestClient,
    raw_client: TestClient,
    db_session: Session,
    cine_base: Cine,
) -> None:
    """Verifica creación, edición, filtros y /auth/login + /auth/me para usuarios de sede y corporativos."""
    cine_b = Cine(nombre="Sambil Valencia", ciudad="Valencia", activo=True)
    db_session.add(cine_b)
    db_session.commit()
    db_session.refresh(cine_b)

    # 1. Crear usuario asignado a sede A
    res_sede = client.post(
        "/v1/usuarios",
        json={
            "nombre": "Supervisor Caracas",
            "email": "sup.caracas@cinesunidos.com",
            "rol": "supervisor",
            "cine_id": cine_base.id,
            "password": "Password123!",
        },
    )
    assert res_sede.status_code == 201, res_sede.text
    data_sede = res_sede.json()
    assert data_sede["cine_id"] == cine_base.id

    # 2. Crear usuario corporativo (cine_id = None)
    res_corp = client.post(
        "/v1/usuarios",
        json={
            "nombre": "Director Operaciones",
            "email": "dir.corp@cinesunidos.com",
            "rol": "gerente",
            "cine_id": None,
            "password": "Password123!",
        },
    )
    assert res_corp.status_code == 201, res_corp.text
    data_corp = res_corp.json()
    assert data_corp["cine_id"] is None

    # 3. Validar 404 si se intenta asignar una sede inexistente
    res_bad = client.post(
        "/v1/usuarios",
        json={
            "nombre": "Usuario Sede Mala",
            "email": "bad.sede@cinesunidos.com",
            "rol": "supervisor",
            "cine_id": 999999,
            "password": "Password123!",
        },
    )
    assert res_bad.status_code == 404

    # 4. Login y /auth/me devuelven cine_id y cine_nombre exactos
    login_sede = raw_client.post(
        "/v1/auth/login",
        json={"email": "sup.caracas@cinesunidos.com", "password": "Password123!"},
    )
    assert login_sede.status_code == 200
    body_login_sede = login_sede.json()
    assert body_login_sede["cine_id"] == cine_base.id
    assert body_login_sede["cine_nombre"] == cine_base.nombre

    me_sede = raw_client.get(
        "/v1/auth/me",
        headers={"Authorization": f"Bearer {body_login_sede['access_token']}"},
    )
    assert me_sede.status_code == 200
    assert me_sede.json()["cine_id"] == cine_base.id
    assert me_sede.json()["cine_nombre"] == cine_base.nombre

    login_corp = raw_client.post(
        "/v1/auth/login",
        json={"email": "dir.corp@cinesunidos.com", "password": "Password123!"},
    )
    assert login_corp.status_code == 200
    assert login_corp.json()["cine_id"] is None
    assert login_corp.json()["cine_nombre"] is None

    # 5. Filtros en GET /v1/usuarios (solo_corporativos y cine_id)
    solo_sede_a = client.get(f"/v1/usuarios?cine_id={cine_base.id}")
    assert solo_sede_a.status_code == 200
    emails_sede_a = {u["email"] for u in solo_sede_a.json()["items"]}
    assert "sup.caracas@cinesunidos.com" in emails_sede_a
    assert "dir.corp@cinesunidos.com" not in emails_sede_a

    solo_corp = client.get("/v1/usuarios?solo_corporativos=true")
    assert solo_corp.status_code == 200
    emails_corp = {u["email"] for u in solo_corp.json()["items"]}
    assert "dir.corp@cinesunidos.com" in emails_corp
    assert "sup.caracas@cinesunidos.com" not in emails_corp

    # 6. Reasignar usuario de sede A a Corporativo (cine_id=None) y luego a sede B
    patch_corp = client.patch(
        f"/v1/usuarios/{data_sede['id']}",
        json={"cine_id": None},
    )
    assert patch_corp.status_code == 200
    assert patch_corp.json()["cine_id"] is None

    patch_sede_b = client.patch(
        f"/v1/usuarios/{data_sede['id']}",
        json={"cine_id": cine_b.id},
    )
    assert patch_sede_b.status_code == 200
    assert patch_sede_b.json()["cine_id"] == cine_b.id


def test_aislamiento_estricto_usuario_por_sede_vs_corporativo(
    raw_client: TestClient,
    db_session: Session,
    cine_base: Cine,
    sala_base: Sala,
    empleado_gerente: Empleado,
) -> None:
    """Un usuario asignado a sede A solo ve/opera sede A y recibe 403 al intentar acceder a sede B."""
    cine_b = Cine(nombre="Metrosol", ciudad="Maracaibo", activo=True)
    db_session.add(cine_b)
    db_session.flush()

    sala_b = Sala(cine_id=cine_b.id, nombre="Sala 1 Metrosol", capacidad=150, activa=True)
    db_session.add(sala_b)
    db_session.flush()

    gerente_sede_a = Empleado(
        cine_id=cine_base.id,
        nombre="Gerente Sede A",
        email="gerente.sedea@cinesunidos.com",
        rol=RolEmpleado.GERENTE,
        password_hash=hash_password("SedeA123!"),
        activo=True,
    )
    usuario_sede_b = Empleado(
        cine_id=cine_b.id,
        nombre="Operador Sede B",
        email="op.sedeb@cinesunidos.com",
        rol=RolEmpleado.ACOMODADOR,
        password_hash=hash_password("SedeB123!"),
        activo=True,
    )
    prod_a = Producto(
        cine_id=cine_base.id,
        nombre="Cotufa Grande A",
        categoria=CategoriaProducto.COTUFAS,
        precio=Decimal("5.50"),
        stock_actual=20,
        stock_minimo=5,
    )
    prod_b = Producto(
        cine_id=cine_b.id,
        nombre="Cotufa Grande B",
        categoria=CategoriaProducto.COTUFAS,
        precio=Decimal("5.50"),
        stock_actual=2,
        stock_minimo=5,
    )
    inc_a = Incidencia(
        sala_id=sala_base.id,
        empleado_reporta_id=empleado_gerente.id,
        asunto="Aire en sede A",
        descripcion="Falla menor sala A",
        estado="abierta",
    )
    inc_b = Incidencia(
        sala_id=sala_b.id,
        empleado_reporta_id=empleado_gerente.id,
        asunto="Proyector en sede B",
        descripcion="Falla proyector sala B",
        estado="abierta",
    )
    db_session.add_all([gerente_sede_a, usuario_sede_b, prod_a, prod_b, inc_a, inc_b])
    db_session.commit()

    hdr_sede_a = _auth_headers(gerente_sede_a)
    hdr_corp = _auth_headers(empleado_gerente)

    # Sedes: sede A ve solo su sede; Corporativo ve ambas
    r_sedes_a = raw_client.get("/v1/sedes", headers=hdr_sede_a)
    assert r_sedes_a.status_code == 200
    assert [s["id"] for s in r_sedes_a.json()["items"]] == [cine_base.id]

    r_sedes_corp = raw_client.get("/v1/sedes", headers=hdr_corp)
    assert r_sedes_corp.status_code == 200
    assert {cine_base.id, cine_b.id}.issubset({s["id"] for s in r_sedes_corp.json()["items"]})

    # Detalle de sede B y creación de sede nueva bloqueados (403)
    assert raw_client.get(f"/v1/sedes/{cine_b.id}", headers=hdr_sede_a).status_code == 403
    assert (
        raw_client.post(
            "/v1/sedes",
            headers=hdr_sede_a,
            json={"nombre": "Nueva Sede", "ciudad": "Caracas"},
        ).status_code
        == 403
    )

    # Salas: intentar filtrar por cine_b sigue devolviendo únicamente salas de cine_base
    r_salas_a = raw_client.get(f"/v1/salas?cine_id={cine_b.id}", headers=hdr_sede_a)
    assert r_salas_a.status_code == 200
    assert all(s["cine_id"] == cine_base.id for s in r_salas_a.json()["items"])

    # Incidencias: lista acotada a sede A; detalle o creación sobre sede B => 403
    r_inc_a = raw_client.get(f"/v1/incidencias?cine_id={cine_b.id}", headers=hdr_sede_a)
    assert r_inc_a.status_code == 200
    assert [i["id"] for i in r_inc_a.json()["items"]] == [inc_a.id]

    assert raw_client.get(f"/v1/incidencias/{inc_b.id}", headers=hdr_sede_a).status_code == 403
    assert (
        raw_client.post(
            "/v1/incidencias",
            headers=hdr_sede_a,
            json={
                "sala_id": sala_b.id,
                "empleado_reporta_id": gerente_sede_a.id,
                "descripcion": "Intento de reporte en sede ajena",
            },
        ).status_code
        == 403
    )

    # Productos: lista acotada a sede A; detalle de prod_b => 403
    r_prod_a = raw_client.get(f"/v1/productos?cine_id={cine_b.id}", headers=hdr_sede_a)
    assert r_prod_a.status_code == 200
    assert [p["id"] for p in r_prod_a.json()["items"]] == [prod_a.id]
    assert raw_client.get(f"/v1/productos/{prod_b.id}", headers=hdr_sede_a).status_code == 403

    # Administración de usuarios desde gerente de sede A: no puede tocar usuarios de sede B ni escalar a corporativo
    assert raw_client.get(f"/v1/usuarios/{usuario_sede_b.id}", headers=hdr_sede_a).status_code == 403
    assert (
        raw_client.patch(
            f"/v1/usuarios/{gerente_sede_a.id}",
            headers=hdr_sede_a,
            json={"cine_id": None},
        ).status_code
        == 403
    )
