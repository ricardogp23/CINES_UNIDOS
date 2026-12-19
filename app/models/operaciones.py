from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, Integer, String, Text, func, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.inventario import Producto
    from app.models.mantenimiento import Activo, OrdenDeTrabajo
    from app.models.personal import Empleado, Turno
    from app.models.pos import RegistroVentaPOS


class Cine(Base):
    __tablename__ = "cines"
    __table_args__ = (
        Index("ix_cines_ciudad_activo", "ciudad", "activo"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    codigo_externo: Mapped[str | None] = mapped_column(String(20), nullable=True, unique=True, index=True)
    nombre: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    ciudad: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    direccion: Mapped[str | None] = mapped_column(String(255), nullable=True)
    foto_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    activo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")

    salas: Mapped[list[Sala]] = relationship(
        "Sala",
        back_populates="cine",
        cascade="all, delete-orphan",
    )
    empleados: Mapped[list[Empleado]] = relationship(
        "Empleado",
        back_populates="cine",
    )
    productos: Mapped[list[Producto]] = relationship(
        "Producto",
        back_populates="cine",
    )
    ventas_pos: Mapped[list[RegistroVentaPOS]] = relationship(
        "RegistroVentaPOS",
        back_populates="cine",
    )


class Sala(Base):
    __tablename__ = "salas"
    __table_args__ = (
        Index("ix_salas_cine_id_activa", "cine_id", "activa"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    cine_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("cines.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    nombre: Mapped[str] = mapped_column(String(80), nullable=False)
    capacidad: Mapped[int] = mapped_column(Integer, nullable=False)
    activa: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    vista_screen_number: Mapped[str | None] = mapped_column(String(32), nullable=True, index=True)

    cine: Mapped[Cine] = relationship("Cine", back_populates="salas")
    turnos: Mapped[list[Turno]] = relationship("Turno", back_populates="sala")
    activos: Mapped[list[Activo]] = relationship("Activo", back_populates="sala")
    incidencias: Mapped[list[Incidencia]] = relationship("Incidencia", back_populates="sala")


class Incidencia(Base):
    __tablename__ = "incidencias"
    __table_args__ = (
        Index("ix_incidencias_sala_estado", "sala_id", "estado"),
        Index("ix_incidencias_created_at", "created_at"),
        Index("ix_incidencias_prioridad", "prioridad"),
        Index("ix_incidencias_responsable_id", "responsable_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    sala_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("salas.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    empleado_reporta_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("empleados.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    asunto: Mapped[str] = mapped_column(
        String(180),
        nullable=False,
        default="Incidencia operativa",
        server_default="Incidencia operativa",
    )
    prioridad: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="media",
        server_default="media",
    )
    responsable_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("empleados.id", ondelete="SET NULL"),
        nullable=True,
    )
    responsable_nombre: Mapped[str | None] = mapped_column(String(140), nullable=True)
    descripcion: Mapped[str] = mapped_column(Text, nullable=False)
    estado: Mapped[str] = mapped_column(
        String(60),
        nullable=False,
        default="abierta",
        server_default="abierta",
    )
    equipos_afectados: Mapped[list[dict[str, Any]]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default=text("'[]'::jsonb"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    sala: Mapped[Sala] = relationship("Sala", back_populates="incidencias")
    empleado_reporta: Mapped[Empleado] = relationship(
        "Empleado",
        foreign_keys=[empleado_reporta_id],
        back_populates="incidencias_reportadas",
    )
    responsable: Mapped[Empleado | None] = relationship(
        "Empleado",
        foreign_keys=[responsable_id],
    )
    ordenes_de_trabajo: Mapped[list[OrdenDeTrabajo]] = relationship(
        "OrdenDeTrabajo",
        back_populates="incidencia",
    )
    bitacora: Mapped[list[IncidenciaBitacora]] = relationship(
        "IncidenciaBitacora",
        back_populates="incidencia",
        cascade="all, delete-orphan",
        order_by="IncidenciaBitacora.created_at.asc(), IncidenciaBitacora.id.asc()",
    )


class IncidenciaBitacora(Base):
    __tablename__ = "incidencia_bitacora"
    __table_args__ = (
        Index("ix_incidencia_bitacora_inc_created", "incidencia_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    incidencia_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("incidencias.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    autor_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("empleados.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    autor_nombre: Mapped[str] = mapped_column(String(140), nullable=False)
    autor_rol: Mapped[str | None] = mapped_column(String(40), nullable=True)
    tipo_evento: Mapped[str] = mapped_column(String(40), nullable=False, default="nota", server_default="nota")
    estado_anterior: Mapped[str | None] = mapped_column(String(30), nullable=True)
    estado_nuevo: Mapped[str | None] = mapped_column(String(30), nullable=True)
    mensaje: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    incidencia: Mapped[Incidencia] = relationship("Incidencia", back_populates="bitacora")


class IncidenciaEstado(Base):
    """Catálogo configurable de estatus de incidencias (paridad con ticket_estados de Venelectronics)."""

    __tablename__ = "incidencia_estados"
    __table_args__ = (
        Index("ix_incidencia_estados_orden", "orden", "id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    codigo: Mapped[str] = mapped_column(String(60), nullable=False, unique=True)
    nombre: Mapped[str] = mapped_column(String(100), nullable=False)
    color: Mapped[str] = mapped_column(String(30), nullable=False, default="crimson", server_default="crimson")
    es_cierre: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    orden: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    activo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
