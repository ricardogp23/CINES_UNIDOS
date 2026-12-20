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
    from app.models.mantenimiento import Activo, OrdenDeTrabajo
    from app.models.operaciones import Cine, Sala


class HorometroEquipo(Base):
    """Módulo 06: Control de horas de lámpara/láser, HVAC, cotuferas y plantas eléctricas con preventivo."""

    __tablename__ = "horometros_equipos"
    __table_args__ = (
        CheckConstraint("horas_actuales >= 0", name="ck_horometro_actual_nonneg"),
        CheckConstraint("horas_vida_util > 0", name="ck_horometro_vida_pos"),
        Index("ix_horometros_cine_estado", "cine_id", "estado_salud"),
        Index("ix_horometros_tipo", "tipo_equipo"),
        Index("ix_horometros_sala_id", "sala_id"),
        Index("ix_horometros_activo_id", "activo_id"),
        Index("ix_horometros_orden_id", "ultima_orden_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    codigo: Mapped[str] = mapped_column(String(32), nullable=False, unique=True)
    cine_id: Mapped[int] = mapped_column(Integer, ForeignKey("cines.id", ondelete="RESTRICT"), nullable=False)
    sala_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("salas.id", ondelete="SET NULL"), nullable=True)
    activo_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("activos.id", ondelete="SET NULL"), nullable=True)
    tipo_equipo: Mapped[str] = mapped_column(String(32), nullable=False, default="proyector_laser")
    nombre_equipo: Mapped[str] = mapped_column(String(140), nullable=False)
    modelo: Mapped[str | None] = mapped_column(String(100), nullable=True)
    horas_actuales: Mapped[Decimal] = mapped_column(Numeric(10, 1), nullable=False, default=Decimal("0.0"), server_default="0")
    horas_vida_util: Mapped[Decimal] = mapped_column(Numeric(10, 1), nullable=False, default=Decimal("2000.0"), server_default="2000")
    umbral_alerta_pct: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False, default=Decimal("80.00"), server_default="80")
    fecha_ultimo_preventivo: Mapped[date | None] = mapped_column(Date, nullable=True)
    fecha_proximo_preventivo: Mapped[date] = mapped_column(Date, nullable=False)
    frecuencia_dias: Mapped[int] = mapped_column(Integer, nullable=False, default=30, server_default="30")
    uptime_pct: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False, default=Decimal("99.20"), server_default="99.20")
    estado_salud: Mapped[str] = mapped_column(String(24), nullable=False, default="optimo")
    ultima_orden_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("ordenes_de_trabajo.id", ondelete="SET NULL"), nullable=True
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    cine: Mapped[Cine] = relationship("Cine")
    sala: Mapped[Sala | None] = relationship("Sala")
    activo: Mapped[Activo | None] = relationship("Activo")
    ultima_orden: Mapped[OrdenDeTrabajo | None] = relationship("OrdenDeTrabajo")
    lecturas: Mapped[list[LecturaHorometro]] = relationship(
        "LecturaHorometro",
        back_populates="equipo",
        cascade="all, delete-orphan",
        order_by="LecturaHorometro.fecha_lectura.desc(), LecturaHorometro.id.desc()",
    )


class LecturaHorometro(Base):
    """Historial de lecturas de horas de operación, preventivos ejecutados y cambios de lámpara."""

    __tablename__ = "lecturas_horometro"
    __table_args__ = (
        CheckConstraint("horas_registradas >= 0", name="ck_lectura_horas_nonneg"),
        Index("ix_lecturas_horometro_equipo_fecha", "equipo_id", "fecha_lectura"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    equipo_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("horometros_equipos.id", ondelete="CASCADE"), nullable=False
    )
    fecha_lectura: Mapped[date] = mapped_column(Date, nullable=False)
    horas_registradas: Mapped[Decimal] = mapped_column(Numeric(10, 1), nullable=False)
    horas_delta: Mapped[Decimal] = mapped_column(Numeric(10, 1), nullable=False, default=Decimal("0.0"), server_default="0")
    tipo_evento: Mapped[str] = mapped_column(String(32), nullable=False, default="lectura_diaria")
    observacion: Mapped[str | None] = mapped_column(Text, nullable=True)
    registrado_por_nombre: Mapped[str | None] = mapped_column(String(120), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())

    equipo: Mapped[HorometroEquipo] = relationship("HorometroEquipo", back_populates="lecturas")
