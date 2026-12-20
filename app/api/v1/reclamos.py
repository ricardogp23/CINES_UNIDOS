from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_permission
from app.db.session import get_db
from app.models.personal import Empleado
from app.schemas.reclamos import (
    EncuestaNPSCreate,
    EncuestaNPSOut,
    IncidenciaVinculableOut,
    ReclamoCreate,
    ReclamoEstadoUpdate,
    ReclamoOut,
    ReclamosResumenOut,
)
from app.services.reclamos_service import ReclamosService

router = APIRouter(prefix="/reclamos", tags=["Reclamos, Reembolsos, Cortesías y NPS (Módulo 05)"])


def get_reclamos_service(db: Session = Depends(get_db)) -> ReclamosService:
    return ReclamosService.from_session(db)


@router.get("/resumen", response_model=ReclamosResumenOut)
def obtener_resumen_reclamos(
    fecha_desde: date | None = Query(default=None),
    fecha_hasta: date | None = Query(default=None),
    cine_id: int | None = Query(default=None, gt=0),
    _: Empleado = Depends(require_permission("sedes", "ver")),
    service: ReclamosService = Depends(get_reclamos_service),
) -> ReclamosResumenOut:
    return service.obtener_resumen(fecha_desde=fecha_desde, fecha_hasta=fecha_hasta, cine_id=cine_id)


@router.get("/incidencias-disponibles", response_model=list[IncidenciaVinculableOut])
def listar_incidencias_para_reclamo(
    cine_id: int | None = Query(default=None, gt=0),
    _: Empleado = Depends(require_permission("sedes", "ver")),
    service: ReclamosService = Depends(get_reclamos_service),
) -> list[IncidenciaVinculableOut]:
    return service.listar_incidencias_disponibles(cine_id=cine_id)


@router.get("/casos", response_model=list[ReclamoOut])
def listar_casos(
    fecha_desde: date | None = Query(default=None),
    fecha_hasta: date | None = Query(default=None),
    cine_id: int | None = Query(default=None, gt=0),
    tipo: str | None = Query(default=None),
    estado: str | None = Query(default=None),
    _: Empleado = Depends(require_permission("sedes", "ver")),
    service: ReclamosService = Depends(get_reclamos_service),
) -> list[ReclamoOut]:
    return service.listar_casos(
        fecha_desde=fecha_desde, fecha_hasta=fecha_hasta, cine_id=cine_id, tipo=tipo, estado=estado
    )


@router.post("/casos", response_model=ReclamoOut, status_code=status.HTTP_201_CREATED)
def crear_caso(
    payload: ReclamoCreate,
    current_user: Empleado = Depends(get_current_user),
    service: ReclamosService = Depends(get_reclamos_service),
) -> ReclamoOut:
    try:
        return service.crear_caso(payload, actor=current_user)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.patch("/casos/{caso_id}/estado", response_model=ReclamoOut)
def actualizar_estado_caso(
    caso_id: int,
    payload: ReclamoEstadoUpdate,
    current_user: Empleado = Depends(get_current_user),
    service: ReclamosService = Depends(get_reclamos_service),
) -> ReclamoOut:
    try:
        return service.actualizar_estado(caso_id, payload, actor=current_user)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.get("/nps", response_model=list[EncuestaNPSOut])
def listar_encuestas_nps(
    fecha_desde: date | None = Query(default=None),
    fecha_hasta: date | None = Query(default=None),
    cine_id: int | None = Query(default=None, gt=0),
    _: Empleado = Depends(require_permission("sedes", "ver")),
    service: ReclamosService = Depends(get_reclamos_service),
) -> list[EncuestaNPSOut]:
    return service.listar_nps(fecha_desde=fecha_desde, fecha_hasta=fecha_hasta, cine_id=cine_id)


@router.post("/nps", response_model=EncuestaNPSOut, status_code=status.HTTP_201_CREATED)
def registrar_encuesta_nps(
    payload: EncuestaNPSCreate,
    _: Empleado = Depends(get_current_user),
    service: ReclamosService = Depends(get_reclamos_service),
) -> EncuestaNPSOut:
    try:
        return service.registrar_nps(payload)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get("/reportes/pdf")
def descargar_pdf_reclamos(
    fecha_desde: date | None = Query(default=None),
    fecha_hasta: date | None = Query(default=None),
    cine_id: int | None = Query(default=None, gt=0),
    current_user: Empleado = Depends(get_current_user),
    service: ReclamosService = Depends(get_reclamos_service),
) -> Response:
    content, media_type, filename = service.exportar_pdf(
        fecha_desde=fecha_desde, fecha_hasta=fecha_hasta, cine_id=cine_id, actor=current_user
    )
    return Response(content=content, media_type=media_type, headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@router.get("/reportes/excel")
def descargar_excel_reclamos(
    fecha_desde: date | None = Query(default=None),
    fecha_hasta: date | None = Query(default=None),
    cine_id: int | None = Query(default=None, gt=0),
    _: Empleado = Depends(get_current_user),
    service: ReclamosService = Depends(get_reclamos_service),
) -> Response:
    content, media_type, filename = service.exportar_excel(
        fecha_desde=fecha_desde, fecha_hasta=fecha_hasta, cine_id=cine_id
    )
    return Response(content=content, media_type=media_type, headers={"Content-Disposition": f'attachment; filename="{filename}"'})
