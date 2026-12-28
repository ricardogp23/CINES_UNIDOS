from __future__ import annotations

from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.enums import TipoActivo
from app.models.mantenimiento import Activo
from app.models.operaciones import Sala
from app.repositories.base import BaseRepository


class ActivoRepository(BaseRepository[Activo]):
    """Capa de acceso a datos para Activos (Módulo 2 - CMMS). Sin lógica de negocio."""

    def __init__(self, db: Session) -> None:
        super().__init__(db=db, model=Activo)

    def create(
        self,
        *,
        sala_id: int,
        tipo: TipoActivo,
        modelo: str,
        horas_uso: int,
        proximo_mantenimiento: datetime | None,
    ) -> Activo:
        activo = Activo(
            sala_id=sala_id,
            tipo=tipo,
            modelo=modelo,
            horas_uso=horas_uso,
            proximo_mantenimiento=proximo_mantenimiento,
        )
        self._db.add(activo)
        self._db.commit()
        self._db.refresh(activo)
        return activo

    def list_by_sala(
        self,
        *,
        cine_id: int | None = None,
        sala_id: int | None = None,
        tipo: TipoActivo | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> tuple[list[Activo], int]:
        filters = []
        if cine_id is not None:
            filters.append(Sala.cine_id == cine_id)
        if sala_id is not None:
            filters.append(Activo.sala_id == sala_id)
        if tipo is not None:
            filters.append(Activo.tipo == tipo)

        if cine_id is not None:
            count_stmt = (
                select(func.count())
                .select_from(Activo)
                .join(Sala, Activo.sala_id == Sala.id)
                .where(*filters)
            )
            items_stmt = (
                select(Activo)
                .join(Sala, Activo.sala_id == Sala.id)
                .where(*filters)
                .order_by(Activo.sala_id.asc(), Activo.id.asc())
                .limit(limit)
                .offset(offset)
            )
        else:
            count_stmt = select(func.count()).select_from(Activo).where(*filters)
            items_stmt = (
                select(Activo)
                .where(*filters)
                .order_by(Activo.sala_id.asc(), Activo.id.asc())
                .limit(limit)
                .offset(offset)
            )

        total = int(self._db.scalar(count_stmt) or 0)
        items = list(self._db.scalars(items_stmt).all())
        return items, total

    def update(
        self,
        activo: Activo,
        *,
        tipo: TipoActivo | None = None,
        modelo: str | None = None,
        horas_uso: int | None = None,
        proximo_mantenimiento: datetime | None = None,
        update_proximo_mantenimiento: bool = False,
    ) -> Activo:
        if tipo is not None:
            activo.tipo = tipo
        if modelo is not None:
            activo.modelo = modelo
        if horas_uso is not None:
            activo.horas_uso = horas_uso
        if update_proximo_mantenimiento:
            activo.proximo_mantenimiento = proximo_mantenimiento

        self._db.add(activo)
        self._db.commit()
        self._db.refresh(activo)
        return activo

    def list_proximos_mantenimiento(
        self,
        *,
        desde: datetime,
        hasta: datetime,
        cine_id: int | None = None,
    ) -> list[Activo]:
        stmt = select(Activo)
        if cine_id is not None:
            stmt = stmt.join(Sala, Activo.sala_id == Sala.id).where(Sala.cine_id == cine_id)
        stmt = stmt.where(
            Activo.proximo_mantenimiento.is_not(None),
            Activo.proximo_mantenimiento >= desde,
            Activo.proximo_mantenimiento <= hasta,
        ).order_by(Activo.proximo_mantenimiento.asc(), Activo.id.asc())
        return list(self._db.scalars(stmt).all())

    def list_vencidos_o_proximos(
        self,
        *,
        hasta: datetime,
        cine_id: int | None = None,
    ) -> list[Activo]:
        stmt = select(Activo)
        if cine_id is not None:
            stmt = stmt.join(Sala, Activo.sala_id == Sala.id).where(Sala.cine_id == cine_id)
        stmt = stmt.where(
            Activo.proximo_mantenimiento.is_not(None),
            Activo.proximo_mantenimiento <= hasta,
        ).order_by(Activo.proximo_mantenimiento.asc(), Activo.id.asc())
        return list(self._db.scalars(stmt).all())

    def get_sala(self, sala_id: int) -> Sala | None:
        return self._db.get(Sala, sala_id)
