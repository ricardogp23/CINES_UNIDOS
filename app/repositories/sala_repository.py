from __future__ import annotations

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, joinedload

from app.models.operaciones import Cine, Sala
from app.repositories.base import BaseRepository


class SalaRepository(BaseRepository[Sala]):
    """Repositorio exclusivo para consultas y persistencia de Salas."""

    def __init__(self, db: Session) -> None:
        super().__init__(db=db, model=Sala)

    def get_cine(self, cine_id: int) -> Cine | None:
        return self._db.get(Cine, cine_id)

    def get_by_id_with_cine(self, sala_id: int) -> Sala | None:
        stmt = (
            select(Sala)
            .options(joinedload(Sala.cine))
            .where(Sala.id == sala_id)
        )
        return self._db.scalar(stmt)

    def get_by_cine_and_nombre(
        self,
        cine_id: int,
        nombre: str,
        *,
        exclude_sala_id: int | None = None,
    ) -> Sala | None:
        stmt = select(Sala).where(
            Sala.cine_id == cine_id,
            func.lower(Sala.nombre) == nombre.strip().lower(),
        )
        if exclude_sala_id is not None:
            stmt = stmt.where(Sala.id != exclude_sala_id)
        return self._db.scalar(stmt)

    def list_salas(
        self,
        *,
        cine_id: int | None = None,
        activa: bool | None = None,
        q: str | None = None,
        limit: int = 200,
        offset: int = 0,
    ) -> tuple[list[Sala], int]:
        filters = []
        if cine_id is not None:
            filters.append(Sala.cine_id == cine_id)
        if activa is not None:
            filters.append(Sala.activa == activa)
        if q:
            patron = f"%{q.strip()}%"
            filters.append(
                or_(
                    Sala.nombre.ilike(patron),
                    Cine.nombre.ilike(patron),
                    Cine.ciudad.ilike(patron),
                )
            )

        count_stmt = (
            select(func.count())
            .select_from(Sala)
            .join(Cine, Sala.cine_id == Cine.id)
            .where(*filters)
        )
        total = int(self._db.scalar(count_stmt) or 0)

        items_stmt = (
            select(Sala)
            .join(Cine, Sala.cine_id == Cine.id)
            .options(joinedload(Sala.cine))
            .where(*filters)
            .order_by(Cine.ciudad.asc(), Cine.nombre.asc(), Sala.id.asc())
            .limit(limit)
            .offset(offset)
        )
        items = list(self._db.scalars(items_stmt).all())
        return items, total

    def create_sala(
        self,
        *,
        cine_id: int,
        nombre: str,
        capacidad: int,
        activa: bool = True,
        vista_screen_number: str | None = None,
    ) -> Sala:
        sala = Sala(
            cine_id=cine_id,
            nombre=nombre,
            capacidad=capacidad,
            activa=activa,
            vista_screen_number=vista_screen_number,
        )
        self._db.add(sala)
        self._db.commit()
        created = self.get_by_id_with_cine(sala.id)
        if created is None:
            raise RuntimeError("No se pudo recuperar la sala creada.")
        return created

    def update_sala(
        self,
        sala: Sala,
        *,
        cine_id: int | None = None,
        nombre: str | None = None,
        capacidad: int | None = None,
        activa: bool | None = None,
        vista_screen_number: str | None = None,
    ) -> Sala:
        if cine_id is not None:
            sala.cine_id = cine_id
        if nombre is not None:
            sala.nombre = nombre
        if capacidad is not None:
            sala.capacidad = capacidad
        if activa is not None:
            sala.activa = activa
        if vista_screen_number is not None:
            sala.vista_screen_number = vista_screen_number.strip() or None
        self._db.add(sala)
        self._db.commit()
        updated = self.get_by_id_with_cine(sala.id)
        if updated is None:
            raise RuntimeError("No se pudo recuperar la sala actualizada.")
        return updated
