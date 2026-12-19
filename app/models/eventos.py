from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import TYPE_CHECKING

from sqlalchemy import (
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
    from app.models.inventario import Producto
    from app.models.operaciones import Cine, Sala
    from app.models.personal import Empleado


class EventoB2B(Base):
    """Alquiler de Salas, Eventos Corporativos, Colegios, Cumpleaños y Premieres B2B."""

    __tablename__ = "eventos_b2b"
    __table_args__ = (
        Index("ix_eventos_b2b_cine_fecha", "cine_id", "fecha_evento"),
        Index("ix_eventos_b2b_sala_fecha", "sala_id", "fecha_evento"),
        Index("ix_eventos_b2b_estado", "estado"),
        Index("ix_eventos_b2b_tipo", "tipo_evento"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    codigo: Mapped[str] = mapped_column(String(32), nullable=False, unique=True, index=True)
    cine_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("cines.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    sala_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("salas.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    tipo_evento: Mapped[str] = mapped_column(
        String(30), nullable=False, default="corporativo", server_default="corporativo"
    )  # cumpleanos | colegio | premiere | corporativo | privado
    estado: Mapped[str] = mapped_column(
        String(30), nullable=False, default="cotizado", server_default="cotizado"
    )  # prospecto | cotizado | anticipo_recibido | confirmado | ejecutado | cancelado

    # Datos del cliente
    titulo_evento: Mapped[str] = mapped_column(String(180), nullable=False)
    cliente_nombre: Mapped[str] = mapped_column(String(160), nullable=False)
    cliente_empresa: Mapped[str | None] = mapped_column(String(160), nullable=True)
    cliente_rif: Mapped[str | None] = mapped_column(String(40), nullable=True)
    cliente_telefono: Mapped[str | None] = mapped_column(String(40), nullable=True)
    cliente_email: Mapped[str | None] = mapped_column(String(160), nullable=True)

    # Agenda y ficha operativa de sala
    fecha_evento: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    hora_inicio: Mapped[str] = mapped_column(String(8), nullable=False, default="10:00", server_default="10:00")
    hora_fin: Mapped[str] = mapped_column(String(8), nullable=False, default="13:00", server_default="13:00")
    asistentes_estimados: Mapped[int] = mapped_column(Integer, nullable=False, default=60, server_default="60")
    pelicula_o_contenido: Mapped[str | None] = mapped_column(String(180), nullable=True)
    formato_proyeccion: Mapped[str] = mapped_column(String(30), nullable=False, default="DCP", server_default="DCP")
    hora_prueba_tecnica: Mapped[str | None] = mapped_column(String(8), nullable=True)
    notas_operativas: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Desglose financiero (Base Sin IVA + IVA 16% Venezuela + Tasa BCV)
    tarifa_sala_sin_iva_usd: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, default=Decimal("0.00"), server_default="0"
    )
    subtotal_combos_sin_iva_usd: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, default=Decimal("0.00"), server_default="0"
    )
    subtotal_servicios_sin_iva_usd: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, default=Decimal("0.00"), server_default="0"
    )
    base_sin_iva_usd: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, default=Decimal("0.00"), server_default="0"
    )
    iva_usd: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, default=Decimal("0.00"), server_default="0"
    )
    total_con_iva_usd: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, default=Decimal("0.00"), server_default="0"
    )
    tasa_bcv: Mapped[Decimal] = mapped_column(
        Numeric(12, 4), nullable=False, default=Decimal("1.0000"), server_default="1"
    )
    base_sin_iva_bs: Mapped[Decimal] = mapped_column(
        Numeric(16, 2), nullable=False, default=Decimal("0.00"), server_default="0"
    )
    iva_bs: Mapped[Decimal] = mapped_column(
        Numeric(16, 2), nullable=False, default=Decimal("0.00"), server_default="0"
    )
    total_con_iva_bs: Mapped[Decimal] = mapped_column(
        Numeric(16, 2), nullable=False, default=Decimal("0.00"), server_default="0"
    )

    # Control de anticipos
    anticipo_requerido_pct: Mapped[Decimal] = mapped_column(
        Numeric(5, 2), nullable=False, default=Decimal("50.00"), server_default="50"
    )
    anticipo_pagado_usd: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, default=Decimal("0.00"), server_default="0"
    )
    saldo_pendiente_usd: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, default=Decimal("0.00"), server_default="0"
    )
    validez_dias: Mapped[int] = mapped_column(Integer, nullable=False, default=7, server_default="7")

    responsable_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("empleados.id", ondelete="SET NULL"),
        nullable=True,
    )
    responsable_nombre: Mapped[str | None] = mapped_column(String(140), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    cine: Mapped[Cine] = relationship("Cine")
    sala: Mapped[Sala | None] = relationship("Sala")
    responsable: Mapped[Empleado | None] = relationship("Empleado")
    items: Mapped[list[EventoB2BItem]] = relationship(
        "EventoB2BItem",
        back_populates="evento",
        cascade="all, delete-orphan",
        order_by="EventoB2BItem.id.asc()",
    )
    pagos: Mapped[list[EventoB2BPago]] = relationship(
        "EventoB2BPago",
        back_populates="evento",
        cascade="all, delete-orphan",
        order_by="EventoB2BPago.fecha_pago.desc(), EventoB2BPago.id.desc()",
    )
    seguimientos: Mapped[list[EventoB2BSeguimiento]] = relationship(
        "EventoB2BSeguimiento",
        back_populates="evento",
        cascade="all, delete-orphan",
        order_by="EventoB2BSeguimiento.created_at.desc(), EventoB2BSeguimiento.id.desc()",
    )


class EventoB2BItem(Base):
    """Línea cotizada de combo de Caramelería o servicio adicional dentro de un evento B2B."""

    __tablename__ = "evento_b2b_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    evento_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("eventos_b2b.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    producto_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("productos.id", ondelete="SET NULL"),
        nullable=True,
    )
    categoria: Mapped[str] = mapped_column(
        String(24), nullable=False, default="carameleria", server_default="carameleria"
    )  # carameleria | servicio
    descripcion: Mapped[str] = mapped_column(String(180), nullable=False)
    cantidad: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default="1")
    precio_unitario_sin_iva_usd: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    subtotal_sin_iva_usd: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)

    evento: Mapped[EventoB2B] = relationship("EventoB2B", back_populates="items")
    producto: Mapped[Producto | None] = relationship("Producto")


