from datetime import datetime

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.deps import (
    assert_cine_access,
    assert_record_cine_access,
    assert_sala_access,
    get_current_user,
    require_permission,
    resolve_cine_scope,
)
from app.db.session import get_db
from app.models.enums import AreaTurno, EstadoTurno
from app.models.personal import Empleado, Turno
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
    current_user: Empleado = Depends(require_permission("turnos", "crear")),
    db: Session = Depends(get_db),
    service: TurnoService = Depends(get_turno_service),
) -> TurnoRead:
    """Crea un turno validando rango horario UTC, empleado activo y cero solapamiento."""
    if current_user.cine_id is not None:
        if payload.cine_id is None:
            payload = payload.model_copy(update={"cine_id": current_user.cine_id})
        else:
            assert_cine_access(current_user, payload.cine_id)
        assert_sala_access(db, current_user, payload.sala_id)
    return service.crear_turno(payload)


@router.post(
    "/lote",
    response_model=TurnoLoteResultado,
    status_code=status.HTTP_201_CREATED,
)
def crear_turnos_lote(
    payload: TurnoLoteCreate,
    current_user: Empleado = Depends(require_permission("turnos", "crear")),
    db: Session = Depends(get_db),
    service: TurnoService = Depends(get_turno_service),
) -> TurnoLoteResultado:
    """Crea una planificación multi-día o semanal en lote reportando conflictos individuales."""
    if current_user.cine_id is not None:
        scoped_items = []
        for item in payload.turnos:
            if item.cine_id is None:
                item = item.model_copy(update={"cine_id": current_user.cine_id})
            else:
                assert_cine_access(current_user, item.cine_id)
            assert_sala_access(db, current_user, item.sala_id)
            scoped_items.append(item)
        payload = payload.model_copy(update={"turnos": scoped_items})
    return service.crear_turnos_lote(payload)


@router.post(
    "/copiar-semana",
    response_model=CopiarSemanaResultado,
    status_code=status.HTTP_201_CREATED,
)
def copiar_semana(
    payload: CopiarSemanaPayload,
    current_user: Empleado = Depends(require_permission("turnos", "crear")),
    service: TurnoService = Depends(get_turno_service),
) -> CopiarSemanaResultado:
    """Clona la programación semanal de una sede hacia la semana destino omitiendo solapamientos."""
    assert_cine_access(current_user, payload.cine_id)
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
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: TurnoService = Depends(get_turno_service),
) -> PaginatedResponse[TurnoRead]:
    """Lista turnos con filtros por sede, empleado, sala, área, estado y rango de fechas."""
    assert_sala_access(db, current_user, sala_id)
    return service.listar_turnos(
        empleado_id=empleado_id,
        cine_id=resolve_cine_scope(current_user, cine_id),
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
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: TurnoService = Depends(get_turno_service),
) -> TurnoRead:
    """Obtiene un turno por ID."""
    assert_record_cine_access(db, current_user, Turno, turno_id)
    return service.obtener_turno(turno_id)


@router.patch(
    "/{turno_id}",
    response_model=TurnoRead,
)
def actualizar_turno(
    turno_id: int,
    payload: TurnoUpdate,
    current_user: Empleado = Depends(require_permission("turnos", "crear")),
    db: Session = Depends(get_db),
    service: TurnoService = Depends(get_turno_service),
) -> TurnoRead:
    """Actualiza horario, sede, sala, área, empleado o notas de un turno existente."""
    assert_record_cine_access(db, current_user, Turno, turno_id)
    if current_user.cine_id is not None:
        if payload.cine_id is not None:
            assert_cine_access(current_user, payload.cine_id)
        assert_sala_access(db, current_user, payload.sala_id)
    return service.actualizar_turno(turno_id, payload)


@router.patch(
    "/{turno_id}/estado",
    response_model=TurnoRead,
)
def cambiar_estado_turno(
    turno_id: int,
    payload: TurnoUpdateEstado,
    current_user: Empleado = Depends(require_permission("turnos", "cancelar")),
    db: Session = Depends(get_db),
    service: TurnoService = Depends(get_turno_service),
) -> TurnoRead:
    """Actualiza el estado del turno (programado → en_curso → finalizado, o cancelado)."""
    assert_record_cine_access(db, current_user, Turno, turno_id)
    return service.cambiar_estado(turno_id, payload)
