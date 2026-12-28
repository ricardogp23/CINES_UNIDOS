from __future__ import annotations

from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.enums import EstadoOrdenTrabajo
from app.models.mantenimiento import Activo, OrdenDeTrabajo
from app.models.operaciones import Sala
from app.models.personal import Empleado
from app.repositories.base import BaseRepository


class OrdenTrabajoRepository(BaseRepository[OrdenDeTrabajo]):
    """Capa de acceso a datos para Órdenes de Trabajo (Módulo 2 - CMMS). Sin lógica de negocio."""

    def __init__(self, db: Session) -> None:
        super().__init__(db=db, model=OrdenDeTrabajo)

    def list_with_filters(
        self,
        *,
        cine_id: int | None = None,
        estado: EstadoOrdenTrabajo | None = None,
        activo_id: int | None = None,
        tecnico_id: int | None = None,
        fecha_desde: datetime | None = None,
        fecha_hasta: datetime | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> tuple[list[OrdenDeTrabajo], int]:
        filters = []
        if cine_id is not None:
            filters.append(Sala.cine_id == cine_id)
        if estado is not None:
            filters.append(OrdenDeTrabajo.estado == estado)
        if activo_id is not None:
            filters.append(OrdenDeTrabajo.activo_id == activo_id)
        if tecnico_id is not None:
            filters.append(OrdenDeTrabajo.tecnico_id == tecnico_id)
        if fecha_desde is not None:
            filters.append(OrdenDeTrabajo.fecha_programada >= fecha_desde)
        if fecha_hasta is not None:
            filters.append(OrdenDeTrabajo.fecha_programada <= fecha_hasta)

        if cine_id is not None:
            count_stmt = (
                select(func.count())
                .select_from(OrdenDeTrabajo)
                .join(Activo, OrdenDeTrabajo.activo_id == Activo.id)
                .join(Sala, Activo.sala_id == Sala.id)
                .where(*filters)
            )
            items_stmt = (
                select(OrdenDeTrabajo)
                .join(Activo, OrdenDeTrabajo.activo_id == Activo.id)
                .join(Sala, Activo.sala_id == Sala.id)
                .where(*filters)
                .order_by(OrdenDeTrabajo.fecha_programada.desc(), OrdenDeTrabajo.id.desc())
                .limit(limit)
                .offset(offset)
            )
        else:
            count_stmt = select(func.count()).select_from(OrdenDeTrabajo).where(*filters)
            items_stmt = (
                select(OrdenDeTrabajo)
                .where(*filters)
                .order_by(OrdenDeTrabajo.fecha_programada.desc(), OrdenDeTrabajo.id.desc())
                .limit(limit)
                .offset(offset)
            )

        total = int(self._db.scalar(count_stmt) or 0)
        items = list(self._db.scalars(items_stmt).all())
        return items, total

    def assign_tecnico(
        self,
        orden: OrdenDeTrabajo,
        *,
        tecnico_id: int,
        nuevo_estado: EstadoOrdenTrabajo,
    ) -> OrdenDeTrabajo:
        orden.tecnico_id = tecnico_id
        orden.estado = nuevo_estado
        self._db.add(orden)
        self._db.commit()
        self._db.refresh(orden)
        return orden

    def update_estado(
        self,
        orden: OrdenDeTrabajo,
        *,
        nuevo_estado: EstadoOrdenTrabajo,
        descripcion: str | None = None,
        commit: bool = True,
    ) -> OrdenDeTrabajo:
        orden.estado = nuevo_estado
        if descripcion is not None:
            orden.descripcion = descripcion
        self._db.add(orden)
        if commit:
            self._db.commit()
            self._db.refresh(orden)
        else:
            self._db.flush()
        return orden

    def has_pending_preventiva(self, activo_id: int) -> bool:
        stmt = (
            select(func.count())
            .select_from(OrdenDeTrabajo)
            .where(
                OrdenDeTrabajo.activo_id == activo_id,
                OrdenDeTrabajo.incidencia_id.is_(None),
                OrdenDeTrabajo.estado == EstadoOrdenTrabajo.PENDIENTE,
            )
        )
        return int(self._db.scalar(stmt) or 0) > 0

    def create_preventiva(
        self,
        *,
        activo_id: int,
        descripcion: str,
        fecha_programada: datetime,
        commit: bool = False,
    ) -> OrdenDeTrabajo:
        orden = OrdenDeTrabajo(
            activo_id=activo_id,
            incidencia_id=None,
            tecnico_id=None,
            descripcion=descripcion,
            estado=EstadoOrdenTrabajo.PENDIENTE,
            fecha_programada=fecha_programada,
        )
        self._db.add(orden)
        if commit:
            self._db.commit()
            self._db.refresh(orden)
        else:
            self._db.flush()
        return orden

    def get_empleado(self, empleado_id: int) -> Empleado | None:
        return self._db.get(Empleado, empleado_id)

    def get_activo(self, activo_id: int) -> Activo | None:
        return self._db.get(Activo, activo_id)

    def update_activo_mantenimiento(
        self,
        activo: Activo,
        *,
        horas_uso: int,
        proximo_mantenimiento: datetime,
    ) -> Activo:
        activo.horas_uso = horas_uso
        activo.proximo_mantenimiento = proximo_mantenimiento
        self._db.add(activo)
        self._db.flush()
        return activo

    def commit(self) -> None:
        self._db.commit()

    def refresh(self, orden: OrdenDeTrabajo) -> None:
        self._db.refresh(orden)
