from __future__ import annotations

from collections.abc import Sequence

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session, selectinload

from app.models.enums import RolEmpleado
from app.models.personal import Empleado, UsuarioPermiso
from app.repositories.base import BaseRepository


class UsuarioRepository(BaseRepository[Empleado]):
    """Capa de acceso a datos para administración de Usuarios y Overrides de Permisos."""

    def __init__(self, db: Session) -> None:
        super().__init__(db=db, model=Empleado)

    def get_by_id_with_permisos(self, empleado_id: int) -> Empleado | None:
        stmt = (
            select(Empleado)
            .options(selectinload(Empleado.permisos_overrides))
            .where(Empleado.id == empleado_id)
        )
        return self._db.scalar(stmt)

    def get_by_email(self, email: str) -> Empleado | None:
        stmt = select(Empleado).where(func.lower(Empleado.email) == email.lower())
        return self._db.scalar(stmt)

    def get_by_email_with_permisos(self, email: str) -> Empleado | None:
        stmt = (
            select(Empleado)
            .options(selectinload(Empleado.permisos_overrides))
            .where(func.lower(Empleado.email) == email.lower())
        )
        return self._db.scalar(stmt)

    def list_with_filters(
        self,
        *,
        rol: RolEmpleado | None = None,
        activo: bool | None = None,
        email: str | None = None,
        cine_id: int | None = None,
        solo_corporativos: bool | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> tuple[list[Empleado], int]:
        filters = []
        if rol is not None:
            filters.append(Empleado.rol == rol)
        if activo is not None:
            filters.append(Empleado.activo == activo)
        if email is not None and email.strip():
            filters.append(func.lower(Empleado.email).contains(email.strip().lower()))
        if solo_corporativos is True:
            filters.append(Empleado.cine_id.is_(None))
        elif cine_id is not None:
            filters.append(Empleado.cine_id == cine_id)

        count_stmt = select(func.count()).select_from(Empleado).where(*filters)
        total = int(self._db.scalar(count_stmt) or 0)

        items_stmt = (
            select(Empleado)
            .options(selectinload(Empleado.permisos_overrides))
            .where(*filters)
            .order_by(Empleado.id.asc())
            .limit(limit)
            .offset(offset)
        )
        items = list(self._db.scalars(items_stmt).all())
        return items, total

    def create(
        self,
        *,
        nombre: str,
        email: str,
        rol: RolEmpleado,
        password_hash: str,
        debe_cambiar_password: bool,
        cine_id: int | None = None,
        overrides: Sequence[tuple[str, str, bool]] = (),
    ) -> Empleado:
        empleado = Empleado(
            cine_id=cine_id,
            nombre=nombre,
            email=email,
            rol=rol,
            password_hash=password_hash,
            debe_cambiar_password=debe_cambiar_password,
            activo=True,
        )
        self._db.add(empleado)
        self._db.flush()

        for modulo, accion, permitido in overrides:
            self._db.add(
                UsuarioPermiso(
                    empleado_id=empleado.id,
                    modulo=modulo,
                    accion=accion,
                    permitido=permitido,
                )
            )

        self._db.commit()
        refreshed = self.get_by_id_with_permisos(empleado.id)
        return refreshed if refreshed is not None else empleado

    def update(
        self,
        empleado: Empleado,
        *,
        nombre: str | None = None,
        email: str | None = None,
        rol: RolEmpleado | None = None,
        cine_id: int | None = None,
        update_cine_id: bool = False,
    ) -> Empleado:
        if nombre is not None:
            empleado.nombre = nombre
        if email is not None:
            empleado.email = email
        if rol is not None:
            empleado.rol = rol
        if update_cine_id:
            empleado.cine_id = cine_id

        self._db.add(empleado)
        self._db.commit()
        refreshed = self.get_by_id_with_permisos(empleado.id)
        return refreshed if refreshed is not None else empleado

    def set_activo(self, empleado: Empleado, activo: bool) -> Empleado:
        empleado.activo = activo
        self._db.add(empleado)
        self._db.commit()
        refreshed = self.get_by_id_with_permisos(empleado.id)
        return refreshed if refreshed is not None else empleado

    def update_password_and_flag(
        self,
        empleado: Empleado,
        *,
        password_hash: str,
        debe_cambiar_password: bool,
    ) -> Empleado:
        empleado.password_hash = password_hash
        empleado.debe_cambiar_password = debe_cambiar_password
        self._db.add(empleado)
        self._db.commit()
        self._db.refresh(empleado)
        return empleado

    def replace_overrides(
        self,
        empleado_id: int,
        overrides: Sequence[tuple[str, str, bool]],
    ) -> Empleado:
        self._db.execute(
            delete(UsuarioPermiso).where(UsuarioPermiso.empleado_id == empleado_id)
        )
        for modulo, accion, permitido in overrides:
            self._db.add(
                UsuarioPermiso(
                    empleado_id=empleado_id,
                    modulo=modulo,
                    accion=accion,
                    permitido=permitido,
                )
            )
        self._db.commit()
        self._db.expire_all()
        refreshed = self.get_by_id_with_permisos(empleado_id)
        assert refreshed is not None
        return refreshed

    def count_active_gerentes(self) -> int:
        stmt = (
            select(func.count())
            .select_from(Empleado)
            .where(Empleado.rol == RolEmpleado.GERENTE, Empleado.activo.is_(True))
        )
        return int(self._db.scalar(stmt) or 0)

    def list_active_with_overrides(self) -> list[Empleado]:
        stmt = (
            select(Empleado)
            .options(selectinload(Empleado.permisos_overrides))
            .where(Empleado.activo.is_(True))
        )
        return list(self._db.scalars(stmt).all())
