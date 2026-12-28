from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session

from app.api.deps import (
    assert_almacen_access,
    assert_documento_access,
    assert_incidencia_access,
    assert_orden_access,
    assert_sala_access,
    get_current_user,
    resolve_cine_scope,
)
from app.db.session import get_db
from app.models.enums import (
    AreaTurno,
    CategoriaProducto,
    EstadoOrdenTrabajo,
    EstadoTurno,
    TipoActivo,
    TipoMovimiento,
)
from app.models.personal import Empleado
from app.schemas.inventario import EstadoStock
from app.services.reportes.reporte_service import ReporteService

router = APIRouter(prefix="/reportes", tags=["Reportería Ejecutiva (PDF / Excel)"])

FormatoParam = Literal["pdf", "excel"]


def _download_response(content: bytes, media_type: str, filename: str) -> Response:
    return Response(
        content=content,
        media_type=media_type,
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
        },
    )


@router.get("/incidencias/{incidencia_id}")
def exportar_ficha_incidencia(
    incidencia_id: int,
    formato: FormatoParam = Query(default="pdf"),
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    assert_incidencia_access(db, current_user, incidencia_id)
    svc = ReporteService(db)
    content, mime, fname = svc.exportar_ficha_incidencia(
        incidencia_id, formato=formato, actor=current_user
    )
    return _download_response(content, mime, fname)


@router.get("/productos")
def exportar_productos(
    formato: FormatoParam = Query(default="pdf"),
    cine_id: int | None = Query(default=None, gt=0),
    categoria: CategoriaProducto | None = Query(default=None),
    bajo_stock: bool | None = Query(default=None),
    estado_stock: EstadoStock | None = Query(default=None),
    q: str | None = Query(default=None),
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    svc = ReporteService(db)
    content, mime, fname = svc.exportar_productos(
        formato=formato,
        actor=current_user,
        cine_id=resolve_cine_scope(current_user, cine_id),
        categoria=categoria,
        bajo_stock=bajo_stock,
        estado_stock=estado_stock,
        q=q,
    )
    return _download_response(content, mime, fname)


@router.get("/movimientos")
def exportar_movimientos(
    formato: FormatoParam = Query(default="pdf"),
    cine_id: int | None = Query(default=None, gt=0),
    producto_id: int | None = Query(default=None, gt=0),
    tipo: TipoMovimiento | None = Query(default=None),
    empleado_id: int | None = Query(default=None, gt=0),
    fecha_desde: datetime | None = Query(default=None),
    fecha_hasta: datetime | None = Query(default=None),
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    svc = ReporteService(db)
    content, mime, fname = svc.exportar_movimientos(
        formato=formato,
        actor=current_user,
        cine_id=resolve_cine_scope(current_user, cine_id),
        producto_id=producto_id,
        tipo=tipo,
        empleado_id=empleado_id,
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
    )
    return _download_response(content, mime, fname)


@router.get("/activos")
def exportar_activos(
    formato: FormatoParam = Query(default="pdf"),
    cine_id: int | None = Query(default=None, gt=0),
    sala_id: int | None = Query(default=None, gt=0),
    tipo: TipoActivo | None = Query(default=None),
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    assert_sala_access(db, current_user, sala_id)
    svc = ReporteService(db)
    content, mime, fname = svc.exportar_activos(
        formato=formato,
        actor=current_user,
        cine_id=resolve_cine_scope(current_user, cine_id),
        sala_id=sala_id,
        tipo=tipo,
    )
    return _download_response(content, mime, fname)


@router.get("/ordenes")
def exportar_ordenes(
    formato: FormatoParam = Query(default="pdf"),
    estado: EstadoOrdenTrabajo | None = Query(default=None),
    activo_id: int | None = Query(default=None, gt=0),
    tecnico_id: int | None = Query(default=None, gt=0),
    fecha_desde: datetime | None = Query(default=None),
    fecha_hasta: datetime | None = Query(default=None),
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    svc = ReporteService(db)
    content, mime, fname = svc.exportar_ordenes(
        formato=formato,
        actor=current_user,
        estado=estado,
        activo_id=activo_id,
        tecnico_id=tecnico_id,
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
    )
    return _download_response(content, mime, fname)


@router.get("/ordenes/{orden_id}")
def exportar_ficha_orden(
    orden_id: int,
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    assert_orden_access(db, current_user, orden_id)
    svc = ReporteService(db)
    content, mime, fname = svc.exportar_ficha_orden(orden_id, actor=current_user)
    return _download_response(content, mime, fname)


@router.get("/turnos")
def exportar_turnos(
    formato: FormatoParam = Query(default="pdf"),
    cine_id: int | None = Query(default=None, gt=0),
    sala_id: int | None = Query(default=None, gt=0),
    empleado_id: int | None = Query(default=None, gt=0),
    area: AreaTurno | None = Query(default=None),
    estado: EstadoTurno | None = Query(default=None),
    fecha_desde: datetime | None = Query(default=None),
    fecha_hasta: datetime | None = Query(default=None),
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    assert_sala_access(db, current_user, sala_id)
    svc = ReporteService(db)
    content, mime, fname = svc.exportar_turnos(
        formato=formato,
        actor=current_user,
        cine_id=resolve_cine_scope(current_user, cine_id),
        sala_id=sala_id,
        empleado_id=empleado_id,
        area=area,
        estado=estado,
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
    )
    return _download_response(content, mime, fname)


@router.get("/resumen-ejecutivo")
def exportar_resumen_ejecutivo(
    formato: FormatoParam = Query(default="pdf"),
    cine_id: int | None = Query(default=None, gt=0),
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    svc = ReporteService(db)
    content, mime, fname = svc.exportar_resumen_ejecutivo(
        formato=formato,
        actor=current_user,
        cine_id=resolve_cine_scope(current_user, cine_id),
    )
    return _download_response(content, mime, fname)


@router.get("/documentos/{documento_id}")
def exportar_acta_documento(
    documento_id: int,
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    """Exporta el Acta / Guía de Despacho y Recepción de un documento ERP en PDF."""
    assert_documento_access(db, current_user, documento_id)
    svc = ReporteService(db)
    content, mime, fname = svc.exportar_acta_documento(documento_id, actor=current_user)
    return _download_response(content, mime, fname)


@router.get("/transito")
def exportar_transito(
    formato: FormatoParam = Query(default="pdf"),
    cine_id: int | None = Query(default=None, gt=0),
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    """Exporta el reporte valorizado de inventario actualmente en tránsito."""
    svc = ReporteService(db)
    content, mime, fname = svc.exportar_transito(
        formato=formato,
        actor=current_user,
        cine_id=resolve_cine_scope(current_user, cine_id),
    )
    return _download_response(content, mime, fname)


@router.get("/kardex")
def exportar_kardex_erp(
    formato: FormatoParam = Query(default="pdf"),
    cine_id: int | None = Query(default=None, gt=0),
    almacen_id: int | None = Query(default=None, gt=0),
    codigo_movimiento: str | None = Query(default=None),
    fecha_desde: datetime | None = Query(default=None),
    fecha_hasta: datetime | None = Query(default=None),
    q: str | None = Query(default=None),
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    """Exporta el Kardex inmutable de doble partida en PDF o Excel."""
    assert_almacen_access(db, current_user, almacen_id)
    svc = ReporteService(db)
    content, mime, fname = svc.exportar_kardex_erp(
        formato=formato,
        actor=current_user,
        cine_id=resolve_cine_scope(current_user, cine_id),
        almacen_id=almacen_id,
        codigo_movimiento=codigo_movimiento,
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
        q=q,
    )
    return _download_response(content, mime, fname)
