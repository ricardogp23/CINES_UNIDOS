from __future__ import annotations

import re

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models.operaciones import Sala
from app.repositories.sala_repository import SalaRepository
from app.schemas.common import PaginatedResponse
from app.schemas.operaciones import SalaCreate, SalaRead, SalaUpdate


def formatear_nombre_sala(numero_o_nombre: str, nombre_sede: str) -> str:
    """Construye siempre el nombre estándar: 'Sala <N> <Sede>' sin duplicar la sede."""
    limpio = re.sub(r"\s+", " ", numero_o_nombre.strip())
    sede = re.sub(r"\s+", " ", nombre_sede.strip())

    if not limpio:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Debes indicar el número o nombre de la sala.",
        )

    # Si es solo un número o código corto (ej: "3", "04", "3A", "VIP 1"), anteponer "Sala "
    if not limpio.lower().startswith("sala "):
        limpio = f"Sala {limpio}"

    # Evitar duplicar el nombre de la sede si ya viene al final
    if not limpio.lower().endswith(sede.lower()):
        limpio = f"{limpio} {sede}"

    return limpio[:80]


class SalaService:
    """Capa de servicio para reglas de negocio del módulo Operaciones de Sala."""

    def __init__(self, repository: SalaRepository) -> None:
        self._repository = repository

    @classmethod
    def from_session(cls, db: Session) -> SalaService:
        return cls(repository=SalaRepository(db))

    @staticmethod
    def _to_read(sala: Sala) -> SalaRead:
        cine = getattr(sala, "cine", None)
        return SalaRead(
            id=sala.id,
            cine_id=sala.cine_id,
            nombre=sala.nombre,
            capacidad=sala.capacidad,
            activa=sala.activa,
            vista_screen_number=sala.vista_screen_number,
            sede_nombre=cine.nombre if cine is not None else None,
            sede_ciudad=cine.ciudad if cine is not None else None,
        )

    def list_salas(
        self,
        *,
        cine_id: int | None = None,
        activa: bool | None = None,
        q: str | None = None,
        limit: int = 200,
        offset: int = 0,
    ) -> PaginatedResponse[SalaRead]:
        salas, total = self._repository.list_salas(
            cine_id=cine_id,
            activa=activa,
            q=q,
            limit=limit,
            offset=offset,
        )
        return PaginatedResponse[SalaRead](
            total=total,
            limit=limit,
            offset=offset,
            items=[self._to_read(sala) for sala in salas],
        )

    def crear_sala(self, payload: SalaCreate) -> SalaRead:
        cine = self._repository.get_cine(payload.cine_id)
        if cine is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Sede {payload.cine_id} no encontrada.",
            )

        base_nombre = payload.numero if payload.numero is not None else (payload.nombre or "")
        nombre_final = formatear_nombre_sala(base_nombre, cine.nombre)

        duplicada = self._repository.get_by_cine_and_nombre(cine.id, nombre_final)
        if duplicada is not None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Ya existe '{nombre_final}' en la sede {cine.nombre}.",
            )

        sala = self._repository.create_sala(
            cine_id=cine.id,
            nombre=nombre_final,
            capacidad=payload.capacidad,
            activa=payload.activa,
            vista_screen_number=payload.vista_screen_number.strip() if payload.vista_screen_number else None,
        )
        return self._to_read(sala)

    def actualizar_sala(self, sala_id: int, payload: SalaUpdate) -> SalaRead:
        sala = self._repository.get_by_id_with_cine(sala_id)
        if sala is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Sala {sala_id} no encontrada.",
            )

        target_cine_id = payload.cine_id if payload.cine_id is not None else sala.cine_id
        cine = self._repository.get_cine(target_cine_id)
        if cine is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Sede {target_cine_id} no encontrada.",
            )

        nombre_final: str | None = None
        if payload.numero is not None:
            nombre_final = formatear_nombre_sala(payload.numero, cine.nombre)
        elif payload.nombre is not None:
            nombre_final = formatear_nombre_sala(payload.nombre, cine.nombre)
        elif payload.cine_id is not None and payload.cine_id != sala.cine_id:
            # Si cambia de sede, actualizar el sufijo de sede del nombre de sala
            sede_anterior = sala.cine.nombre if sala.cine is not None else ""
            sin_sede = sala.nombre
            if sede_anterior and sin_sede.lower().endswith(sede_anterior.lower()):
                sin_sede = sin_sede[: -len(sede_anterior)].strip()
            nombre_final = formatear_nombre_sala(sin_sede, cine.nombre)

        if nombre_final is not None:
            duplicada = self._repository.get_by_cine_and_nombre(
                cine.id,
                nombre_final,
                exclude_sala_id=sala.id,
            )
            if duplicada is not None:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Ya existe '{nombre_final}' en la sede {cine.nombre}.",
                )

        actualizada = self._repository.update_sala(
            sala,
            cine_id=cine.id,
            nombre=nombre_final,
            capacidad=payload.capacidad,
            activa=payload.activa,
            vista_screen_number=payload.vista_screen_number,
        )
        return self._to_read(actualizada)
