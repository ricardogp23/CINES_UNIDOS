from datetime import datetime

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_permission
from app.db.session import get_db
from app.models.enums import RolEmpleado
from app.models.personal import Empleado
from app.schemas.common import PaginatedResponse
from app.schemas.personal import EmpleadoCreate, EmpleadoRead, EmpleadoUpdate, TurnoRead
from app.services.empleado_service import EmpleadoService
from app.services.turno_service import TurnoService

router = APIRouter(prefix="/empleados", tags=["Módulo 3 - Personal y Turnos (Cines Unidos)"])


def get_empleado_service(db: Session = Depends(get_db)) -> EmpleadoService:
    return EmpleadoService.from_session(db)


def get_turno_service(db: Session = Depends(get_db)) -> TurnoService:
    return TurnoService.from_session(db)


@router.get(
    "/disponibles",
    response_model=list[EmpleadoRead],
)
def listar_empleados_disponibles(
    fecha_inicio: datetime = Query(..., description="Inicio del rango horario (ISO 8601 UTC)"),
    fecha_fin: datetime = Query(..., description="Fin del rango horario (ISO 8601 UTC)"),
    rol: RolEmpleado | None = Query(default=None, description="Filtrar por rol del empleado"),
    cine_id: int | None = Query(default=None, gt=0, description="Filtrar por sede asignada"),
    _: Empleado = Depends(require_permission("empleados", "ver_disponibilidad")),
    service: EmpleadoService = Depends(get_empleado_service),
) -> list[EmpleadoRead]:
    """Devuelve empleados activos sin turnos solapados en el rango horario indicado."""
    return service.listar_disponibles(
        fecha_inicio=fecha_inicio,
        fecha_fin=fecha_fin,
        rol=rol,
        cine_id=cine_id,
    )


@router.post(
    "",
    response_model=EmpleadoRead,
    status_code=status.HTTP_201_CREATED,
)
def crear_empleado(
    payload: EmpleadoCreate,
    _: Empleado = Depends(require_permission("empleados", "crear")),
    service: EmpleadoService = Depends(get_empleado_service),
) -> EmpleadoRead:
    """Registra un nuevo empleado con email único y contraseña hasheada."""
    return service.crear_empleado(payload)


@router.get(
    "",
    response_model=PaginatedResponse[EmpleadoRead],
)
def listar_empleados(
    rol: RolEmpleado | None = Query(default=None, description="Filtrar por rol"),
    activo: bool | None = Query(default=None, description="Filtrar por estado activo"),
    cine_id: int | None = Query(default=None, gt=0, description="Filtrar por cine con turnos asignados"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    _: Empleado = Depends(get_current_user),
    service: EmpleadoService = Depends(get_empleado_service),
) -> PaginatedResponse[EmpleadoRead]:
    """Lista empleados con filtros por rol, estado activo y cine."""
    return service.listar_empleados(
        rol=rol,
        activo=activo,
        cine_id=cine_id,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/{empleado_id}",
    response_model=EmpleadoRead,
)
def obtener_empleado(
    empleado_id: int,
    _: Empleado = Depends(get_current_user),
    service: EmpleadoService = Depends(get_empleado_service),
) -> EmpleadoRead:
    """Obtiene el detalle de un empleado por ID."""
    return service.obtener_empleado(empleado_id)


@router.patch(
    "/{empleado_id}",
    response_model=EmpleadoRead,
)
def actualizar_empleado(
    empleado_id: int,
    payload: EmpleadoUpdate,
    _: Empleado = Depends(require_permission("empleados", "editar")),
    service: EmpleadoService = Depends(get_empleado_service),
) -> EmpleadoRead:
    """Actualiza los datos de un empleado."""
    return service.actualizar_empleado(empleado_id, payload)


@router.delete(
    "/{empleado_id}",
    response_model=EmpleadoRead,
)
def desactivar_empleado(
    empleado_id: int,
    _: Empleado = Depends(require_permission("empleados", "desactivar")),
    service: EmpleadoService = Depends(get_empleado_service),
) -> EmpleadoRead:
    """Desactiva un empleado (soft delete: activo=False)."""
    return service.desactivar_empleado(empleado_id)


@router.get(
    "/{empleado_id}/turnos",
    response_model=PaginatedResponse[TurnoRead],
)
def listar_turnos_de_empleado(
    empleado_id: int,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    _: Empleado = Depends(get_current_user),
    service: TurnoService = Depends(get_turno_service),
) -> PaginatedResponse[TurnoRead]:
    """Devuelve la agenda de turnos de un empleado específico."""
    return service.listar_agenda_empleado(
        empleado_id=empleado_id,
        limit=limit,
        offset=offset,
    )
