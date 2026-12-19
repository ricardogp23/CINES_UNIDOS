from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import TYPE_CHECKING

from sqlalchemy import (
    Boolean,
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
    from app.models.operaciones import Cine, Incidencia
    from app.models.personal import Empleado


class ChecklistPlantillaItem(Base):
    """Catálogo maestro de puntos de inspección para Apertura y Cierre de Sede."""

    __tablename__ = "checklist_plantilla_items"
    __table_args__ = (
        Index("ix_chk_plantilla_turno_area", "tipo_turno", "area", "orden"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    codigo: Mapped[str] = mapped_column(String(32), nullable=False, unique=True, index=True)
    tipo_turno: Mapped[str] = mapped_column(String(20), nullable=False, index=True)  # apertura | cierre
    area: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    titulo: Mapped[str] = mapped_column(String(160), nullable=False)
    descripcion: Mapped[str | None] = mapped_column(Text, nullable=True)
    es_critico: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    requiere_valor_numerico: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    unidad_medida: Mapped[str | None] = mapped_column(String(24), nullable=True)
    rango_min: Mapped[Decimal | None] = mapped_column(Numeric(10, 2), nullable=True)
    rango_max: Mapped[Decimal | None] = mapped_column(Numeric(10, 2), nullable=True)
    orden: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default="1")
    activo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")


class ChecklistAuditoria(Base):
    """Auditoría operativa diaria (Apertura 10:30 AM o Cierre 11:00 PM) por sede."""

    __tablename__ = "checklist_auditorias"
    __table_args__ = (
        UniqueConstraint("cine_id", "fecha_operativa", "tipo_turno", name="uq_chk_auditoria_sede_fecha_turno"),
        Index("ix_chk_auditoria_fecha_turno", "fecha_operativa", "tipo_turno"),
        Index("ix_chk_auditoria_cine_fecha", "cine_id", "fecha_operativa"),
        Index("ix_chk_auditoria_estado", "estado"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    cine_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("cines.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    fecha_operativa: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    tipo_turno: Mapped[str] = mapped_column(String(20), nullable=False)  # apertura | cierre
    estado: Mapped[str] = mapped_column(
        String(24), nullable=False, default="en_progreso", server_default="en_progreso"
    )  # en_progreso | completado | con_hallazgos
    responsable_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("empleados.id", ondelete="SET NULL"),
        nullable=True,
    )
    responsable_nombre: Mapped[str | None] = mapped_column(String(140), nullable=True)
    score_cumplimiento: Mapped[Decimal] = mapped_column(
        Numeric(5, 2), nullable=False, default=Decimal("0.00"), server_default="0"
    )
    total_items: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    items_ok: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    items_falla: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    items_criticos_falla: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    observaciones_generales: Mapped[str | None] = mapped_column(Text, nullable=True)
    iniciado_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    completado_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    cine: Mapped[Cine] = relationship("Cine")
    responsable: Mapped[Empleado | None] = relationship("Empleado")
    respuestas: Mapped[list[ChecklistRespuesta]] = relationship(
        "ChecklistRespuesta",
        back_populates="auditoria",
        cascade="all, delete-orphan",
        order_by="ChecklistRespuesta.id.asc()",
    )


class ChecklistRespuesta(Base):
    """Resultado individual de cada punto inspeccionado dentro de una auditoría."""

    __tablename__ = "checklist_respuestas"
    __table_args__ = (
        UniqueConstraint("auditoria_id", "plantilla_item_id", name="uq_chk_respuesta_aud_item"),
        Index("ix_chk_respuesta_estado", "estado"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    auditoria_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("checklist_auditorias.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    plantilla_item_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("checklist_plantilla_items.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    estado: Mapped[str] = mapped_column(
        String(20), nullable=False, default="pendiente", server_default="pendiente"
    )  # pendiente | ok | falla | na
    valor_medido: Mapped[Decimal | None] = mapped_column(Numeric(10, 2), nullable=True)
    fuera_de_rango: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    observacion: Mapped[str | None] = mapped_column(Text, nullable=True)
    incidencia_generada_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("incidencias.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    auditoria: Mapped[ChecklistAuditoria] = relationship("ChecklistAuditoria", back_populates="respuestas")
    plantilla_item: Mapped[ChecklistPlantillaItem] = relationship("ChecklistPlantillaItem")
    incidencia_generada: Mapped[Incidencia | None] = relationship("Incidencia")
