from __future__ import annotations

from collections.abc import Callable, Sequence

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.permisos import permisos_efectivos
from app.core.security import decode_access_token
from app.db.session import get_db
from app.models.enums import RolEmpleado
from app.models.personal import Empleado
from app.repositories.usuario_repository import UsuarioRepository

bearer_scheme = HTTPBearer(auto_error=False)


def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> Empleado:
    """Valida el JWT Bearer, carga Empleado + overrides y cachea permisos efectivos por request."""
    unauthorized_exc = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="No autenticado o token inválido",
        headers={"WWW-Authenticate": "Bearer"},
    )

    if credentials is None or credentials.scheme.lower() != "bearer":
        raise unauthorized_exc

    try:
        payload = decode_access_token(credentials.credentials)
        sub = payload.get("sub")
        if sub is None:
            raise unauthorized_exc
        empleado_id = int(sub)
    except (ValueError, TypeError):
        raise unauthorized_exc

    empleado = UsuarioRepository(db).get_by_id_with_permisos(empleado_id)
    if empleado is None or not empleado.activo:
        raise unauthorized_exc

    # Caché en memoria por request para evitar consultas repetidas de permisos
    request.state.permisos_efectivos = permisos_efectivos(empleado)
    return empleado


def get_request_permisos(
    request: Request,
    current_user: Empleado = Depends(get_current_user),
) -> dict[str, list[str]]:
    cached = getattr(request.state, "permisos_efectivos", None)
    if isinstance(cached, dict):
        return cached
    resolved = permisos_efectivos(current_user)
    request.state.permisos_efectivos = resolved
    return resolved


def require_permission(modulo: str, accion: str) -> Callable[[Request, Empleado], Empleado]:
    """Dependency factory granular basada en (modulo, accion) con caché por request."""

    def _permission_checker(
        request: Request,
        current_user: Empleado = Depends(get_current_user),
    ) -> Empleado:
        efectivos = get_request_permisos(request, current_user)
        if accion not in efectivos.get(modulo, []):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Permiso requerido: '{modulo}:{accion}'.",
            )
        return current_user

    return _permission_checker


def require_roles(roles: Sequence[RolEmpleado | str]) -> Callable[[Empleado], Empleado]:
    """Dependency factory legacy por rol (mantenida por compatibilidad durante la transición)."""
    allowed = {r.value if isinstance(r, RolEmpleado) else str(r) for r in roles}

    def _role_checker(current_user: Empleado = Depends(get_current_user)) -> Empleado:
        if current_user.rol.value not in allowed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="No tiene permisos suficientes para realizar esta acción.",
            )
        return current_user

    return _role_checker
