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
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.mermas import InsumoControl
    from app.models.operaciones import Cine


class ProveedorCRM(Base):
    """Módulo 07: Maestro de proveedores de Caramelería y repuestos técnicos."""

    __tablename__ = "proveedores_crm"
    __table_args__ = (
        CheckConstraint("lead_time_prom_dias >= 1", name="ck_prov_lead_time_pos"),
        Index("ix_proveedores_crm_cat_activo", "categoria", "activo"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    codigo: Mapped[str] = mapped_column(String(32), nullable=False, unique=True)
    razon_social: Mapped[str] = mapped_column(String(160), nullable=False)
    rif: Mapped[str] = mapped_column(String(32), nullable=False)
    categoria: Mapped[str] = mapped_column(String(40), nullable=False, default="maiz_insumos")
    contacto_nombre: Mapped[str | None] = mapped_column(String(120), nullable=True)
    telefono: Mapped[str | None] = mapped_column(String(40), nullable=True)
    email: Mapped[str | None] = mapped_column(String(140), nullable=True)
    lead_time_prom_dias: Mapped[int] = mapped_column(Integer, nullable=False, default=4, server_default="4")
    condicion_pago: Mapped[str] = mapped_column(String(60), nullable=False, default="Crédito 15 días")
    rating_cumplimiento: Mapped[Decimal] = mapped_column(
        Numeric(4, 1), nullable=False, default=Decimal("95.0"), server_default="95.0"
    )
    activo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class OrdenCompra(Base):
    """Módulo 07: Órdenes de Compra de reabastecimiento con control de Lead Time y recepción."""

    __tablename__ = "ordenes_compra"
    __table_args__ = (
        CheckConstraint("total_con_iva_usd >= 0", name="ck_oc_total_nonneg"),
        Index("ix_oc_estado_fecha", "estado", "fecha_emision"),
        Index("ix_oc_proveedor_id", "proveedor_id"),
        Index("ix_oc_cine_id", "cine_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    codigo: Mapped[str] = mapped_column(String(32), nullable=False, unique=True)
    proveedor_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("proveedores_crm.id", ondelete="RESTRICT"), nullable=False
    )
    cine_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("cines.id", ondelete="SET NULL"), nullable=True)
    fecha_emision: Mapped[date] = mapped_column(Date, nullable=False)
    fecha_entrega_estimada: Mapped[date] = mapped_column(Date, nullable=False)
    fecha_recepcion_real: Mapped[date | None] = mapped_column(Date, nullable=True)
    estado: Mapped[str] = mapped_column(String(24), nullable=False, default="aprobada")
    subtotal_sin_iva_usd: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False, default=Decimal("0.00"))
    iva_usd: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False, default=Decimal("0.00"))
    total_con_iva_usd: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False, default=Decimal("0.00"))
    tasa_bcv: Mapped[Decimal] = mapped_column(Numeric(14, 4), nullable=False, default=Decimal("1.0000"))
    total_con_iva_bs: Mapped[Decimal] = mapped_column(Numeric(16, 2), nullable=False, default=Decimal("0.00"))
    lead_time_real_dias: Mapped[int | None] = mapped_column(Integer, nullable=True)
    observacion: Mapped[str | None] = mapped_column(Text, nullable=True)
    creado_por_nombre: Mapped[str | None] = mapped_column(String(120), nullable=True)
    aprobado_por_nombre: Mapped[str | None] = mapped_column(String(120), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())

    proveedor: Mapped[ProveedorCRM] = relationship("ProveedorCRM")
    cine: Mapped[Cine | None] = relationship("Cine")
    items: Mapped[list[OrdenCompraItem]] = relationship(
        "OrdenCompraItem",
        back_populates="orden_compra",
        cascade="all, delete-orphan",
        order_by="OrdenCompraItem.id.asc()",
    )


class OrdenCompraItem(Base):
    __tablename__ = "ordenes_compra_items"
    __table_args__ = (
        CheckConstraint("cantidad_solicitada > 0", name="ck_oc_item_cant_pos"),
        Index("ix_oc_items_orden_id", "orden_compra_id"),
        Index("ix_oc_items_insumo_id", "insumo_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    orden_compra_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("ordenes_compra.id", ondelete="CASCADE"), nullable=False
    )
    insumo_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("insumos_control.id", ondelete="SET NULL"), nullable=True
    )
    sku: Mapped[str | None] = mapped_column(String(48), nullable=True, index=True)
    descripcion: Mapped[str] = mapped_column(String(180), nullable=False)
    unidad: Mapped[str] = mapped_column(String(20), nullable=False, default="und")
    cantidad_solicitada: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    cantidad_recibida: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"), server_default="0")
    costo_unitario_usd: Mapped[Decimal] = mapped_column(Numeric(12, 4), nullable=False)
    subtotal_usd: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)

    orden_compra: Mapped[OrdenCompra] = relationship("OrdenCompra", back_populates="items")
    insumo: Mapped[InsumoControl | None] = relationship("InsumoControl")
