from __future__ import annotations

from fastapi.testclient import TestClient
from sqlalchemy import select

from app.core.security import create_access_token
from app.db.session import SessionLocal
from app.main import app
from app.models.enums import RolEmpleado
from app.models.operaciones import Cine
from app.models.personal import Empleado


def _get_auth_headers() -> dict[str, str]:
    db = SessionLocal()
    try:
        emp = db.scalar(
            select(Empleado).where(Empleado.activo.is_(True), Empleado.rol == RolEmpleado.GERENTE).limit(1)
        )
        assert emp is not None
        token = create_access_token(subject=str(emp.id), rol=emp.rol.value)
        return {"Authorization": f"Bearer {token}"}
    finally:
        db.close()


def test_mermas_teorico_real_flow_y_reportes() -> None:
    client = TestClient(app)
    headers = _get_auth_headers()

    # 1. Resumen ejecutivo (auto-seed idempotente)
    res_r = client.get("/v1/mermas/resumen", headers=headers)
    assert res_r.status_code == 200, res_r.text
    resumen = res_r.json()
    assert resumen["sedes_totales"] >= 1
    assert len(resumen["por_insumo"]) >= 5
    assert len(resumen["pareto_causas"]) >= 1
    assert float(resumen["costo_teorico_total_usd"]) > 0

    # 2. Catálogo de insumos y recetas estándar
    ins_r = client.get("/v1/mermas/insumos", headers=headers)
    assert ins_r.status_code == 200
    insumos = ins_r.json()
    assert len(insumos) >= 10
    insumo_id = insumos[0]["id"]

    rec_r = client.get("/v1/mermas/recetas", headers=headers)
    assert rec_r.status_code == 200
    assert len(rec_r.json()) >= 15

    # 3. Registrar merma operativa nueva y validar cálculo USD/Bs.
    db = SessionLocal()
    try:
        sede = db.scalar(select(Cine).where(Cine.activo.is_(True)).order_by(Cine.id.asc()).limit(1))
        assert sede is not None
        cine_id = sede.id
    finally:
        db.close()

    m_r = client.post(
        "/v1/mermas/registros",
        headers=headers,
        json={
            "cine_id": cine_id,
            "insumo_id": insumo_id,
            "turno": "estelar",
            "causa": "quemado_produccion",
            "cantidad": 2.5,
            "observacion": "Prueba integración módulo 04",
        },
    )
    assert m_r.status_code == 201, m_r.text
    merma = m_r.json()
    assert merma["codigo"].startswith("MER-")
    assert float(merma["valor_merma_usd"]) > 0

    # 4. Registrar cierre teórico vs real
    c_r = client.post(
        "/v1/mermas/cierres",
        headers=headers,
        json={
            "cine_id": cine_id,
            "insumo_id": insumo_id,
            "periodo_dias": 7,
            "consumo_teorico_qty": 100.0,
            "consumo_real_qty": 106.5,
            "merma_declarada_qty": 3.5,
            "observacion": "Cierre de prueba integración",
        },
    )
    assert c_r.status_code == 201, c_r.text
    cierre = c_r.json()
    assert float(cierre["variacion_pct"]) == 6.5
    assert cierre["estado_semaforo"] == "critico"

    # 5. Exportar PDF y Excel
    pdf_r = client.get("/v1/mermas/reportes/pdf", headers=headers)
    assert pdf_r.status_code == 200
    assert pdf_r.headers["content-type"].startswith("application/pdf")
    assert pdf_r.content[:4] == b"%PDF"

    xlsx_r = client.get("/v1/mermas/reportes/excel", headers=headers)
    assert xlsx_r.status_code == 200
    assert xlsx_r.content[:2] == b"PK"
