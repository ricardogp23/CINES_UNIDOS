from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.deps import (
    assert_cine_access,
    assert_sala_access,
    get_current_user,
    require_permission,
    resolve_cine_scope,
)
from app.db.session import get_db
from app.models.personal import Empleado
from app.schemas.common import PaginatedResponse
from app.schemas.operaciones import SalaCreate, SalaRead, SalaUpdate
from app.services.sala_service import SalaService

router = APIRouter(prefix="/salas", tags=["Operaciones de Sala"])


def get_sala_service(db: Session = Depends(get_db)) -> SalaService:
    return SalaService.from_session(db)


@router.get("", response_model=PaginatedResponse[SalaRead])
def list_salas(
    cine_id: int | None = Query(default=None, gt=0, description="Filtrar por ID de sede"),
    activa: bool | None = Query(default=None, description="Filtrar por estado activo"),
    q: str | None = Query(default=None, description="Buscar por nombre de sala, sede o ciudad"),
    limit: int = Query(default=200, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    current_user: Empleado = Depends(get_current_user),
    service: SalaService = Depends(get_sala_service),
) -> PaginatedResponse[SalaRead]:
    """Lista las salas registradas con datos de su sede, paginación y filtros."""
    return service.list_salas(
        cine_id=resolve_cine_scope(current_user, cine_id),
        activa=activa,
        q=q,
        limit=limit,
        offset=offset,
    )


@router.post(
    "",
    response_model=SalaRead,
    status_code=status.HTTP_201_CREATED,
)
def crear_sala(
    payload: SalaCreate,
    current_user: Empleado = Depends(require_permission("usuarios", "admin")),
    service: SalaService = Depends(get_sala_service),
) -> SalaRead:
    """Crea una nueva sala en el formato 'Sala <N> <Sede>' (solo administrador/gerente)."""
    assert_cine_access(current_user, payload.cine_id)
    return service.crear_sala(payload)


@router.patch("/{sala_id}", response_model=SalaRead)
def actualizar_sala(
    sala_id: int,
    payload: SalaUpdate,
    current_user: Empleado = Depends(require_permission("usuarios", "admin")),
    db: Session = Depends(get_db),
    service: SalaService = Depends(get_sala_service),
) -> SalaRead:
    """Actualiza sede, número/nombre, capacidad o estado de una sala (solo administrador/gerente)."""
    assert_sala_access(db, current_user, sala_id)
    if payload.cine_id is not None:
        assert_cine_access(current_user, payload.cine_id)
    return service.actualizar_sala(sala_id, payload)
