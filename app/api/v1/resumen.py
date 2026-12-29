from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Session

from app.api.deps import (
    get_request_permisos,
    require_permission,
    resolve_cine_scope,
)
from app.db.session import get_db
from app.models.personal import Empleado
from app.schemas.resumen import ResumenDashboardResponse
from app.services.resumen_service import ResumenService

VET_TZ = timezone(timedelta(hours=-4))

router = APIRouter(
    prefix="/resumen",
    tags=["Módulo Resumen Ejecutivo Consolidado"],
)


def _hoy_vet() -> date:
    return datetime.now(VET_TZ).date()


@router.get("/dashboard", response_model=ResumenDashboardResponse)
def obtener_resumen_dashboard(
    request: Request,
    fecha_desde: date | None = Query(default=None),
    fecha_hasta: date | None = Query(default=None),
    cine_id: int | None = Query(default=None, gt=0),
    current_user: Empleado = Depends(require_permission("resumen", "ver")),
    db: Session = Depends(get_db),
) -> ResumenDashboardResponse:
    """Endpoint único consolidado para Resumen hoy (agregación SQL GROUP BY + caché TTL 30s)."""
    hoy = _hoy_vet()
    f_hasta = fecha_hasta or hoy
    f_desde = fecha_desde or (f_hasta - timedelta(days=6))
    if f_hasta < f_desde:
        raise HTTPException(400, "fecha_hasta no puede ser anterior a fecha_desde.")

    scoped_cine = resolve_cine_scope(current_user, cine_id)
    perms = get_request_permisos(request, current_user)

    def has_perm(mod: str, act: str) -> bool:
        return act in perms.get(mod, [])

    return ResumenService(db).obtener_dashboard(
        fecha_desde=f_desde,
        fecha_hasta=f_hasta,
        cine_id=scoped_cine,
        can_fact=has_perm("facturacion", "ver"),
        can_cartelera=has_perm("cartelera", "ver"),
        can_checklists=has_perm("checklists", "ver"),
        can_eventos=has_perm("eventos", "ver"),
        can_mermas=has_perm("mermas", "ver"),
        can_productos=has_perm("productos", "ver"),
        can_incidencias=has_perm("incidencias", "ver"),
    )
