from __future__ import annotations

from collections import defaultdict
from decimal import Decimal

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.enums import CategoriaProducto, EstadoDocumentoInventario, TipoAlmacen
from app.models.inventario import (
    Almacen,
    DocumentoInventario,
    DocumentoInventarioLinea,
    Producto,
    StockAlmacen,
)
from app.repositories.producto_repository import ProductoRepository
from app.schemas.common import PaginatedResponse
from app.schemas.inventario import (
    EstadoStock,
    ProductoConsolidadoRead,
    ProductoConsolidadoResponse,
    ProductoCreate,
    ProductoRead,
    ProductoSedeStockRead,
    ProductoUpdate,
)

SEVERIDAD_ORDEN: dict[EstadoStock, int] = {
    "agotado": 0,
    "critico": 1,
    "proximo": 2,
    "normal": 3,
}


def clasificar_estado_stock(stock_actual: int, stock_minimo: int) -> EstadoStock:
    if stock_actual <= 0:
        return "agotado"
    if stock_actual <= stock_minimo:
        return "critico"
    if stock_minimo > 0 and stock_actual <= int(round(stock_minimo * 1.5)):
        return "proximo"
    return "normal"


class ProductoService:
    """Capa de servicio para CRUD, consolidación multi-sede y alertas de stock de Productos (Módulo 4)."""

    def __init__(self, repository: ProductoRepository) -> None:
        self._repository = repository

    @classmethod
    def from_session(cls, db: Session) -> ProductoService:
        return cls(repository=ProductoRepository(db))

    def crear_producto(self, payload: ProductoCreate) -> ProductoRead:
        producto = self._repository.create(
            cine_id=payload.cine_id,
            nombre=payload.nombre.strip(),
            descripcion=payload.descripcion.strip() if payload.descripcion else None,
            foto_url=payload.foto_url.strip() if payload.foto_url else None,
            categoria=payload.categoria,
            precio=payload.precio,
            precio_bs=payload.precio_bs,
            stock_actual=payload.stock_actual,
            stock_minimo=payload.stock_minimo,
            vista_item_code=payload.vista_item_code.strip() if payload.vista_item_code else None,
            es_combo=payload.es_combo,
        )
        return ProductoRead.model_validate(producto)

    def listar_productos(
        self,
        *,
        cine_id: int | None = None,
        categoria: CategoriaProducto | None = None,
        bajo_stock: bool | None = None,
        q: str | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> PaginatedResponse[ProductoRead]:
        productos, total = self._repository.list_with_filters(
            cine_id=cine_id,
            categoria=categoria,
            bajo_stock=bajo_stock,
            q=q,
            limit=limit,
            offset=offset,
        )
        return PaginatedResponse[ProductoRead](
            total=total,
            limit=limit,
            offset=offset,
            items=[ProductoRead.model_validate(p) for p in productos],
        )

    def listar_consolidado(
        self,
        *,
        cine_id: int | None = None,
        categoria: CategoriaProducto | None = None,
        bajo_stock: bool | None = None,
        estado_stock: EstadoStock | None = None,
        q: str | None = None,
    ) -> ProductoConsolidadoResponse:
        """Consolida productos por (nombre, categoria) mostrando stock total y desglose por sede."""
        filas = self._repository.list_all_for_consolidation(
            cine_id=cine_id,
            categoria=categoria,
            q=q,
        )

        # 1 sola consulta agregada: existencias reales por (producto_id, tipo_almacen)
        db = getattr(self._repository, "_db", None) or getattr(self._repository, "db")
        prod_ids = [p.id for p in filas]
        stock_por_almacen: dict[int, dict[str, int]] = defaultdict(lambda: {"deposito": 0, "carameleria": 0, "cuarto_frio": 0})
        if prod_ids:
            q_stock = (
                select(
                    StockAlmacen.producto_id,
                    Almacen.tipo,
                    func.coalesce(func.sum(StockAlmacen.cantidad_disponible), 0),
                )
                .join(Almacen, Almacen.id == StockAlmacen.almacen_id)
                .where(
                    StockAlmacen.producto_id.in_(prod_ids),
                    Almacen.es_virtual.is_(False),
                    Almacen.es_transito.is_(False),
                )
                .group_by(StockAlmacen.producto_id, Almacen.tipo)
            )
            for pid, atipo, qty in db.execute(q_stock).all():
                key = atipo.value if isinstance(atipo, TipoAlmacen) else str(atipo)
                if key in stock_por_almacen[pid]:
                    stock_por_almacen[pid][key] = int(qty or 0)

        # 1 sola consulta: unidades pendientes en tránsito entrantes por (cine_destino, nombre_lower, categoria)
        transito_por_sede_clave: dict[tuple[int | None, str, str], int] = defaultdict(int)
        q_trn = (
            select(
                Almacen.cine_id,
                Producto.nombre,
                Producto.categoria,
                func.coalesce(
                    func.sum(
                        DocumentoInventarioLinea.cantidad_enviada
                        - DocumentoInventarioLinea.cantidad_recibida
                        - DocumentoInventarioLinea.cantidad_merma_transito
                    ),
                    0,
                ),
            )
            .join(DocumentoInventario, DocumentoInventario.id == DocumentoInventarioLinea.documento_id)
            .join(Almacen, Almacen.id == DocumentoInventario.almacen_destino_id)
            .join(Producto, Producto.id == DocumentoInventarioLinea.producto_id)
            .where(DocumentoInventario.estado == EstadoDocumentoInventario.EN_TRANSITO)
            .group_by(Almacen.cine_id, Producto.nombre, Producto.categoria)
        )
        for dest_cine_id, p_nom, p_cat, pend in db.execute(q_trn).all():
            if int(pend or 0) > 0:
                cat_s = p_cat.value if isinstance(p_cat, CategoriaProducto) else str(p_cat)
                transito_por_sede_clave[(dest_cine_id, p_nom.strip().lower(), cat_s)] += int(pend)

        grupos: dict[tuple[str, str], list[Producto]] = defaultdict(list)
        for prod in filas:
            clave_norm = (prod.nombre.strip().lower(), prod.categoria.value)
            grupos[clave_norm].append(prod)

        consolidados: list[ProductoConsolidadoRead] = []
        for (nombre_norm, cat_val), registros in grupos.items():
            # Metadatos representativos (priorizar el que tenga foto y descripción)
            rep_foto = next((r.foto_url for r in registros if r.foto_url), None)
            rep_desc = next((r.descripcion for r in registros if r.descripcion), None)
            rep_nombre = registros[0].nombre.strip()
            rep_cat = registros[0].categoria

            precios_usd = [Decimal(r.precio) for r in registros]
            precios_bs = [Decimal(r.precio_bs) for r in registros if r.precio_bs is not None]

            sedes_detalle: list[ProductoSedeStockRead] = []
            c_agotado = 0
            c_critico = 0
            c_proximo = 0
            c_normal = 0
            stock_total = 0
            stock_minimo_total = 0
            stock_transito_red = 0

            for r in registros:
                estado = clasificar_estado_stock(r.stock_actual, r.stock_minimo)
                if estado == "agotado":
                    c_agotado += 1
                elif estado == "critico":
                    c_critico += 1
                elif estado == "proximo":
                    c_proximo += 1
                else:
                    c_normal += 1

                stock_total += r.stock_actual
                stock_minimo_total += r.stock_minimo
                desglose = stock_por_almacen.get(r.id)
                st_dep = desglose["deposito"] if desglose else r.stock_actual
                st_car = desglose["carameleria"] if desglose else 0
                st_fri = desglose["cuarto_frio"] if desglose else 0
                st_trn = transito_por_sede_clave.get((r.cine_id, nombre_norm, cat_val), 0)
                stock_transito_red += st_trn

                sede_nombre = r.cine.nombre if r.cine is not None else "Catálogo general"
                sede_ciudad = r.cine.ciudad if r.cine is not None else None
                sedes_detalle.append(
                    ProductoSedeStockRead(
                        producto_id=r.id,
                        cine_id=r.cine_id,
                        sede_nombre=sede_nombre,
                        sede_ciudad=sede_ciudad,
                        precio=Decimal(r.precio),
                        precio_bs=Decimal(r.precio_bs) if r.precio_bs is not None else None,
                        stock_actual=r.stock_actual,
                        stock_minimo=r.stock_minimo,
                        stock_deposito=st_dep,
                        stock_carameleria=st_car,
                        stock_cuarto_frio=st_fri,
                        stock_en_transito=st_trn,
                        estado_stock=estado,
                    )
                )

            # Ordenar tiendas: más críticas primero, luego alfabético
            sedes_detalle.sort(key=lambda s: (SEVERIDAD_ORDEN[s.estado_stock], s.sede_nombre.lower()))

            total_sedes = len(sedes_detalle)
            if stock_total <= 0 or c_agotado == total_sedes:
                estado_general: EstadoStock = "agotado"
            elif c_agotado > 0 or c_critico > 0:
                estado_general = "critico"
            elif c_proximo > 0:
                estado_general = "proximo"
            else:
                estado_general = "normal"

            item = ProductoConsolidadoRead(
                clave=f"{cat_val}::{nombre_norm}",
                nombre=rep_nombre,
                descripcion=rep_desc,
                foto_url=rep_foto,
                categoria=rep_cat,
                precio_min=min(precios_usd),
                precio_max=max(precios_usd),
                precio_bs_min=min(precios_bs) if precios_bs else None,
                precio_bs_max=max(precios_bs) if precios_bs else None,
                stock_total=stock_total,
                stock_minimo_total=stock_minimo_total,
                stock_en_transito_red=stock_transito_red,
                estado_general=estado_general,
                total_sedes=total_sedes,
                sedes_agotado=c_agotado,
                sedes_critico=c_critico,
                sedes_proximo=c_proximo,
                sedes_normal=c_normal,
                sedes=sedes_detalle,
            )
            consolidados.append(item)

        # Calcular KPIs antes de aplicar filtro de estado (pero respetando cine/categoría/búsqueda)
        total_registros_sede = sum(c.total_sedes for c in consolidados)
        stock_total_red = sum(c.stock_total for c in consolidados)
        stock_en_transito_total = sum(c.stock_en_transito_red for c in consolidados)
        productos_agotados = sum(1 for c in consolidados if c.estado_general == "agotado")
        productos_con_critico = sum(1 for c in consolidados if c.estado_general in ("agotado", "critico"))
        productos_proximo = sum(1 for c in consolidados if c.estado_general == "proximo")
        productos_normales = sum(1 for c in consolidados if c.estado_general == "normal")

        # Filtros por estado de stock
        filtrados = consolidados
        if bajo_stock is True:
            filtrados = [c for c in filtrados if c.estado_general in ("agotado", "critico")]
        if estado_stock is not None:
            filtrados = [c for c in filtrados if c.estado_general == estado_stock]

        # Ordenar por nombre alfabético
        filtrados.sort(key=lambda c: c.nombre.lower())

        return ProductoConsolidadoResponse(
            total_productos_unicos=len(filtrados),
            total_registros_sede=total_registros_sede,
            stock_total_red=stock_total_red,
            stock_en_transito_total=stock_en_transito_total,
            productos_con_critico=productos_con_critico,
            productos_agotados=productos_agotados,
            productos_proximo=productos_proximo,
            productos_normales=productos_normales,
            items=filtrados,
        )

    def listar_bajo_stock(self, *, cine_id: int | None = None) -> list[ProductoRead]:
        productos = self._repository.list_bajo_stock(cine_id=cine_id)
        return [ProductoRead.model_validate(p) for p in productos]

    def obtener_producto(self, producto_id: int) -> ProductoRead:
        producto = self._repository.get_by_id(producto_id)
        if producto is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Producto {producto_id} no encontrado.",
            )
        return ProductoRead.model_validate(producto)

    def actualizar_producto(
        self,
        producto_id: int,
        payload: ProductoUpdate,
    ) -> ProductoRead:
        producto = self._repository.get_by_id(producto_id)
        if producto is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Producto {producto_id} no encontrado.",
            )

        actualizado = self._repository.update(
            producto,
            nombre=payload.nombre.strip() if payload.nombre is not None else None,
            descripcion=payload.descripcion.strip() if payload.descripcion is not None else None,
            categoria=payload.categoria,
            precio=payload.precio,
            precio_bs=payload.precio_bs,
            stock_actual=payload.stock_actual,
            stock_minimo=payload.stock_minimo,
            vista_item_code=payload.vista_item_code,
            es_combo=payload.es_combo,
        )
        return ProductoRead.model_validate(actualizado)