class EventoB2BPago(Base):
    """Registro de anticipos y abonos asociados a un evento B2B."""

    __tablename__ = "evento_b2b_pagos"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    evento_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("eventos_b2b.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    fecha_pago: Mapped[date] = mapped_column(Date, nullable=False)
    monto_usd: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    tasa_bcv: Mapped[Decimal] = mapped_column(Numeric(12, 4), nullable=False)
    monto_bs: Mapped[Decimal] = mapped_column(Numeric(16, 2), nullable=False)
    metodo_pago: Mapped[str] = mapped_column(String(32), nullable=False)
    referencia: Mapped[str | None] = mapped_column(String(80), nullable=True)
    observacion: Mapped[str | None] = mapped_column(String(300), nullable=True)
    registrado_por: Mapped[str | None] = mapped_column(String(140), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    evento: Mapped[EventoB2B] = relationship("EventoB2B", back_populates="pagos")


class EventoB2BSeguimiento(Base):
    """Bitácora cronológica de gestión comercial por cliente/evento."""

    __tablename__ = "evento_b2b_seguimientos"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    evento_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("eventos_b2b.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    tipo: Mapped[str] = mapped_column(
        String(30), nullable=False, default="nota", server_default="nota"
    )  # creacion | llamada | whatsapp | correo | visita | cambio_estado | anticipo | nota
    comentario: Mapped[str] = mapped_column(Text, nullable=False)
    estado_anterior: Mapped[str | None] = mapped_column(String(30), nullable=True)
    estado_nuevo: Mapped[str | None] = mapped_column(String(30), nullable=True)
    autor_nombre: Mapped[str | None] = mapped_column(String(140), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    evento: Mapped[EventoB2B] = relationship("EventoB2B", back_populates="seguimientos")
