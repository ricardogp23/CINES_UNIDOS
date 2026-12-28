from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.inventario import Producto
from app.models.operaciones import Cine, Sala
from app.repositories.base import BaseRepository


class SedeRepository(BaseRepository[Cine]):
    """Capa de acceso a datos para Sedes (Cines Unidos). Sin lógica de negocio."""

    def __init__(self, db: Session) -> None:
        super().__init__(db=db, model=Cine)

    def get_by_codigo_externo(self, codigo_externo: str) -> Cine | None:
        stmt = select(Cine).where(Cine.codigo_externo == codigo_externo)
        return self._db.scalar(stmt)

    def create(
        self,
        *,
        nombre: str,
        ciudad: str,
        codigo_externo: str | None = None,
        direccion: str | None = None,
        foto_url: str | None = None,
        activo: bool = True,
    ) -> Cine:
        sede = Cine(
            codigo_externo=codigo_externo,
            nombre=nombre,
            ciudad=ciudad,
            direccion=direccion,
            foto_url=foto_url,
            activo=activo,
        )
        self._db.add(sede)
        self._db.commit()
        self._db.refresh(sede)
        return sede

    def list_with_filters(
        self,
        *,
        ciudad: str | None = None,
        activo: bool | None = None,
        cine_id: int | None = None,
        limit: int = 100,
        offset: int = 0,
    ) -> tuple[list[Cine], int]:
        filters = []
        if cine_id is not None:
            filters.append(Cine.id == cine_id)
        if ciudad is not None:
            filters.append(func.lower(Cine.ciudad) == ciudad.lower())
        if activo is not None:
            filters.append(Cine.activo == activo)

        count_stmt = select(func.count()).select_from(Cine).where(*filters)
        total = int(self._db.scalar(count_stmt) or 0)

        items_stmt = (
            select(Cine)
            .where(*filters)
            .order_by(Cine.ciudad.asc(), Cine.nombre.asc())
            .limit(limit)
            .offset(offset)
        )
        items = list(self._db.scalars(items_stmt).all())
        return items, total

    def count_salas(self, cine_id: int) -> int:
        stmt = (
            select(func.count())
            .select_from(Sala)
            .where(Sala.cine_id == cine_id, Sala.activa.is_(True))
        )
        return int(self._db.scalar(stmt) or 0)

    def list_salas(self, cine_id: int) -> list[Sala]:
        stmt = select(Sala).where(Sala.cine_id == cine_id).order_by(Sala.id.asc())
        return list(self._db.scalars(stmt).all())

    def get_sala(self, cine_id: int, sala_id: int) -> Sala | None:
        stmt = select(Sala).where(Sala.cine_id == cine_id, Sala.id == sala_id)
        return self._db.scalar(stmt)

    def update_sala(
        self,
        sala: Sala,
        *,
        nombre: str | None = None,
        capacidad: int | None = None,
        activa: bool | None = None,
    ) -> Sala:
        if nombre is not None:
            sala.nombre = nombre
        if capacidad is not None:
            sala.capacidad = capacidad
        if activa is not None:
            sala.activa = activa
        self._db.add(sala)
        self._db.commit()
        self._db.refresh(sala)
        return sala

    def sync_num_salas(
        self,
        cine_id: int,
        target_count: int,
        *,
        capacidad_default: int = 120,
    ) -> list[Sala]:
        """Ajusta la cantidad de salas activas de una sede sin romper integridad referencial."""
        salas = self.list_salas(cine_id)
        activas = [s for s in salas if s.activa]
        inactivas = [s for s in salas if not s.activa]

        if target_count > len(activas):
            faltantes = target_count - len(activas)
            # 1) Reactivar salas inactivas existentes primero
            for sala in inactivas[:faltantes]:
                sala.activa = True
                self._db.add(sala)
                faltantes -= 1

            # 2) Crear nuevas salas si aún faltan (siempre con formato 'Sala <N> <Sede>')
            cine = self.get_by_id(cine_id)
            sufijo = f" {cine.nombre}" if cine is not None else ""
            nombres_usados = {s.nombre.lower() for s in salas}
            siguiente_num = len(salas) + 1
            for _ in range(faltantes):
                while f"sala {siguiente_num}{sufijo}".lower() in nombres_usados:
                    siguiente_num += 1
                nombre = f"Sala {siguiente_num}{sufijo}"[:80]
                nombres_usados.add(nombre.lower())
                self._db.add(
                    Sala(
                        cine_id=cine_id,
                        nombre=nombre,
                        capacidad=capacidad_default,
                        activa=True,
                    )
                )
                siguiente_num += 1
        elif target_count < len(activas):
            sobrantes = len(activas) - target_count
            # Desactivar desde las últimas salas para preservar historial de incidencias/turnos/activos
            for sala in reversed(activas[-sobrantes:]):
                sala.activa = False
                self._db.add(sala)

        self._db.commit()
        return self.list_salas(cine_id)

    def count_productos(self, cine_id: int) -> int:
        stmt = select(func.count()).select_from(Producto).where(Producto.cine_id == cine_id)
        return int(self._db.scalar(stmt) or 0)

    def update(
        self,
        sede: Cine,
        *,
        codigo_externo: str | None = None,
        nombre: str | None = None,
        ciudad: str | None = None,
        direccion: str | None = None,
        foto_url: str | None = None,
        activo: bool | None = None,
    ) -> Cine:
        if codigo_externo is not None:
            sede.codigo_externo = codigo_externo
        if nombre is not None:
            sede.nombre = nombre
        if ciudad is not None:
            sede.ciudad = ciudad
        if direccion is not None:
            sede.direccion = direccion
        if foto_url is not None:
            sede.foto_url = foto_url
        if activo is not None:
            sede.activo = activo

        self._db.add(sede)
        self._db.commit()
        self._db.refresh(sede)
        return sede
