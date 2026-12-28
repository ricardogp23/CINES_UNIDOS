from __future__ import annotations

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
from app.models.personal import Empleado
from app.models.preventivo import HorometroEquipo
from app.schemas.preventivo import (
    HorometroEquipoCreate,
    HorometroEquipoOut,
    LecturaHorometroCreate,
    LecturaHorometroOut,
    PreventivoResumenOut,
)
from app.services.preventivo_service import PreventivoService

router = APIRouter(prefix="/preventivo", tags=["Mantenimiento Preventivo y Horómetros (Módulo 06)"])


def get_preventivo_service(db: Session = Depends(get_db)) -> PreventivoService:
    return PreventivoService.from_session(db)


@router.get("/resumen", response_model=PreventivoResumenOut)
def obtener_resumen_preventivo(
    cine_id: int | None = Query(default=None, gt=0),
    tipo_equipo: str | None = Query(default=None),
    estado_salud: str | None = Query(default=None),
    current_user: Empleado = Depends(require_permission("sedes", "ver")),
    service: PreventivoService = Depends(get_preventivo_service),
) -> PreventivoResumenOut:
    return service.obtener_resumen(
        cine_id=resolve_cine_scope(current_user, cine_id),
        tipo_equipo=tipo_equipo,
        estado_salud=estado_salud,
    )


@router.post("/equipos", response_model=HorometroEquipoOut, status_code=status.HTTP_201_CREATED)
def crear_equipo_horometro(
    payload: HorometroEquipoCreate,
    current_user: Empleado = Depends(get_current_user),
    service: PreventivoService = Depends(get_preventivo_service),
) -> HorometroEquipoOut:
    assert_cine_access(current_user, payload.cine_id)
    try:
        return service.crear_equipo(payload)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get("/equipos/{equipo_id}/lecturas", response_model=list[LecturaHorometroOut])
def listar_lecturas_equipo(
    equipo_id: int,
    current_user: Empleado = Depends(require_permission("sedes", "ver")),
    db: Session = Depends(get_db),
    service: PreventivoService = Depends(get_preventivo_service),
) -> list[LecturaHorometroOut]:
    assert_record_cine_access(db, current_user, HorometroEquipo, equipo_id)
    return service.listar_lecturas(equipo_id)


@router.post("/equipos/{equipo_id}/lectura", response_model=HorometroEquipoOut)
def registrar_lectura_horometro(
    equipo_id: int,
    payload: LecturaHorometroCreate,
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: PreventivoService = Depends(get_preventivo_service),
) -> HorometroEquipoOut:
    assert_record_cine_access(db, current_user, HorometroEquipo, equipo_id)
    try:
        return service.registrar_lectura(equipo_id, payload, actor=current_user)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.post("/equipos/{equipo_id}/generar-orden", response_model=HorometroEquipoOut)
def generar_orden_preventiva_cmms(
    equipo_id: int,
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: PreventivoService = Depends(get_preventivo_service),
) -> HorometroEquipoOut:
    assert_record_cine_access(db, current_user, HorometroEquipo, equipo_id)
    try:
        return service.generar_orden_cmms(equipo_id, actor=current_user)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.get("/reportes/pdf")
def descargar_pdf_preventivo(
    cine_id: int | None = Query(default=None, gt=0),
    current_user: Empleado = Depends(get_current_user),
    service: PreventivoService = Depends(get_preventivo_service),
) -> Response:
    content, media_type, filename = service.exportar_pdf(
        cine_id=resolve_cine_scope(current_user, cine_id),
        actor=current_user,
    )
    return Response(content=content, media_type=media_type, headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@router.get("/reportes/excel")
def descargar_excel_preventivo(
    cine_id: int | None = Query(default=None, gt=0),
    current_user: Empleado = Depends(get_current_user),
    service: PreventivoService = Depends(get_preventivo_service),
) -> Response:
    content, media_type, filename = service.exportar_excel(
        cine_id=resolve_cine_scope(current_user, cine_id),
    )
    return Response(content=content, media_type=media_type, headers={"Content-Disposition": f'attachment; filename="{filename}"'})
