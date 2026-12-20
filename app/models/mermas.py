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
    from app.models.inventario import DocumentoInventario, Producto
    from app.models.operaciones import Cine
    from app.models.personal import Empleado


class InsumoControl(Base):
    """Catálogo maestro de insumos críticos de Caramelería para control de Costo Teórico vs. Real."""

    __tablename__ = "insumos_control"
    __table_args__ = (
        CheckConstraint("costo_unitario_usd >= 0", name="ck_insumo_control_costo_nonneg"),
        CheckConstraint("tolerancia_merma_pct >= 0", name="ck_insumo_control_tol_nonneg"),
        Index("ix_insumos_control_cat", "categoria", "activo"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    codigo: Mapped[str] = mapped_column(String(32), nullable=False, unique=True)
    nombre: Mapped[str] = mapped_column(String(120), nullable=False)
    categoria: Mapped[str] = mapped_column(String(40), nullable=False, default="cotufas")
    unidad: Mapped[str] = mapped_column(String(16), nullable=False, default="kg")
    costo_unitario_usd: Mapped[Decimal] = mapped_column(
        Numeric(12, 4), nullable=False, default=Decimal("0.0000"), server_default="0"
    )
    tolerancia_merma_pct: Mapped[Decimal] = mapped_column(
        Numeric(5, 2), nullable=False, default=Decimal("2.50"), server_default="2.50"
    )
    activo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    recetas: Mapped[list[RecetaEstandarConsumo]] = relationship(
        "RecetaEstandarConsumo",
        back_populates="insumo",
        cascade="all, delete-orphan",
    )


class RecetaEstandarConsumo(Base):
    """Receta estándar de porcionamiento (consumo teórico por producto/combo vendido en Caramelería)."""

    __tablename__ = "recetas_estandar_consumo"
    __table_args__ = (
        CheckConstraint("cantidad_por_unidad > 0", name="ck_receta_estandar_qty_pos"),
        UniqueConstraint("patron_producto", "insumo_id", name="uq_receta_patron_insumo"),
        Index("ix_recetas_estandar_insumo_id", "insumo_id"),
        Index("ix_recetas_estandar_cat", "categoria_producto", "activo"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    patron_producto: Mapped[str] = mapped_column(String(120), nullable=False)
    categoria_producto: Mapped[str] = mapped_column(String(40), nullable=False, default="combo")
    insumo_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("insumos_control.id", ondelete="CASCADE"), nullable=False
    )
    cantidad_por_unidad: Mapped[Decimal] = mapped_column(Numeric(12, 4), nullable=False)
    activo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    insumo: Mapped[InsumoControl] = relationship("InsumoControl", back_populates="recetas")


class MermaOperativa(Base):
    """Bitácora de mermas operativas declaradas en barra/depósito (vinculable a ERP 551)."""

    __tablename__ = "mermas_operativas"
    __table_args__ = (
        CheckConstraint("cantidad > 0", name="ck_merma_op_cantidad_pos"),
        CheckConstraint("valor_merma_usd >= 0", name="ck_merma_op_valor_nonneg"),
        Index("ix_mermas_op_cine_fecha", "cine_id", "fecha_operativa"),
        Index("ix_mermas_op_insumo_fecha", "insumo_id", "fecha_operativa"),
        Index("ix_mermas_op_causa_fecha", "causa", "fecha_operativa"),
        Index("ix_mermas_op_producto_id", "producto_id"),
        Index("ix_mermas_op_doc_inv_id", "documento_inventario_id"),
        Index("ix_mermas_op_reg_por_id", "registrado_por_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    codigo: Mapped[str] = mapped_column(String(32), nullable=False, unique=True)
    cine_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("cines.id", ondelete="RESTRICT"), nullable=False
    )
    insumo_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("insumos_control.id", ondelete="RESTRICT"), nullable=False
    )
    producto_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("productos.id", ondelete="SET NULL"), nullable=True
    )
    fecha_operativa: Mapped[date] = mapped_column(Date, nullable=False)
    turno: Mapped[str] = mapped_column(String(20), nullable=False, default="estelar")
    causa: Mapped[str] = mapped_column(String(40), nullable=False, default="quemado_produccion")
    cantidad: Mapped[Decimal] = mapped_column(Numeric(12, 3), nullable=False)
    unidad: Mapped[str] = mapped_column(String(16), nullable=False, default="kg")
    costo_unitario_usd: Mapped[Decimal] = mapped_column(
        Numeric(12, 4), nullable=False, default=Decimal("0.0000"), server_default="0"
    )
    valor_merma_usd: Mapped[Decimal] = mapped_column(
        Numeric(14, 2), nullable=False, default=Decimal("0.00"), server_default="0"
    )
    tasa_bcv: Mapped[Decimal] = mapped_column(
        Numeric(14, 4), nullable=False, default=Decimal("1.0000"), server_default="1"
    )
    valor_merma_bs: Mapped[Decimal] = mapped_column(
        Numeric(16, 2), nullable=False, default=Decimal("0.00"), server_default="0"
    )
    documento_inventario_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("documentos_inventario.id", ondelete="SET NULL"), nullable=True
    )
    observacion: Mapped[str | None] = mapped_column(Text, nullable=True)
    registrado_por_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("empleados.id", ondelete="SET NULL"), nullable=True
    )
    registrado_por_nombre: Mapped[str | None] = mapped_column(String(120), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    cine: Mapped[Cine] = relationship("Cine")
    insumo: Mapped[InsumoControl] = relationship("InsumoControl")
    producto: Mapped[Producto | None] = relationship("Producto")
    documento_inventario: Mapped[DocumentoInventario | None] = relationship("DocumentoInventario")
    registrado_por: Mapped[Empleado | None] = relationship("Empleado")


class CierreTeoricoReal(Base):
    """Cierre periódico de Costo Teórico (receta x ventas POS) vs. Consumo Real (conteo físico 701/702)."""

    __tablename__ = "cierres_teorico_real"
    __table_args__ = (
        UniqueConstraint("cine_id", "insumo_id", "fecha_corte", name="uq_cierre_tr_cine_insumo_fecha"),
        Index("ix_cierre_tr_fecha_cine", "fecha_corte", "cine_id"),
        Index("ix_cierre_tr_insumo_fecha", "insumo_id", "fecha_corte"),
        Index("ix_cierre_tr_estado", "estado_semaforo", "fecha_corte"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    cine_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("cines.id", ondelete="RESTRICT"), nullable=False
    )
    insumo_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("insumos_control.id", ondelete="RESTRICT"), nullable=False
    )
    fecha_corte: Mapped[date] = mapped_column(Date, nullable=False)
    periodo_dias: Mapped[int] = mapped_column(Integer, nullable=False, default=7, server_default="7")
    ventas_pos_usd: Mapped[Decimal] = mapped_column(
        Numeric(14, 2), nullable=False, default=Decimal("0.00"), server_default="0"
    )
    consumo_teorico_qty: Mapped[Decimal] = mapped_column(
        Numeric(12, 3), nullable=False, default=Decimal("0.000"), server_default="0"
    )
    consumo_teorico_usd: Mapped[Decimal] = mapped_column(
        Numeric(14, 2), nullable=False, default=Decimal("0.00"), server_default="0"
    )
    consumo_real_qty: Mapped[Decimal] = mapped_column(
        Numeric(12, 3), nullable=False, default=Decimal("0.000"), server_default="0"
    )
    consumo_real_usd: Mapped[Decimal] = mapped_column(
        Numeric(14, 2), nullable=False, default=Decimal("0.00"), server_default="0"
    )
    merma_declarada_qty: Mapped[Decimal] = mapped_column(
        Numeric(12, 3), nullable=False, default=Decimal("0.000"), server_default="0"
    )
    merma_declarada_usd: Mapped[Decimal] = mapped_column(
        Numeric(14, 2), nullable=False, default=Decimal("0.00"), server_default="0"
    )
    variacion_qty: Mapped[Decimal] = mapped_column(
        Numeric(12, 3), nullable=False, default=Decimal("0.000"), server_default="0"
    )
    variacion_usd: Mapped[Decimal] = mapped_column(
        Numeric(14, 2), nullable=False, default=Decimal("0.00"), server_default="0"
    )
    variacion_pct: Mapped[Decimal] = mapped_column(
        Numeric(7, 2), nullable=False, default=Decimal("0.00"), server_default="0"
    )
    estado_semaforo: Mapped[str] = mapped_column(
        String(20), nullable=False, default="optimo", server_default="optimo"
    )
    observacion: Mapped[str | None] = mapped_column(Text, nullable=True)
    registrado_por_nombre: Mapped[str | None] = mapped_column(String(120), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    cine: Mapped[Cine] = relationship("Cine")
    insumo: Mapped[InsumoControl] = relationship("InsumoControl")
