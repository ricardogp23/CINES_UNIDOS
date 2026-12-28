from datetime import datetime

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

from app.api.deps import (
    assert_incidencia_access,
    assert_sala_access,
    get_current_user,
    require_permission,
    resolve_cine_scope,
)
from app.db.session import get_db
from app.models.personal import Empleado
from app.schemas.common import PaginatedResponse
from app.schemas.operaciones import (
    IncidenciaBitacoraCreate,
    IncidenciaBitacoraRead,
    IncidenciaCreate,
    IncidenciaDetalleRead,
    IncidenciaEstadoCreate,
    IncidenciaEstadoRead,
    IncidenciaEstadoUpdate,
    IncidenciaRead,
    IncidenciaUpdate,
)
from app.services.incidencia_service import IncidenciaService

router = APIRouter(tags=["Módulo 1 - Operaciones de Sala (Cines Unidos)"])


def get_incidencia_service(db: Session = Depends(get_db)) -> IncidenciaService:
    return IncidenciaService.from_session(db)


# --- Estatus configurables (paridad Venelectronics /tickets/estados) ---


@router.get(
    "/incidencias/estados",
    response_model=list[IncidenciaEstadoRead],
)
def listar_estados_incidencias(
    include_inactive: bool = Query(default=False, description="Incluir estatus desactivados"),
    _: Empleado = Depends(get_current_user),
    service: IncidenciaService = Depends(get_incidencia_service),
) -> list[IncidenciaEstadoRead]:
    """Lista los estatus configurables para el módulo de incidencias."""
    return service.listar_estados(include_inactive=include_inactive)


@router.post(
    "/incidencias/estados",
    response_model=IncidenciaEstadoRead,
    status_code=status.HTTP_201_CREATED,
)
def crear_estado_incidencia(
    payload: IncidenciaEstadoCreate,
    current_user: Empleado = Depends(get_current_user),
    service: IncidenciaService = Depends(get_incidencia_service),
) -> IncidenciaEstadoRead:
    """Crea un nuevo estatus configurable de incidencias (solo rol gerente)."""
    return service.crear_estado(payload, actor=current_user)


@router.patch(
    "/incidencias/estados/{estado_id}",
    response_model=IncidenciaEstadoRead,
)
def actualizar_estado_config_incidencia(
    estado_id: int,
    payload: IncidenciaEstadoUpdate,
    current_user: Empleado = Depends(get_current_user),
    service: IncidenciaService = Depends(get_incidencia_service),
) -> IncidenciaEstadoRead:
    """Actualiza nombre, color, orden o estado activo de un estatus (solo rol gerente)."""
    return service.actualizar_estado_config(estado_id, payload, actor=current_user)


# --- Exportación membretada PDF / Excel (paridad Venelectronics /tickets/exportar) ---


@router.get("/incidencias/exportar")
def exportar_incidencias(
    formato: str = Query(default="pdf", description="Formato: 'pdf' o 'excel'"),
    cine_id: int | None = Query(default=None, gt=0),
    sala_id: int | None = Query(default=None, gt=0),
    estado: str | None = Query(default=None),
    prioridad: str | None = Query(default=None),
    q: str | None = Query(default=None),
    fecha_desde: datetime | None = Query(default=None),
    fecha_hasta: datetime | None = Query(default=None),
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: IncidenciaService = Depends(get_incidencia_service),
) -> Response:
    """Exporta incidencias filtradas a PDF membretado o Excel (.xlsx) corporativo Cines Unidos."""
    assert_sala_access(db, current_user, sala_id)
    content, media_type, filename = service.exportar_incidencias(
        formato=formato,
        cine_id=resolve_cine_scope(current_user, cine_id),
        sala_id=sala_id,
        estado=estado,
        prioridad=prioridad,
        q=q,
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
    )
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f"attachment; filename={filename}"},
    )


# --- CRUD y bitácora de Incidencias ---


@router.post(
    "/incidencias",
    response_model=IncidenciaRead,
    status_code=status.HTTP_201_CREATED,
)
def crear_incidencia(
    payload: IncidenciaCreate,
    current_user: Empleado = Depends(require_permission("incidencias", "crear")),
    db: Session = Depends(get_db),
    service: IncidenciaService = Depends(get_incidencia_service),
) -> IncidenciaRead:
    """Reporta una incidencia en una sala con equipos afectados, estatus inicial y bitácora."""
    assert_sala_access(db, current_user, payload.sala_id)
    return service.reportar_incidencia(payload)


