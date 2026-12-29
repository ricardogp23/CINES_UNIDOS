from __future__ import annotations

from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict


class AuditLogItemRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    created_at: datetime
    usuario_id: int | None = None
    usuario_nombre: str
    usuario_email: str
    usuario_rol: str
    cine_id: int | None = None
    sede_nombre: str | None = None
    modulo: str
    accion: str
    entidad: str | None = None
    entidad_id: str | None = None
    severidad: str
    metodo_http: str
    ruta: str
    status_code: int
    ip_origen: str | None = None
    resumen: str
    detalle_json: dict[str, Any] | None = None


class AuditLogModuloCount(BaseModel):
    modulo: str
    total: int
    criticos_altos: int = 0


class AuditLogResumenRead(BaseModel):
    total_eventos: int
    eventos_criticos: int
    eventos_altos: int
    accesos_denegados_403: int
    usuarios_distintos: int
    por_modulo: list[AuditLogModuloCount]


class AuditLogListResponse(BaseModel):
    total: int
    limit: int
    offset: int
    resumen: AuditLogResumenRead
    items: list[AuditLogItemRead]
