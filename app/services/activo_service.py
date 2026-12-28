from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models.enums import TipoActivo
from app.repositories.activo_repository import ActivoRepository
from app.schemas.common import PaginatedResponse
from app.schemas.mantenimiento import ActivoCreate, ActivoRead, ActivoUpdate

VENTANA_PROXIMO_MANTENIMIENTO_DIAS = 7


class ActivoService:
    """Capa de servicio para gestión de activos del Módulo 2 (CMMS)."""

    def __init__(self, repository: ActivoRepository) -> None:
        self._repository = repository

    @classmethod
    def from_session(cls, db: Session) -> ActivoService:
        return cls(repository=ActivoRepository(db))

    def crear_activo(self, payload: ActivoCreate) -> ActivoRead:
        sala = self._repository.get_sala(payload.sala_id)
        if sala is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Sala {payload.sala_id} no encontrada.",
            )

        activo = self._repository.create(
            sala_id=payload.sala_id,
            tipo=payload.tipo,
            modelo=payload.modelo,
            horas_uso=payload.horas_uso,
            proximo_mantenimiento=payload.proximo_mantenimiento,
        )
        return ActivoRead.model_validate(activo)

    def listar_activos(
        self,
        *,
        cine_id: int | None = None,
        sala_id: int | None = None,
        tipo: TipoActivo | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> PaginatedResponse[ActivoRead]:
        activos, total = self._repository.list_by_sala(
            cine_id=cine_id,
            sala_id=sala_id,
            tipo=tipo,
            limit=limit,
            offset=offset,
        )
        return PaginatedResponse[ActivoRead](
            total=total,
            limit=limit,
            offset=offset,
            items=[ActivoRead.model_validate(a) for a in activos],
        )

    def obtener_activo(self, activo_id: int) -> ActivoRead:
        activo = self._repository.get_by_id(activo_id)
        if activo is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Activo {activo_id} no encontrado.",
            )
        return ActivoRead.model_validate(activo)

    def actualizar_activo(self, activo_id: int, payload: ActivoUpdate) -> ActivoRead:
        activo = self._repository.get_by_id(activo_id)
        if activo is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Activo {activo_id} no encontrado.",
            )

        update_fields = payload.model_fields_set
        actualizado = self._repository.update(
            activo,
            tipo=payload.tipo,
            modelo=payload.modelo,
            horas_uso=payload.horas_uso,
            proximo_mantenimiento=payload.proximo_mantenimiento,
            update_proximo_mantenimiento="proximo_mantenimiento" in update_fields,
        )
        return ActivoRead.model_validate(actualizado)

    def listar_proximos_mantenimiento(self, *, cine_id: int | None = None) -> list[ActivoRead]:
        """Devuelve activos cuyo proximo_mantenimiento cae dentro de los próximos 7 días."""
        ahora = datetime.now(timezone.utc)
        limite = ahora + timedelta(days=VENTANA_PROXIMO_MANTENIMIENTO_DIAS)
        activos = self._repository.list_proximos_mantenimiento(
            desde=ahora,
            hasta=limite,
            cine_id=cine_id,
        )
        return [ActivoRead.model_validate(a) for a in activos]
