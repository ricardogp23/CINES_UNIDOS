from datetime import datetime

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.deps import (
    assert_producto_access,
    get_current_user,
    require_permission,
    resolve_cine_scope,
)
from app.db.session import get_db
from app.models.enums import TipoMovimiento
from app.models.personal import Empleado
from app.schemas.common import PaginatedResponse
from app.schemas.inventario import MovimientoCreate, MovimientoRead
from app.services.movimiento_service import MovimientoService

router = APIRouter(prefix="/movimientos", tags=["Módulo 4 - Caramelería e Inventario (Cines Unidos)"])


def get_movimiento_service(db: Session = Depends(get_db)) -> MovimientoService:
    return MovimientoService.from_session(db)


@router.post(
    "",
    response_model=MovimientoRead,
    status_code=status.HTTP_201_CREATED,
)
def registrar_movimiento(
    payload: MovimientoCreate,
    current_user: Empleado = Depends(require_permission("movimientos", "crear")),
    db: Session = Depends(get_db),
    service: MovimientoService = Depends(get_movimiento_service),
) -> MovimientoRead:
    """Registra un movimiento de inventario y actualiza stock_actual de forma atómica."""
    assert_producto_access(db, current_user, payload.producto_id)
    return service.registrar_movimiento(payload)


@router.get(
    "",
    response_model=PaginatedResponse[MovimientoRead],
)
def listar_movimientos(
    cine_id: int | None = Query(default=None, gt=0, description="Filtrar por sede"),
    producto_id: int | None = Query(default=None, gt=0, description="Filtrar por producto"),
    tipo: TipoMovimiento | None = Query(default=None, description="Filtrar por tipo de movimiento"),
    empleado_id: int | None = Query(default=None, gt=0, description="Filtrar por empleado"),
    fecha_desde: datetime | None = Query(default=None, description="Fecha inicial (ISO 8601 UTC)"),
    fecha_hasta: datetime | None = Query(default=None, description="Fecha final (ISO 8601 UTC)"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: MovimientoService = Depends(get_movimiento_service),
) -> PaginatedResponse[MovimientoRead]:
    """Lista movimientos de inventario con filtros por sede, producto, tipo, empleado y fechas."""
    if producto_id is not None:
        assert_producto_access(db, current_user, producto_id)
    return service.listar_movimientos(
        cine_id=resolve_cine_scope(current_user, cine_id),
        producto_id=producto_id,
        tipo=tipo,
        empleado_id=empleado_id,
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
        limit=limit,
        offset=offset,
    )
