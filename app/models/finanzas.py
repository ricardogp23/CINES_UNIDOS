from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import Boolean, CheckConstraint, Date, DateTime, Index, Integer, Numeric, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class TasaCambioBcv(Base):
    """Histórico diario de tasas oficiales USD y EUR publicadas por el BCV."""

    __tablename__ = "tasa_cambio_bcv"
    __table_args__ = (
        CheckConstraint("tasa_usd > 0", name="ck_tasa_bcv_usd_positiva"),
        CheckConstraint("tasa_eur IS NULL OR tasa_eur > 0", name="ck_tasa_bcv_eur_positiva"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    fecha: Mapped[date] = mapped_column(Date, unique=True, index=True, nullable=False)
    tasa_usd: Mapped[Decimal] = mapped_column(Numeric(14, 4), nullable=False)
    tasa_eur: Mapped[Decimal | None] = mapped_column(Numeric(14, 4), nullable=True)
    fuente: Mapped[str] = mapped_column(String(120), nullable=False, default="BCV Oficial")
    actualizado_en: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class CronEjecucionLog(Base):
    """Bitácora auditable de ejecuciones programadas (BCV 1:00 AM, verificador 1:15 AM, Reporte PDF 6:00 AM)."""

    __tablename__ = "cron_ejecuciones_log"
    __table_args__ = (
        Index("ix_cron_log_job_fecha", "job_name", "fecha_operativa"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    job_name: Mapped[str] = mapped_column(String(60), nullable=False, index=True)
    fecha_operativa: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    estado: Mapped[str] = mapped_column(String(30), nullable=False)  # exitoso | omitido | fallido | reintento
    verificado: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    origen: Mapped[str] = mapped_column(String(60), nullable=False, default="supabase_pg_cron")
    detalle_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    duracion_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    iniciado_en: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    finalizado_en: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
