from fastapi import APIRouter, Depends

from app.api.deps import get_current_user
from app.core.permisos import CATALOGO_PERMISOS
from app.models.personal import Empleado

router = APIRouter(
    prefix="/permisos",
    tags=["Módulo Usuarios y Permisos (Cines Unidos)"],
)


@router.get("/catalogo", response_model=dict[str, list[str]])
def obtener_catalogo_permisos(
    _: Empleado = Depends(get_current_user),
) -> dict[str, list[str]]:
    """Devuelve el catálogo completo de permisos disponibles agrupados por módulo."""
    return CATALOGO_PERMISOS
