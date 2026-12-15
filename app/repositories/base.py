from typing import Generic, TypeVar

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.base import Base

ModelT = TypeVar("ModelT", bound=Base)


class BaseRepository(Generic[ModelT]):
    """Repositorio genérico de acceso a datos con SQLAlchemy 2.0+."""

    def __init__(self, db: Session, model: type[ModelT]) -> None:
        self._db = db
        self._model = model

    def get_by_id(self, entity_id: int) -> ModelT | None:
        return self._db.get(self._model, entity_id)

    def count_all(self) -> int:
        stmt = select(func.count()).select_from(self._model)
        result = self._db.scalar(stmt)
        return int(result or 0)
