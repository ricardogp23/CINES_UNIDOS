from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.deps import require_permission, resolve_cine_scope
from app.db.session import get_db
from app.models.personal import Empleado
from app.schemas.pos import (
    FuncionVistaRead,
    RecetaBOMCreate,
    RecetaBOMRead,
    TaquillaKpiCircuitoResponse,
    VistaPushBatchResponse,
)
from app.services.pos_erp_processor import VistaOperacionesService

router = APIRouter(
    prefix="/vista",
    tags=["Integración VISTA Cinema (Cartelera, Taquilla, BOM y Homologación)"],
)


def get_vista_ops_service(db: Session = Depends(get_db)) -> VistaOperacionesService:
    return VistaOperacionesService.from_session(db)


@router.get("/funciones", response_model=list[FuncionVistaRead])
def listar_funciones_vista(
    cine_id: int | None = Query(default=None, gt=0),
    fecha: date | None = Query(default=None),
    solo_con_incidencia: bool = Query(default=False),
    limit: int = Query(default=200, ge=1, le=500),
    current_user: Empleado = Depends(require_permission("sedes", "ver")),
    service: VistaOperacionesService = Depends(get_vista_ops_service),
) -> list[FuncionVistaRead]:
    """Lista funciones sincronizadas desde VISTA con ocupación y alertas de incidencias CMMS en sala."""
    return service.listar_funciones(
        cine_id=resolve_cine_scope(current_user, cine_id),
        fecha=fecha,
        solo_con_incidencia=solo_con_incidencia,
        limit=limit,
    )


@router.get("/taquilla-kpi", response_model=TaquillaKpiCircuitoResponse)
def obtener_taquilla_kpi(
    cine_id: int | None = Query(default=None, gt=0),
    fecha_desde: date | None = Query(default=None),
    fecha_hasta: date | None = Query(default=None),
    current_user: Empleado = Depends(require_permission("sedes", "ver")),
    service: VistaOperacionesService = Depends(get_vista_ops_service),
) -> TaquillaKpiCircuitoResponse:
    """KPIs ejecutivos de Taquilla + Caramelería (Boletos, Ocupación, SPH USD y Strike Rate)."""
    return service.obtener_taquilla_kpi(
        cine_id=resolve_cine_scope(current_user, cine_id),
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
    )


@router.get("/recetas", response_model=list[RecetaBOMRead])
def listar_recetas_bom(
    producto_padre_id: int | None = Query(default=None, gt=0),
    cine_id: int | None = Query(default=None, gt=0),
    current_user: Empleado = Depends(require_permission("productos", "ver")),
    service: VistaOperacionesService = Depends(get_vista_ops_service),
) -> list[RecetaBOMRead]:
    """Lista recetas y explosión de combos (BOM) para rebaje automático de ventas VISTA."""
    return service.listar_recetas(
        producto_padre_id=producto_padre_id,
        cine_id=resolve_cine_scope(current_user, cine_id),
    )


@router.post("/recetas", response_model=RecetaBOMRead, status_code=status.HTTP_201_CREATED)
def crear_receta_bom(
    payload: RecetaBOMCreate,
    _: Empleado = Depends(require_permission("productos", "editar")),
    service: VistaOperacionesService = Depends(get_vista_ops_service),
) -> RecetaBOMRead:
    """Crea o actualiza un insumo dentro de la receta/combo (BOM) de Caramelería."""
    return service.crear_receta(payload)


@router.delete("/recetas/{receta_id}", status_code=status.HTTP_204_NO_CONTENT)
def eliminar_receta_bom(
    receta_id: int,
    _: Empleado = Depends(require_permission("productos", "editar")),
    service: VistaOperacionesService = Depends(get_vista_ops_service),
) -> None:
    """Elimina un componente de receta BOM."""
    service.eliminar_receta(receta_id)


@router.post("/homologacion/auto", status_code=status.HTTP_200_OK)
def auto_homologar_vista(
    _: Empleado = Depends(require_permission("ingesta_pos", "sync")),
    service: VistaOperacionesService = Depends(get_vista_ops_service),
) -> dict[str, int]:
    """Asigna códigos plantilla editables (CU-XX, número de sala y SKU VST-XXXX) donde aún no existan."""
    return service.auto_homologar_plantilla()


@router.post("/demo-payload", response_model=VistaPushBatchResponse, status_code=status.HTTP_200_OK)
def ejecutar_demo_vista(
    actor: Empleado = Depends(require_permission("ingesta_pos", "sync")),
    service: VistaOperacionesService = Depends(get_vista_ops_service),
) -> VistaPushBatchResponse:
    """Inyecta un lote realista con formato VISTA Connect para probar conciliación ERP, cartelera y SPH."""
    return service.ejecutar_demo_vista(actor=actor)
