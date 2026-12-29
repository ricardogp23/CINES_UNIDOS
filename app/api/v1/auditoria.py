from __future__ import annotations

from datetime import date, datetime

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.api.deps import require_permission, resolve_cine_scope
from app.db.session import get_db
from app.models.personal import Empleado
from app.schemas.auditoria import AuditLogListResponse
from app.services.auditoria_service import AuditoriaService

router = APIRouter(
    prefix="/auditoria",
    tags=["Módulo Auditoría del Sistema (Audit Log)"],
)


@router.get("", response_model=AuditLogListResponse)
def listar_auditoria(
    modulo: str | None = Query(default=None, description="Filtrar por módulo"),
    severidad: str | None = Query(default=None, description="info | media | alta | critica"),
    usuario_id: int | None = Query(default=None, gt=0),
    cine_id: int | None = Query(default=None, gt=0),
    fecha_desde: date | None = Query(default=None),
    fecha_hasta: date | None = Query(default=None),
    q: str | None = Query(default=None, description="Búsqueda en resumen, usuario, acción o ruta"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: Empleado = Depends(require_permission("auditoria", "ver")),
    db: Session = Depends(get_db),
) -> AuditLogListResponse:
    """Consulta el registro inmutable de auditoría con filtros y resumen ejecutivo."""
    scoped_cine = resolve_cine_scope(current_user, cine_id)
    return AuditoriaService(db).listar(
        modulo=modulo,
        severidad=severidad,
        usuario_id=usuario_id,
        cine_id=scoped_cine,
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
        q=q,
        limit=limit,
        offset=offset,
    )


@router.get("/export/excel")
def exportar_auditoria_excel(
    modulo: str | None = Query(default=None),
    severidad: str | None = Query(default=None),
    usuario_id: int | None = Query(default=None, gt=0),
    cine_id: int | None = Query(default=None, gt=0),
    fecha_desde: date | None = Query(default=None),
    fecha_hasta: date | None = Query(default=None),
    q: str | None = Query(default=None),
    current_user: Empleado = Depends(require_permission("auditoria", "exportar")),
    db: Session = Depends(get_db),
) -> Response:
    """Exporta la bitácora de auditoría filtrada a Excel (.xlsx)."""
    scoped_cine = resolve_cine_scope(current_user, cine_id)
    content = AuditoriaService(db).exportar_excel(
        modulo=modulo,
        severidad=severidad,
        usuario_id=usuario_id,
        cine_id=scoped_cine,
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
        q=q,
    )
    stamp = datetime.now().strftime("%Y%m%d_%H%M")
    return Response(
        content=content,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f'attachment; filename="auditoria_cines_unidos_{stamp}.xlsx"'
        },
    )
