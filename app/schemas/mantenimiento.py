from datetime import datetime

from pydantic import BaseModel, Field

from app.models.enums import EstadoOrdenTrabajo, TipoActivo
from app.schemas.common import ORMBaseSchema


class ActivoBase(BaseModel):
    sala_id: int = Field(..., gt=0)
    tipo: TipoActivo
    modelo: str = Field(..., min_length=1, max_length=120)
    horas_uso: int = Field(default=0, ge=0)
    proximo_mantenimiento: datetime | None = None


class ActivoCreate(ActivoBase):
    pass


class ActivoUpdate(BaseModel):
    tipo: TipoActivo | None = None
    modelo: str | None = Field(default=None, min_length=1, max_length=120)
    horas_uso: int | None = Field(default=None, ge=0)
    proximo_mantenimiento: datetime | None = None


class ActivoRead(ActivoBase, ORMBaseSchema):
    id: int


class OrdenTrabajoBase(BaseModel):
    activo_id: int = Field(..., gt=0)
    incidencia_id: int | None = Field(default=None, gt=0)
    tecnico_id: int | None = Field(default=None, gt=0)
    descripcion: str = Field(..., min_length=1)
    estado: EstadoOrdenTrabajo = EstadoOrdenTrabajo.PENDIENTE
    fecha_programada: datetime


class OrdenTrabajoCreate(OrdenTrabajoBase):
    pass


class OrdenTrabajoUpdate(BaseModel):
    estado: EstadoOrdenTrabajo = Field(
        ...,
        description="Flujo permitido: pendiente → asignada → en_proceso → completada (o cancelada).",
    )
    descripcion: str | None = Field(default=None, min_length=1, max_length=2000)
    horas_adicionales: int | None = Field(
        default=None,
        ge=0,
        description="Horas de uso adicionales a sumar al activo al pasar la orden a completada.",
    )


class OrdenTrabajoRead(OrdenTrabajoBase, ORMBaseSchema):
    id: int


class AsignarTecnicoRequest(BaseModel):
    tecnico_id: int = Field(..., gt=0, description="ID del empleado con rol 'tecnico'.")


class GenerarPreventivasResponse(BaseModel):
    ordenes_creadas: int
    activos_omitidos: int
    ordenes: list[OrdenTrabajoRead]


# Alias de compatibilidad con el esqueleto inicial
OrdenDeTrabajoCreate = OrdenTrabajoCreate
OrdenDeTrabajoUpdate = OrdenTrabajoUpdate
OrdenDeTrabajoRead = OrdenTrabajoRead
