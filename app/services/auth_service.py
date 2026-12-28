from __future__ import annotations

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import invalidate_auth_cache
from app.core.permisos import permisos_efectivos
from app.core.security import create_access_token, hash_password, verify_password
from app.models.operaciones import Cine
from app.models.personal import Empleado
from app.repositories.empleado_repository import EmpleadoRepository
from app.repositories.usuario_repository import UsuarioRepository
from app.schemas.auth import (
    AuthMeResponse,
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
        db: Session,
    ) -> None:
        self._repository = repository
        self._usuario_repository = usuario_repository
        self._db = db

    @classmethod
    def from_session(cls, db: Session) -> AuthService:
        return cls(
            repository=EmpleadoRepository(db),
            usuario_repository=UsuarioRepository(db),
            db=db,
        )

    def _get_cine_nombre(self, cine_id: int | None) -> str | None:
        if cine_id is None:
            return None
        cine = self._db.get(Cine, cine_id)
        return cine.nombre if cine is not None else None

    def login(self, payload: LoginRequest) -> TokenResponse:
        email_normalizado = str(payload.email).strip().lower()
        # Una sola consulta con precarga selectin de permisos (usa ix_empleados_lower_email)
        empleado = self._usuario_repository.get_by_email_with_permisos(email_normalizado)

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

        efectivos = permisos_efectivos(empleado)
        cine_nombre = self._get_cine_nombre(empleado.cine_id)

        token = create_access_token(
            subject=str(empleado.id),
            rol=empleado.rol.value,
        )
        return TokenResponse(
            access_token=token,
            token_type="bearer",
            rol=empleado.rol,
            nombre=empleado.nombre,
            cine_id=empleado.cine_id,
            cine_nombre=cine_nombre,
            debe_cambiar_password=empleado.debe_cambiar_password,
            permisos_efectivos=efectivos,
        )

    def me(self, current_user: Empleado) -> AuthMeResponse:
        emp = self._usuario_repository.get_by_id_with_permisos(current_user.id)
        target = emp if emp is not None else current_user
        return AuthMeResponse(
            id=target.id,
            nombre=target.nombre,
            email=target.email,
            rol=target.rol,
            cine_id=target.cine_id,
            cine_nombre=self._get_cine_nombre(target.cine_id),
            debe_cambiar_password=target.debe_cambiar_password,
            permisos_efectivos=permisos_efectivos(target),
        )

    def cambiar_password(
        self,
        empleado: Empleado,
        payload: CambiarPasswordRequest,
    ) -> dict[str, str]:
        emp_db = self._usuario_repository.get_by_id_with_permisos(empleado.id)
        if emp_db is None or not emp_db.password_hash or not verify_password(
            payload.password_actual,
            emp_db.password_hash,
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="La contraseña actual es incorrecta.",
            )

        nuevo_hash = hash_password(payload.password_nueva)
        self._usuario_repository.update_password_and_flag(
            emp_db,
            password_hash=nuevo_hash,
            debe_cambiar_password=False,
        )
        invalidate_auth_cache(emp_db.id)
        return {"message": "Contraseña actualizada correctamente."}

    def cambiar_password_obligatorio(
        self,
        empleado: Empleado,
        payload: CambiarPasswordObligatorioRequest,
    ) -> dict[str, str]:
        emp_db = self._usuario_repository.get_by_id_with_permisos(empleado.id)
        if emp_db is None or not emp_db.debe_cambiar_password:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="El usuario no tiene pendiente un cambio obligatorio de contraseña.",
            )

        nuevo_hash = hash_password(payload.password_nueva)
        self._usuario_repository.update_password_and_flag(
            emp_db,
            password_hash=nuevo_hash,
            debe_cambiar_password=False,
        )
        invalidate_auth_cache(emp_db.id)
        return {"message": "Contraseña obligatoria actualizada correctamente."}
