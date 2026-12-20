from __future__ import annotations

import re

from fastapi.testclient import TestClient
from sqlalchemy import select

from app.core.security import create_access_token
from app.db.session import SessionLocal
from app.main import app
from app.models.enums import RolEmpleado, TipoAlmacen
from app.models.inventario import Almacen, Producto, StockAlmacen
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


def _assert_pdf_portrait(pdf_bytes: bytes, label: str) -> None:
    assert pdf_bytes[:4] == b"%PDF", f"{label} no es PDF"
    m = re.search(rb"/MediaBox\s*\[\s*0\s+0\s+([0-9.]+)\s+([0-9.]+)\s*\]", pdf_bytes)
    assert m is not None, f"{label} sin MediaBox"
    w, h = float(m.group(1)), float(m.group(2))
    assert w < h, f"{label} debe ser vertical (portrait), pero tiene ancho={w} alto={h}"


def test_tres_reportes_pdf_en_orientacion_vertical() -> None:
    client = TestClient(app)
    headers, _ = _auth_and_sede()

    r_ev = client.get("/v1/eventos/reportes/pdf", headers=headers)
    assert r_ev.status_code == 200, r_ev.text
    _assert_pdf_portrait(r_ev.content, "Pipeline Eventos B2B")

    r_tr = client.get("/v1/reportes/transito?formato=pdf", headers=headers)
    assert r_tr.status_code == 200, r_tr.text
    _assert_pdf_portrait(r_tr.content, "Inventario en Tránsito")

    r_oc = client.get("/v1/compras/reportes/pdf", headers=headers)
    assert r_oc.status_code == 200, r_oc.text
    _assert_pdf_portrait(r_oc.content, "Órdenes de Compra")


def test_combos_bom_costeo_y_rebaje_pos_261() -> None:
    client = TestClient(app)
    headers, cine_id = _auth_and_sede()

    res = client.get(f"/v1/combos/resumen?cine_id={cine_id}", headers=headers)
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["combos_con_receta"] >= 1
    assert len(data["productos_unitarios"]) >= 2

    # Asegurar que los 2 primeros unitarios tengan stock en Barra Caramelería de esa sede para probar explosión 261 real
    u1_id = data["productos_unitarios"][0]["id"]
    u2_id = data["productos_unitarios"][1]["id"]
    db = SessionLocal()
    try:
        alm_barra = db.scalar(
            select(Almacen).where(
                Almacen.cine_id == cine_id,
                Almacen.tipo == TipoAlmacen.CARAMELERIA,
                Almacen.activo.is_(True),
            )
        )
        assert alm_barra is not None
        for pid in (u1_id, u2_id):
            sa = db.scalar(
                select(StockAlmacen).where(
                    StockAlmacen.almacen_id == alm_barra.id,
                    StockAlmacen.producto_id == pid,
                ).limit(1)
            )
            if sa is None:
                sa = StockAlmacen(
                    almacen_id=alm_barra.id,
                    producto_id=pid,
                    lote="GENERAL",
                    cantidad_disponible=50,
                    cantidad_reservada=0,
                    costo_promedio_usd=1.50,
                )
                db.add(sa)
            else:
                sa.cantidad_disponible = max(int(sa.cantidad_disponible), 50)
        db.commit()
    finally:
        db.close()

    # Crear combo híbrido (cupo_y_componentes) con 1x u1 + 2x u2
    cr = client.post(
        "/v1/combos",
        headers=headers,
        json={
            "cine_id": cine_id,
            "nombre": "Combo Test BOM Coleccionable",
            "precio_usd": 14.50,
            "modo_combo_inventario": "cupo_y_componentes",
            "stock_actual": 10,
            "replicar_todas_sedes": False,
            "componentes": [
                {"producto_insumo_id": u1_id, "cantidad_insumo": 1, "almacen_origen_tipo": "carameleria"},
                {"producto_insumo_id": u2_id, "cantidad_insumo": 2, "almacen_origen_tipo": "carameleria"},
            ],
        },
    )
    assert cr.status_code == 201, cr.text
    combo = cr.json()
    assert combo["tiene_receta"] is True
    assert float(combo["costo_bom_usd"]) > 0
    assert float(combo["food_cost_pct"]) > 0

    # Vender 2 combos via POS 261 -> debe descontar cupo (10 -> 8) y explotar 2x u1 + 4x u2
    vta = client.post(
        f"/v1/combos/{combo['producto_id']}/vender-pos",
        headers=headers,
        json={"cantidad": 2, "referencia_externa": "TEST-POS-BOM-001"},
    )
    assert vta.status_code == 201, vta.text
    vdata = vta.json()
    assert vdata["codigo_sap"] == "261"
    assert vdata["cupo_combo_restante"] == 8
    assert len(vdata["componentes_rebajados"]) == 2

    # Limpiar combo de prueba y validar reportes PDF (vertical) y Excel
    r_pdf = client.get(f"/v1/combos/reportes/pdf?cine_id={cine_id}", headers=headers)
    assert r_pdf.status_code == 200
    _assert_pdf_portrait(r_pdf.content, "Combos y Recetas BOM")
    assert client.get(f"/v1/combos/reportes/excel?cine_id={cine_id}", headers=headers).content[:2] == b"PK"

    # Eliminar el combo temporal de test para no dejar basura en QA
    db = SessionLocal()
    try:
        p_tmp = db.get(Producto, combo["producto_id"])
        if p_tmp:
            db.delete(p_tmp)
            db.commit()
    finally:
        db.close()
