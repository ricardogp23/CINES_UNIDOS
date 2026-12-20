from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import TYPE_CHECKING

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.operaciones import Cine, Incidencia, Sala
    from app.models.personal import Empleado


class ReclamoCortesia(Base):
    """Módulo 05: Registro antifraude de reclamos, reembolsos de boletos y pases de cortesía."""

    __tablename__ = "reclamos_cortesias"
    __table_args__ = (
        CheckConstraint("boletos_afectados >= 0", name="ck_reclamo_boletos_nonneg"),
        CheckConstraint("monto_usd >= 0", name="ck_reclamo_monto_nonneg"),
        Index("ix_reclamos_cine_fecha", "cine_id", "fecha_evento"),
        Index("ix_reclamos_tipo_estado", "tipo", "estado"),
        Index("ix_reclamos_sala_id", "sala_id"),
        Index("ix_reclamos_incidencia_id", "incidencia_id"),
        Index("ix_reclamos_reg_por_id", "registrado_por_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    codigo: Mapped[str] = mapped_column(String(32), nullable=False, unique=True)
    cine_id: Mapped[int] = mapped_column(Integer, ForeignKey("cines.id", ondelete="RESTRICT"), nullable=False)
    sala_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("salas.id", ondelete="SET NULL"), nullable=True)
    incidencia_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("incidencias.id", ondelete="SET NULL"), nullable=True
    )
    fecha_evento: Mapped[date] = mapped_column(Date, nullable=False)
    tipo: Mapped[str] = mapped_column(String(24), nullable=False, default="reembolso")
    motivo: Mapped[str] = mapped_column(String(40), nullable=False, default="falla_proyeccion")
    estado: Mapped[str] = mapped_column(String(24), nullable=False, default="aprobado")
    pelicula_titulo: Mapped[str | None] = mapped_column(String(160), nullable=True)
    cliente_nombre: Mapped[str] = mapped_column(String(140), nullable=False)
    cliente_contacto: Mapped[str | None] = mapped_column(String(120), nullable=True)
    boletos_afectados: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default="1")
    monto_usd: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"), server_default="0")
    tasa_bcv: Mapped[Decimal] = mapped_column(Numeric(14, 4), nullable=False, default=Decimal("1.0000"), server_default="1")
    monto_bs: Mapped[Decimal] = mapped_column(Numeric(16, 2), nullable=False, default=Decimal("0.00"), server_default="0")
    aprobado_por_nombre: Mapped[str | None] = mapped_column(String(120), nullable=True)
    observacion: Mapped[str | None] = mapped_column(Text, nullable=True)
    registrado_por_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("empleados.id", ondelete="SET NULL"), nullable=True
    )
    registrado_por_nombre: Mapped[str | None] = mapped_column(String(120), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())

    cine: Mapped[Cine] = relationship("Cine")
    sala: Mapped[Sala | None] = relationship("Sala")
    incidencia: Mapped[Incidencia | None] = relationship("Incidencia")
    registrado_por: Mapped[Empleado | None] = relationship("Empleado")


class EncuestaNPS(Base):
    """Módulo 05: Encuestas rápidas de satisfacción del invitado (NPS 0–10) por sede y película."""

    __tablename__ = "encuestas_nps"
    __table_args__ = (
        CheckConstraint("puntaje >= 0 AND puntaje <= 10", name="ck_nps_puntaje_rango"),
        Index("ix_encuestas_nps_cine_fecha", "cine_id", "fecha"),
        Index("ix_encuestas_nps_cat_fecha", "categoria_nps", "fecha"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    cine_id: Mapped[int] = mapped_column(Integer, ForeignKey("cines.id", ondelete="RESTRICT"), nullable=False)
    fecha: Mapped[date] = mapped_column(Date, nullable=False)
    pelicula_titulo: Mapped[str | None] = mapped_column(String(160), nullable=True)
    puntaje: Mapped[int] = mapped_column(Integer, nullable=False)
    categoria_nps: Mapped[str] = mapped_column(String(16), nullable=False)
    canal: Mapped[str] = mapped_column(String(24), nullable=False, default="qr_sala")
    comentario: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())

    cine: Mapped[Cine] = relationship("Cine")
