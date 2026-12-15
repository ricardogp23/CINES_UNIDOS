from __future__ import annotations

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.core.permisos import permisos_efectivos
from app.core.security import create_access_token, hash_password, verify_password
from app.models.personal import Empleado
from app.repositories.empleado_repository import EmpleadoRepository
from app.repositories.usuario_repository import UsuarioRepository
from app.schemas.auth import (
    CambiarPasswordObligatorioRequest,
    CambiarPasswordRequest,
    LoginRequest,
    TokenResponse,
)


class AuthService:
    """Capa de servicio para autenticación JWT y gestión de contraseñas."""

    def __init__(
        self,
        repository: EmpleadoRepository,
        usuario_repository: UsuarioRepository,
    ) -> None:
        self._repository = repository
        self._usuario_repository = usuario_repository

    @classmethod
    def from_session(cls, db: Session) -> AuthService:
        return cls(
            repository=EmpleadoRepository(db),
            usuario_repository=UsuarioRepository(db),
        )

    def login(self, payload: LoginRequest) -> TokenResponse:
        email_normalizado = str(payload.email).strip().lower()
        empleado = self._repository.get_by_email(email_normalizado)

        if (
            empleado is None
            or not empleado.activo
            or not empleado.password_hash
            or not verify_password(payload.password, empleado.password_hash)
        ):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Credenciales inválidas",
                headers={"WWW-Authenticate": "Bearer"},
            )

        empleado_con_permisos = self._usuario_repository.get_by_id_with_permisos(empleado.id)
        efectivos = permisos_efectivos(empleado_con_permisos or empleado)

        token = create_access_token(
            subject=str(empleado.id),
            rol=empleado.rol.value,
        )
        return TokenResponse(
            access_token=token,
            token_type="bearer",
            rol=empleado.rol,
            nombre=empleado.nombre,
            debe_cambiar_password=empleado.debe_cambiar_password,
            permisos_efectivos=efectivos,
        )

    def cambiar_password(
        self,
        empleado: Empleado,
        payload: CambiarPasswordRequest,
    ) -> dict[str, str]:
        if not empleado.password_hash or not verify_password(
            payload.password_actual,
            empleado.password_hash,
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="La contraseña actual es incorrecta.",
            )

        nuevo_hash = hash_password(payload.password_nueva)
        self._usuario_repository.update_password_and_flag(
            empleado,
            password_hash=nuevo_hash,
            debe_cambiar_password=False,
        )
        return {"message": "Contraseña actualizada correctamente."}

    def cambiar_password_obligatorio(
        self,
        empleado: Empleado,
        payload: CambiarPasswordObligatorioRequest,
    ) -> dict[str, str]:
        if not empleado.debe_cambiar_password:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="El usuario no tiene pendiente un cambio obligatorio de contraseña.",
            )

        nuevo_hash = hash_password(payload.password_nueva)
        self._usuario_repository.update_password_and_flag(
            empleado,
            password_hash=nuevo_hash,
            debe_cambiar_password=False,
        )
        return {"message": "Contraseña obligatoria actualizada correctamente."}
