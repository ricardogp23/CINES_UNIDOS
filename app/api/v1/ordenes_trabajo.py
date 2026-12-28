from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.deps import (
    assert_activo_access,
    assert_orden_access,
    get_current_user,
    get_request_permisos,
    require_permission,
    resolve_cine_scope,
)
from app.db.session import get_db
from app.models.enums import EstadoOrdenTrabajo
from app.models.personal import Empleado
from app.schemas.common import PaginatedResponse
from app.schemas.mantenimiento import (
    AsignarTecnicoRequest,
    GenerarPreventivasResponse,
    OrdenTrabajoRead,
    OrdenTrabajoUpdate,
)
from app.services.orden_trabajo_service import OrdenTrabajoService

router = APIRouter(prefix="/ordenes", tags=["Módulo 2 - CMMS Órdenes de Trabajo (Cines Unidos)"])


def get_orden_trabajo_service(db: Session = Depends(get_db)) -> OrdenTrabajoService:
    return OrdenTrabajoService.from_session(db)


@router.post(
    "/generar-preventivas",
    response_model=GenerarPreventivasResponse,
    status_code=status.HTTP_201_CREATED,
)
def generar_ordenes_preventivas(
    current_user: Empleado = Depends(require_permission("ordenes", "generar_preventivas")),
    service: OrdenTrabajoService = Depends(get_orden_trabajo_service),
) -> GenerarPreventivasResponse:
    """Genera órdenes de mantenimiento preventivo para activos vencidos o próximos sin duplicados."""
    return service.generar_ordenes_preventivas(cine_id=current_user.cine_id)


@router.get(
    "",
    response_model=PaginatedResponse[OrdenTrabajoRead],
)
def listar_ordenes(
    cine_id: int | None = Query(default=None, gt=0, description="Filtrar por sede"),
    estado: EstadoOrdenTrabajo | None = Query(default=None, description="Filtrar por estado"),
    activo_id: int | None = Query(default=None, gt=0, description="Filtrar por ID de activo"),
    tecnico_id: int | None = Query(default=None, gt=0, description="Filtrar por ID de técnico"),
    fecha_desde: datetime | None = Query(default=None, description="Fecha programada inicial (ISO 8601)"),
    fecha_hasta: datetime | None = Query(default=None, description="Fecha programada final (ISO 8601)"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: OrdenTrabajoService = Depends(get_orden_trabajo_service),
) -> PaginatedResponse[OrdenTrabajoRead]:
    """Lista órdenes de trabajo con filtros por sede, estado, activo, técnico y rango de fechas."""
    effective_cine_id = resolve_cine_scope(current_user, cine_id)
    if activo_id is not None:
        assert_activo_access(db, current_user, activo_id)
    return service.listar_ordenes(
        cine_id=effective_cine_id,
        estado=estado,
        activo_id=activo_id,
        tecnico_id=tecnico_id,
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/{orden_id}",
    response_model=OrdenTrabajoRead,
)
def obtener_orden(
    orden_id: int,
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: OrdenTrabajoService = Depends(get_orden_trabajo_service),
) -> OrdenTrabajoRead:
    """Obtiene una orden de trabajo por ID."""
    assert_orden_access(db, current_user, orden_id)
    return service.obtener_orden(orden_id)


@router.put(
    "/{orden_id}/asignar-tecnico",
    response_model=OrdenTrabajoRead,
)
def asignar_tecnico(
    orden_id: int,
    payload: AsignarTecnicoRequest,
    current_user: Empleado = Depends(require_permission("ordenes", "asignar_tecnico")),
    db: Session = Depends(get_db),
    service: OrdenTrabajoService = Depends(get_orden_trabajo_service),
) -> OrdenTrabajoRead:
    """Asigna un empleado con rol 'tecnico' a la orden de trabajo."""
    assert_orden_access(db, current_user, orden_id)
    return service.asignar_tecnico(orden_id, payload)


@router.patch(
    "/{orden_id}/estado",
    response_model=OrdenTrabajoRead,
)
def actualizar_estado_orden(
    orden_id: int,
    payload: OrdenTrabajoUpdate,
    current_user: Empleado = Depends(get_current_user),
    permisos: dict[str, list[str]] = Depends(get_request_permisos),
    db: Session = Depends(get_db),
    service: OrdenTrabajoService = Depends(get_orden_trabajo_service),
) -> OrdenTrabajoRead:
    """Actualiza el estado de la orden validando permiso 'ordenes:completar' o 'ordenes:cambiar_estado'."""
    accion_req = (
        "completar" if payload.estado == EstadoOrdenTrabajo.COMPLETADA else "cambiar_estado"
    )
    if accion_req not in permisos.get("ordenes", []):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Permiso requerido: 'ordenes:{accion_req}'.",
        )
    assert_orden_access(db, current_user, orden_id)
    return service.cambiar_estado(orden_id, payload)
