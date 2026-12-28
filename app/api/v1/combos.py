from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.orm import Session

from app.api.deps import (
    assert_cine_access,
    assert_producto_access,
    get_current_user,
    require_permission,
    resolve_cine_scope,
)
from app.db.session import get_db
from app.models.personal import Empleado
from app.schemas.combos import (
    ComboCrearRequest,
    ComboGuardarRecetaRequest,
    ComboRecetaOut,
    CombosResumenOut,
    ComboVenderPosOut,
    ComboVenderPosRequest,
)
from app.services.combos_bom_service import CombosBOMService

router = APIRouter(prefix="/combos", tags=["Combos, Recetas BOM y Costeo Caramelería"])


def get_combos_service(db: Session = Depends(get_db)) -> CombosBOMService:
    return CombosBOMService.from_session(db)


@router.get("/resumen", response_model=CombosResumenOut)
def obtener_resumen_combos(
    cine_id: int | None = Query(default=None, gt=0),
    q: str | None = Query(default=None),
    current_user: Empleado = Depends(get_current_user),
    service: CombosBOMService = Depends(get_combos_service),
) -> CombosResumenOut:
    return service.obtener_resumen(cine_id=resolve_cine_scope(current_user, cine_id), q=q)


@router.post("", response_model=ComboRecetaOut, status_code=status.HTTP_201_CREATED)
def crear_combo_con_receta(
    payload: ComboCrearRequest,
    current_user: Empleado = Depends(require_permission("productos", "crear")),
    service: CombosBOMService = Depends(get_combos_service),
) -> ComboRecetaOut:
    assert_cine_access(current_user, payload.cine_id)
    try:
        return service.crear_combo(payload)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.put("/{producto_id}/receta", response_model=ComboRecetaOut)
def guardar_receta_combo(
    producto_id: int,
    payload: ComboGuardarRecetaRequest,
    current_user: Empleado = Depends(require_permission("productos", "editar")),
    db: Session = Depends(get_db),
    service: CombosBOMService = Depends(get_combos_service),
) -> ComboRecetaOut:
    assert_producto_access(db, current_user, producto_id)
    try:
        return service.guardar_receta_combo(producto_id, payload)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/{producto_id}/vender-pos", response_model=ComboVenderPosOut, status_code=status.HTTP_201_CREATED)
def vender_combo_pos_261(
    producto_id: int,
    payload: ComboVenderPosRequest,
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: CombosBOMService = Depends(get_combos_service),
) -> ComboVenderPosOut:
    assert_producto_access(db, current_user, producto_id)
    try:
        return service.vender_combo_pos(producto_id, payload, actor=current_user)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get("/reportes/pdf")
def descargar_pdf_combos(
    cine_id: int | None = Query(default=None, gt=0),
    current_user: Empleado = Depends(get_current_user),
    service: CombosBOMService = Depends(get_combos_service),
) -> Response:
    content, media_type, filename = service.exportar_pdf(
        cine_id=resolve_cine_scope(current_user, cine_id),
        actor=current_user,
    )
    return Response(content=content, media_type=media_type, headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@router.get("/reportes/excel")
def descargar_excel_combos(
    cine_id: int | None = Query(default=None, gt=0),
    current_user: Empleado = Depends(get_current_user),
    service: CombosBOMService = Depends(get_combos_service),
) -> Response:
    content, media_type, filename = service.exportar_excel(
        cine_id=resolve_cine_scope(current_user, cine_id),
    )
    return Response(content=content, media_type=media_type, headers={"Content-Disposition": f'attachment; filename="{filename}"'})
