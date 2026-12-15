from __future__ import annotations

from datetime import datetime

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.models.enums import AreaTurno, EstadoTurno
from app.models.operaciones import Cine, Sala
from app.models.personal import Empleado, Turno, turno_salas
from app.repositories.base import BaseRepository


class TurnoRepository(BaseRepository[Turno]):
    """Capa de acceso a datos para Turnos (Módulo 3 - Personal y Turnos). Sin lógica de negocio."""

    def __init__(self, db: Session) -> None:
        super().__init__(db=db, model=Turno)

    def create(
        self,
        *,
        empleado_id: int,
        cine_id: int | None,
        sala_id: int | None,
        salas_asignadas: list[Sala] | None = None,
        area: AreaTurno = AreaTurno.SALA,
        notas: str | None = None,
        fecha_inicio: datetime,
        fecha_fin: datetime,
        estado: EstadoTurno = EstadoTurno.PROGRAMADO,
    ) -> Turno:
        turno = Turno(
            empleado_id=empleado_id,
            cine_id=cine_id,
            sala_id=sala_id,
            area=area,
            notas=notas,
            fecha_inicio=fecha_inicio,
            fecha_fin=fecha_fin,
            estado=estado,
        )
        if salas_asignadas:
            turno.salas_asignadas = list(salas_asignadas)
        self._db.add(turno)
        self._db.commit()
        self._db.refresh(turno)
        return turno

    def update(self, turno: Turno) -> Turno:
        self._db.add(turno)
        self._db.commit()
        self._db.refresh(turno)
        return turno

    def has_overlapping_turno(
        self,
        *,
        empleado_id: int,
        fecha_inicio: datetime,
        fecha_fin: datetime,
        exclude_turno_id: int | None = None,
    ) -> bool:
        """Verifica si existe un turno no cancelado del empleado que solape con [fecha_inicio, fecha_fin]."""
        filters = [
            Turno.empleado_id == empleado_id,
            Turno.estado != EstadoTurno.CANCELADO,
            Turno.fecha_inicio < fecha_fin,
            Turno.fecha_fin > fecha_inicio,
        ]
        if exclude_turno_id is not None:
            filters.append(Turno.id != exclude_turno_id)

        stmt = select(func.count()).select_from(Turno).where(*filters)
        return int(self._db.scalar(stmt) or 0) > 0

    def list_with_filters(
        self,
        *,
        empleado_id: int | None = None,
        cine_id: int | None = None,
        sala_id: int | None = None,
        area: AreaTurno | None = None,
        estado: EstadoTurno | None = None,
        fecha_desde: datetime | None = None,
        fecha_hasta: datetime | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> tuple[list[Turno], int]:
        filters = []
        if empleado_id is not None:
            filters.append(Turno.empleado_id == empleado_id)
        if cine_id is not None:
            sala_ids_subq = select(Sala.id).where(Sala.cine_id == cine_id)
            filters.append(
                or_(
                    Turno.cine_id == cine_id,
                    Turno.sala_id.in_(sala_ids_subq),
                )
            )
        if sala_id is not None:
            turnos_en_sala = select(turno_salas.c.turno_id).where(turno_salas.c.sala_id == sala_id)
            filters.append(
                or_(
                    Turno.sala_id == sala_id,
                    Turno.id.in_(turnos_en_sala),
                )
            )
        if area is not None:
            filters.append(Turno.area == area)
        if estado is not None:
            filters.append(Turno.estado == estado)
        if fecha_desde is not None:
            filters.append(Turno.fecha_fin > fecha_desde)
        if fecha_hasta is not None:
            filters.append(Turno.fecha_inicio <= fecha_hasta)

        count_stmt = select(func.count()).select_from(Turno).where(*filters)
        total = int(self._db.scalar(count_stmt) or 0)

        items_stmt = (
            select(Turno)
            .where(*filters)
            .order_by(Turno.fecha_inicio.asc(), Turno.id.asc())
            .limit(limit)
            .offset(offset)
        )
        items = list(self._db.scalars(items_stmt).all())
        return items, total

    def list_by_empleado(
        self,
        empleado_id: int,
        *,
        limit: int = 50,
        offset: int = 0,
    ) -> tuple[list[Turno], int]:
        return self.list_with_filters(empleado_id=empleado_id, limit=limit, offset=offset)

    def update_estado(self, turno: Turno, nuevo_estado: EstadoTurno) -> Turno:
        turno.estado = nuevo_estado
        self._db.add(turno)
        self._db.commit()
        self._db.refresh(turno)
        return turno

    def get_empleado(self, empleado_id: int) -> Empleado | None:
        return self._db.get(Empleado, empleado_id)

    def get_sala(self, sala_id: int) -> Sala | None:
        return self._db.get(Sala, sala_id)

    def get_cine(self, cine_id: int) -> Cine | None:
        return self._db.get(Cine, cine_id)
