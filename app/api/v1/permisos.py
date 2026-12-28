from fastapi import APIRouter, Depends

from app.api.deps import get_current_user
from app.core.permisos import (
    CATALOGO_PERMISOS,
    PERFILES_PRECONFIGURADOS,
    permisos_base_de_rol,
)
from app.models.enums import RolEmpleado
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


@router.get("/perfiles", response_model=list[dict[str, object]])
def obtener_perfiles_preconfigurados(
    _: Empleado = Depends(get_current_user),
) -> list[dict[str, object]]:
    """Devuelve los 8 perfiles pre-configurados con alcance sugerido y permisos por defecto."""
    return [
        {
            **perfil,
            "permisos": permisos_base_de_rol(RolEmpleado(str(perfil["rol"]))),
        }
        for perfil in PERFILES_PRECONFIGURADOS
    ]
