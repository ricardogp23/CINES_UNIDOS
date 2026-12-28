from __future__ import annotations

import secrets
import string

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import invalidate_auth_cache
from app.core.permisos import (
    permisos_efectivos,
    tiene_permiso,
    validar_permiso_en_catalogo,
)
from app.core.security import hash_password
from app.models.enums import RolEmpleado
from app.models.operaciones import Cine
from app.models.personal import Empleado, UsuarioPermiso
from app.repositories.usuario_repository import UsuarioRepository
from app.schemas.common import PaginatedResponse
from app.schemas.usuarios import (
    PermisoOverrideInput,
    PermisoOverrideRead,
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


def _generar_password_temporal(longitud: int = 12) -> str:
    alphabet = string.ascii_letters + string.digits + "!@#$"
    return "".join(secrets.choice(alphabet) for _ in range(longitud))


class UsuarioService:
    """Capa de servicio para administración de cuentas y permisos granulares."""

    def __init__(self, repository: UsuarioRepository) -> None:
        self._repository = repository

    @classmethod
    def from_session(cls, db: Session) -> UsuarioService:
        return cls(repository=UsuarioRepository(db))

    @staticmethod
    def _validate_and_dedupe_overrides(
        items: list[PermisoOverrideInput],
    ) -> list[tuple[str, str, bool]]:
        deduped: dict[tuple[str, str], bool] = {}
        for item in items:
            modulo = item.modulo.strip().lower()
            accion = item.accion.strip().lower()
            if not validar_permiso_en_catalogo(modulo, accion):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Permiso inválido fuera del catálogo: '{modulo}:{accion}'.",
                )
            deduped[(modulo, accion)] = item.permitido
        return [(m, a, p) for (m, a), p in deduped.items()]

    def _to_detalle(self, empleado: Empleado) -> UsuarioDetalleRead:
        return UsuarioDetalleRead(
            id=empleado.id,
            cine_id=empleado.cine_id,
            nombre=empleado.nombre,
            email=empleado.email,
            rol=empleado.rol,
            activo=empleado.activo,
            debe_cambiar_password=empleado.debe_cambiar_password,
            permisos_efectivos=permisos_efectivos(empleado),
            overrides=[PermisoOverrideRead.model_validate(o) for o in empleado.permisos_overrides],
        )

    def _validar_cine_existe(self, cine_id: int | None) -> None:
        if cine_id is None:
            return
        db = self._repository._db
        if db.get(Cine, cine_id) is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Sede {cine_id} no encontrada.",
            )

    def crear_usuario(self, payload: UsuarioCreate) -> UsuarioCreateResponse:
        email_norm = payload.email.strip().lower()
        if self._repository.get_by_email(email_norm) is not None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Ya existe un usuario con el email '{email_norm}'.",
            )

        self._validar_cine_existe(payload.cine_id)

        overrides = self._validate_and_dedupe_overrides(payload.permisos)
        password_temporal: str | None = None
        if payload.password:
            plain_pwd = payload.password
            debe_cambiar = False
        else:
            password_temporal = _generar_password_temporal()
            plain_pwd = password_temporal
            debe_cambiar = True

        creado = self._repository.create(
            nombre=payload.nombre.strip(),
            email=email_norm,
            rol=payload.rol,
            password_hash=hash_password(plain_pwd),
            debe_cambiar_password=debe_cambiar,
            cine_id=payload.cine_id,
            overrides=overrides,
        )
        return UsuarioCreateResponse(
            id=creado.id,
            cine_id=creado.cine_id,
            nombre=creado.nombre,
            email=creado.email,
            rol=creado.rol,
            activo=creado.activo,
            debe_cambiar_password=creado.debe_cambiar_password,
            password_temporal=password_temporal,
            permisos_efectivos=permisos_efectivos(creado),
        )

    def listar_usuarios(
        self,
        *,
        rol: RolEmpleado | None = None,
        activo: bool | None = None,
        email: str | None = None,
        cine_id: int | None = None,
        solo_corporativos: bool | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> PaginatedResponse[UsuarioRead]:
        usuarios, total = self._repository.list_with_filters(
            rol=rol,
            activo=activo,
            email=email,
            cine_id=cine_id,
            solo_corporativos=solo_corporativos,
            limit=limit,
            offset=offset,
        )
        return PaginatedResponse[UsuarioRead](
            total=total,
            limit=limit,
            offset=offset,
            items=[UsuarioRead.model_validate(u) for u in usuarios],
        )

    def obtener_usuario(self, usuario_id: int) -> UsuarioDetalleRead:
        empleado = self._repository.get_by_id_with_permisos(usuario_id)
        if empleado is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Usuario {usuario_id} no encontrado.",
            )
        return self._to_detalle(empleado)

    def actualizar_usuario(
        self,
        usuario_id: int,
        payload: UsuarioUpdate,
    ) -> UsuarioDetalleRead:
        empleado = self._repository.get_by_id_with_permisos(usuario_id)
        if empleado is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Usuario {usuario_id} no encontrado.",
            )

        email_norm: str | None = None
        if payload.email is not None:
            email_norm = payload.email.strip().lower()
            existente = self._repository.get_by_email(email_norm)
            if existente is not None and existente.id != empleado.id:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Ya existe otro usuario con el email '{email_norm}'.",
                )

        if (
            payload.rol is not None
            and empleado.rol == RolEmpleado.GERENTE
            and payload.rol != RolEmpleado.GERENTE
            and empleado.activo
            and self._repository.count_active_gerentes() <= 1
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="No se puede cambiar el rol del último gerente activo del sistema.",
            )

        if "cine_id" in payload.model_fields_set:
            self._validar_cine_existe(payload.cine_id)

        actualizado = self._repository.update(
            empleado,
            nombre=payload.nombre.strip() if payload.nombre is not None else None,
            email=email_norm,
            rol=payload.rol,
            cine_id=payload.cine_id,
            update_cine_id="cine_id" in payload.model_fields_set,
        )
        invalidate_auth_cache(actualizado.id)
        return self._to_detalle(actualizado)

    def cambiar_estado_activo(
        self,
        usuario_id: int,
        payload: UsuarioEstadoUpdate,
        *,
        actor: Empleado,
    ) -> UsuarioRead:
        empleado = self._repository.get_by_id_with_permisos(usuario_id)
        if empleado is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Usuario {usuario_id} no encontrado.",
            )

        if not payload.activo:
            if empleado.id == actor.id:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="No puede desactivar su propia cuenta.",
                )
            if (
                empleado.rol == RolEmpleado.GERENTE
                and empleado.activo
                and self._repository.count_active_gerentes() <= 1
            ):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="No se puede desactivar al último gerente activo del sistema.",
                )

        actualizado = self._repository.set_activo(empleado, payload.activo)
        invalidate_auth_cache(actualizado.id)
        return UsuarioRead.model_validate(actualizado)

    def resetear_password(self, usuario_id: int) -> ResetPasswordResponse:
        empleado = self._repository.get_by_id_with_permisos(usuario_id)
        if empleado is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Usuario {usuario_id} no encontrado.",
            )

        temporal = _generar_password_temporal()
        self._repository.update_password_and_flag(
            empleado,
            password_hash=hash_password(temporal),
            debe_cambiar_password=True,
        )
        invalidate_auth_cache(empleado.id)
        return ResetPasswordResponse(
            empleado_id=empleado.id,
            email=empleado.email,
            password_temporal=temporal,
            debe_cambiar_password=True,
        )

    def obtener_permisos(self, usuario_id: int) -> UsuarioPermisosRead:
        empleado = self._repository.get_by_id_with_permisos(usuario_id)
        if empleado is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Usuario {usuario_id} no encontrado.",
            )
        return UsuarioPermisosRead(
            empleado_id=empleado.id,
            rol=empleado.rol,
            permisos_efectivos=permisos_efectivos(empleado),
            overrides=[PermisoOverrideRead.model_validate(o) for o in empleado.permisos_overrides],
        )

    def actualizar_permisos(
        self,
        usuario_id: int,
        payload: UsuarioPermisosUpdate,
    ) -> UsuarioPermisosRead:
        empleado = self._repository.get_by_id_with_permisos(usuario_id)
        if empleado is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Usuario {usuario_id} no encontrado.",
            )

        overrides = self._validate_and_dedupe_overrides(payload.overrides)

        # Validar que no se revoque 'usuarios:admin' al último usuario activo que lo posee
        simulados = [
            UsuarioPermiso(
                empleado_id=empleado.id,
                modulo=m,
                accion=a,
                permitido=p,
            )
            for m, a, p in overrides
        ]
        tenia_admin = tiene_permiso(empleado, "usuarios", "admin")
        tendra_admin = tiene_permiso(empleado, "usuarios", "admin", overrides=simulados)
        if empleado.activo and tenia_admin and not tendra_admin:
            activos = self._repository.list_active_with_overrides()
            otros_con_admin = sum(
                1
                for u in activos
                if u.id != empleado.id and tiene_permiso(u, "usuarios", "admin")
            )
            if otros_con_admin == 0:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="No se puede revocar el permiso 'usuarios:admin' al último administrador activo.",
                )

        actualizado = self._repository.replace_overrides(empleado.id, overrides)
        invalidate_auth_cache(actualizado.id)
        return UsuarioPermisosRead(
            empleado_id=actualizado.id,
            rol=actualizado.rol,
            permisos_efectivos=permisos_efectivos(actualizado),
            overrides=[PermisoOverrideRead.model_validate(o) for o in actualizado.permisos_overrides],
        )
