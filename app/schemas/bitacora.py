from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field

CategoriaBitacora = Literal[
    "falla_electrica",
    "operacion_planta",
    "recarga_combustible",
    "seguridad_fisica",
    "emergencia_evacuacion",
]
SeveridadBitacora = Literal["informativa", "media", "alta", "critica"]
CategoriaCircular = Literal["operaciones", "seguridad", "comercial", "mantenimiento", "rrhh"]
PrioridadCircular = Literal["normal", "alta", "urgente"]


class BitacoraEventoCreate(BaseModel):
    cine_id: int = Field(..., gt=0)
    fecha_evento: date | None = None
    hora_inicio: str = Field(default="18:00", pattern=r"^\d{2}:\d{2}$")
    hora_fin: str | None = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    categoria: CategoriaBitacora = "operacion_planta"
    severidad: SeveridadBitacora = "media"
    horas_planta: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0"))
    nivel_combustible_pct: Decimal | None = Field(default=None, ge=Decimal("0"), le=Decimal("100"))
    litros_recargados: Decimal | None = Field(default=None, ge=Decimal("0"))
    funciones_afectadas: int = Field(default=0, ge=0, le=200)
    descripcion: str = Field(..., min_length=4, max_length=1200)
    accion_tomada: str | None = Field(default=None, max_length=600)


class BitacoraEventoOut(BaseModel):
    id: int
    codigo: str
    cine_id: int
    sede_nombre: str
    ciudad: str
    fecha_evento: date
    hora_inicio: str
    hora_fin: str | None = None
    categoria: str
    categoria_label: str
    severidad: str
    horas_planta: Decimal
    nivel_combustible_pct: Decimal | None = None
    litros_recargados: Decimal | None = None
    funciones_afectadas: int
    descripcion: str
    accion_tomada: str | None = None
    registrado_por_nombre: str | None = None
    created_at: datetime


class CircularCreate(BaseModel):
    titulo: str = Field(..., min_length=4, max_length=180)
    categoria: CategoriaCircular = "operaciones"
    prioridad: PrioridadCircular = "alta"
    contenido: str = Field(..., min_length=8, max_length=4000)
    vigente_hasta: date | None = None
    requiere_acuse: bool = True


class CircularAcuseCreate(BaseModel):
    cine_id: int = Field(..., gt=0)
    comentario: str | None = Field(default=None, max_length=300)


class CircularAcuseOut(BaseModel):
    id: int
    cine_id: int
    sede_nombre: str
    confirmado_por_nombre: str
    comentario: str | None = None
    confirmado_at: datetime


class CircularOut(BaseModel):
    id: int
    codigo: str
    titulo: str
    categoria: str
    prioridad: str
    contenido: str
    fecha_publicacion: date
    vigente_hasta: date | None = None
    requiere_acuse: bool
    emitido_por_nombre: str | None = None
    sedes_confirmadas: int
    sedes_totales: int
    porcentaje_lectura: Decimal
    acuses: list[CircularAcuseOut]
    created_at: datetime


class BitacoraResumenOut(BaseModel):
    fecha_desde: date
    fecha_hasta: date
    total_eventos: int
    fallas_electricas_count: int
    horas_planta_totales: Decimal
    litros_combustible_totales: Decimal
    nivel_combustible_promedio_pct: Decimal
    funciones_afectadas_totales: int
    total_circulares: int
    porcentaje_lectura_global: Decimal
    eventos: list[BitacoraEventoOut]
    circulares: list[CircularOut]
