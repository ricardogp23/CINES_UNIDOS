from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.deps import require_permission
from app.db.session import get_db
from app.models.enums import RolEmpleado
from app.models.personal import Empleado
from app.schemas.common import PaginatedResponse
from app.schemas.usuarios import (
    ResetPasswordResponse,
    UsuarioCreate,
    UsuarioCreateResponse,
    UsuarioDetalleRead,
    UsuarioEstadoUpdate,
    UsuarioPermisosRead,
    UsuarioPermisosUpdate,
    UsuarioRead,
    UsuarioUpdate,
)
from app.services.usuario_service import UsuarioService

router = APIRouter(
    prefix="/usuarios",
    tags=["Módulo Usuarios y Permisos (Cines Unidos)"],
)


def get_usuario_service(db: Session = Depends(get_db)) -> UsuarioService:
    return UsuarioService.from_session(db)


@router.post(
    "",
    response_model=UsuarioCreateResponse,
    status_code=status.HTTP_201_CREATED,
)
def crear_usuario(
    payload: UsuarioCreate,
    _: Empleado = Depends(require_permission("usuarios", "admin")),
    service: UsuarioService = Depends(get_usuario_service),
) -> UsuarioCreateResponse:
    """Crea una cuenta con rol base, contraseña inicial o temporal y overrides opcionales."""
    return service.crear_usuario(payload)


@router.get(
    "",
    response_model=PaginatedResponse[UsuarioRead],
)
def listar_usuarios(
    rol: RolEmpleado | None = Query(default=None, description="Filtrar por rol base"),
    activo: bool | None = Query(default=None, description="Filtrar por estado activo"),
    email: str | None = Query(default=None, description="Búsqueda parcial por email"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    _: Empleado = Depends(require_permission("usuarios", "admin")),
    service: UsuarioService = Depends(get_usuario_service),
) -> PaginatedResponse[UsuarioRead]:
    """Lista cuentas de usuario con filtros por rol, activo y email."""
    return service.listar_usuarios(
        rol=rol,
        activo=activo,
        email=email,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/{usuario_id}",
    response_model=UsuarioDetalleRead,
)
def obtener_usuario(
    usuario_id: int,
    _: Empleado = Depends(require_permission("usuarios", "admin")),
    service: UsuarioService = Depends(get_usuario_service),
) -> UsuarioDetalleRead:
    """Obtiene el detalle de un usuario junto con sus permisos efectivos y overrides."""
    return service.obtener_usuario(usuario_id)


@router.patch(
    "/{usuario_id}",
    response_model=UsuarioDetalleRead,
)
def actualizar_usuario(
    usuario_id: int,
    payload: UsuarioUpdate,
    _: Empleado = Depends(require_permission("usuarios", "admin")),
    service: UsuarioService = Depends(get_usuario_service),
) -> UsuarioDetalleRead:
    """Actualiza nombre, email, rol o sede del usuario."""
    return service.actualizar_usuario(usuario_id, payload)


@router.patch(
    "/{usuario_id}/estado",
    response_model=UsuarioRead,
)
def cambiar_estado_usuario(
    usuario_id: int,
    payload: UsuarioEstadoUpdate,
    current_user: Empleado = Depends(require_permission("usuarios", "admin")),
    service: UsuarioService = Depends(get_usuario_service),
) -> UsuarioRead:
    """Activa o desactiva un usuario (soft delete; impide auto-desactivación y último gerente)."""
    return service.cambiar_estado_activo(usuario_id, payload, actor=current_user)


@router.post(
    "/{usuario_id}/reset-password",
    response_model=ResetPasswordResponse,
    status_code=status.HTTP_200_OK,
)
def resetear_password(
    usuario_id: int,
    _: Empleado = Depends(require_permission("usuarios", "admin")),
    service: UsuarioService = Depends(get_usuario_service),
) -> ResetPasswordResponse:
    """Genera una contraseña temporal y obliga cambio en el próximo login."""
    return service.resetear_password(usuario_id)


@router.get(
    "/{usuario_id}/permisos",
    response_model=UsuarioPermisosRead,
)
def obtener_permisos_usuario(
    usuario_id: int,
    _: Empleado = Depends(require_permission("usuarios", "admin")),
    service: UsuarioService = Depends(get_usuario_service),
) -> UsuarioPermisosRead:
    """Devuelve permisos efectivos (rol base + overrides) agrupados por módulo."""
    return service.obtener_permisos(usuario_id)


@router.put(
    "/{usuario_id}/permisos",
    response_model=UsuarioPermisosRead,
)
def actualizar_permisos_usuario(
    usuario_id: int,
    payload: UsuarioPermisosUpdate,
    _: Empleado = Depends(require_permission("usuarios", "admin")),
    service: UsuarioService = Depends(get_usuario_service),
) -> UsuarioPermisosRead:
    """Reemplaza los overrides de permisos del usuario validando que quede al menos un admin."""
    return service.actualizar_permisos(usuario_id, payload)
