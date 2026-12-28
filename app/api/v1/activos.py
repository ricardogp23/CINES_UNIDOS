from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.deps import (
    assert_activo_access,
    assert_sala_access,
    get_current_user,
    require_permission,
    resolve_cine_scope,
)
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
    cine_id: int | None = Query(default=None, gt=0, description="Filtrar por sede"),
    current_user: Empleado = Depends(get_current_user),
    service: ActivoService = Depends(get_activo_service),
) -> list[ActivoRead]:
    """Devuelve los activos cuyo próximo mantenimiento está dentro de los próximos 7 días."""
    effective_cine_id = resolve_cine_scope(current_user, cine_id)
    return service.listar_proximos_mantenimiento(cine_id=effective_cine_id)


@router.post(
    "",
    response_model=ActivoRead,
    status_code=status.HTTP_201_CREATED,
)
def crear_activo(
    payload: ActivoCreate,
    current_user: Empleado = Depends(require_permission("activos", "crear")),
    db: Session = Depends(get_db),
    service: ActivoService = Depends(get_activo_service),
) -> ActivoRead:
    """Registra un nuevo activo técnico asociado a una sala."""
    assert_sala_access(db, current_user, payload.sala_id)
    return service.crear_activo(payload)


@router.get(
    "",
    response_model=PaginatedResponse[ActivoRead],
)
def listar_activos(
    cine_id: int | None = Query(default=None, gt=0, description="Filtrar por ID de sede"),
    sala_id: int | None = Query(default=None, gt=0, description="Filtrar por ID de sala"),
    tipo: TipoActivo | None = Query(default=None, description="Filtrar por tipo de activo"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: ActivoService = Depends(get_activo_service),
) -> PaginatedResponse[ActivoRead]:
    """Lista activos filtrados opcionalmente por sede, sala y tipo."""
    effective_cine_id = resolve_cine_scope(current_user, cine_id)
    assert_sala_access(db, current_user, sala_id)
    return service.listar_activos(
        cine_id=effective_cine_id,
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
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: ActivoService = Depends(get_activo_service),
) -> ActivoRead:
    """Obtiene el detalle de un activo por ID."""
    assert_activo_access(db, current_user, activo_id)
    return service.obtener_activo(activo_id)


@router.patch(
    "/{activo_id}",
    response_model=ActivoRead,
)
def actualizar_activo(
    activo_id: int,
    payload: ActivoUpdate,
    current_user: Empleado = Depends(require_permission("activos", "editar")),
    db: Session = Depends(get_db),
    service: ActivoService = Depends(get_activo_service),
) -> ActivoRead:
    """Actualiza horas_uso, proximo_mantenimiento u otros atributos del activo."""
    assert_activo_access(db, current_user, activo_id)
    return service.actualizar_activo(activo_id, payload)
