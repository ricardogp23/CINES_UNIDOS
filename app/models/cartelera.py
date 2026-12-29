from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Index,
    Integer,
    JSON,
    Numeric,
    String,
    Text,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class PeliculaCartelera(Base):
    """Catálogo maestro de películas en cartelera de Cines Unidos Venezuela."""

    __tablename__ = "peliculas_cartelera"
    __table_args__ = (
        CheckConstraint("duracion_minutos >= 45 AND duracion_minutos <= 260", name="ck_peliculas_duracion_rango"),
        Index("ix_peliculas_cartelera_estado_activa", "estado", "activa"),
        Index("ix_peliculas_cartelera_titulo", "titulo"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    codigo_vista: Mapped[str | None] = mapped_column(String(64), nullable=True, unique=True)
    titulo: Mapped[str] = mapped_column(String(200), nullable=False)
    duracion_minutos: Mapped[int] = mapped_column(Integer, nullable=False, default=130, server_default="130")
    clasificacion_ve: Mapped[str] = mapped_column(String(8), nullable=False, default="B", server_default="B")
    distribuidora: Mapped[str | None] = mapped_column(String(120), nullable=True)
    genero: Mapped[str | None] = mapped_column(String(80), nullable=True)
    formatos_habilitados: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    idiomas_habilitados: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    fecha_estreno: Mapped[date | None] = mapped_column(Date, nullable=True)
    estado: Mapped[str] = mapped_column(
        String(24), nullable=False, default="en_cartelera", server_default="en_cartelera"
    )  # estreno | en_cartelera | preventa | retirada
    sinopsis_corta: Mapped[str | None] = mapped_column(Text, nullable=True)
    activa: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )


class TarifaFormatoVE(Base):
    """Parámetros maestros de tarifas referencia, metas RevPAS/ocupación y tiempo de aseo por formato oficial VE."""

    __tablename__ = "tarifas_formatos_ve"
    __table_args__ = (
        CheckConstraint("tarifa_referencia_usd >= 0", name="ck_tarifa_fmt_precio_nonneg"),
        CheckConstraint("meta_revpas_usd >= 0", name="ck_tarifa_fmt_revpas_nonneg"),
        CheckConstraint("meta_ocupacion_pct >= 0 AND meta_ocupacion_pct <= 100", name="ck_tarifa_fmt_ocup_rango"),
        CheckConstraint("buffer_limpieza_min >= 0 AND buffer_limpieza_min <= 90", name="ck_tarifa_fmt_buffer_rango"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    formato: Mapped[str] = mapped_column(String(40), nullable=False, unique=True)
    tarifa_referencia_usd: Mapped[Decimal] = mapped_column(
        Numeric(8, 2), nullable=False, default=Decimal("5.00"), server_default="5.00"
    )
    meta_revpas_usd: Mapped[Decimal] = mapped_column(
        Numeric(8, 2), nullable=False, default=Decimal("3.00"), server_default="3.00"
    )
    meta_ocupacion_pct: Mapped[Decimal] = mapped_column(
        Numeric(5, 2), nullable=False, default=Decimal("55.00"), server_default="55.00"
    )
    umbral_baja_ocupacion_pct: Mapped[Decimal] = mapped_column(
        Numeric(5, 2), nullable=False, default=Decimal("25.00"), server_default="25.00"
    )
    buffer_limpieza_min: Mapped[int] = mapped_column(
        Integer, nullable=False, default=15, server_default="15"
    )
    orden: Mapped[int] = mapped_column(Integer, nullable=False, default=10, server_default="10")
    activo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )
