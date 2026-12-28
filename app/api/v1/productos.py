from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.deps import (
    assert_cine_access,
    assert_producto_access,
    get_current_user,
    require_permission,
    resolve_cine_scope,
)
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
    current_user: Empleado = Depends(get_current_user),
    service: ProductoService = Depends(get_producto_service),
) -> ProductoConsolidadoResponse:
    """Devuelve cada producto una sola vez con su stock total consolidado y desglose por sede."""
    return service.listar_consolidado(
        cine_id=resolve_cine_scope(current_user, cine_id),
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
    cine_id: int | None = Query(default=None, gt=0, description="Filtrar por sede"),
    current_user: Empleado = Depends(get_current_user),
    service: ProductoService = Depends(get_producto_service),
) -> list[ProductoRead]:
    """Devuelve productos donde stock_actual <= stock_minimo."""
    return service.listar_bajo_stock(cine_id=resolve_cine_scope(current_user, cine_id))


@router.post(
    "",
    response_model=ProductoRead,
    status_code=status.HTTP_201_CREATED,
)
def crear_producto(
    payload: ProductoCreate,
    current_user: Empleado = Depends(require_permission("productos", "crear")),
    service: ProductoService = Depends(get_producto_service),
) -> ProductoRead:
    """Crea un producto de caramelería validando precio > 0 y stocks >= 0."""
    if current_user.cine_id is not None:
        if payload.cine_id is None:
            payload = payload.model_copy(update={"cine_id": current_user.cine_id})
        else:
            assert_cine_access(current_user, payload.cine_id)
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
    current_user: Empleado = Depends(get_current_user),
    service: ProductoService = Depends(get_producto_service),
) -> PaginatedResponse[ProductoRead]:
    """Lista productos con filtros opcionales por sede, categoría, búsqueda y alerta de bajo stock."""
    return service.listar_productos(
        cine_id=resolve_cine_scope(current_user, cine_id),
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
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: ProductoService = Depends(get_producto_service),
) -> ProductoRead:
    """Obtiene el detalle de un producto por ID."""
    assert_producto_access(db, current_user, producto_id)
    return service.obtener_producto(producto_id)


@router.patch(
    "/{producto_id}",
    response_model=ProductoRead,
)
def actualizar_producto(
    producto_id: int,
    payload: ProductoUpdate,
    current_user: Empleado = Depends(require_permission("productos", "editar")),
    db: Session = Depends(get_db),
    service: ProductoService = Depends(get_producto_service),
) -> ProductoRead:
    """Actualiza los datos de un producto."""
    assert_producto_access(db, current_user, producto_id)
    return service.actualizar_producto(producto_id, payload)


@router.get(
    "/{producto_id}/movimientos",
    response_model=PaginatedResponse[MovimientoRead],
)
def listar_movimientos_por_producto(
    producto_id: int,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: MovimientoService = Depends(get_movimiento_service),
) -> PaginatedResponse[MovimientoRead]:
    """Devuelve el historial de movimientos de inventario de un producto específico."""
    assert_producto_access(db, current_user, producto_id)
    return service.listar_por_producto(
        producto_id=producto_id,
        limit=limit,
        offset=offset,
    )
