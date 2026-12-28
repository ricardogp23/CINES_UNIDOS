from __future__ import annotations

from datetime import date
from typing import Literal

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
from app.models.eventos import EventoB2B
from app.models.personal import Empleado
from app.schemas.eventos import (
    DisponibilidadSalasOut,
    EstadoEventoB2B,
    EventoB2BCreate,
    EventoB2BDetalleOut,
    EventoB2BResumenOut,
    EventoB2BUpdate,
    EventoPagoCreate,
    EventoSeguimientoCreate,
    EventosPipelineResumenOut,
    TipoEventoB2B,
)
from app.services.eventos_service import EventosService

router = APIRouter(
    prefix="/eventos",
    tags=["Eventos B2B — Alquiler de Salas, Cotizador y Orden Operativa (Cines Unidos)"],
)


def get_eventos_service(db: Session = Depends(get_db)) -> EventosService:
    return EventosService.from_session(db)


@router.get("/resumen", response_model=EventosPipelineResumenOut)
def obtener_resumen_pipeline(
    fecha_desde: date | None = Query(default=None),
    fecha_hasta: date | None = Query(default=None),
    cine_id: int | None = Query(default=None, gt=0),
    tipo_evento: TipoEventoB2B | None = Query(default=None),
    current_user: Empleado = Depends(require_permission("sedes", "ver")),
    service: EventosService = Depends(get_eventos_service),
) -> EventosPipelineResumenOut:
    return service.obtener_resumen(
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
        cine_id=resolve_cine_scope(current_user, cine_id),
        tipo_evento=tipo_evento,
    )


@router.get("/disponibilidad", response_model=DisponibilidadSalasOut)
def consultar_disponibilidad_salas(
    cine_id: int = Query(..., gt=0),
    fecha_evento: date = Query(...),
    hora_inicio: str = Query(default="10:00", pattern=r"^\d{2}:\d{2}$"),
    hora_fin: str = Query(default="13:00", pattern=r"^\d{2}:\d{2}$"),
    exclude_evento_id: int | None = Query(default=None, gt=0),
    current_user: Empleado = Depends(require_permission("sedes", "ver")),
    service: EventosService = Depends(get_eventos_service),
) -> DisponibilidadSalasOut:
    assert_cine_access(current_user, cine_id)
    try:
        return service.consultar_disponibilidad(
            cine_id=cine_id,
            fecha_evento=fecha_evento,
            hora_inicio=hora_inicio,
            hora_fin=hora_fin,
            exclude_evento_id=exclude_evento_id,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.get("", response_model=list[EventoB2BResumenOut])
def listar_eventos_b2b(
    fecha_desde: date | None = Query(default=None),
    fecha_hasta: date | None = Query(default=None),
    cine_id: int | None = Query(default=None, gt=0),
    estado: EstadoEventoB2B | None = Query(default=None),
    tipo_evento: TipoEventoB2B | None = Query(default=None),
    q: str | None = Query(default=None),
    current_user: Empleado = Depends(require_permission("sedes", "ver")),
    service: EventosService = Depends(get_eventos_service),
) -> list[EventoB2BResumenOut]:
    return service.listar_eventos(
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
        cine_id=resolve_cine_scope(current_user, cine_id),
        estado=estado,
        tipo_evento=tipo_evento,
        q=q,
    )


@router.post("", response_model=EventoB2BDetalleOut, status_code=status.HTTP_201_CREATED)
def crear_evento_b2b(
    payload: EventoB2BCreate,
    current_user: Empleado = Depends(get_current_user),
    service: EventosService = Depends(get_eventos_service),
) -> EventoB2BDetalleOut:
    assert_cine_access(current_user, payload.cine_id)
    try:
        return service.crear_evento(payload, actor=current_user)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get("/reportes/pdf")
def descargar_pipeline_pdf(
    fecha_desde: date | None = Query(default=None),
    fecha_hasta: date | None = Query(default=None),
    cine_id: int | None = Query(default=None, gt=0),
    tipo_evento: TipoEventoB2B | None = Query(default=None),
    current_user: Empleado = Depends(get_current_user),
    service: EventosService = Depends(get_eventos_service),
) -> Response:
    content, media_type, filename = service.exportar_pipeline_pdf(
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
        cine_id=resolve_cine_scope(current_user, cine_id),
        tipo_evento=tipo_evento,
        actor=current_user,
    )
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/reportes/excel")
def descargar_pipeline_excel(
    fecha_desde: date | None = Query(default=None),
    fecha_hasta: date | None = Query(default=None),
    cine_id: int | None = Query(default=None, gt=0),
    tipo_evento: TipoEventoB2B | None = Query(default=None),
    current_user: Empleado = Depends(get_current_user),
    service: EventosService = Depends(get_eventos_service),
) -> Response:
    content, media_type, filename = service.exportar_pipeline_excel(
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
        cine_id=resolve_cine_scope(current_user, cine_id),
        tipo_evento=tipo_evento,
    )
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/{evento_id}", response_model=EventoB2BDetalleOut)
def obtener_evento_b2b(
    evento_id: int,
    current_user: Empleado = Depends(require_permission("sedes", "ver")),
    db: Session = Depends(get_db),
    service: EventosService = Depends(get_eventos_service),
) -> EventoB2BDetalleOut:
    assert_record_cine_access(db, current_user, EventoB2B, evento_id)
    try:
        return service.obtener_evento(evento_id)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.patch("/{evento_id}", response_model=EventoB2BDetalleOut)
def actualizar_evento_b2b(
    evento_id: int,
    payload: EventoB2BUpdate,
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: EventosService = Depends(get_eventos_service),
) -> EventoB2BDetalleOut:
    assert_record_cine_access(db, current_user, EventoB2B, evento_id)
    try:
        return service.actualizar_evento(evento_id, payload, actor=current_user)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/{evento_id}/pagos", response_model=EventoB2BDetalleOut, status_code=status.HTTP_201_CREATED)
def registrar_pago_evento(
    evento_id: int,
    payload: EventoPagoCreate,
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: EventosService = Depends(get_eventos_service),
) -> EventoB2BDetalleOut:
    assert_record_cine_access(db, current_user, EventoB2B, evento_id)
    try:
        return service.registrar_pago(evento_id, payload, actor=current_user)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/{evento_id}/seguimientos", response_model=EventoB2BDetalleOut, status_code=status.HTTP_201_CREATED)
def agregar_seguimiento_evento(
    evento_id: int,
    payload: EventoSeguimientoCreate,
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: EventosService = Depends(get_eventos_service),
) -> EventoB2BDetalleOut:
    assert_record_cine_access(db, current_user, EventoB2B, evento_id)
    try:
        return service.agregar_seguimiento(evento_id, payload, actor=current_user)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get("/{evento_id}/pdf")
def descargar_pdf_evento(
    evento_id: int,
    tipo: Literal["presupuesto", "orden_servicio"] = Query(default="presupuesto"),
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: EventosService = Depends(get_eventos_service),
) -> Response:
    assert_record_cine_access(db, current_user, EventoB2B, evento_id)
    try:
        content, media_type, filename = service.exportar_documento_pdf(
            evento_id,
            tipo=tipo,
            actor=current_user,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
