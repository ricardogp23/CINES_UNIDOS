from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import TYPE_CHECKING

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Enum as SAEnum,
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
from app.models.enums import (
    CategoriaProducto,
    EstadoDocumentoInventario,
    TipoAlmacen,
    TipoMovimiento,
    TipoOperacionInventario,
)

if TYPE_CHECKING:
    from app.models.operaciones import Cine
    from app.models.personal import Empleado


class Almacen(Base):
    """Almacenes físicos por sede (Depósito, Caramelería, Cuarto Frío) y ubicaciones de sistema/tránsito."""

    __tablename__ = "almacenes"
    __table_args__ = (
        Index("ix_almacenes_cine_tipo", "cine_id", "tipo"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    cine_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("cines.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    codigo: Mapped[str] = mapped_column(String(40), nullable=False, unique=True, index=True)
    nombre: Mapped[str] = mapped_column(String(140), nullable=False)
    tipo: Mapped[TipoAlmacen] = mapped_column(
        SAEnum(
            TipoAlmacen,
            name="tipo_almacen_enum",
            values_callable=lambda obj: [e.value for e in obj],
        ),
        nullable=False,
    )
    es_virtual: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    es_transito: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    activo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    cine: Mapped[Cine | None] = relationship("Cine")
    existencias: Mapped[list[StockAlmacen]] = relationship("StockAlmacen", back_populates="almacen")


class Producto(Base):
    __tablename__ = "productos"
    __table_args__ = (
        Index("ix_productos_categoria_nombre", "categoria", "nombre"),
        Index("ix_productos_cine_categoria", "cine_id", "categoria"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    cine_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("cines.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    nombre: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    descripcion: Mapped[str | None] = mapped_column(String(255), nullable=True)
    foto_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    categoria: Mapped[CategoriaProducto] = mapped_column(
        SAEnum(
            CategoriaProducto,
            name="categoria_producto_enum",
            values_callable=lambda obj: [e.value for e in obj],
        ),
        nullable=False,
    )
    precio: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    precio_bs: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    stock_actual: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    stock_minimo: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    vista_item_code: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    es_combo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    modo_combo_inventario: Mapped[str] = mapped_column(
        String(24),
        nullable=False,
        default="kit_virtual",
        server_default="kit_virtual",
    )

    cine: Mapped[Cine | None] = relationship("Cine", back_populates="productos")
    movimientos: Mapped[list[MovimientoInventario]] = relationship(
        "MovimientoInventario",
        back_populates="producto",
    )
    existencias: Mapped[list[StockAlmacen]] = relationship(
        "StockAlmacen",
        back_populates="producto",
    )


class StockAlmacen(Base):
    """Existencias exactas (quants) por almacén, producto y lote. Nunca negativas."""

    __tablename__ = "stock_almacen"
    __table_args__ = (
        UniqueConstraint("almacen_id", "producto_id", "lote", name="uq_stock_almacen_prod_lote"),
        CheckConstraint("cantidad_disponible >= 0", name="ck_stock_almacen_disp_nonneg"),
        CheckConstraint("cantidad_reservada >= 0", name="ck_stock_almacen_res_nonneg"),
        Index("ix_stock_almacen_prod", "producto_id", "almacen_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    almacen_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("almacenes.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    producto_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("productos.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    lote: Mapped[str] = mapped_column(String(60), nullable=False, default="GENERAL", server_default="GENERAL")
    fecha_vencimiento: Mapped[date | None] = mapped_column(Date, nullable=True)
    cantidad_disponible: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    cantidad_reservada: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    costo_promedio_usd: Mapped[Decimal] = mapped_column(
        Numeric(12, 4), nullable=False, default=Decimal("0.0000"), server_default="0"
    )
    stock_minimo: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

    almacen: Mapped[Almacen] = relationship("Almacen", back_populates="existencias")
    producto: Mapped[Producto] = relationship("Producto", back_populates="existencias")


class DocumentoInventario(Base):
    """Cabecera de operación ERP (Recepción, Transferencia con Tránsito, Salida, Ajuste, Reverso)."""

    __tablename__ = "documentos_inventario"
    __table_args__ = (
        Index("ix_doc_inv_estado_created", "estado", "created_at"),
        Index("ix_doc_inv_tipo_created", "tipo_operacion", "created_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    correlativo: Mapped[str] = mapped_column(String(40), nullable=False, unique=True, index=True)
    tipo_operacion: Mapped[TipoOperacionInventario] = mapped_column(
        SAEnum(
            TipoOperacionInventario,
            name="tipo_operacion_inv_enum",
            values_callable=lambda obj: [e.value for e in obj],
        ),
        nullable=False,
    )
    codigo_sap: Mapped[str] = mapped_column(String(10), nullable=False)
    estado: Mapped[EstadoDocumentoInventario] = mapped_column(
        SAEnum(
            EstadoDocumentoInventario,
            name="estado_doc_inv_enum",
            values_callable=lambda obj: [e.value for e in obj],
        ),
        nullable=False,
        default=EstadoDocumentoInventario.BORRADOR,
        server_default="borrador",
    )
    almacen_origen_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("almacenes.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    almacen_destino_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("almacenes.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    almacen_transito_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("almacenes.id", ondelete="RESTRICT"), nullable=True, index=True
    )
    usar_transito: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    referencia_externa: Mapped[str | None] = mapped_column(String(120), nullable=True)
    motivo: Mapped[str | None] = mapped_column(Text, nullable=True)
    tasa_bcv: Mapped[Decimal] = mapped_column(
        Numeric(14, 4), nullable=False, default=Decimal("0.0000"), server_default="0"
    )
    total_unidades: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    valor_total_usd: Mapped[Decimal] = mapped_column(
        Numeric(14, 2), nullable=False, default=Decimal("0.00"), server_default="0"
    )
    documento_origen_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("documentos_inventario.id", ondelete="SET NULL"), nullable=True
    )
    creado_por_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("empleados.id", ondelete="RESTRICT"), nullable=False
    )
    validado_por_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("empleados.id", ondelete="SET NULL"), nullable=True
    )
    recibido_por_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("empleados.id", ondelete="SET NULL"), nullable=True
    )
    fecha_despacho: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    fecha_recepcion: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    almacen_origen: Mapped[Almacen] = relationship("Almacen", foreign_keys=[almacen_origen_id])
    almacen_destino: Mapped[Almacen] = relationship("Almacen", foreign_keys=[almacen_destino_id])
    almacen_transito: Mapped[Almacen | None] = relationship("Almacen", foreign_keys=[almacen_transito_id])
    creado_por: Mapped[Empleado] = relationship("Empleado", foreign_keys=[creado_por_id])
    validado_por: Mapped[Empleado | None] = relationship("Empleado", foreign_keys=[validado_por_id])
    recibido_por: Mapped[Empleado | None] = relationship("Empleado", foreign_keys=[recibido_por_id])
    lineas: Mapped[list[DocumentoInventarioLinea]] = relationship(
        "DocumentoInventarioLinea",
        back_populates="documento",
        cascade="all, delete-orphan",
        order_by="DocumentoInventarioLinea.id",
    )
    movimientos: Mapped[list[MovimientoInventario]] = relationship(
        "MovimientoInventario",
        back_populates="documento",
        order_by="MovimientoInventario.id",
    )


class DocumentoInventarioLinea(Base):
    """Línea de producto dentro de un DocumentoInventario, con seguimiento exacto de tránsito."""

    __tablename__ = "documento_inventario_lineas"
    __table_args__ = (
        CheckConstraint("cantidad_enviada > 0", name="ck_doc_linea_enviada_pos"),
        CheckConstraint("cantidad_recibida >= 0", name="ck_doc_linea_recibida_nonneg"),
        CheckConstraint("cantidad_merma_transito >= 0", name="ck_doc_linea_merma_nonneg"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    documento_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("documentos_inventario.id", ondelete="CASCADE"), nullable=False, index=True
    )
    producto_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("productos.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    producto_destino_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("productos.id", ondelete="RESTRICT"), nullable=True
    )
    lote: Mapped[str] = mapped_column(String(60), nullable=False, default="GENERAL", server_default="GENERAL")
    fecha_vencimiento: Mapped[date | None] = mapped_column(Date, nullable=True)
    cantidad_enviada: Mapped[int] = mapped_column(Integer, nullable=False)
    cantidad_recibida: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    cantidad_merma_transito: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    costo_unitario_usd: Mapped[Decimal] = mapped_column(
        Numeric(12, 4), nullable=False, default=Decimal("0.0000"), server_default="0"
    )
    valor_total_usd: Mapped[Decimal] = mapped_column(
        Numeric(14, 2), nullable=False, default=Decimal("0.00"), server_default="0"
    )
    notas: Mapped[str | None] = mapped_column(String(255), nullable=True)

    documento: Mapped[DocumentoInventario] = relationship("DocumentoInventario", back_populates="lineas")
    producto: Mapped[Producto] = relationship("Producto", foreign_keys=[producto_id])
    producto_destino: Mapped[Producto | None] = relationship("Producto", foreign_keys=[producto_destino_id])


class MovimientoInventario(Base):
    """Libro mayor (Kardex) inmutable de doble partida con saldos antes y después."""

    __tablename__ = "movimientos_inventario"
    __table_args__ = (
        Index("ix_movimientos_producto_created_at", "producto_id", "created_at"),
        Index("ix_movimientos_tipo_created_at", "tipo", "created_at"),
        Index("ix_movimientos_doc_id", "documento_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    documento_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("documentos_inventario.id", ondelete="RESTRICT"), nullable=True
    )
    codigo_movimiento: Mapped[str | None] = mapped_column(String(10), nullable=True, index=True)
    almacen_origen_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("almacenes.id", ondelete="RESTRICT"), nullable=True, index=True
    )
    almacen_destino_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("almacenes.id", ondelete="RESTRICT"), nullable=True, index=True
    )
    producto_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("productos.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    empleado_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("empleados.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    tipo: Mapped[TipoMovimiento] = mapped_column(
        SAEnum(
            TipoMovimiento,
            name="tipo_movimiento_enum",
            values_callable=lambda obj: [e.value for e in obj],
        ),
        nullable=False,
    )
    cantidad: Mapped[int] = mapped_column(Integer, nullable=False)
    lote: Mapped[str] = mapped_column(String(60), nullable=False, default="GENERAL", server_default="GENERAL")
    fecha_vencimiento: Mapped[date | None] = mapped_column(Date, nullable=True)
    stock_origen_antes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    stock_origen_despues: Mapped[int | None] = mapped_column(Integer, nullable=True)
    stock_destino_antes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    stock_destino_despues: Mapped[int | None] = mapped_column(Integer, nullable=True)
    costo_unitario_usd: Mapped[Decimal | None] = mapped_column(Numeric(12, 4), nullable=True)
    valor_total_usd: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    tasa_bcv: Mapped[Decimal | None] = mapped_column(Numeric(14, 4), nullable=True)
    referencia: Mapped[str | None] = mapped_column(String(120), nullable=True)
    motivo: Mapped[str | None] = mapped_column(String(255), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    documento: Mapped[DocumentoInventario | None] = relationship("DocumentoInventario", back_populates="movimientos")
    almacen_origen: Mapped[Almacen | None] = relationship("Almacen", foreign_keys=[almacen_origen_id])
    almacen_destino: Mapped[Almacen | None] = relationship("Almacen", foreign_keys=[almacen_destino_id])
    producto: Mapped[Producto] = relationship("Producto", back_populates="movimientos")
    empleado: Mapped[Empleado] = relationship("Empleado", back_populates="movimientos_inventario")
