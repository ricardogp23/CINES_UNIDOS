from __future__ import annotations

from datetime import datetime

from sqlalchemy import exists, func, or_, select
from sqlalchemy.orm import Session

from app.models.enums import EstadoTurno, RolEmpleado
from app.models.operaciones import Sala
from app.models.personal import Empleado, Turno
from app.repositories.base import BaseRepository


class EmpleadoRepository(BaseRepository[Empleado]):
    """Capa de acceso a datos para Empleados (Módulo 3 - Personal y Turnos). Sin lógica de negocio."""

    def __init__(self, db: Session) -> None:
        super().__init__(db=db, model=Empleado)

    def create(
        self,
        *,
        nombre: str,
        email: str,
        rol: RolEmpleado,
        cine_id: int | None = None,
        password_hash: str | None = None,
        activo: bool = True,
    ) -> Empleado:
        empleado = Empleado(
            cine_id=cine_id,
            nombre=nombre,
            email=email,
            rol=rol,
            password_hash=password_hash,
            activo=activo,
        )
        self._db.add(empleado)
        self._db.commit()
        self._db.refresh(empleado)
        return empleado

    def get_by_email(self, email: str) -> Empleado | None:
        stmt = select(Empleado).where(func.lower(Empleado.email) == email.lower())
        return self._db.scalar(stmt)

    def list_with_filters(
        self,
        *,
        rol: RolEmpleado | None = None,
        activo: bool | None = None,
        cine_id: int | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> tuple[list[Empleado], int]:
        filters = []
        if rol is not None:
            filters.append(Empleado.rol == rol)
        if activo is not None:
            filters.append(Empleado.activo == activo)
        if cine_id is not None:
            cine_subq = (
                select(Turno.id)
                .join(Sala, Turno.sala_id == Sala.id)
                .where(Turno.empleado_id == Empleado.id, Sala.cine_id == cine_id)
            )
            filters.append(or_(Empleado.cine_id == cine_id, exists(cine_subq)))

        count_stmt = select(func.count()).select_from(Empleado).where(*filters)
        total = int(self._db.scalar(count_stmt) or 0)

        items_stmt = (
            select(Empleado)
            .where(*filters)
            .order_by(Empleado.id.asc())
            .limit(limit)
            .offset(offset)
        )
        items = list(self._db.scalars(items_stmt).all())
        return items, total

    def update(
        self,
        empleado: Empleado,
        *,
        nombre: str | None = None,
        email: str | None = None,
        rol: RolEmpleado | None = None,
        activo: bool | None = None,
        cine_id: int | None = None,
        update_cine_id: bool = False,
    ) -> Empleado:
        if nombre is not None:
            empleado.nombre = nombre
        if email is not None:
            empleado.email = email
        if rol is not None:
            empleado.rol = rol
        if activo is not None:
            empleado.activo = activo
        if update_cine_id:
            empleado.cine_id = cine_id

        self._db.add(empleado)
        self._db.commit()
        self._db.refresh(empleado)
        return empleado

    def deactivate(self, empleado: Empleado) -> Empleado:
        empleado.activo = False
        self._db.add(empleado)
        self._db.commit()
        self._db.refresh(empleado)
        return empleado

    def update_password_hash(self, empleado: Empleado, password_hash: str) -> Empleado:
        empleado.password_hash = password_hash
        self._db.add(empleado)
        self._db.commit()
        self._db.refresh(empleado)
        return empleado

    def list_disponibles(
        self,
        *,
        fecha_inicio: datetime,
        fecha_fin: datetime,
        rol: RolEmpleado | None = None,
        cine_id: int | None = None,
    ) -> list[Empleado]:
        """Devuelve empleados activos (y opcionalmente con rol/sede) sin turnos solapados en el rango."""
        overlap_subq = select(Turno.id).where(
            Turno.empleado_id == Empleado.id,
            Turno.estado != EstadoTurno.CANCELADO,
            Turno.fecha_inicio < fecha_fin,
            Turno.fecha_fin > fecha_inicio,
        )

        filters = [
            Empleado.activo.is_(True),
            ~exists(overlap_subq),
        ]
        if rol is not None:
            filters.append(Empleado.rol == rol)
        if cine_id is not None:
            cine_turnos_subq = (
                select(Turno.id)
                .join(Sala, Turno.sala_id == Sala.id)
                .where(Turno.empleado_id == Empleado.id, Sala.cine_id == cine_id)
            )
            filters.append(
                or_(
                    Empleado.cine_id == cine_id,
                    Empleado.cine_id.is_(None),
                    exists(cine_turnos_subq),
                )
            )

        stmt = select(Empleado).where(*filters).order_by(Empleado.nombre.asc(), Empleado.id.asc())
        return list(self._db.scalars(stmt).all())
