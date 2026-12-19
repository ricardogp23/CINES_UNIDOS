from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.models.enums import EstadoIncidencia, TipoActivo
from app.schemas.common import ORMBaseSchema

PrioridadIncidencia = Literal["baja", "media", "alta"]


class CineBase(BaseModel):
    codigo_externo: str | None = Field(default=None, max_length=20)
    nombre: str = Field(..., min_length=1, max_length=120)
    ciudad: str = Field(..., min_length=1, max_length=80)
    direccion: str | None = Field(default=None, max_length=255)
    foto_url: str | None = Field(default=None, max_length=500)
    activo: bool = True


class CineCreate(CineBase):
    num_salas: int | None = Field(default=None, ge=0, le=50)
    capacidad_default: int = Field(default=120, ge=10, le=1000)


class CineUpdate(BaseModel):
    codigo_externo: str | None = Field(default=None, max_length=20)
    nombre: str | None = Field(default=None, min_length=1, max_length=120)
    ciudad: str | None = Field(default=None, min_length=1, max_length=80)
    direccion: str | None = Field(default=None, max_length=255)
    foto_url: str | None = Field(default=None, max_length=500)
    activo: bool | None = None
    num_salas: int | None = Field(default=None, ge=0, le=50)
    capacidad_default: int = Field(default=120, ge=10, le=1000)


class CineRead(CineBase, ORMBaseSchema):
    id: int


class SedeRead(CineRead):
    total_salas: int = 0
    total_productos: int = 0


class SalaBase(BaseModel):
    cine_id: int = Field(..., gt=0)
    nombre: str = Field(..., min_length=1, max_length=120)
    capacidad: int = Field(..., gt=0)
    activa: bool = True
    vista_screen_number: str | None = Field(default=None, max_length=32)


class SalaCreate(BaseModel):
    cine_id: int = Field(..., gt=0)
    numero: str | None = Field(default=None, min_length=1, max_length=30)
    nombre: str | None = Field(default=None, min_length=1, max_length=120)
    capacidad: int = Field(..., gt=0, le=2000)
    activa: bool = True
    vista_screen_number: str | None = Field(default=None, max_length=32)


class SalaUpdate(BaseModel):
    cine_id: int | None = Field(default=None, gt=0)
    numero: str | None = Field(default=None, min_length=1, max_length=30)
    nombre: str | None = Field(default=None, min_length=1, max_length=120)
    capacidad: int | None = Field(default=None, gt=0, le=2000)
    activa: bool | None = None
    vista_screen_number: str | None = Field(default=None, max_length=32)


class SalaRead(SalaBase, ORMBaseSchema):
    id: int
    sede_nombre: str | None = None
    sede_ciudad: str | None = None


class EquipoAfectadoItem(BaseModel):
    activo_id: int | None = Field(default=None, gt=0)
    tipo: str = Field(..., min_length=1, max_length=60)
    modelo: str = Field(..., min_length=1, max_length=140)
    serial_nota: str | None = Field(default=None, max_length=180)


class IncidenciaEstadoRead(ORMBaseSchema):
    id: int
    codigo: str
    nombre: str
    color: str
    es_cierre: bool
    orden: int
    activo: bool


class IncidenciaEstadoCreate(BaseModel):
    nombre: str = Field(..., min_length=2, max_length=100)
    codigo: str | None = Field(default=None, min_length=2, max_length=60)
    color: str = Field(default="secondary", max_length=30)
    es_cierre: bool = False
    orden: int = Field(default=10, ge=0, le=999)


class IncidenciaEstadoUpdate(BaseModel):
    nombre: str | None = Field(default=None, min_length=2, max_length=100)
    color: str | None = Field(default=None, max_length=30)
    es_cierre: bool | None = None
    orden: int | None = Field(default=None, ge=0, le=999)
    activo: bool | None = None


class IncidenciaBase(BaseModel):
    sala_id: int = Field(..., gt=0)
    empleado_reporta_id: int = Field(..., gt=0)
    descripcion: str = Field(..., min_length=3, max_length=2000)


