from datetime import datetime

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_permission
from app.db.session import get_db
from app.models.enums import AreaTurno, EstadoTurno
from app.models.personal import Empleado
from app.schemas.common import PaginatedResponse
from app.schemas.personal import (
    CopiarSemanaPayload,
    CopiarSemanaResultado,
    TurnoCreate,
    TurnoLoteCreate,
    TurnoLoteResultado,
    TurnoRead,
    TurnoUpdate,
    TurnoUpdateEstado,
)
from app.services.turno_service import TurnoService

router = APIRouter(prefix="/turnos", tags=["Módulo 3 - Personal y Turnos (Cines Unidos)"])


def get_turno_service(db: Session = Depends(get_db)) -> TurnoService:
    return TurnoService.from_session(db)


@router.post(
    "",
    response_model=TurnoRead,
    status_code=status.HTTP_201_CREATED,
)
def crear_turno(
    payload: TurnoCreate,
    _: Empleado = Depends(require_permission("turnos", "crear")),
    service: TurnoService = Depends(get_turno_service),
) -> TurnoRead:
    """Crea un turno validando rango horario UTC, empleado activo y cero solapamiento."""
    return service.crear_turno(payload)


@router.post(
    "/lote",
    response_model=TurnoLoteResultado,
    status_code=status.HTTP_201_CREATED,
)
def crear_turnos_lote(
    payload: TurnoLoteCreate,
    _: Empleado = Depends(require_permission("turnos", "crear")),
    service: TurnoService = Depends(get_turno_service),
) -> TurnoLoteResultado:
    """Crea una planificación multi-día o semanal en lote reportando conflictos individuales."""
    return service.crear_turnos_lote(payload)


@router.post(
    "/copiar-semana",
    response_model=CopiarSemanaResultado,
    status_code=status.HTTP_201_CREATED,
)
def copiar_semana(
    payload: CopiarSemanaPayload,
    _: Empleado = Depends(require_permission("turnos", "crear")),
    service: TurnoService = Depends(get_turno_service),
) -> CopiarSemanaResultado:
    """Clona la programación semanal de una sede hacia la semana destino omitiendo solapamientos."""
    return service.copiar_semana(payload)


@router.get(
    "",
    response_model=PaginatedResponse[TurnoRead],
)
def listar_turnos(
    empleado_id: int | None = Query(default=None, gt=0, description="Filtrar por empleado"),
    cine_id: int | None = Query(default=None, gt=0, description="Filtrar por sede"),
    sala_id: int | None = Query(default=None, gt=0, description="Filtrar por sala"),
    area: AreaTurno | None = Query(default=None, description="Filtrar por área de trabajo"),
    estado: EstadoTurno | None = Query(default=None, description="Filtrar por estado"),
    fecha_desde: datetime | None = Query(default=None, description="Inicio mínimo (ISO 8601 UTC)"),
    fecha_hasta: datetime | None = Query(default=None, description="Fin máximo (ISO 8601 UTC)"),
    limit: int = Query(default=200, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    _: Empleado = Depends(get_current_user),
    service: TurnoService = Depends(get_turno_service),
) -> PaginatedResponse[TurnoRead]:
    """Lista turnos con filtros por sede, empleado, sala, área, estado y rango de fechas."""
    return service.listar_turnos(
        empleado_id=empleado_id,
        cine_id=cine_id,
        sala_id=sala_id,
        area=area,
        estado=estado,
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/{turno_id}",
    response_model=TurnoRead,
)
def obtener_turno(
    turno_id: int,
    _: Empleado = Depends(get_current_user),
    service: TurnoService = Depends(get_turno_service),
) -> TurnoRead:
    """Obtiene un turno por ID."""
    return service.obtener_turno(turno_id)


@router.patch(
    "/{turno_id}",
    response_model=TurnoRead,
)
def actualizar_turno(
    turno_id: int,
    payload: TurnoUpdate,
    _: Empleado = Depends(require_permission("turnos", "crear")),
    service: TurnoService = Depends(get_turno_service),
) -> TurnoRead:
    """Actualiza horario, sede, sala, área, empleado o notas de un turno existente."""
    return service.actualizar_turno(turno_id, payload)


@router.patch(
    "/{turno_id}/estado",
    response_model=TurnoRead,
)
def cambiar_estado_turno(
    turno_id: int,
    payload: TurnoUpdateEstado,
    _: Empleado = Depends(require_permission("turnos", "cancelar")),
    service: TurnoService = Depends(get_turno_service),
) -> TurnoRead:
    """Actualiza el estado del turno (programado → en_curso → finalizado, o cancelado)."""
    return service.cambiar_estado(turno_id, payload)
