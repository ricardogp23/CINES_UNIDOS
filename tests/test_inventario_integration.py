from __future__ import annotations

from decimal import Decimal
from unittest.mock import patch

from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.enums import CategoriaProducto
from app.models.inventario import MovimientoInventario, Producto
from app.models.personal import Empleado


def _crear_producto(
    db_session: Session,
    *,
    nombre: str = "Cotufas Grandes",
    stock_actual: int = 100,
    stock_minimo: int = 20,
) -> Producto:
    producto = Producto(
        nombre=nombre,
        categoria=CategoriaProducto.COTUFAS,
        precio=Decimal("8.50"),
        stock_actual=stock_actual,
        stock_minimo=stock_minimo,
    )
    db_session.add(producto)
    db_session.commit()
    db_session.refresh(producto)
    return producto


def test_salida_y_merma_stock_insuficiente_rechazada_con_400(
    client: TestClient,
    db_session: Session,
    empleado_acomodador: Empleado,
) -> None:
    producto = _crear_producto(db_session, stock_actual=50, stock_minimo=10)

    for tipo in ("salida", "merma"):
        resp = client.post(
            "/v1/movimientos",
            json={
                "producto_id": producto.id,
                "empleado_id": empleado_acomodador.id,
                "tipo": tipo,
                "cantidad": 80,
            },
        )
        assert resp.status_code == 400
        assert "Stock insuficiente" in resp.json()["detail"]

    db_session.expire_all()
    producto_db = db_session.get(Producto, producto.id)
    assert producto_db is not None
    assert producto_db.stock_actual == 50

    total_movs = db_session.scalar(
        select(func.count()).select_from(MovimientoInventario)
    )
    assert total_movs == 0


def test_movimientos_actualizan_stock_correctamente(
    client: TestClient,
    db_session: Session,
    empleado_acomodador: Empleado,
) -> None:
    producto = _crear_producto(db_session, stock_actual=100, stock_minimo=20)

    r_salida = client.post(
        "/v1/movimientos",
        json={
            "producto_id": producto.id,
            "empleado_id": empleado_acomodador.id,
            "tipo": "salida",
            "cantidad": 30,
        },
    )
    assert r_salida.status_code == 201

    r_entrada = client.post(
        "/v1/movimientos",
        json={
            "producto_id": producto.id,
            "empleado_id": empleado_acomodador.id,
            "tipo": "entrada",
            "cantidad": 50,
        },
    )
    assert r_entrada.status_code == 201

    r_consumo = client.post(
        "/v1/movimientos",
        json={
            "producto_id": producto.id,
            "empleado_id": empleado_acomodador.id,
            "tipo": "consumo_interno",
            "cantidad": 5,
        },
    )
    assert r_consumo.status_code == 201

    r_prod = client.get(f"/v1/productos/{producto.id}")
    assert r_prod.status_code == 200
    assert r_prod.json()["stock_actual"] == 115


def test_movimiento_atomicidad_si_falla_actualizacion_stock_no_queda_huerfano(
    db_session: Session,
    empleado_acomodador: Empleado,
) -> None:
    from app.models.enums import TipoMovimiento
    from app.repositories.movimiento_repository import MovimientoRepository
    from app.schemas.inventario import MovimientoCreate
    from app.services.movimiento_service import MovimientoService
    from tests.conftest import TestingSessionLocal

    producto = _crear_producto(db_session, stock_actual=100, stock_minimo=20)

    tx_session = TestingSessionLocal()
    try:
        service = MovimientoService(repository=MovimientoRepository(tx_session))
        payload = MovimientoCreate(
            producto_id=producto.id,
            empleado_id=empleado_acomodador.id,
            tipo=TipoMovimiento.SALIDA,
            cantidad=25,
        )

        with patch.object(
            MovimientoRepository,
            "update_producto_stock",
            side_effect=RuntimeError("Fallo simulado al actualizar stock"),
        ):
            try:
                service.registrar_movimiento(payload)
                assert False, "Se esperaba RuntimeError"
            except RuntimeError:
                pass
    finally:
        tx_session.close()

    db_session.expire_all()
    producto_db = db_session.get(Producto, producto.id)
    assert producto_db is not None
    assert producto_db.stock_actual == 100

    movs_count = db_session.scalar(
        select(func.count())
        .select_from(MovimientoInventario)
        .where(MovimientoInventario.producto_id == producto.id)
    )
    assert movs_count == 0
