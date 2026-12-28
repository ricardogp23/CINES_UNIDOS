from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.deps import assert_cine_access, assert_corporativo, get_current_user, require_permission
from app.db.session import get_db
from app.models.personal import Empleado
from app.schemas.common import PaginatedResponse
from app.schemas.operaciones import CineCreate, CineUpdate, SalaRead, SalaUpdate, SedeRead
from app.services.sede_service import SedeService

router = APIRouter(prefix="/sedes", tags=["Módulo Sedes (Cines Unidos)"])


def get_sede_service(db: Session = Depends(get_db)) -> SedeService:
    return SedeService.from_session(db)


@router.get(
    "",
    response_model=PaginatedResponse[SedeRead],
)
def listar_sedes(
    ciudad: str | None = Query(default=None, description="Filtrar por ciudad"),
    activo: bool | None = Query(default=None, description="Filtrar por estado activo"),
    limit: int = Query(default=100, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: Empleado = Depends(get_current_user),
    service: SedeService = Depends(get_sede_service),
) -> PaginatedResponse[SedeRead]:
    """Lista las sedes oficiales de Cines Unidos (acotado a la sede asignada si no es corporativo)."""
    return service.listar_sedes(
        ciudad=ciudad,
        activo=activo,
        cine_id=current_user.cine_id,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/{sede_id}",
    response_model=SedeRead,
)
def obtener_sede(
    sede_id: int,
    current_user: Empleado = Depends(get_current_user),
    service: SedeService = Depends(get_sede_service),
) -> SedeRead:
    """Obtiene el detalle de una sede por ID."""
    assert_cine_access(current_user, sede_id)
    return service.obtener_sede(sede_id)


@router.post(
    "",
    response_model=SedeRead,
    status_code=status.HTTP_201_CREATED,
)
def crear_sede(
    payload: CineCreate,
    current_user: Empleado = Depends(require_permission("sedes", "crear")),
    service: SedeService = Depends(get_sede_service),
) -> SedeRead:
    """Registra una nueva sede de Cines Unidos (solo usuarios corporativos con sedes:crear)."""
    assert_corporativo(current_user, "Solo usuarios corporativos pueden crear nuevas sedes.")
    return service.crear_sede(payload)


@router.patch(
    "/{sede_id}",
    response_model=SedeRead,
)
def actualizar_sede(
    sede_id: int,
    payload: CineUpdate,
    current_user: Empleado = Depends(require_permission("sedes", "editar")),
    service: SedeService = Depends(get_sede_service),
) -> SedeRead:
    """Actualiza los datos, foto o número de salas de una sede (permiso sedes:editar)."""
    assert_cine_access(current_user, sede_id)
    return service.actualizar_sede(sede_id, payload)


@router.get(
    "/{sede_id}/salas",
    response_model=list[SalaRead],
)
def listar_salas_sede(
    sede_id: int,
    current_user: Empleado = Depends(get_current_user),
    service: SedeService = Depends(get_sede_service),
) -> list[SalaRead]:
    """Lista las salas configuradas para una sede específica."""
    assert_cine_access(current_user, sede_id)
    return service.listar_salas_sede(sede_id)


@router.patch(
    "/{sede_id}/salas/{sala_id}",
    response_model=SalaRead,
)
def actualizar_sala_sede(
    sede_id: int,
    sala_id: int,
    payload: SalaUpdate,
    current_user: Empleado = Depends(require_permission("sedes", "editar")),
    service: SedeService = Depends(get_sede_service),
) -> SalaRead:
    """Edita el nombre, capacidad o estado activo de una sala de la sede."""
    assert_cine_access(current_user, sede_id)
    return service.actualizar_sala_sede(sede_id, sala_id, payload)
