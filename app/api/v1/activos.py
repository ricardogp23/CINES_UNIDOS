from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_permission
from app.db.session import get_db
from app.models.enums import TipoActivo
from app.models.personal import Empleado
from app.schemas.common import PaginatedResponse
from app.schemas.mantenimiento import ActivoCreate, ActivoRead, ActivoUpdate
from app.services.activo_service import ActivoService

router = APIRouter(prefix="/activos", tags=["Módulo 2 - CMMS Activos (Cines Unidos)"])


def get_activo_service(db: Session = Depends(get_db)) -> ActivoService:
    return ActivoService.from_session(db)


@router.get(
    "/proximos-mantenimiento",
    response_model=list[ActivoRead],
)
def listar_proximos_mantenimiento(
    _: Empleado = Depends(get_current_user),
    service: ActivoService = Depends(get_activo_service),
) -> list[ActivoRead]:
    """Devuelve los activos cuyo próximo mantenimiento está dentro de los próximos 7 días."""
    return service.listar_proximos_mantenimiento()


@router.post(
    "",
    response_model=ActivoRead,
    status_code=status.HTTP_201_CREATED,
)
def crear_activo(
    payload: ActivoCreate,
    _: Empleado = Depends(require_permission("activos", "crear")),
    service: ActivoService = Depends(get_activo_service),
) -> ActivoRead:
    """Registra un nuevo activo técnico asociado a una sala."""
    return service.crear_activo(payload)


@router.get(
    "",
    response_model=PaginatedResponse[ActivoRead],
)
def listar_activos(
    sala_id: int | None = Query(default=None, gt=0, description="Filtrar por ID de sala"),
    tipo: TipoActivo | None = Query(default=None, description="Filtrar por tipo de activo"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    _: Empleado = Depends(get_current_user),
    service: ActivoService = Depends(get_activo_service),
) -> PaginatedResponse[ActivoRead]:
    """Lista activos filtrados opcionalmente por sala y tipo."""
    return service.listar_activos(
        sala_id=sala_id,
        tipo=tipo,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/{activo_id}",
    response_model=ActivoRead,
)
def obtener_activo(
    activo_id: int,
    _: Empleado = Depends(get_current_user),
    service: ActivoService = Depends(get_activo_service),
) -> ActivoRead:
    """Obtiene el detalle de un activo por ID."""
    return service.obtener_activo(activo_id)


@router.patch(
    "/{activo_id}",
    response_model=ActivoRead,
)
def actualizar_activo(
    activo_id: int,
    payload: ActivoUpdate,
    _: Empleado = Depends(require_permission("activos", "editar")),
    service: ActivoService = Depends(get_activo_service),
) -> ActivoRead:
    """Actualiza horas_uso, proximo_mantenimiento u otros atributos del activo."""
    return service.actualizar_activo(activo_id, payload)
