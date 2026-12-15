from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_permission
from app.db.session import get_db
from app.models.enums import CategoriaProducto
from app.models.personal import Empleado
from app.schemas.common import PaginatedResponse
from app.schemas.inventario import (
    EstadoStock,
    MovimientoRead,
    ProductoConsolidadoResponse,
    ProductoCreate,
    ProductoRead,
    ProductoUpdate,
)
from app.services.movimiento_service import MovimientoService
from app.services.producto_service import ProductoService

router = APIRouter(prefix="/productos", tags=["Módulo 4 - Caramelería e Inventario (Cines Unidos)"])


def get_producto_service(db: Session = Depends(get_db)) -> ProductoService:
    return ProductoService.from_session(db)


def get_movimiento_service(db: Session = Depends(get_db)) -> MovimientoService:
    return MovimientoService.from_session(db)


@router.get(
    "/consolidado",
    response_model=ProductoConsolidadoResponse,
)
def listar_productos_consolidados(
    cine_id: int | None = Query(default=None, gt=0, description="Filtrar por sede (cine_id)"),
    categoria: CategoriaProducto | None = Query(default=None, description="Filtrar por categoría"),
    bajo_stock: bool | None = Query(default=None, description="Solo productos con al menos una sede crítica/agotada"),
    estado_stock: EstadoStock | None = Query(default=None, description="Filtrar por estado general (agotado, critico, proximo, normal)"),
    q: str | None = Query(default=None, description="Buscar por nombre o descripción"),
    _: Empleado = Depends(get_current_user),
    service: ProductoService = Depends(get_producto_service),
) -> ProductoConsolidadoResponse:
    """Devuelve cada producto una sola vez con su stock total consolidado y desglose por sede."""
    return service.listar_consolidado(
        cine_id=cine_id,
        categoria=categoria,
        bajo_stock=bajo_stock,
        estado_stock=estado_stock,
        q=q,
    )


@router.get(
    "/bajo-stock",
    response_model=list[ProductoRead],
)
def listar_productos_bajo_stock(
    _: Empleado = Depends(get_current_user),
    service: ProductoService = Depends(get_producto_service),
) -> list[ProductoRead]:
    """Devuelve productos donde stock_actual <= stock_minimo."""
    return service.listar_bajo_stock()


@router.post(
    "",
    response_model=ProductoRead,
    status_code=status.HTTP_201_CREATED,
)
def crear_producto(
    payload: ProductoCreate,
    _: Empleado = Depends(require_permission("productos", "crear")),
    service: ProductoService = Depends(get_producto_service),
) -> ProductoRead:
    """Crea un producto de caramelería validando precio > 0 y stocks >= 0."""
    return service.crear_producto(payload)


@router.get(
    "",
    response_model=PaginatedResponse[ProductoRead],
)
def listar_productos(
    cine_id: int | None = Query(default=None, gt=0, description="Filtrar por sede (cine_id)"),
    categoria: CategoriaProducto | None = Query(default=None, description="Filtrar por categoría"),
    bajo_stock: bool | None = Query(default=None, description="Filtrar productos con stock <= mínimo"),
    q: str | None = Query(default=None, description="Buscar por nombre del producto"),
    limit: int = Query(default=200, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    _: Empleado = Depends(get_current_user),
    service: ProductoService = Depends(get_producto_service),
) -> PaginatedResponse[ProductoRead]:
    """Lista productos con filtros opcionales por sede, categoría, búsqueda y alerta de bajo stock."""
    return service.listar_productos(
        cine_id=cine_id,
        categoria=categoria,
        bajo_stock=bajo_stock,
        q=q,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/{producto_id}",
    response_model=ProductoRead,
)
def obtener_producto(
    producto_id: int,
    _: Empleado = Depends(get_current_user),
    service: ProductoService = Depends(get_producto_service),
) -> ProductoRead:
    """Obtiene el detalle de un producto por ID."""
    return service.obtener_producto(producto_id)


@router.patch(
    "/{producto_id}",
    response_model=ProductoRead,
)
def actualizar_producto(
    producto_id: int,
    payload: ProductoUpdate,
    _: Empleado = Depends(require_permission("productos", "editar")),
    service: ProductoService = Depends(get_producto_service),
) -> ProductoRead:
    """Actualiza los datos de un producto."""
    return service.actualizar_producto(producto_id, payload)


@router.get(
    "/{producto_id}/movimientos",
    response_model=PaginatedResponse[MovimientoRead],
)
def listar_movimientos_por_producto(
    producto_id: int,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    _: Empleado = Depends(get_current_user),
    service: MovimientoService = Depends(get_movimiento_service),
) -> PaginatedResponse[MovimientoRead]:
    """Devuelve el historial de movimientos de inventario de un producto específico."""
    return service.listar_por_producto(
        producto_id=producto_id,
        limit=limit,
        offset=offset,
    )
