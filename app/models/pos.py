from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import TYPE_CHECKING

from sqlalchemy import DateTime, ForeignKey, Index, Integer, Numeric, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.operaciones import Cine


class RegistroVentaPOS(Base):
    """Entidad desacoplada de ingesta POS para no contaminar el dominio interno."""

    __tablename__ = "registros_venta_pos"
    __table_args__ = (
        Index("ix_registros_venta_pos_cine_fecha", "cine_id", "fecha"),
        Index("ix_registros_venta_pos_sku_fecha", "producto_sku", "fecha"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    external_id: Mapped[str] = mapped_column(String(120), nullable=False, unique=True, index=True)
    fecha: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    monto: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    producto_sku: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    cine_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("cines.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    cine: Mapped[Cine] = relationship("Cine", back_populates="ventas_pos")
