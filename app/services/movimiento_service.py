from __future__ import annotations

from datetime import datetime, timezone

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models.enums import TipoMovimiento
from app.models.inventario import MovimientoInventario
from app.repositories.movimiento_repository import MovimientoRepository
from app.schemas.common import PaginatedResponse
from app.schemas.inventario import MovimientoCreate, MovimientoRead

TIPOS_DECREMENTO: set[TipoMovimiento] = {
    TipoMovimiento.SALIDA,
    TipoMovimiento.MERMA,
    TipoMovimiento.CONSUMO_INTERNO,
}


def _to_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


class MovimientoService:
    """Capa de servicio para movimientos atómicos de inventario (Módulo 4)."""

    def __init__(self, repository: MovimientoRepository) -> None:
        self._repository = repository

    @classmethod
    def from_session(cls, db: Session) -> MovimientoService:
        return cls(repository=MovimientoRepository(db))

    @staticmethod
    def _to_read(movimiento: MovimientoInventario) -> MovimientoRead:
        producto = getattr(movimiento, "producto", None)
        cine = getattr(producto, "cine", None) if producto is not None else None
        return MovimientoRead(
            id=movimiento.id,
            producto_id=movimiento.producto_id,
            empleado_id=movimiento.empleado_id,
            tipo=movimiento.tipo,
            cantidad=movimiento.cantidad,
            created_at=movimiento.created_at,
            cine_id=producto.cine_id if producto is not None else None,
            sede_nombre=cine.nombre if cine is not None else None,
            producto_nombre=producto.nombre if producto is not None else None,
        )

    def registrar_movimiento(self, payload: MovimientoCreate) -> MovimientoRead:
        """Valida reglas de stock y actualiza movimiento + stock_actual en una transacción atómica."""
        if payload.cantidad <= 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="La cantidad del movimiento debe ser mayor a 0.",
            )

        in_tx = self._repository.db.in_transaction()
        tx_ctx = (
            self._repository.db.begin_nested()
            if in_tx
            else self._repository.db.begin()
        )
        with tx_ctx:
            producto = self._repository.get_producto_for_update(payload.producto_id)
            if producto is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Producto {payload.producto_id} no encontrado.",
                )

            empleado = self._repository.get_empleado(payload.empleado_id)
            if empleado is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Empleado {payload.empleado_id} no encontrado.",
                )
            if not empleado.activo:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"El empleado {payload.empleado_id} está inactivo.",
                )

            if payload.tipo in TIPOS_DECREMENTO:
                if producto.stock_actual < payload.cantidad:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=(
                            f"Stock insuficiente para '{producto.nombre}': "
                            f"disponible {producto.stock_actual}, solicitado {payload.cantidad}."
                        ),
                    )
                nuevo_stock = producto.stock_actual - payload.cantidad
            else:
                nuevo_stock = producto.stock_actual + payload.cantidad

            movimiento = self._repository.create(
                producto_id=payload.producto_id,
                empleado_id=payload.empleado_id,
                tipo=payload.tipo,
                cantidad=payload.cantidad,
                commit=False,
            )
            self._repository.update_producto_stock(producto, nuevo_stock)

            # Mantener sincronizado stock_almacen (Depósito Principal) ante llamadas legacy
            if producto.cine_id is not None:
                from sqlalchemy import select as sa_select
                from app.models.enums import TipoAlmacen
                from app.models.inventario import Almacen, StockAlmacen

                dep = self._repository.db.execute(
                    sa_select(Almacen).where(
                        Almacen.cine_id == producto.cine_id,
                        Almacen.tipo == TipoAlmacen.DEPOSITO,
                    )
                ).scalar_one_or_none()
                if dep is not None:
                    q_row = self._repository.db.execute(
                        sa_select(StockAlmacen)
                        .where(
                            StockAlmacen.almacen_id == dep.id,
                            StockAlmacen.producto_id == producto.id,
                            StockAlmacen.lote == "GENERAL",
                        )
                        .with_for_update()
                    ).scalar_one_or_none()
                    if q_row is None:
                        q_row = StockAlmacen(
                            almacen_id=dep.id,
                            producto_id=producto.id,
                            lote="GENERAL",
                            cantidad_disponible=max(nuevo_stock, 0),
                            costo_promedio_usd=producto.precio,
                            stock_minimo=producto.stock_minimo,
                        )
                        self._repository.db.add(q_row)
                    else:
                        if payload.tipo in TIPOS_DECREMENTO:
                            q_row.cantidad_disponible = max(q_row.cantidad_disponible - payload.cantidad, 0)
                        else:
                            q_row.cantidad_disponible += payload.cantidad

        if in_tx:
            self._repository.db.commit()
        cargado = self._repository.get_by_id_with_sede(movimiento.id) or movimiento
        return self._to_read(cargado)

    def listar_movimientos(
        self,
        *,
        cine_id: int | None = None,
        producto_id: int | None = None,
        tipo: TipoMovimiento | None = None,
        empleado_id: int | None = None,
        fecha_desde: datetime | None = None,
        fecha_hasta: datetime | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> PaginatedResponse[MovimientoRead]:
        desde_utc = _to_utc(fecha_desde) if fecha_desde is not None else None
        hasta_utc = _to_utc(fecha_hasta) if fecha_hasta is not None else None

        if desde_utc is not None and hasta_utc is not None and hasta_utc < desde_utc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="fecha_hasta debe ser mayor o igual a fecha_desde.",
            )

        movimientos, total = self._repository.list_with_filters(
            cine_id=cine_id,
            producto_id=producto_id,
            tipo=tipo,
            empleado_id=empleado_id,
            fecha_desde=desde_utc,
            fecha_hasta=hasta_utc,
            limit=limit,
            offset=offset,
        )
        return PaginatedResponse[MovimientoRead](
            total=total,
            limit=limit,
            offset=offset,
            items=[self._to_read(m) for m in movimientos],
        )

    def listar_por_producto(
        self,
        producto_id: int,
        *,
        limit: int = 50,
        offset: int = 0,
    ) -> PaginatedResponse[MovimientoRead]:
        producto = self._repository.get_producto(producto_id)
        if producto is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Producto {producto_id} no encontrado.",
            )

        movimientos, total = self._repository.list_by_producto(
            producto_id=producto_id,
            limit=limit,
            offset=offset,
        )
        return PaginatedResponse[MovimientoRead](
            total=total,
            limit=limit,
            offset=offset,
            items=[self._to_read(m) for m in movimientos],
        )
