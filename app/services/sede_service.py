from __future__ import annotations

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.enums import TipoAlmacen
from app.models.inventario import Almacen
from app.models.operaciones import Cine
from app.repositories.sede_repository import SedeRepository
from app.schemas.common import PaginatedResponse
from app.schemas.operaciones import CineCreate, CineUpdate, SalaRead, SalaUpdate, SedeRead


class SedeService:
    """Capa de servicio para gestión de Sedes de Cines Unidos."""

    def __init__(self, repository: SedeRepository) -> None:
        self._repository = repository

    @classmethod
    def from_session(cls, db: Session) -> SedeService:
        return cls(repository=SedeRepository(db))

    def _to_sede_read(self, sede: Cine) -> SedeRead:
        return SedeRead(
            id=sede.id,
            codigo_externo=sede.codigo_externo,
            nombre=sede.nombre,
            ciudad=sede.ciudad,
            direccion=sede.direccion,
            foto_url=sede.foto_url,
            activo=sede.activo,
            total_salas=self._repository.count_salas(sede.id),
            total_productos=self._repository.count_productos(sede.id),
        )

    def listar_sedes(
        self,
        *,
        ciudad: str | None = None,
        activo: bool | None = None,
        cine_id: int | None = None,
        limit: int = 100,
        offset: int = 0,
    ) -> PaginatedResponse[SedeRead]:
        sedes, total = self._repository.list_with_filters(
            ciudad=ciudad,
            activo=activo,
            cine_id=cine_id,
            limit=limit,
            offset=offset,
        )
        return PaginatedResponse[SedeRead](
            total=total,
            limit=limit,
            offset=offset,
            items=[self._to_sede_read(s) for s in sedes],
        )

    def obtener_sede(self, sede_id: int) -> SedeRead:
        sede = self._repository.get_by_id(sede_id)
        if sede is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Sede {sede_id} no encontrada.",
            )
        return self._to_sede_read(sede)

    def crear_sede(self, payload: CineCreate) -> SedeRead:
        if payload.codigo_externo:
            existente = self._repository.get_by_codigo_externo(payload.codigo_externo)
            if existente is not None:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Ya existe una sede con codigo_externo '{payload.codigo_externo}'.",
                )

        sede = self._repository.create(
            codigo_externo=payload.codigo_externo,
            nombre=payload.nombre.strip(),
            ciudad=payload.ciudad.strip(),
            direccion=payload.direccion.strip() if payload.direccion else None,
            foto_url=payload.foto_url.strip() if payload.foto_url else None,
            activo=payload.activo,
        )
        if payload.num_salas is not None and payload.num_salas > 0:
            self._repository.sync_num_salas(
                sede.id,
                payload.num_salas,
                capacidad_default=payload.capacidad_default,
            )
        # Aprovisionar automáticamente los 3 almacenes físicos ERP de la sede (DEP, CAR, FRI)
        db = getattr(self._repository, "_db", None) or getattr(self._repository, "db", None)
        if db is not None:
            plantillas = (
                ("DEP", "Depósito Principal", TipoAlmacen.DEPOSITO),
                ("CAR", "Barra Caramelería", TipoAlmacen.CARAMELERIA),
                ("FRI", "Cuarto Frío", TipoAlmacen.CUARTO_FRIO),
            )
            creado_alguno = False
            for prefijo, etiqueta, tipo in plantillas:
                codigo = f"{prefijo}-{sede.id}"
                existe = db.execute(select(Almacen.id).where(Almacen.codigo == codigo)).scalar_one_or_none()
                if existe is None:
                    db.add(
                        Almacen(
                            cine_id=sede.id,
                            codigo=codigo,
                            nombre=f"{etiqueta} — {sede.nombre}",
                            tipo=tipo,
                            es_virtual=False,
                            es_transito=False,
                            activo=True,
                        )
                    )
                    creado_alguno = True
            if creado_alguno:
                db.commit()
        return self._to_sede_read(sede)

    def actualizar_sede(self, sede_id: int, payload: CineUpdate) -> SedeRead:
        sede = self._repository.get_by_id(sede_id)
        if sede is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Sede {sede_id} no encontrada.",
            )

        actualizada = self._repository.update(
            sede,
            codigo_externo=payload.codigo_externo,
            nombre=payload.nombre.strip() if payload.nombre is not None else None,
            ciudad=payload.ciudad.strip() if payload.ciudad is not None else None,
            direccion=payload.direccion.strip() if payload.direccion is not None else None,
            foto_url=payload.foto_url.strip() if payload.foto_url is not None else None,
            activo=payload.activo,
        )
        if payload.num_salas is not None:
            self._repository.sync_num_salas(
                actualizada.id,
                payload.num_salas,
                capacidad_default=payload.capacidad_default,
            )
        return self._to_sede_read(actualizada)

    def listar_salas_sede(self, sede_id: int) -> list[SalaRead]:
        sede = self._repository.get_by_id(sede_id)
        if sede is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Sede {sede_id} no encontrada.",
            )
        return [SalaRead.model_validate(s) for s in self._repository.list_salas(sede_id)]

    def actualizar_sala_sede(
        self,
        sede_id: int,
        sala_id: int,
        payload: SalaUpdate,
    ) -> SalaRead:
        sala = self._repository.get_sala(sede_id, sala_id)
        if sala is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Sala {sala_id} no encontrada en sede {sede_id}.",
            )
        actualizada = self._repository.update_sala(
            sala,
            nombre=payload.nombre.strip() if payload.nombre is not None else None,
            capacidad=payload.capacidad,
            activa=payload.activa,
        )
        return SalaRead.model_validate(actualizada)
