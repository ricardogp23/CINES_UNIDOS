from fastapi import FastAPI

from app.api.v1.activos import router as activos_router
from app.api.v1.auth import router as auth_router
from app.api.v1.bcv import router as bcv_router
from app.api.v1.bitacora import router as bitacora_router
from app.api.v1.checklists import router as checklists_router
from app.api.v1.combos import router as combos_router
from app.api.v1.compras import router as compras_router
from app.api.v1.cron import router as cron_router
from app.api.v1.empleados import router as empleados_router
from app.api.v1.eventos import router as eventos_router
from app.api.v1.facturacion import router as facturacion_router
from app.api.v1.incidencias import router as incidencias_router
from app.api.v1.integracion_pos import router as integracion_pos_router
from app.api.v1.inventario_erp import router as inventario_erp_router
from app.api.v1.mermas import router as mermas_router
from app.api.v1.movimientos import router as movimientos_router
from app.api.v1.ordenes_trabajo import router as ordenes_trabajo_router
from app.api.v1.permisos import router as permisos_router
from app.api.v1.preventivo import router as preventivo_router
from app.api.v1.productos import router as productos_router
from app.api.v1.reclamos import router as reclamos_router
from app.api.v1.reportes import router as reportes_router
from app.api.v1.router import api_v1_router
from app.api.v1.sedes import router as sedes_router
from app.api.v1.turnos import router as turnos_router
from app.api.v1.usuarios import router as usuarios_router
from app.api.v1.vista import router as vista_router
from app.core.config import settings

app = FastAPI(
    title=settings.app_name,
    description=(
        "API de Gestión Interna — Cines Unidos. "
        "Módulos: Operaciones de Sala, Caramelería/Inventario, Personal/Turnos y Mantenimiento (CMMS)."
    ),
    version="0.6.0",
    debug=settings.debug,
)

app.include_router(auth_router, prefix=settings.api_v1_prefix)
app.include_router(bcv_router, prefix=settings.api_v1_prefix)
app.include_router(usuarios_router, prefix=settings.api_v1_prefix)
app.include_router(permisos_router, prefix=settings.api_v1_prefix)
app.include_router(sedes_router, prefix=settings.api_v1_prefix)
app.include_router(api_v1_router, prefix=settings.api_v1_prefix)
app.include_router(incidencias_router, prefix=settings.api_v1_prefix)
app.include_router(activos_router, prefix=settings.api_v1_prefix)
app.include_router(ordenes_trabajo_router, prefix=settings.api_v1_prefix)
app.include_router(empleados_router, prefix=settings.api_v1_prefix)
app.include_router(turnos_router, prefix=settings.api_v1_prefix)
app.include_router(productos_router, prefix=settings.api_v1_prefix)
app.include_router(combos_router, prefix=settings.api_v1_prefix)
app.include_router(movimientos_router, prefix=settings.api_v1_prefix)
app.include_router(integracion_pos_router, prefix=settings.api_v1_prefix)
app.include_router(inventario_erp_router, prefix=settings.api_v1_prefix)
app.include_router(reportes_router, prefix=settings.api_v1_prefix)
app.include_router(cron_router, prefix=settings.api_v1_prefix)
app.include_router(vista_router, prefix=settings.api_v1_prefix)
app.include_router(facturacion_router, prefix=settings.api_v1_prefix)
app.include_router(checklists_router, prefix=settings.api_v1_prefix)
app.include_router(eventos_router, prefix=settings.api_v1_prefix)
app.include_router(mermas_router, prefix=settings.api_v1_prefix)
app.include_router(reclamos_router, prefix=settings.api_v1_prefix)
app.include_router(preventivo_router, prefix=settings.api_v1_prefix)
app.include_router(compras_router, prefix=settings.api_v1_prefix)
app.include_router(bitacora_router, prefix=settings.api_v1_prefix)


from sqlalchemy import text
from app.db.session import engine


@app.get("/health", tags=["Health"])
def health_check(warm: bool = False) -> dict[str, str]:
    if warm:
        try:
            with engine.connect() as conn:
                conn.execute(text("SELECT 1"))
        except Exception:
            pass
    return {"status": "ok"}
