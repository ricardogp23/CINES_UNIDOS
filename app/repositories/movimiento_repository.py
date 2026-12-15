from __future__ import annotations

from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.models.enums import TipoMovimiento
from app.models.inventario import MovimientoInventario, Producto
from app.models.personal import Empleado
from app.repositories.base import BaseRepository


class MovimientoRepository(BaseRepository[MovimientoInventario]):
    """Capa de acceso a datos para Movimientos de Inventario (Módulo 4). Sin lógica de negocio."""

    def __init__(self, db: Session) -> None:
        super().__init__(db=db, model=MovimientoInventario)

    @property
    def db(self) -> Session:
        return self._db

    def get_producto_for_update(self, producto_id: int) -> Producto | None:
        stmt = (
            select(Producto)
            .where(Producto.id == producto_id)
            .with_for_update()
        )
        return self._db.scalar(stmt)

    def get_producto(self, producto_id: int) -> Producto | None:
        return self._db.get(Producto, producto_id)

    def get_empleado(self, empleado_id: int) -> Empleado | None:
        return self._db.get(Empleado, empleado_id)

    def create(
        self,
        *,
        producto_id: int,
        empleado_id: int,
        tipo: TipoMovimiento,
        cantidad: int,
        commit: bool = False,
    ) -> MovimientoInventario:
        movimiento = MovimientoInventario(
            producto_id=producto_id,
            empleado_id=empleado_id,
            tipo=tipo,
            cantidad=cantidad,
        )
        self._db.add(movimiento)
        if commit:
            self._db.commit()
            self._db.refresh(movimiento)
        else:
            self._db.flush()
        return movimiento

    def update_producto_stock(
        self,
        producto: Producto,
        nuevo_stock: int,
    ) -> Producto:
        producto.stock_actual = nuevo_stock
        self._db.add(producto)
        self._db.flush()
        return producto

    def get_by_id_with_sede(self, movimiento_id: int) -> MovimientoInventario | None:
        stmt = (
            select(MovimientoInventario)
            .options(joinedload(MovimientoInventario.producto).joinedload(Producto.cine))
            .where(MovimientoInventario.id == movimiento_id)
        )
        return self._db.scalar(stmt)

    def list_with_filters(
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
    ) -> tuple[list[MovimientoInventario], int]:
        filters = []
        if cine_id is not None:
            filters.append(Producto.cine_id == cine_id)
        if producto_id is not None:
            filters.append(MovimientoInventario.producto_id == producto_id)
        if tipo is not None:
            filters.append(MovimientoInventario.tipo == tipo)
        if empleado_id is not None:
            filters.append(MovimientoInventario.empleado_id == empleado_id)
        if fecha_desde is not None:
            filters.append(MovimientoInventario.created_at >= fecha_desde)
        if fecha_hasta is not None:
            filters.append(MovimientoInventario.created_at <= fecha_hasta)

        count_stmt = (
            select(func.count())
            .select_from(MovimientoInventario)
            .join(Producto, MovimientoInventario.producto_id == Producto.id)
            .where(*filters)
        )
        total = int(self._db.scalar(count_stmt) or 0)

        items_stmt = (
            select(MovimientoInventario)
            .join(Producto, MovimientoInventario.producto_id == Producto.id)
            .options(joinedload(MovimientoInventario.producto).joinedload(Producto.cine))
            .where(*filters)
            .order_by(MovimientoInventario.created_at.desc(), MovimientoInventario.id.desc())
            .limit(limit)
            .offset(offset)
        )
        items = list(self._db.scalars(items_stmt).all())
        return items, total

    def list_by_producto(
        self,
        producto_id: int,
        *,
        limit: int = 50,
        offset: int = 0,
    ) -> tuple[list[MovimientoInventario], int]:
        return self.list_with_filters(producto_id=producto_id, limit=limit, offset=offset)
