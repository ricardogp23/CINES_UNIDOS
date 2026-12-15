from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_permission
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
    _: Empleado = Depends(get_current_user),
    service: SalaService = Depends(get_sala_service),
) -> PaginatedResponse[SalaRead]:
    """Lista las salas registradas con datos de su sede, paginación y filtros."""
    return service.list_salas(
        cine_id=cine_id,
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
    _: Empleado = Depends(require_permission("usuarios", "admin")),
    service: SalaService = Depends(get_sala_service),
) -> SalaRead:
    """Crea una nueva sala en el formato 'Sala <N> <Sede>' (solo administrador/gerente)."""
    return service.crear_sala(payload)


@router.patch("/{sala_id}", response_model=SalaRead)
def actualizar_sala(
    sala_id: int,
    payload: SalaUpdate,
    _: Empleado = Depends(require_permission("usuarios", "admin")),
    service: SalaService = Depends(get_sala_service),
) -> SalaRead:
    """Actualiza sede, número/nombre, capacidad o estado de una sala (solo administrador/gerente)."""
    return service.actualizar_sala(sala_id, payload)
