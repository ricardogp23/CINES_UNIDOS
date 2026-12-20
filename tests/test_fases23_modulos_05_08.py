from __future__ import annotations

from fastapi.testclient import TestClient
from sqlalchemy import select

from app.core.security import create_access_token
from app.db.session import SessionLocal
from app.main import app
from app.models.enums import RolEmpleado
from app.models.operaciones import Cine
from app.models.personal import Empleado


def _auth_and_sede() -> tuple[dict[str, str], int]:
    db = SessionLocal()
    try:
        emp = db.scalar(select(Empleado).where(Empleado.activo.is_(True), Empleado.rol == RolEmpleado.GERENTE).limit(1))
        sede = db.scalar(select(Cine).where(Cine.activo.is_(True)).order_by(Cine.id.asc()).limit(1))
        assert emp is not None and sede is not None
        token = create_access_token(subject=str(emp.id), rol=emp.rol.value)
        return {"Authorization": f"Bearer {token}"}, sede.id
    finally:
        db.close()


def test_modulo_05_reclamos_reembolsos_nps() -> None:
    client = TestClient(app)
    headers, cine_id = _auth_and_sede()
    r = client.get("/v1/reclamos/resumen", headers=headers)
    assert r.status_code == 200, r.text
    assert r.json()["total_encuestas_nps"] >= 50

    c = client.post(
        "/v1/reclamos/casos",
        headers=headers,
        json={"cine_id": cine_id, "tipo": "cortesia", "motivo": "audio_sala", "cliente_nombre": "Prueba Invitado", "boletos_afectados": 2, "monto_usd": 15.0},
    )
    assert c.status_code == 201, c.text
    assert c.json()["codigo"].startswith("REC-")

    nps = client.post("/v1/reclamos/nps", headers=headers, json={"cine_id": cine_id, "puntaje": 10, "canal": "qr_sala"})
    assert nps.status_code == 201

    assert client.get("/v1/reclamos/reportes/pdf", headers=headers).content[:4] == b"%PDF"
    assert client.get("/v1/reclamos/reportes/excel", headers=headers).content[:2] == b"PK"


def test_modulo_06_preventivo_horometros() -> None:
    client = TestClient(app)
    headers, cine_id = _auth_and_sede()
    r = client.get("/v1/preventivo/resumen", headers=headers)
    assert r.status_code == 200, r.text
    equipos = r.json()["equipos"]
    assert len(equipos) >= 10
    eq_id = equipos[0]["id"]

    lec = client.post(
        f"/v1/preventivo/equipos/{eq_id}/lectura",
        headers=headers,
        json={"horas_registradas": float(equipos[0]["horas_actuales"]) + 8.0, "tipo_evento": "lectura_diaria"},
    )
    assert lec.status_code == 200, lec.text

    assert client.get("/v1/preventivo/reportes/pdf", headers=headers).content[:4] == b"%PDF"
    assert client.get("/v1/preventivo/reportes/excel", headers=headers).content[:2] == b"PK"


def test_modulo_07_compras_reabastecimiento() -> None:
    client = TestClient(app)
    headers, cine_id = _auth_and_sede()
    r = client.get("/v1/compras/resumen", headers=headers)
    assert r.status_code == 200, r.text
    data = r.json()
    assert len(data["proveedores"]) >= 5
    prov_id = data["proveedores"][0]["id"]

    oc = client.post(
        "/v1/compras/ordenes",
        headers=headers,
        json={
            "proveedor_id": prov_id,
            "cine_id": cine_id,
            "items": [{"descripcion": "Maíz Pira Prueba", "unidad": "kg", "cantidad_solicitada": 100, "costo_unitario_usd": 2.65}],
        },
    )
    assert oc.status_code == 201, oc.text
    oc_id = oc.json()["id"]
    upd = client.patch(f"/v1/compras/ordenes/{oc_id}/estado", headers=headers, json={"estado": "recibida"})
    assert upd.status_code == 200 and upd.json()["estado"] == "recibida"

    assert client.get("/v1/compras/reportes/pdf", headers=headers).content[:4] == b"%PDF"
    assert client.get("/v1/compras/reportes/excel", headers=headers).content[:2] == b"PK"


def test_modulo_08_bitacora_circulares() -> None:
    client = TestClient(app)
    headers, cine_id = _auth_and_sede()
    r = client.get("/v1/bitacora/resumen", headers=headers)
    assert r.status_code == 200, r.text
    cirs = r.json()["circulares"]
    assert len(cirs) >= 4

    ev = client.post(
        "/v1/bitacora/eventos",
        headers=headers,
        json={"cine_id": cine_id, "categoria": "operacion_planta", "severidad": "alta", "horas_planta": 2.5, "nivel_combustible_pct": 78, "descripcion": "Prueba de operación de planta eléctrica."},
    )
    assert ev.status_code == 201, ev.text

    ac = client.post(f"/v1/bitacora/circulares/{cirs[0]['id']}/acuse", headers=headers, json={"cine_id": cine_id, "comentario": "Confirmado OK"})
    assert ac.status_code == 200, ac.text

    assert client.get("/v1/bitacora/reportes/pdf", headers=headers).content[:4] == b"%PDF"
    assert client.get("/v1/bitacora/reportes/excel", headers=headers).content[:2] == b"PK"
