from __future__ import annotations

from decimal import Decimal

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.models.enums import CategoriaProducto
from app.models.inventario import Producto
from app.repositories.base import BaseRepository


class ProductoRepository(BaseRepository[Producto]):
    """Capa de acceso a datos para Productos de Caramelería (Módulo 4). Sin lógica de negocio."""

    def __init__(self, db: Session) -> None:
        super().__init__(db=db, model=Producto)

    def create(
        self,
        *,
        nombre: str,
        categoria: CategoriaProducto,
        precio: Decimal,
        precio_bs: Decimal | None = None,
        stock_actual: int,
        stock_minimo: int,
        cine_id: int | None = None,
        descripcion: str | None = None,
        foto_url: str | None = None,
        vista_item_code: str | None = None,
        es_combo: bool = False,
    ) -> Producto:
        producto = Producto(
            cine_id=cine_id,
            nombre=nombre,
            descripcion=descripcion,
            foto_url=foto_url,
            categoria=categoria,
            precio=precio,
            precio_bs=precio_bs,
            stock_actual=stock_actual,
            stock_minimo=stock_minimo,
            vista_item_code=vista_item_code,
            es_combo=es_combo,
        )
        self._db.add(producto)
        self._db.commit()
        self._db.refresh(producto)
        return producto

    def list_with_filters(
        self,
        *,
        cine_id: int | None = None,
        categoria: CategoriaProducto | None = None,
        bajo_stock: bool | None = None,
        q: str | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> tuple[list[Producto], int]:
        filters = []
        if cine_id is not None:
            filters.append(Producto.cine_id == cine_id)
        if categoria is not None:
            filters.append(Producto.categoria == categoria)
        if bajo_stock is True:
            filters.append(Producto.stock_actual <= Producto.stock_minimo)
        elif bajo_stock is False:
            filters.append(Producto.stock_actual > Producto.stock_minimo)
        if q:
            patron = f"%{q.strip()}%"
            filters.append(Producto.nombre.ilike(patron))

        count_stmt = select(func.count()).select_from(Producto).where(*filters)
        total = int(self._db.scalar(count_stmt) or 0)

        items_stmt = (
            select(Producto)
            .where(*filters)
            .order_by(Producto.nombre.asc(), Producto.id.asc())
            .limit(limit)
            .offset(offset)
        )
        items = list(self._db.scalars(items_stmt).all())
        return items, total

    def list_all_for_consolidation(
        self,
        *,
        cine_id: int | None = None,
        categoria: CategoriaProducto | None = None,
        q: str | None = None,
    ) -> list[Producto]:
        filters = []
        if cine_id is not None:
            filters.append(Producto.cine_id == cine_id)
        if categoria is not None:
            filters.append(Producto.categoria == categoria)
        if q and q.strip():
            patron = f"%{q.strip()}%"
            filters.append(
                or_(
                    Producto.nombre.ilike(patron),
                    Producto.descripcion.ilike(patron),
                )
            )
        stmt = (
            select(Producto)
            .options(selectinload(Producto.cine))
            .where(*filters)
            .order_by(Producto.nombre.asc(), Producto.id.asc())
        )
        return list(self._db.scalars(stmt).all())

    def list_bajo_stock(self, *, cine_id: int | None = None) -> list[Producto]:
        filters = [Producto.stock_actual <= Producto.stock_minimo]
        if cine_id is not None:
            filters.append(Producto.cine_id == cine_id)
        stmt = (
            select(Producto)
            .where(*filters)
            .order_by(Producto.stock_actual.asc(), Producto.id.asc())
        )
        return list(self._db.scalars(stmt).all())

    def update(
        self,
        producto: Producto,
        *,
        nombre: str | None = None,
        descripcion: str | None = None,
        categoria: CategoriaProducto | None = None,
        precio: Decimal | None = None,
        precio_bs: Decimal | None = None,
        stock_actual: int | None = None,
        stock_minimo: int | None = None,
        vista_item_code: str | None = None,
        es_combo: bool | None = None,
    ) -> Producto:
        if nombre is not None:
            producto.nombre = nombre
        if descripcion is not None:
            producto.descripcion = descripcion
        if categoria is not None:
            producto.categoria = categoria
        if precio is not None:
            producto.precio = precio
        if precio_bs is not None:
            producto.precio_bs = precio_bs
        if stock_actual is not None:
            producto.stock_actual = stock_actual
        if stock_minimo is not None:
            producto.stock_minimo = stock_minimo
        if vista_item_code is not None:
            producto.vista_item_code = vista_item_code.strip() or None
        if es_combo is not None:
            producto.es_combo = es_combo

        self._db.add(producto)
        self._db.commit()
        self._db.refresh(producto)
        return producto
