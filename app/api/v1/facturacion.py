from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_permission, resolve_cine_scope
from app.db.session import get_db
from app.models.personal import Empleado
from app.schemas.facturacion import (
    DemoSemanaFacturacionResponse,
    FacturacionCarameleriaResponse,
    FacturacionPeliculasResponse,
    FacturacionTaquillaResponse,
    VistaFacturacionPdf,
)
from app.services.facturacion_service import FacturacionService

router = APIRouter(
    prefix="/facturacion",
    tags=["Facturación — Taquilla, Caramelería y Películas (Cines Unidos)"],
)


def get_facturacion_service(db: Session = Depends(get_db)) -> FacturacionService:
    return FacturacionService.from_session(db)


@router.get("/taquilla", response_model=FacturacionTaquillaResponse)
def facturacion_taquilla(
    fecha_desde: date | None = Query(default=None),
    fecha_hasta: date | None = Query(default=None),
    cine_id: int | None = Query(default=None, gt=0),
    current_user: Empleado = Depends(require_permission("sedes", "ver")),
    service: FacturacionService = Depends(get_facturacion_service),
) -> FacturacionTaquillaResponse:
    """Insights de facturación en Taquilla (USD y Bs. Con IVA 16% y Sin IVA), L-D, horarios y tiendas."""
    return service.obtener_taquilla(
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
        cine_id=resolve_cine_scope(current_user, cine_id),
    )


@router.get("/carameleria", response_model=FacturacionCarameleriaResponse)
def facturacion_carameleria(
    fecha_desde: date | None = Query(default=None),
    fecha_hasta: date | None = Query(default=None),
    cine_id: int | None = Query(default=None, gt=0),
    current_user: Empleado = Depends(require_permission("productos", "ver")),
    service: FacturacionService = Depends(get_facturacion_service),
) -> FacturacionCarameleriaResponse:
    """Insights de facturación en Caramelería (USD y Bs. Con IVA 16% y Sin IVA), L-D, horarios, tiendas y top SKUs."""
    return service.obtener_carameleria(
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
        cine_id=resolve_cine_scope(current_user, cine_id),
    )


@router.get("/peliculas", response_model=FacturacionPeliculasResponse)
def facturacion_peliculas(
    fecha_desde: date | None = Query(default=None),
    fecha_hasta: date | None = Query(default=None),
    cine_id: int | None = Query(default=None, gt=0),
    current_user: Empleado = Depends(require_permission("sedes", "ver")),
    service: FacturacionService = Depends(get_facturacion_service),
) -> FacturacionPeliculasResponse:
    """Facturación de taquilla agrupada por película con desglose fiscal USD/Bs. y ocupación."""
    return service.obtener_peliculas(
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
        cine_id=resolve_cine_scope(current_user, cine_id),
    )


@router.get("/pdf")
def exportar_facturacion_pdf(
    vista: VistaFacturacionPdf = Query(default="consolidado"),
    fecha_desde: date | None = Query(default=None),
    fecha_hasta: date | None = Query(default=None),
    cine_id: int | None = Query(default=None, gt=0),
    current_user: Empleado = Depends(get_current_user),
    service: FacturacionService = Depends(get_facturacion_service),
) -> Response:
    """Genera y descarga el reporte PDF ejecutivo de Facturación con los filtros aplicados."""
    content, media_type, filename = service.exportar_pdf(
        vista=vista,
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
        cine_id=resolve_cine_scope(current_user, cine_id),
        actor=current_user,
    )
    return Response(
        content=content,
        media_type=media_type,
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
        },
    )


@router.post("/demo-semana", response_model=DemoSemanaFacturacionResponse, status_code=status.HTTP_200_OK)
def poblar_semana_demo_facturacion(
    _: Empleado = Depends(require_permission("ingesta_pos", "sync")),
    service: FacturacionService = Depends(get_facturacion_service),
) -> DemoSemanaFacturacionResponse:
    """Genera 7 días completos (L-D) de cartelera y ventas Caramelería VISTA para validar todo el módulo."""
    return service.poblar_semana_demo()
