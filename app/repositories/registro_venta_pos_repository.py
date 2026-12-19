from __future__ import annotations

from datetime import datetime
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.operaciones import Cine
from app.models.pos import RegistroVentaPOS
from app.repositories.base import BaseRepository


class RegistroVentaPOSRepository(BaseRepository[RegistroVentaPOS]):
    """Capa de acceso a datos para registros POS desacoplados (Módulo 4). Sin lógica de negocio."""

    def __init__(self, db: Session) -> None:
        super().__init__(db=db, model=RegistroVentaPOS)

    @property
    def db(self) -> Session:
        return self._db

    def get_by_external_id(self, external_id: str) -> RegistroVentaPOS | None:
        stmt = select(RegistroVentaPOS).where(RegistroVentaPOS.external_id == external_id)
        return self._db.scalar(stmt)

    def get_cine(self, cine_id: int) -> Cine | None:
        return self._db.get(Cine, cine_id)

    def create(
        self,
        *,
        external_id: str,
        fecha: datetime,
        monto: Decimal,
        producto_sku: str,
        cine_id: int,
        cantidad: int = 1,
        moneda: str = "USD",
        tasa_bcv_aplicada: Decimal | None = None,
        tipo_transaccion: str = "venta",
        vista_order_id: str | None = None,
        commit: bool = False,
    ) -> RegistroVentaPOS:
        registro = RegistroVentaPOS(
            external_id=external_id,
            fecha=fecha,
            monto=monto,
            producto_sku=producto_sku,
            cine_id=cine_id,
            cantidad=cantidad,
            moneda=moneda,
            tasa_bcv_aplicada=tasa_bcv_aplicada,
            tipo_transaccion=tipo_transaccion,
            vista_order_id=vista_order_id,
        )
        self._db.add(registro)
        if commit:
            self._db.commit()
            self._db.refresh(registro)
        else:
            self._db.flush()
        return registro
