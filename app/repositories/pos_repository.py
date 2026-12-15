from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.pos import RegistroVentaPOS
from app.repositories.base import BaseRepository
from app.schemas.pos import RegistroVentaPOSCreate


class POSRepository(BaseRepository[RegistroVentaPOS]):
    """Repositorio idempotente para registros de venta provenientes de POS externos."""

    def __init__(self, db: Session) -> None:
        super().__init__(db=db, model=RegistroVentaPOS)

    def get_by_external_id(self, external_id: str) -> RegistroVentaPOS | None:
        stmt = select(RegistroVentaPOS).where(RegistroVentaPOS.external_id == external_id)
        return self._db.scalar(stmt)

    def create_if_not_exists(self, payload: RegistroVentaPOSCreate) -> tuple[RegistroVentaPOS, bool]:
        existing = self.get_by_external_id(payload.external_id)
        if existing is not None:
            return existing, False

        entity = RegistroVentaPOS(**payload.model_dump())
        self._db.add(entity)
        self._db.commit()
        self._db.refresh(entity)
        return entity, True
