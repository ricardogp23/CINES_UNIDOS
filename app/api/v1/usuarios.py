from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.deps import assert_cine_access, require_permission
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


def _assert_target_usuario_scope(db: Session, actor: Empleado, usuario_id: int) -> None:
    if actor.cine_id is None:
        return
    target = db.get(Empleado, usuario_id)
    if target is not None and target.cine_id != actor.cine_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No tiene permisos para administrar usuarios de otra sede o corporativos.",
        )


def _assert_superusuario_para_permisos(actor: Empleado, detail: str) -> None:
    if actor.rol != RolEmpleado.SISTEMA:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=detail,
        )


@router.post(
    "",
    response_model=UsuarioCreateResponse,
    status_code=status.HTTP_201_CREATED,
)
def crear_usuario(
    payload: UsuarioCreate,
    current_user: Empleado = Depends(require_permission("usuarios", "admin")),
    service: UsuarioService = Depends(get_usuario_service),
) -> UsuarioCreateResponse:
    """Crea una cuenta con rol base (permisos pre-configurados), sede asignada (o Corporativo) y clave."""
    if payload.rol == RolEmpleado.SISTEMA:
        _assert_superusuario_para_permisos(
            current_user,
            "Solo un superusuario (rol sistema) puede crear cuentas con perfil Superusuario.",
        )
    if payload.permisos:
        _assert_superusuario_para_permisos(
            current_user,
            "Solo los superusuarios (rol sistema) pueden personalizar permisos al crear usuarios.",
        )
    if current_user.cine_id is not None:
        if payload.cine_id is None:
            payload = payload.model_copy(update={"cine_id": current_user.cine_id})
        else:
            assert_cine_access(
                current_user,
                payload.cine_id,
                detail="Solo un administrador corporativo puede asignar usuarios a otras sedes o nivel corporativo.",
            )
    return service.crear_usuario(payload)


@router.get(
    "",
    response_model=PaginatedResponse[UsuarioRead],
)
def listar_usuarios(
    rol: RolEmpleado | None = Query(default=None, description="Filtrar por rol base"),
    activo: bool | None = Query(default=None, description="Filtrar por estado activo"),
    email: str | None = Query(default=None, description="Búsqueda parcial por email"),
    cine_id: int | None = Query(default=None, gt=0, description="Filtrar por sede asignada"),
    solo_corporativos: bool | None = Query(default=None, description="True para listar solo usuarios corporativos"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: Empleado = Depends(require_permission("usuarios", "admin")),
    service: UsuarioService = Depends(get_usuario_service),
) -> PaginatedResponse[UsuarioRead]:
    """Lista cuentas de usuario con filtros por rol, activo, sede/corporativo y email."""
    effective_cine_id = current_user.cine_id if current_user.cine_id is not None else cine_id
    effective_corp = False if current_user.cine_id is not None else solo_corporativos
    return service.listar_usuarios(
        rol=rol,
        activo=activo,
        email=email,
        cine_id=effective_cine_id,
        solo_corporativos=effective_corp if effective_corp is True else None,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/{usuario_id}",
    response_model=UsuarioDetalleRead,
)
def obtener_usuario(
    usuario_id: int,
    current_user: Empleado = Depends(require_permission("usuarios", "admin")),
    db: Session = Depends(get_db),
    service: UsuarioService = Depends(get_usuario_service),
) -> UsuarioDetalleRead:
    """Obtiene el detalle de un usuario junto con sus permisos efectivos y overrides."""
    _assert_target_usuario_scope(db, current_user, usuario_id)
    return service.obtener_usuario(usuario_id)


@router.patch(
    "/{usuario_id}",
    response_model=UsuarioDetalleRead,
)
def actualizar_usuario(
    usuario_id: int,
    payload: UsuarioUpdate,
    current_user: Empleado = Depends(require_permission("usuarios", "admin")),
    db: Session = Depends(get_db),
    service: UsuarioService = Depends(get_usuario_service),
) -> UsuarioDetalleRead:
    """Actualiza nombre, email, rol o sede asignada (o Corporativo) del usuario."""
    _assert_target_usuario_scope(db, current_user, usuario_id)
    target = db.get(Empleado, usuario_id)
    if payload.rol == RolEmpleado.SISTEMA or (target is not None and target.rol == RolEmpleado.SISTEMA):
        _assert_superusuario_para_permisos(
            current_user,
            "Solo un superusuario (rol sistema) puede modificar o asignar el perfil Superusuario.",
        )
    if current_user.cine_id is not None and "cine_id" in payload.model_fields_set:
        assert_cine_access(
            current_user,
            payload.cine_id,
            detail="Solo un administrador corporativo puede cambiar la sede o promover un usuario a corporativo.",
        )
    return service.actualizar_usuario(usuario_id, payload)


@router.patch(
    "/{usuario_id}/estado",
    response_model=UsuarioRead,
)
def cambiar_estado_usuario(
    usuario_id: int,
    payload: UsuarioEstadoUpdate,
    current_user: Empleado = Depends(require_permission("usuarios", "admin")),
    db: Session = Depends(get_db),
    service: UsuarioService = Depends(get_usuario_service),
) -> UsuarioRead:
    """Activa o desactiva un usuario (soft delete; impide auto-desactivación y último gerente)."""
    _assert_target_usuario_scope(db, current_user, usuario_id)
    return service.cambiar_estado_activo(usuario_id, payload, actor=current_user)


@router.post(
    "/{usuario_id}/reset-password",
    response_model=ResetPasswordResponse,
    status_code=status.HTTP_200_OK,
)
def resetear_password(
    usuario_id: int,
    current_user: Empleado = Depends(require_permission("usuarios", "admin")),
    db: Session = Depends(get_db),
    service: UsuarioService = Depends(get_usuario_service),
) -> ResetPasswordResponse:
    """Genera una contraseña temporal y obliga cambio en el próximo login."""
    _assert_target_usuario_scope(db, current_user, usuario_id)
    return service.resetear_password(usuario_id)


@router.get(
    "/{usuario_id}/permisos",
    response_model=UsuarioPermisosRead,
)
def obtener_permisos_usuario(
    usuario_id: int,
    current_user: Empleado = Depends(require_permission("usuarios", "admin")),
    db: Session = Depends(get_db),
    service: UsuarioService = Depends(get_usuario_service),
) -> UsuarioPermisosRead:
    """Devuelve permisos efectivos (rol base + overrides) agrupados por módulo."""
    _assert_target_usuario_scope(db, current_user, usuario_id)
    return service.obtener_permisos(usuario_id)


@router.put(
    "/{usuario_id}/permisos",
    response_model=UsuarioPermisosRead,
)
def actualizar_permisos_usuario(
    usuario_id: int,
    payload: UsuarioPermisosUpdate,
    current_user: Empleado = Depends(require_permission("usuarios", "admin")),
    db: Session = Depends(get_db),
    service: UsuarioService = Depends(get_usuario_service),
) -> UsuarioPermisosRead:
    """Reemplaza los overrides de permisos del usuario (exclusivo para Superusuario / rol sistema)."""
    _assert_superusuario_para_permisos(
        current_user,
        "Solo los superusuarios (rol sistema) pueden cambiar permisos de usuarios.",
    )
    _assert_target_usuario_scope(db, current_user, usuario_id)
    return service.actualizar_permisos(usuario_id, payload)
