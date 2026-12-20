from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_permission
from app.db.session import get_db
from app.models.personal import Empleado
from app.schemas.compras import (
    ComprasResumenOut,
    OrdenCompraCreate,
    OrdenCompraEstadoUpdate,
    OrdenCompraOut,
    ProveedorCreate,
    ProveedorOut,
    Traslado303Create,
    Traslado303Out,
)
from app.services.compras_service import ComprasService

router = APIRouter(prefix="/compras", tags=["Órdenes de Compra y Reabastecimiento (Módulo 07)"])


def get_compras_service(db: Session = Depends(get_db)) -> ComprasService:
    return ComprasService.from_session(db)


@router.get("/resumen", response_model=ComprasResumenOut)
def obtener_resumen_compras(
    cine_id: int | None = Query(default=None, gt=0),
    estado: str | None = Query(default=None),
    _: Empleado = Depends(require_permission("sedes", "ver")),
    service: ComprasService = Depends(get_compras_service),
) -> ComprasResumenOut:
    return service.obtener_resumen(cine_id=cine_id, estado=estado)


@router.post("/proveedores", response_model=ProveedorOut, status_code=status.HTTP_201_CREATED)
def crear_proveedor(
    payload: ProveedorCreate,
    _: Empleado = Depends(get_current_user),
    service: ComprasService = Depends(get_compras_service),
) -> ProveedorOut:
    try:
        return service.crear_proveedor(payload)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/ordenes", response_model=OrdenCompraOut, status_code=status.HTTP_201_CREATED)
def crear_orden_compra(
    payload: OrdenCompraCreate,
    current_user: Empleado = Depends(get_current_user),
    service: ComprasService = Depends(get_compras_service),
) -> OrdenCompraOut:
    try:
        return service.crear_orden(payload, actor=current_user)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.patch("/ordenes/{orden_id}/estado", response_model=OrdenCompraOut)
def actualizar_estado_orden(
    orden_id: int,
    payload: OrdenCompraEstadoUpdate,
    current_user: Empleado = Depends(get_current_user),
    service: ComprasService = Depends(get_compras_service),
) -> OrdenCompraOut:
    try:
        return service.actualizar_estado_orden(orden_id, payload, actor=current_user)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.post("/traslado-303", response_model=Traslado303Out, status_code=status.HTTP_201_CREATED)
def disparar_traslado_303(
    payload: Traslado303Create,
    current_user: Empleado = Depends(get_current_user),
    service: ComprasService = Depends(get_compras_service),
) -> Traslado303Out:
    try:
        return service.generar_traslado_303(payload, actor=current_user)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get("/reportes/pdf")
def descargar_pdf_compras(
    cine_id: int | None = Query(default=None, gt=0),
    current_user: Empleado = Depends(get_current_user),
    service: ComprasService = Depends(get_compras_service),
) -> Response:
    content, media_type, filename = service.exportar_pdf(cine_id=cine_id, actor=current_user)
    return Response(content=content, media_type=media_type, headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@router.get("/reportes/excel")
def descargar_excel_compras(
    cine_id: int | None = Query(default=None, gt=0),
    _: Empleado = Depends(get_current_user),
    service: ComprasService = Depends(get_compras_service),
) -> Response:
    content, media_type, filename = service.exportar_excel(cine_id=cine_id)
    return Response(content=content, media_type=media_type, headers={"Content-Disposition": f'attachment; filename="{filename}"'})
