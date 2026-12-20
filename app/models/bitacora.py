from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import TYPE_CHECKING

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.operaciones import Cine


class BitacoraElectricaSeguridad(Base):
    """Módulo 08: Registro de fallas eléctricas, horas de planta, gasoil y novedades de seguridad."""

    __tablename__ = "bitacora_electrica_seguridad"
    __table_args__ = (
        CheckConstraint("horas_planta >= 0", name="ck_bitacora_horas_nonneg"),
        CheckConstraint("funciones_afectadas >= 0", name="ck_bitacora_func_nonneg"),
        Index("ix_bitacora_cine_fecha", "cine_id", "fecha_evento"),
        Index("ix_bitacora_cat_sev", "categoria", "severidad"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    codigo: Mapped[str] = mapped_column(String(32), nullable=False, unique=True)
    cine_id: Mapped[int] = mapped_column(Integer, ForeignKey("cines.id", ondelete="RESTRICT"), nullable=False)
    fecha_evento: Mapped[date] = mapped_column(Date, nullable=False)
    hora_inicio: Mapped[str] = mapped_column(String(5), nullable=False, default="18:00")
    hora_fin: Mapped[str | None] = mapped_column(String(5), nullable=True)
    categoria: Mapped[str] = mapped_column(String(32), nullable=False, default="operacion_planta")
    severidad: Mapped[str] = mapped_column(String(20), nullable=False, default="media")
    horas_planta: Mapped[Decimal] = mapped_column(Numeric(6, 2), nullable=False, default=Decimal("0.00"), server_default="0")
    nivel_combustible_pct: Mapped[Decimal | None] = mapped_column(Numeric(5, 2), nullable=True)
    litros_recargados: Mapped[Decimal | None] = mapped_column(Numeric(8, 2), nullable=True)
    funciones_afectadas: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    descripcion: Mapped[str] = mapped_column(Text, nullable=False)
    accion_tomada: Mapped[str | None] = mapped_column(Text, nullable=True)
    registrado_por_nombre: Mapped[str | None] = mapped_column(String(120), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())

    cine: Mapped[Cine] = relationship("Cine")


class CircularOperativa(Base):
    """Módulo 08: Circulares y directrices de Gerencia General con acuse obligatorio por sede."""

    __tablename__ = "circulares_operativas"
    __table_args__ = (
        Index("ix_circulares_fecha_prio", "fecha_publicacion", "prioridad"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    codigo: Mapped[str] = mapped_column(String(32), nullable=False, unique=True)
    titulo: Mapped[str] = mapped_column(String(180), nullable=False)
    categoria: Mapped[str] = mapped_column(String(32), nullable=False, default="operaciones")
    prioridad: Mapped[str] = mapped_column(String(20), nullable=False, default="alta")
    contenido: Mapped[str] = mapped_column(Text, nullable=False)
    fecha_publicacion: Mapped[date] = mapped_column(Date, nullable=False)
    vigente_hasta: Mapped[date | None] = mapped_column(Date, nullable=True)
    requiere_acuse: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    emitido_por_nombre: Mapped[str | None] = mapped_column(String(120), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())

    acuses: Mapped[list[CircularAcuse]] = relationship(
        "CircularAcuse",
        back_populates="circular",
        cascade="all, delete-orphan",
    )


class CircularAcuse(Base):
    """Acuse de recibo y lectura de una circular operativa por sede."""

    __tablename__ = "circulares_acuses"
    __table_args__ = (
        UniqueConstraint("circular_id", "cine_id", name="uq_circular_acuse_cir_cine"),
        Index("ix_circulares_acuses_cine_id", "cine_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    circular_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("circulares_operativas.id", ondelete="CASCADE"), nullable=False
    )
    cine_id: Mapped[int] = mapped_column(Integer, ForeignKey("cines.id", ondelete="RESTRICT"), nullable=False)
    confirmado_por_nombre: Mapped[str] = mapped_column(String(120), nullable=False)
    comentario: Mapped[str | None] = mapped_column(String(300), nullable=True)
    confirmado_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())

    circular: Mapped[CircularOperativa] = relationship("CircularOperativa", back_populates="acuses")
    cine: Mapped[Cine] = relationship("Cine")
