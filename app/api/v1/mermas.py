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
from app.schemas.mermas import (
    CierreTeoricoRealCreate,
    CierreTeoricoRealOut,
    InsumoControlOut,
    InsumoControlUpdate,
    MermaOperativaCreate,
    MermaOperativaOut,
    MermasDashboardResumenOut,
    RecetaEstandarCreate,
    RecetaEstandarOut,
)
from app.services.mermas_service import MermasService

router = APIRouter(
    prefix="/mermas",
    tags=["Control de Mermas y Costo Teórico vs. Real (Módulo 04)"],
)


def get_mermas_service(db: Session = Depends(get_db)) -> MermasService:
    return MermasService.from_session(db)


@router.get("/resumen", response_model=MermasDashboardResumenOut)
def obtener_resumen_mermas(
    fecha_desde: date | None = Query(default=None),
    fecha_hasta: date | None = Query(default=None),
    cine_id: int | None = Query(default=None, gt=0),
    categoria: str | None = Query(default=None),
    current_user: Empleado = Depends(require_permission("sedes", "ver")),
    service: MermasService = Depends(get_mermas_service),
) -> MermasDashboardResumenOut:
    return service.obtener_resumen(
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
        cine_id=resolve_cine_scope(current_user, cine_id),
        categoria=categoria,
    )


@router.get("/insumos", response_model=list[InsumoControlOut])
def listar_insumos_control(
    solo_activos: bool = Query(default=False),
    _: Empleado = Depends(require_permission("sedes", "ver")),
    service: MermasService = Depends(get_mermas_service),
) -> list[InsumoControlOut]:
    return service.listar_insumos(solo_activos=solo_activos)


@router.patch("/insumos/{insumo_id}", response_model=InsumoControlOut)
def actualizar_insumo_control(
    insumo_id: int,
    payload: InsumoControlUpdate,
    _: Empleado = Depends(get_current_user),
    service: MermasService = Depends(get_mermas_service),
) -> InsumoControlOut:
    try:
        return service.actualizar_insumo(insumo_id, payload)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.get("/recetas", response_model=list[RecetaEstandarOut])
def listar_recetas_estandar(
    _: Empleado = Depends(require_permission("sedes", "ver")),
    service: MermasService = Depends(get_mermas_service),
) -> list[RecetaEstandarOut]:
    return service.listar_recetas()


@router.post("/recetas", response_model=RecetaEstandarOut, status_code=status.HTTP_201_CREATED)
def crear_receta_estandar(
    payload: RecetaEstandarCreate,
    _: Empleado = Depends(get_current_user),
    service: MermasService = Depends(get_mermas_service),
) -> RecetaEstandarOut:
    try:
        return service.crear_receta(payload)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.delete("/recetas/{receta_id}", status_code=status.HTTP_204_NO_CONTENT)
def eliminar_receta_estandar(
    receta_id: int,
    _: Empleado = Depends(get_current_user),
    service: MermasService = Depends(get_mermas_service),
) -> Response:
    try:
        service.eliminar_receta(receta_id)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/registros", response_model=list[MermaOperativaOut])
def listar_mermas_operativas(
    fecha_desde: date | None = Query(default=None),
    fecha_hasta: date | None = Query(default=None),
    cine_id: int | None = Query(default=None, gt=0),
    causa: str | None = Query(default=None),
    turno: str | None = Query(default=None),
    insumo_id: int | None = Query(default=None, gt=0),
    current_user: Empleado = Depends(require_permission("sedes", "ver")),
    service: MermasService = Depends(get_mermas_service),
) -> list[MermaOperativaOut]:
    return service.listar_mermas(
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
        cine_id=resolve_cine_scope(current_user, cine_id),
        causa=causa,
        turno=turno,
        insumo_id=insumo_id,
    )


@router.post("/registros", response_model=MermaOperativaOut, status_code=status.HTTP_201_CREATED)
def registrar_merma_operativa(
    payload: MermaOperativaCreate,
    current_user: Empleado = Depends(get_current_user),
    service: MermasService = Depends(get_mermas_service),
) -> MermaOperativaOut:
    assert_cine_access(current_user, payload.cine_id)
    try:
        return service.registrar_merma(payload, actor=current_user)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get("/cierres", response_model=list[CierreTeoricoRealOut])
def listar_cierres_teorico_real(
    fecha_desde: date | None = Query(default=None),
    fecha_hasta: date | None = Query(default=None),
    cine_id: int | None = Query(default=None, gt=0),
    insumo_id: int | None = Query(default=None, gt=0),
    current_user: Empleado = Depends(require_permission("sedes", "ver")),
    service: MermasService = Depends(get_mermas_service),
) -> list[CierreTeoricoRealOut]:
    return service.listar_cierres(
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
        cine_id=resolve_cine_scope(current_user, cine_id),
        insumo_id=insumo_id,
    )


@router.post("/cierres", response_model=CierreTeoricoRealOut, status_code=status.HTTP_201_CREATED)
def registrar_cierre_teorico_real(
    payload: CierreTeoricoRealCreate,
    current_user: Empleado = Depends(get_current_user),
    service: MermasService = Depends(get_mermas_service),
) -> CierreTeoricoRealOut:
    assert_cine_access(current_user, payload.cine_id)
    try:
        return service.registrar_cierre(payload, actor=current_user)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get("/reportes/pdf")
def descargar_reporte_mermas_pdf(
    fecha_desde: date | None = Query(default=None),
    fecha_hasta: date | None = Query(default=None),
    cine_id: int | None = Query(default=None, gt=0),
    categoria: str | None = Query(default=None),
    current_user: Empleado = Depends(get_current_user),
    service: MermasService = Depends(get_mermas_service),
) -> Response:
    content, media_type, filename = service.exportar_pdf(
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
        cine_id=resolve_cine_scope(current_user, cine_id),
        categoria=categoria,
        actor=current_user,
    )
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/reportes/excel")
def descargar_reporte_mermas_excel(
    fecha_desde: date | None = Query(default=None),
    fecha_hasta: date | None = Query(default=None),
    cine_id: int | None = Query(default=None, gt=0),
    categoria: str | None = Query(default=None),
    current_user: Empleado = Depends(get_current_user),
    service: MermasService = Depends(get_mermas_service),
) -> Response:
    content, media_type, filename = service.exportar_excel(
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
        cine_id=resolve_cine_scope(current_user, cine_id),
        categoria=categoria,
    )
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
