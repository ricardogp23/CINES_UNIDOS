from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import DateTime, Enum as SAEnum, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.enums import EstadoOrdenTrabajo, TipoActivo

if TYPE_CHECKING:
    from app.models.operaciones import Incidencia, Sala
    from app.models.personal import Empleado


class Activo(Base):
    __tablename__ = "activos"
    __table_args__ = (
        Index("ix_activos_sala_tipo", "sala_id", "tipo"),
        Index("ix_activos_proximo_mantenimiento", "proximo_mantenimiento"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    sala_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("salas.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    tipo: Mapped[TipoActivo] = mapped_column(
        SAEnum(
            TipoActivo,
            name="tipo_activo_enum",
            values_callable=lambda obj: [e.value for e in obj],
        ),
        nullable=False,
    )
    modelo: Mapped[str] = mapped_column(String(120), nullable=False)
    horas_uso: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    proximo_mantenimiento: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    sala: Mapped[Sala] = relationship("Sala", back_populates="activos")
    ordenes_de_trabajo: Mapped[list[OrdenDeTrabajo]] = relationship(
        "OrdenDeTrabajo",
        back_populates="activo",
    )


class OrdenDeTrabajo(Base):
    __tablename__ = "ordenes_de_trabajo"
    __table_args__ = (
        Index("ix_ordenes_estado_fecha_programada", "estado", "fecha_programada"),
        Index("ix_ordenes_tecnico_estado", "tecnico_id", "estado"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    activo_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("activos.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    incidencia_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("incidencias.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    tecnico_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("empleados.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    descripcion: Mapped[str] = mapped_column(Text, nullable=False)
    estado: Mapped[EstadoOrdenTrabajo] = mapped_column(
        SAEnum(
            EstadoOrdenTrabajo,
            name="estado_orden_trabajo_enum",
            values_callable=lambda obj: [e.value for e in obj],
        ),
        nullable=False,
        default=EstadoOrdenTrabajo.PENDIENTE,
        server_default=EstadoOrdenTrabajo.PENDIENTE.value,
    )
    fecha_programada: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    activo: Mapped[Activo] = relationship("Activo", back_populates="ordenes_de_trabajo")
    incidencia: Mapped[Incidencia | None] = relationship("Incidencia", back_populates="ordenes_de_trabajo")
    tecnico: Mapped[Empleado | None] = relationship("Empleado", back_populates="ordenes_asignadas")
