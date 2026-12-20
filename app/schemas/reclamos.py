from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field

TipoReclamo = Literal["reclamo", "reembolso", "cortesia"]
MotivoReclamo = Literal[
    "falla_proyeccion",
    "audio_sala",
    "climatizacion",
    "atencion_barra",
    "error_boleteria",
    "corte_electrico",
    "otros",
]
EstadoReclamo = Literal["abierto", "en_revision", "aprobado", "rechazado", "resuelto"]
CanalNPS = Literal["qr_sala", "web", "taquilla"]


class ReclamoCreate(BaseModel):
    cine_id: int = Field(..., gt=0)
    sala_id: int | None = Field(default=None, gt=0)
    incidencia_id: int | None = Field(default=None, gt=0)
    fecha_evento: date | None = None
    tipo: TipoReclamo = "reembolso"
    motivo: MotivoReclamo = "falla_proyeccion"
    pelicula_titulo: str | None = Field(default=None, max_length=160)
    cliente_nombre: str = Field(..., min_length=2, max_length=140)
    cliente_contacto: str | None = Field(default=None, max_length=120)
    boletos_afectados: int = Field(default=1, ge=0, le=500)
    monto_usd: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0"))
    observacion: str | None = Field(default=None, max_length=600)


class ReclamoEstadoUpdate(BaseModel):
    estado: EstadoReclamo
    observacion: str | None = Field(default=None, max_length=600)


class IncidenciaVinculableOut(BaseModel):
    id: int
    titulo: str
    sede_nombre: str
    estado: str
    prioridad: str


class ReclamoOut(BaseModel):
    id: int
    codigo: str
    cine_id: int
    sede_nombre: str
    ciudad: str
    sala_id: int | None = None
    incidencia_id: int | None = None
    fecha_evento: date
    tipo: str
    motivo: str
    motivo_label: str
    estado: str
    pelicula_titulo: str | None = None
    cliente_nombre: str
    cliente_contacto: str | None = None
    boletos_afectados: int
    monto_usd: Decimal
    tasa_bcv: Decimal
    monto_bs: Decimal
    aprobado_por_nombre: str | None = None
    observacion: str | None = None
    registrado_por_nombre: str | None = None
    created_at: datetime


class EncuestaNPSCreate(BaseModel):
    cine_id: int = Field(..., gt=0)
    fecha: date | None = None
    pelicula_titulo: str | None = Field(default=None, max_length=160)
    puntaje: int = Field(..., ge=0, le=10)
    canal: CanalNPS = "qr_sala"
    comentario: str | None = Field(default=None, max_length=500)


class EncuestaNPSOut(BaseModel):
    id: int
    cine_id: int
    sede_nombre: str
    ciudad: str
    fecha: date
    pelicula_titulo: str | None = None
    puntaje: int
    categoria_nps: str
    canal: str
    comentario: str | None = None
    created_at: datetime


class ReclamosSedeItem(BaseModel):
    cine_id: int
    sede_nombre: str
    ciudad: str
    boletos_vendidos_periodo: int
    casos_totales: int
    reembolsos_count: int
    cortesias_count: int
    boletos_reembolsados: int
    tasa_reembolso_por_1000: Decimal
    monto_impacto_usd: Decimal
    encuestas_nps: int
    nps_score: Decimal


class ReclamosMotivoItem(BaseModel):
    motivo: str
    motivo_label: str
    casos: int
    monto_usd: Decimal
    porcentaje: Decimal


class ReclamosResumenOut(BaseModel):
    fecha_desde: date
    fecha_hasta: date
    tasa_bcv_vigente: Decimal
    boletos_vendidos_circuito: int
    casos_totales: int
    casos_abiertos: int
    reembolsos_totales: int
    cortesias_totales: int
    boletos_afectados_totales: int
    tasa_reembolso_por_1000: Decimal
    monto_impacto_usd: Decimal
    monto_impacto_bs: Decimal
    nps_global: Decimal
    total_encuestas_nps: int
    promotores_pct: Decimal
    pasivos_pct: Decimal
    detractores_pct: Decimal
    por_sede: list[ReclamosSedeItem]
    por_motivo: list[ReclamosMotivoItem]
