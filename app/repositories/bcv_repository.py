from __future__ import annotations

from datetime import date, datetime, timezone
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.models.finanzas import TasaCambioBcv


class BcvRepository:
    """Acceso a datos para el histórico diario de tasas oficiales BCV."""

    def __init__(self, db: Session) -> None:
        self._db = db

    def get_latest(self) -> TasaCambioBcv | None:
        stmt = select(TasaCambioBcv).order_by(TasaCambioBcv.fecha.desc()).limit(1)
        return self._db.scalar(stmt)

    def get_by_fecha(self, fecha: date) -> TasaCambioBcv | None:
        stmt = select(TasaCambioBcv).where(TasaCambioBcv.fecha == fecha)
        return self._db.scalar(stmt)

    def list_historico(self, limit: int = 30) -> list[TasaCambioBcv]:
        stmt = (
            select(TasaCambioBcv)
            .order_by(TasaCambioBcv.fecha.desc())
            .limit(limit)
        )
        return list(self._db.scalars(stmt).all())

    def upsert_tasa(
        self,
        *,
        fecha: date,
        tasa_usd: Decimal,
        tasa_eur: Decimal | None,
        fuente: str,
    ) -> TasaCambioBcv:
        ahora = datetime.now(timezone.utc)
        stmt = (
            pg_insert(TasaCambioBcv)
            .values(
                fecha=fecha,
                tasa_usd=tasa_usd,
                tasa_eur=tasa_eur,
                fuente=fuente,
                actualizado_en=ahora,
            )
            .on_conflict_do_update(
                index_elements=["fecha"],
                set_={
                    "tasa_usd": tasa_usd,
                    "tasa_eur": tasa_eur,
                    "fuente": fuente,
                    "actualizado_en": ahora,
                },
            )
        )
        self._db.execute(stmt)
        self._db.commit()

        registro = self.get_by_fecha(fecha)
        if registro is None:
            raise RuntimeError(f"No se pudo recuperar la tasa BCV guardada para {fecha}.")
        return registro