@router.get(
    "/incidencias",
    response_model=PaginatedResponse[IncidenciaRead],
)
def listar_incidencias(
    cine_id: int | None = Query(default=None, gt=0, description="Filtrar por sede (cine_id)"),
    sala_id: int | None = Query(default=None, gt=0, description="Filtrar por ID de sala"),
    estado: str | None = Query(default=None, description="Filtrar por código de estatus"),
    prioridad: str | None = Query(default=None, description="Filtrar por prioridad (baja, media, alta)"),
    q: str | None = Query(default=None, description="Buscar por #ID, asunto, descripción, sede, sala o responsable"),
    fecha_desde: datetime | None = Query(default=None, description="Fecha/hora inicial (ISO 8601)"),
    fecha_hasta: datetime | None = Query(default=None, description="Fecha/hora final (ISO 8601)"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: IncidenciaService = Depends(get_incidencia_service),
) -> PaginatedResponse[IncidenciaRead]:
    """Lista incidencias con filtros por sede, sala, estatus configurable, prioridad, búsqueda y fechas."""
    assert_sala_access(db, current_user, sala_id)
    return service.listar_incidencias(
        cine_id=resolve_cine_scope(current_user, cine_id),
        sala_id=sala_id,
        estado=estado,
        prioridad=prioridad,
        q=q,
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/incidencias/{incidencia_id}",
    response_model=IncidenciaDetalleRead,
)
def obtener_incidencia(
    incidencia_id: int,
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: IncidenciaService = Depends(get_incidencia_service),
) -> IncidenciaDetalleRead:
    """Obtiene el detalle completo de una incidencia con su bitácora cronológica de acciones."""
    assert_incidencia_access(db, current_user, incidencia_id)
    return service.obtener_incidencia(incidencia_id)


@router.patch(
    "/incidencias/{incidencia_id}",
    response_model=IncidenciaDetalleRead,
)
def actualizar_incidencia(
    incidencia_id: int,
    payload: IncidenciaUpdate,
    current_user: Empleado = Depends(require_permission("incidencias", "cambiar_estado")),
    db: Session = Depends(get_db),
    service: IncidenciaService = Depends(get_incidencia_service),
) -> IncidenciaDetalleRead:
    """Actualiza estatus configurable, prioridad, responsable o datos y registra cada acción en bitácora."""
    assert_incidencia_access(db, current_user, incidencia_id)
    return service.actualizar_incidencia(incidencia_id, payload, actor=current_user)


@router.delete(
    "/incidencias/{incidencia_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def eliminar_incidencia(
    incidencia_id: int,
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: IncidenciaService = Depends(get_incidencia_service),
) -> Response:
    """Elimina una incidencia y su bitácora (solo rol gerente)."""
    assert_incidencia_access(db, current_user, incidencia_id)
    service.eliminar_incidencia(incidencia_id, actor=current_user)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/incidencias/{incidencia_id}/bitacora",
    response_model=IncidenciaBitacoraRead,
    status_code=status.HTTP_201_CREATED,
)
def agregar_nota_bitacora(
    incidencia_id: int,
    payload: IncidenciaBitacoraCreate,
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: IncidenciaService = Depends(get_incidencia_service),
) -> IncidenciaBitacoraRead:
    """Registra una nueva nota operativa o acción en la bitácora cronológica de la incidencia."""
    assert_incidencia_access(db, current_user, incidencia_id)
    return service.agregar_nota_bitacora(incidencia_id, payload, actor=current_user)


@router.get(
    "/salas/{sala_id}/incidencias",
    response_model=PaginatedResponse[IncidenciaRead],
)
def listar_incidencias_por_sala(
    sala_id: int,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: IncidenciaService = Depends(get_incidencia_service),
) -> PaginatedResponse[IncidenciaRead]:
    """Lista las incidencias registradas para una sala específica."""
    assert_sala_access(db, current_user, sala_id)
    return service.listar_por_sala(sala_id=sala_id, limit=limit, offset=offset)