class IncidenciaCreate(IncidenciaBase):
    asunto: str | None = Field(
        default=None,
        min_length=3,
        max_length=180,
        description="Título breve de la incidencia (si se omite, se deriva de la descripción).",
    )
    estado: str = Field(
        default="abierta",
        min_length=2,
        max_length=60,
        description="Código de estatus inicial configurable (por defecto 'abierta').",
    )
    prioridad: PrioridadIncidencia = Field(
        default="media",
        description="Prioridad del caso: baja, media o alta.",
    )
    responsable_id: int | None = Field(
        default=None,
        gt=0,
        description="ID opcional del empleado responsable asignado al caso.",
    )
    equipos_afectados: list[EquipoAfectadoItem] = Field(
        default_factory=list,
        description="Equipos de sala vinculados al caso (con modelo y serial/observación).",
    )
    tipo_activo: TipoActivo | None = Field(
        default=None,
        description=(
            "Si la incidencia es técnica (proyector, sonido, refrigeracion), "
            "dispara la creación automática de una OrdenDeTrabajo en estado pendiente."
        ),
    )
    activo_id: int | None = Field(
        default=None,
        gt=0,
        description="ID opcional del activo específico de la sala para vincular la OrdenDeTrabajo.",
    )


class IncidenciaUpdate(BaseModel):
    estado: str | None = Field(
        default=None,
        min_length=2,
        max_length=60,
        description="Nuevo código de estatus configurable.",
    )
    prioridad: PrioridadIncidencia | None = Field(
        default=None,
        description="Nueva prioridad del caso (baja, media, alta).",
    )
    responsable_id: int | None = Field(
        default=None,
        gt=0,
        description="ID del empleado responsable a asignar.",
    )
    quitar_responsable: bool = Field(
        default=False,
        description="Si es True, deja la incidencia sin responsable asignado.",
    )
    asunto: str | None = Field(default=None, min_length=3, max_length=180)
    descripcion: str | None = Field(default=None, min_length=3, max_length=2000)
    nota: str | None = Field(
        default=None,
        max_length=2000,
        description="Nota operativa opcional registrada en la bitácora al actualizar.",
    )


TipoSeguimientoIncidencia = Literal["nota", "llamada", "whatsapp", "correo", "visita"]


class IncidenciaBitacoraCreate(BaseModel):
    mensaje: str = Field(..., min_length=2, max_length=2000)
    tipo_evento: TipoSeguimientoIncidencia = Field(
        default="nota",
        description="Tipo de gestión registrada: nota, llamada, whatsapp, correo o visita.",
    )


class IncidenciaBitacoraRead(ORMBaseSchema):
    id: int
    incidencia_id: int
    autor_id: int | None = None
    autor_nombre: str
    autor_rol: str | None = None
    tipo_evento: str
    estado_anterior: str | None = None
    estado_nuevo: str | None = None
    mensaje: str
    created_at: datetime


class IncidenciaRead(IncidenciaBase, ORMBaseSchema):
    id: int
    asunto: str
    prioridad: str = "media"
    responsable_id: int | None = None
    responsable_nombre: str | None = None
    estado: str
    estado_nombre: str | None = None
    estado_color: str | None = None
    estado_es_cierre: bool = False
    equipos_afectados: list[EquipoAfectadoItem] = Field(default_factory=list)
    created_at: datetime
    orden_de_trabajo_id: int | None = None
    orden_de_trabajo_estado: str | None = None
    activo_tipo: str | None = None
    activo_modelo: str | None = None
    sala_nombre: str | None = None
    sede_id: int | None = None
    sede_nombre: str | None = None
    sede_ciudad: str | None = None
    empleado_reporta_nombre: str | None = None
    total_eventos: int = 0


class IncidenciaDetalleRead(IncidenciaRead):
    bitacora: list[IncidenciaBitacoraRead] = Field(default_factory=list)
