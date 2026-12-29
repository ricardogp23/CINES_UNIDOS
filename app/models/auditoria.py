from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, ForeignKey, Index, Integer, JSON, String, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class AuditLogSistema(Base):
    """Registro inmutable de auditoría de acciones de usuarios y seguridad (Audit Log)."""

    __tablename__ = "audit_log_sistema"
    __table_args__ = (
        Index("ix_audit_log_created_at", "created_at"),
        Index("ix_audit_log_modulo_created", "modulo", "created_at"),
        Index("ix_audit_log_severidad_created", "severidad", "created_at"),
        Index("ix_audit_log_usuario_created", "usuario_id", "created_at"),
        Index("ix_audit_log_cine_created", "cine_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    usuario_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("empleados.id", ondelete="SET NULL"), nullable=True
    )
    usuario_nombre: Mapped[str] = mapped_column(String(120), nullable=False, default="Sistema")
    usuario_email: Mapped[str] = mapped_column(String(255), nullable=False, default="sistema@cines.local")
    usuario_rol: Mapped[str] = mapped_column(String(40), nullable=False, default="sistema")
    cine_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("cines.id", ondelete="SET NULL"), nullable=True
    )
    modulo: Mapped[str] = mapped_column(String(40), nullable=False)
    accion: Mapped[str] = mapped_column(String(80), nullable=False)
    entidad: Mapped[str | None] = mapped_column(String(60), nullable=True)
    entidad_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    severidad: Mapped[str] = mapped_column(
        String(16), nullable=False, default="info", server_default="info"
    )
    metodo_http: Mapped[str] = mapped_column(String(10), nullable=False, default="POST")
    ruta: Mapped[str] = mapped_column(String(220), nullable=False)
    status_code: Mapped[int] = mapped_column(Integer, nullable=False, default=200)
    ip_origen: Mapped[str | None] = mapped_column(String(64), nullable=True)
    resumen: Mapped[str] = mapped_column(String(320), nullable=False)
    detalle_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
