from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field

FormatoOficialVE = Literal[
    "2D",
    "3D",
    "Dolby Atmos",
    "Infinity Vision",
    "Infinity Vision Atmos",
    "Premium",
]

IdiomaOficial = Literal["SUB", "DOB", "ESP"]
RecomendacionCartelera = Literal["mantener_ampliar", "evaluar_horario", "reducir_retirar"]
EstadoFuncion = Literal["programada", "en_curso", "finalizada", "cancelada"]


class RentabilidadFormatoItem(BaseModel):
    formato: str
    funciones: int
    sedes_count: int
    capacidad_total: int
    boletos_vendidos: int
    ocupacion_pct: Decimal
    recaudacion_usd: Decimal
    recaudacion_bs: Decimal
    ticket_promedio_usd: Decimal
    ingreso_por_funcion_usd: Decimal
    revpas_usd: Decimal
    participacion_pct: Decimal


class DecisionPeliculaItem(BaseModel):
    pelicula_titulo: str
    vista_film_code: str | None = None
    formatos: list[str]
    idiomas: list[str]
    sedes_count: int
    funciones: int
    boletos_vendidos: int
    capacidad_total: int
    ocupacion_pct: Decimal
    recaudacion_usd: Decimal
    recaudacion_bs: Decimal
    ticket_promedio_usd: Decimal
    revpas_usd: Decimal
    participacion_pct: Decimal
    recomendacion: RecomendacionCartelera
    motivo_recomendacion: str


class RentabilidadFranjaItem(BaseModel):
    franja: str
    rango: str
    funciones: int
    boletos_vendidos: int
    ocupacion_pct: Decimal
    recaudacion_usd: Decimal
    revpas_usd: Decimal


class RentabilidadSedeItem(BaseModel):
    cine_id: int
    sede_nombre: str
    ciudad: str
    funciones: int
    boletos_vendidos: int
    ocupacion_pct: Decimal
    recaudacion_usd: Decimal
    revpas_usd: Decimal
    formato_lider: str | None = None


class CarteleraKpis(BaseModel):
    total_funciones: int
    total_boletos: int
    capacidad_total: int
    ocupacion_promedio_pct: Decimal
    recaudacion_total_usd: Decimal
    recaudacion_total_bs: Decimal
    ticket_promedio_usd: Decimal
    revpas_promedio_usd: Decimal
    formato_mas_rentable: str | None = None
    peliculas_baja_ocupacion: int = 0


class CarteleraRentabilidadResponse(BaseModel):
    fecha_desde: date
    fecha_hasta: date
    cine_id: int | None = None
    umbral_ocupacion_baja: Decimal
    tasa_bcv: Decimal
    kpis: CarteleraKpis
    por_formato: list[RentabilidadFormatoItem]
    decisiones_peliculas: list[DecisionPeliculaItem]
    por_franja: list[RentabilidadFranjaItem]
    ranking_sedes: list[RentabilidadSedeItem]


class FuncionProgramadaRead(BaseModel):
    id: int
    vista_session_id: str
    cine_id: int
    sede_nombre: str
    sala_id: int | None = None
    sala_nombre: str
    pelicula_titulo: str
    vista_film_code: str | None = None
    formato: str
    idioma: str
    inicio_utc: datetime
    fin_utc: datetime | None = None
    hora_vet: str
    fecha_vet: str
    capacidad_sala: int
    boletos_vendidos: int
    ocupacion_pct: Decimal
    recaudacion_usd: Decimal
    estado: str


class ProgramacionCarteleraResponse(BaseModel):
    fecha: date
    cine_id: int | None = None
    total: int
    peliculas_disponibles: list[str]
    items: list[FuncionProgramadaRead]


class ProgramarFuncionCreate(BaseModel):
    cine_id: int = Field(gt=0)
    sala_id: int = Field(gt=0)
    pelicula_titulo: str = Field(min_length=2, max_length=200)
    vista_film_code: str | None = Field(default=None, max_length=64)
    formato: FormatoOficialVE = "2D"
    idioma: IdiomaOficial = "SUB"
    fecha: date
    hora_inicio_vet: str = Field(pattern=r"^\d{2}:\d{2}$", description="HH:MM en hora Venezuela (VET)")
    duracion_minutos: int = Field(default=135, ge=45, le=260)


class FuncionEstadoUpdate(BaseModel):
    estado: Literal["programada", "cancelada"]
