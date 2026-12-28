from datetime import datetime

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.deps import (
    assert_cine_access,
    assert_record_cine_access,
    get_current_user,
    require_permission,
    resolve_cine_scope,
)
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
    current_user: Empleado = Depends(require_permission("empleados", "ver_disponibilidad")),
    service: EmpleadoService = Depends(get_empleado_service),
) -> list[EmpleadoRead]:
    """Devuelve empleados activos sin turnos solapados en el rango horario indicado."""
    return service.listar_disponibles(
        fecha_inicio=fecha_inicio,
        fecha_fin=fecha_fin,
        rol=rol,
        cine_id=resolve_cine_scope(current_user, cine_id),
    )


@router.post(
    "",
    response_model=EmpleadoRead,
    status_code=status.HTTP_201_CREATED,
)
def crear_empleado(
    payload: EmpleadoCreate,
    current_user: Empleado = Depends(require_permission("empleados", "crear")),
    service: EmpleadoService = Depends(get_empleado_service),
) -> EmpleadoRead:
    """Registra un nuevo empleado con email único y contraseña hasheada."""
    if current_user.cine_id is not None:
        if payload.cine_id is None:
            payload = payload.model_copy(update={"cine_id": current_user.cine_id})
        else:
            assert_cine_access(current_user, payload.cine_id)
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
    current_user: Empleado = Depends(get_current_user),
    service: EmpleadoService = Depends(get_empleado_service),
) -> PaginatedResponse[EmpleadoRead]:
    """Lista empleados con filtros por rol, estado activo y cine."""
    return service.listar_empleados(
        rol=rol,
        activo=activo,
        cine_id=resolve_cine_scope(current_user, cine_id),
        limit=limit,
        offset=offset,
    )


@router.get(
    "/{empleado_id}",
    response_model=EmpleadoRead,
)
def obtener_empleado(
    empleado_id: int,
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: EmpleadoService = Depends(get_empleado_service),
) -> EmpleadoRead:
    """Obtiene el detalle de un empleado por ID."""
    assert_record_cine_access(db, current_user, Empleado, empleado_id)
    return service.obtener_empleado(empleado_id)


@router.patch(
    "/{empleado_id}",
    response_model=EmpleadoRead,
)
def actualizar_empleado(
    empleado_id: int,
    payload: EmpleadoUpdate,
    current_user: Empleado = Depends(require_permission("empleados", "editar")),
    db: Session = Depends(get_db),
    service: EmpleadoService = Depends(get_empleado_service),
) -> EmpleadoRead:
    """Actualiza los datos de un empleado."""
    assert_record_cine_access(db, current_user, Empleado, empleado_id)
    if current_user.cine_id is not None and "cine_id" in payload.model_fields_set:
        assert_cine_access(current_user, payload.cine_id)
    return service.actualizar_empleado(empleado_id, payload)


@router.delete(
    "/{empleado_id}",
    response_model=EmpleadoRead,
)
def desactivar_empleado(
    empleado_id: int,
    current_user: Empleado = Depends(require_permission("empleados", "desactivar")),
    db: Session = Depends(get_db),
    service: EmpleadoService = Depends(get_empleado_service),
) -> EmpleadoRead:
    """Desactiva un empleado (soft delete: activo=False)."""
    assert_record_cine_access(db, current_user, Empleado, empleado_id)
    return service.desactivar_empleado(empleado_id)


@router.get(
    "/{empleado_id}/turnos",
    response_model=PaginatedResponse[TurnoRead],
)
def listar_turnos_de_empleado(
    empleado_id: int,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: TurnoService = Depends(get_turno_service),
) -> PaginatedResponse[TurnoRead]:
    """Devuelve la agenda de turnos de un empleado específico."""
    assert_record_cine_access(db, current_user, Empleado, empleado_id)
    return service.listar_agenda_empleado(
        empleado_id=empleado_id,
        limit=limit,
        offset=offset,
    )
