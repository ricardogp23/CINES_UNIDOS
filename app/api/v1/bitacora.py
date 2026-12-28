from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.orm import Session

from app.api.deps import (
    assert_cine_access,
    get_current_user,
    require_permission,
    resolve_cine_scope,
)
from app.db.session import get_db
from app.models.personal import Empleado
from app.schemas.bitacora import (
    BitacoraEventoCreate,
    BitacoraEventoOut,
    BitacoraResumenOut,
    CircularAcuseCreate,
    CircularCreate,
    CircularOut,
)
from app.services.bitacora_service import BitacoraService

router = APIRouter(prefix="/bitacora", tags=["Bitácora Eléctrica, Seguridad y Circulares (Módulo 08)"])


def get_bitacora_service(db: Session = Depends(get_db)) -> BitacoraService:
    return BitacoraService.from_session(db)


@router.get("/resumen", response_model=BitacoraResumenOut)
def obtener_resumen_bitacora(
    fecha_desde: date | None = Query(default=None),
    fecha_hasta: date | None = Query(default=None),
    cine_id: int | None = Query(default=None, gt=0),
    categoria: str | None = Query(default=None),
    current_user: Empleado = Depends(require_permission("sedes", "ver")),
    service: BitacoraService = Depends(get_bitacora_service),
) -> BitacoraResumenOut:
    return service.obtener_resumen(
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
        cine_id=resolve_cine_scope(current_user, cine_id),
        categoria=categoria,
    )


@router.post("/eventos", response_model=BitacoraEventoOut, status_code=status.HTTP_201_CREATED)
def registrar_evento_bitacora(
    payload: BitacoraEventoCreate,
    current_user: Empleado = Depends(get_current_user),
    service: BitacoraService = Depends(get_bitacora_service),
) -> BitacoraEventoOut:
    assert_cine_access(current_user, payload.cine_id)
    try:
        return service.registrar_evento(payload, actor=current_user)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/circulares", response_model=CircularOut, status_code=status.HTTP_201_CREATED)
def publicar_circular(
    payload: CircularCreate,
    current_user: Empleado = Depends(get_current_user),
    service: BitacoraService = Depends(get_bitacora_service),
) -> CircularOut:
    return service.publicar_circular(payload, actor=current_user)


@router.post("/circulares/{circular_id}/acuse", response_model=CircularOut)
def confirmar_acuse_circular(
    circular_id: int,
    payload: CircularAcuseCreate,
    current_user: Empleado = Depends(get_current_user),
    service: BitacoraService = Depends(get_bitacora_service),
) -> CircularOut:
    assert_cine_access(current_user, payload.cine_id)
    try:
        return service.confirmar_acuse(circular_id, payload, actor=current_user)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.get("/reportes/pdf")
def descargar_pdf_bitacora(
    fecha_desde: date | None = Query(default=None),
    fecha_hasta: date | None = Query(default=None),
    cine_id: int | None = Query(default=None, gt=0),
    current_user: Empleado = Depends(get_current_user),
    service: BitacoraService = Depends(get_bitacora_service),
) -> Response:
    content, media_type, filename = service.exportar_pdf(
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
        cine_id=resolve_cine_scope(current_user, cine_id),
        actor=current_user,
    )
    return Response(content=content, media_type=media_type, headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@router.get("/reportes/excel")
def descargar_excel_bitacora(
    fecha_desde: date | None = Query(default=None),
    fecha_hasta: date | None = Query(default=None),
    cine_id: int | None = Query(default=None, gt=0),
    current_user: Empleado = Depends(get_current_user),
    service: BitacoraService = Depends(get_bitacora_service),
) -> Response:
    content, media_type, filename = service.exportar_excel(
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
        cine_id=resolve_cine_scope(current_user, cine_id),
    )
    return Response(content=content, media_type=media_type, headers={"Content-Disposition": f'attachment; filename="{filename}"'})
