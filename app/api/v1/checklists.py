from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.orm import Session

from app.api.deps import (
    assert_cine_access,
    assert_record_cine_access,
    get_current_user,
    require_permission,
    resolve_cine_scope,
)
from app.db.session import get_db
from app.models.checklist import ChecklistAuditoria
from app.models.personal import Empleado
from app.schemas.checklist import (
    ActualizarRespuestasRequest,
    ChecklistAuditoriaDetalleOut,
    ChecklistAuditoriaResumenOut,
    ChecklistDashboardResumenOut,
    ChecklistPlantillaItemOut,
    CompletarAuditoriaRequest,
    IniciarAuditoriaRequest,
    TipoTurnoChecklist,
)
from app.services.checklist_service import ChecklistService

router = APIRouter(
    prefix="/checklists",
    tags=["Checklist Operativo — Apertura y Cierre de Sede (Cines Unidos)"],
)


def get_checklist_service(db: Session = Depends(get_db)) -> ChecklistService:
    return ChecklistService.from_session(db)


@router.get("/plantilla", response_model=list[ChecklistPlantillaItemOut])
def listar_plantilla(
    tipo_turno: TipoTurnoChecklist | None = Query(default=None),
    area: str | None = Query(default=None),
    _: Empleado = Depends(require_permission("sedes", "ver")),
    service: ChecklistService = Depends(get_checklist_service),
) -> list[ChecklistPlantillaItemOut]:
    """Catálogo maestro de ítems de auditoría de Apertura (10:30 AM) y Cierre (11:00 PM)."""
    return service.listar_plantilla(tipo_turno=tipo_turno, area=area)


@router.get("/resumen", response_model=ChecklistDashboardResumenOut)
def obtener_resumen_checklists(
    fecha_desde: date | None = Query(default=None),
    fecha_hasta: date | None = Query(default=None),
    cine_id: int | None = Query(default=None, gt=0),
    tipo_turno: TipoTurnoChecklist | None = Query(default=None),
    current_user: Empleado = Depends(require_permission("sedes", "ver")),
    service: ChecklistService = Depends(get_checklist_service),
) -> ChecklistDashboardResumenOut:
    """KPIs globales, ranking de cumplimiento por sede (20 complejos), score por área y hallazgos."""
    return service.obtener_resumen(
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
        cine_id=resolve_cine_scope(current_user, cine_id),
        tipo_turno=tipo_turno,
    )


@router.get("/auditorias", response_model=list[ChecklistAuditoriaResumenOut])
def listar_auditorias(
    fecha_desde: date | None = Query(default=None),
    fecha_hasta: date | None = Query(default=None),
    cine_id: int | None = Query(default=None, gt=0),
    tipo_turno: TipoTurnoChecklist | None = Query(default=None),
    estado: str | None = Query(default=None),
    limit: int = Query(default=120, ge=1, le=500),
    current_user: Empleado = Depends(require_permission("sedes", "ver")),
    service: ChecklistService = Depends(get_checklist_service),
) -> list[ChecklistAuditoriaResumenOut]:
    """Historial de auditorías de Apertura y Cierre filtrable por fecha, sede, turno y estado."""
    return service.listar_auditorias(
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
        cine_id=resolve_cine_scope(current_user, cine_id),
        tipo_turno=tipo_turno,
        estado=estado,
        limit=limit,
    )


@router.post("/auditorias", response_model=ChecklistAuditoriaDetalleOut, status_code=status.HTTP_200_OK)
def iniciar_o_obtener_auditoria(
    payload: IniciarAuditoriaRequest,
    current_user: Empleado = Depends(get_current_user),
    service: ChecklistService = Depends(get_checklist_service),
) -> ChecklistAuditoriaDetalleOut:
    """Inicia (o recupera si ya existe) el checklist de Apertura/Cierre para una sede y fecha."""
    assert_cine_access(current_user, payload.cine_id)
    try:
        return service.iniciar_o_obtener_auditoria(payload, actor=current_user)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.get("/auditorias/{auditoria_id}", response_model=ChecklistAuditoriaDetalleOut)
def obtener_auditoria(
    auditoria_id: int,
    current_user: Empleado = Depends(require_permission("sedes", "ver")),
    db: Session = Depends(get_db),
    service: ChecklistService = Depends(get_checklist_service),
) -> ChecklistAuditoriaDetalleOut:
    assert_record_cine_access(db, current_user, ChecklistAuditoria, auditoria_id)
    try:
        return service.obtener_auditoria(auditoria_id)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.patch("/auditorias/{auditoria_id}/respuestas", response_model=ChecklistAuditoriaDetalleOut)
def actualizar_respuestas(
    auditoria_id: int,
    payload: ActualizarRespuestasRequest,
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: ChecklistService = Depends(get_checklist_service),
) -> ChecklistAuditoriaDetalleOut:
    """Guarda estados (OK / Falla / N/A), lecturas (°C / PSI) y opcionalmente crea incidencia CMMS."""
    assert_record_cine_access(db, current_user, ChecklistAuditoria, auditoria_id)
    try:
        return service.actualizar_respuestas(auditoria_id, payload, actor=current_user)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.post("/auditorias/{auditoria_id}/completar", response_model=ChecklistAuditoriaDetalleOut)
def completar_auditoria(
    auditoria_id: int,
    payload: CompletarAuditoriaRequest,
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: ChecklistService = Depends(get_checklist_service),
) -> ChecklistAuditoriaDetalleOut:
    """Finaliza y firma la auditoría operativa, generando tickets automáticos en fallas críticas."""
    assert_record_cine_access(db, current_user, ChecklistAuditoria, auditoria_id)
    try:
        return service.completar_auditoria(auditoria_id, payload, actor=current_user)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.get("/reportes/pdf")
def exportar_reporte_checklists_pdf(
    fecha_desde: date | None = Query(default=None),
    fecha_hasta: date | None = Query(default=None),
    cine_id: int | None = Query(default=None, gt=0),
    tipo_turno: TipoTurnoChecklist | None = Query(default=None),
    current_user: Empleado = Depends(get_current_user),
    service: ChecklistService = Depends(get_checklist_service),
) -> Response:
    """Reporte Ejecutivo PDF de Auditoría Operativa filtrado por fecha, sede y turno."""
    content, media_type, filename = service.exportar_pdf(
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
        cine_id=resolve_cine_scope(current_user, cine_id),
        tipo_turno=tipo_turno,
        actor=current_user,
    )
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/reportes/excel")
def exportar_reporte_checklists_excel(
    fecha_desde: date | None = Query(default=None),
    fecha_hasta: date | None = Query(default=None),
    cine_id: int | None = Query(default=None, gt=0),
    tipo_turno: TipoTurnoChecklist | None = Query(default=None),
    current_user: Empleado = Depends(get_current_user),
    service: ChecklistService = Depends(get_checklist_service),
) -> Response:
    """Libro Excel multi-hoja (Resumen Sedes, Auditorías y Hallazgos) filtrado por fecha y sede."""
    content, media_type, filename = service.exportar_excel(
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
        cine_id=resolve_cine_scope(current_user, cine_id),
        tipo_turno=tipo_turno,
    )
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
