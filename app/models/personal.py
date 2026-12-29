from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import Boolean, Column, DateTime, Enum as SAEnum, ForeignKey, Index, Integer, String, Table, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.enums import AreaTurno, EstadoTurno, RolEmpleado

if TYPE_CHECKING:
    from app.models.inventario import MovimientoInventario
    from app.models.mantenimiento import OrdenDeTrabajo
    from app.models.operaciones import Cine, Incidencia, Sala


class Empleado(Base):
    __tablename__ = "empleados"
    __table_args__ = (
        Index("ix_empleados_rol_activo", "rol", "activo"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    cine_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("cines.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    nombre: Mapped[str] = mapped_column(String(120), nullable=False)
    email: Mapped[str] = mapped_column(String(255), nullable=False, unique=True, index=True)
    rol: Mapped[RolEmpleado] = mapped_column(
        SAEnum(
            RolEmpleado,
            name="rol_empleado_enum",
            values_callable=lambda obj: [e.value for e in obj],
        ),
        nullable=False,
    )
    password_hash: Mapped[str | None] = mapped_column(String(255), nullable=True)
    debe_cambiar_password: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default="false",
    )
    activo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")

    cine: Mapped[Cine | None] = relationship("Cine", back_populates="empleados")
    permisos_overrides: Mapped[list[UsuarioPermiso]] = relationship(
        "UsuarioPermiso",
        back_populates="empleado",
        cascade="all, delete-orphan",
    )

    turnos: Mapped[list[Turno]] = relationship("Turno", back_populates="empleado")
    incidencias_reportadas: Mapped[list[Incidencia]] = relationship(
        "Incidencia",
        foreign_keys="[Incidencia.empleado_reporta_id]",
        back_populates="empleado_reporta",
    )
    ordenes_asignadas: Mapped[list[OrdenDeTrabajo]] = relationship(
        "OrdenDeTrabajo",
        back_populates="tecnico",
    )
    movimientos_inventario: Mapped[list[MovimientoInventario]] = relationship(
        "MovimientoInventario",
        back_populates="empleado",
    )


turno_salas = Table(
    "turno_salas",
    Base.metadata,
    Column("turno_id", Integer, ForeignKey("turnos.id", ondelete="CASCADE"), primary_key=True),
    Column("sala_id", Integer, ForeignKey("salas.id", ondelete="RESTRICT"), primary_key=True),
)


class Turno(Base):
    __tablename__ = "turnos"
    __table_args__ = (
        Index("ix_turnos_empleado_fecha_inicio", "empleado_id", "fecha_inicio"),
        Index("ix_turnos_sala_fecha_inicio", "sala_id", "fecha_inicio"),
        Index("ix_turnos_cine_fecha_inicio", "cine_id", "fecha_inicio"),
        Index("ix_turnos_fecha_inicio_estado", "fecha_inicio", "estado"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    empleado_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("empleados.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    cine_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("cines.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    sala_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("salas.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    area: Mapped[AreaTurno] = mapped_column(
        SAEnum(
            AreaTurno,
            name="area_turno_enum",
            values_callable=lambda obj: [e.value for e in obj],
        ),
        nullable=False,
        default=AreaTurno.SALA,
        server_default=AreaTurno.SALA.value,
    )
    notas: Mapped[str | None] = mapped_column(String(255), nullable=True)
    fecha_inicio: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    fecha_fin: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    estado: Mapped[EstadoTurno] = mapped_column(
        SAEnum(
            EstadoTurno,
            name="estado_turno_enum",
            values_callable=lambda obj: [e.value for e in obj],
        ),
        nullable=False,
        default=EstadoTurno.PROGRAMADO,
        server_default=EstadoTurno.PROGRAMADO.value,
    )

    empleado: Mapped[Empleado] = relationship("Empleado", back_populates="turnos")
    cine: Mapped[Cine | None] = relationship("Cine")
    sala: Mapped[Sala | None] = relationship("Sala", back_populates="turnos")
    salas_asignadas: Mapped[list[Sala]] = relationship(
        "Sala",
        secondary=turno_salas,
        lazy="selectin",
    )

    @property
    def sala_ids(self) -> list[int]:
        ids = [s.id for s in self.salas_asignadas]
        if ids:
            return ids
        return [self.sala_id] if self.sala_id is not None else []


class UsuarioPermiso(Base):
    """Overrides granulares de permisos (modulo, accion) sobre el rol base del empleado."""

    __tablename__ = "usuario_permisos"
    __table_args__ = (
        UniqueConstraint("empleado_id", "modulo", "accion", name="uq_usuario_permisos_emp_mod_acc"),
        Index("ix_usuario_permisos_empleado_modulo", "empleado_id", "modulo"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    empleado_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("empleados.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    modulo: Mapped[str] = mapped_column(String(50), nullable=False)
    accion: Mapped[str] = mapped_column(String(50), nullable=False)
    permitido: Mapped[bool] = mapped_column(Boolean, nullable=False)

    empleado: Mapped[Empleado] = relationship("Empleado", back_populates="permisos_overrides")
