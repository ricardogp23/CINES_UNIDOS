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
    from app.models.cartelera import PeliculaCartelera
    from app.models.inventario import DocumentoInventario, Producto
    from app.models.operaciones import Cine, Sala
    from app.models.personal import Empleado


class RegistroVentaPOS(Base):
    """Entidad de ingesta POS (VISTA) con trazabilidad y conciliación automática hacia el motor ERP."""

    __tablename__ = "registros_venta_pos"
    __table_args__ = (
        CheckConstraint("cantidad > 0", name="ck_registros_venta_pos_cantidad_pos"),
        Index("ix_registros_venta_pos_cine_fecha", "cine_id", "fecha"),
        Index("ix_registros_venta_pos_sku_fecha", "producto_sku", "fecha"),
        Index("ix_registros_venta_pos_estado_erp", "estado_erp", "procesado_erp"),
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
    cantidad: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default="1")
    moneda: Mapped[str] = mapped_column(String(8), nullable=False, default="USD", server_default="USD")
    tasa_bcv_aplicada: Mapped[Decimal | None] = mapped_column(Numeric(12, 4), nullable=True)
    tipo_transaccion: Mapped[str] = mapped_column(
        String(20), nullable=False, default="venta", server_default="venta"
    )
    vista_order_id: Mapped[str | None] = mapped_column(String(120), nullable=True, index=True)
    procesado_erp: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    estado_erp: Mapped[str] = mapped_column(
        String(30), nullable=False, default="pendiente", server_default="pendiente"
    )
    error_erp: Mapped[str | None] = mapped_column(Text, nullable=True)
    documento_inventario_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("documentos_inventario.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )

    cine: Mapped[Cine] = relationship("Cine", back_populates="ventas_pos")
    documento_inventario: Mapped[DocumentoInventario | None] = relationship("DocumentoInventario")


class ProductoRecetaBOM(Base):
    """Explosión de combos y recetas de Caramelería (Bill of Materials) para rebaje automático desde VISTA."""

    __tablename__ = "producto_recetas_bom"
    __table_args__ = (
        UniqueConstraint("producto_padre_id", "producto_insumo_id", name="uq_bom_padre_insumo"),
        CheckConstraint("producto_padre_id <> producto_insumo_id", name="ck_bom_no_self"),
        CheckConstraint("cantidad_insumo > 0", name="ck_bom_cantidad_pos"),
        Index("ix_producto_recetas_bom_padre", "producto_padre_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    producto_padre_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("productos.id", ondelete="CASCADE"), nullable=False
    )
    producto_insumo_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("productos.id", ondelete="RESTRICT"), nullable=False
    )
    cantidad_insumo: Mapped[Decimal] = mapped_column(Numeric(12, 4), nullable=False)
    almacen_origen_tipo: Mapped[str] = mapped_column(
        String(20), nullable=False, default="carameleria", server_default="carameleria"
    )
    activo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    producto_padre: Mapped[Producto] = relationship(
        "Producto", foreign_keys=[producto_padre_id]
    )
    producto_insumo: Mapped[Producto] = relationship(
        "Producto", foreign_keys=[producto_insumo_id]
    )


class FuncionVista(Base):
    """Cartelera, horarios y ocupación por sala sincronizados desde VISTA Cinema."""

    __tablename__ = "funciones_vista"
    __table_args__ = (
        UniqueConstraint("vista_session_id", name="uq_funciones_vista_session_id"),
        Index("ix_funciones_vista_cine_inicio", "cine_id", "inicio_utc"),
        Index("ix_funciones_vista_sala_inicio", "sala_id", "inicio_utc"),
        Index("ix_funciones_vista_formato_inicio", "formato", "inicio_utc"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    vista_session_id: Mapped[str] = mapped_column(String(120), nullable=False)
    cine_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("cines.id", ondelete="RESTRICT"), nullable=False
    )
    sala_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("salas.id", ondelete="SET NULL"), nullable=True
    )
    pelicula_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("peliculas_cartelera.id", ondelete="SET NULL"), nullable=True
    )
    vista_screen_number: Mapped[str | None] = mapped_column(String(32), nullable=True)
    vista_film_code: Mapped[str | None] = mapped_column(String(64), nullable=True)
    pelicula_titulo: Mapped[str] = mapped_column(String(200), nullable=False)
    formato: Mapped[str | None] = mapped_column(String(40), nullable=True)
    idioma: Mapped[str | None] = mapped_column(String(40), nullable=True)
    inicio_utc: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    fin_utc: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    capacidad_sala: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    boletos_vendidos: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    recaudacion_usd: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, default=Decimal("0.00"), server_default="0"
    )
    recaudacion_bs: Mapped[Decimal] = mapped_column(
        Numeric(16, 2), nullable=False, default=Decimal("0.00"), server_default="0"
    )
    estado: Mapped[str] = mapped_column(
        String(30), nullable=False, default="programada", server_default="programada"
    )
    origen: Mapped[str] = mapped_column(
        String(20), nullable=False, default="vista_pos", server_default="vista_pos"
    )
    creado_por_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("empleados.id", ondelete="SET NULL"), nullable=True
    )
    notas_programacion: Mapped[str | None] = mapped_column(String(280), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    cine: Mapped[Cine] = relationship("Cine")
    sala: Mapped[Sala | None] = relationship("Sala")
    pelicula: Mapped[PeliculaCartelera | None] = relationship("PeliculaCartelera")
    creado_por: Mapped[Empleado | None] = relationship("Empleado")


class TaquillaResumenDiario(Base):
    """Resumen diario de taquilla y caramelería por sede con KPIs SPH y Strike Rate."""

    __tablename__ = "taquilla_resumen_diario"
    __table_args__ = (
        UniqueConstraint("cine_id", "fecha", name="uq_taquilla_resumen_cine_fecha"),
        Index("ix_taquilla_resumen_fecha", "fecha"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    cine_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("cines.id", ondelete="RESTRICT"), nullable=False
    )
    fecha: Mapped[date] = mapped_column(Date, nullable=False)
    funciones_programadas: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    boletos_vendidos: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    capacidad_total: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    recaudacion_taquilla_usd: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, default=Decimal("0.00"), server_default="0"
    )
    recaudacion_taquilla_bs: Mapped[Decimal] = mapped_column(
        Numeric(16, 2), nullable=False, default=Decimal("0.00"), server_default="0"
    )
    ventas_carameleria_usd: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, default=Decimal("0.00"), server_default="0"
    )
    transacciones_carameleria: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    sph_usd: Mapped[Decimal] = mapped_column(
        Numeric(10, 4), nullable=False, default=Decimal("0.0000"), server_default="0"
    )
    strike_rate_pct: Mapped[Decimal] = mapped_column(
        Numeric(6, 2), nullable=False, default=Decimal("0.00"), server_default="0"
    )
    fuente: Mapped[str] = mapped_column(String(40), nullable=False, default="vista", server_default="vista")
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    cine: Mapped[Cine] = relationship("Cine")
