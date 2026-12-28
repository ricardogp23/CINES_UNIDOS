from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models.personal import Empleado
from app.schemas.auth import (
    AuthMeResponse,
    CambiarPasswordObligatorioRequest,
    CambiarPasswordRequest,
    LoginRequest,
    TokenResponse,
)
from app.services.auth_service import AuthService

router = APIRouter(prefix="/auth", tags=["Autenticación y RBAC (Cines Unidos)"])


def get_auth_service(db: Session = Depends(get_db)) -> AuthService:
    return AuthService.from_session(db)


@router.get(
    "/me",
    response_model=AuthMeResponse,
    status_code=status.HTTP_200_OK,
)
def obtener_sesion_actual(
    current_user: Empleado = Depends(get_current_user),
    service: AuthService = Depends(get_auth_service),
) -> AuthMeResponse:
    """Devuelve el perfil actualizado, sede asignada (o corporativo) y permisos efectivos del usuario."""
    return service.me(current_user)


@router.post(
    "/login",
    response_model=TokenResponse,
    status_code=status.HTTP_200_OK,
)
def login(
    payload: LoginRequest,
    service: AuthService = Depends(get_auth_service),
) -> TokenResponse:
    """Autentica un empleado activo con email/password y retorna JWT HS256 + flag debe_cambiar_password."""
    return service.login(payload)


@router.post(
    "/cambiar-password",
    status_code=status.HTTP_200_OK,
)
def cambiar_password(
    payload: CambiarPasswordRequest,
    current_user: Empleado = Depends(get_current_user),
    service: AuthService = Depends(get_auth_service),
) -> dict[str, str]:
    """Permite al empleado autenticado cambiar su contraseña validando la actual."""
    return service.cambiar_password(current_user, payload)


@router.post(
    "/cambiar-password-obligatorio",
    status_code=status.HTTP_200_OK,
)
def cambiar_password_obligatorio(
    payload: CambiarPasswordObligatorioRequest,
    current_user: Empleado = Depends(get_current_user),
    service: AuthService = Depends(get_auth_service),
) -> dict[str, str]:
    """Completa el cambio obligatorio cuando debe_cambiar_password=True."""
    return service.cambiar_password_obligatorio(current_user, payload)
