from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

FormatoOficialVE = Literal[
    "2D",
    "3D",
    "Dolby Atmos",
    "Infinity Vision",
    "Infinity Vision Atmos",
    "Premium",
]

IdiomaOficial = Literal["SUB", "DOB", "ESP"]
ClasificacionVE = Literal["A", "B", "C", "D"]
EstadoPelicula = Literal["estreno", "en_cartelera", "preventa", "retirada"]
RecomendacionCartelera = Literal["mantener_ampliar", "evaluar_horario", "reducir_retirar"]
EstadoFuncion = Literal["programada", "en_curso", "finalizada", "cancelada"]


class TarifaFormatoVERead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    formato: str
    tarifa_referencia_usd: Decimal
    meta_revpas_usd: Decimal
    meta_ocupacion_pct: Decimal
    umbral_baja_ocupacion_pct: Decimal
    buffer_limpieza_min: int
    orden: int
    activo: bool


class TarifaFormatoVEUpdate(BaseModel):
    tarifa_referencia_usd: Decimal | None = Field(default=None, ge=Decimal("0"), le=Decimal("100"))
    meta_revpas_usd: Decimal | None = Field(default=None, ge=Decimal("0"), le=Decimal("100"))
    meta_ocupacion_pct: Decimal | None = Field(default=None, ge=Decimal("0"), le=Decimal("100"))
    umbral_baja_ocupacion_pct: Decimal | None = Field(default=None, ge=Decimal("5"), le=Decimal("80"))
    buffer_limpieza_min: int | None = Field(default=None, ge=0, le=90)
    activo: bool | None = None


class PeliculaCarteleraRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    codigo_vista: str | None = None
    titulo: str
    duracion_minutos: int
    clasificacion_ve: str
    distribuidora: str | None = None
    genero: str | None = None
    formatos_habilitados: list[str] = Field(default_factory=list)
    idiomas_habilitados: list[str] = Field(default_factory=list)
    fecha_estreno: date | None = None
    estado: str
    sinopsis_corta: str | None = None
    activa: bool
    funciones_totales: int = 0


class PeliculaCarteleraCreate(BaseModel):
    titulo: str = Field(min_length=2, max_length=200)
    codigo_vista: str | None = Field(default=None, max_length=64)
    duracion_minutos: int = Field(default=130, ge=45, le=260)
    clasificacion_ve: ClasificacionVE = "B"
    distribuidora: str | None = Field(default=None, max_length=120)
    genero: str | None = Field(default=None, max_length=80)
    formatos_habilitados: list[FormatoOficialVE] = Field(default_factory=lambda: ["2D"])
    idiomas_habilitados: list[IdiomaOficial] = Field(default_factory=lambda: ["SUB"])
    fecha_estreno: date | None = None
    estado: EstadoPelicula = "en_cartelera"
    sinopsis_corta: str | None = Field(default=None, max_length=500)


class PeliculaCarteleraUpdate(BaseModel):
    titulo: str | None = Field(default=None, min_length=2, max_length=200)
    codigo_vista: str | None = Field(default=None, max_length=64)
    duracion_minutos: int | None = Field(default=None, ge=45, le=260)
    clasificacion_ve: ClasificacionVE | None = None
    distribuidora: str | None = Field(default=None, max_length=120)
    genero: str | None = Field(default=None, max_length=80)
    formatos_habilitados: list[FormatoOficialVE] | None = None
    idiomas_habilitados: list[IdiomaOficial] | None = None
    fecha_estreno: date | None = None
    estado: EstadoPelicula | None = None
    sinopsis_corta: str | None = Field(default=None, max_length=500)
    activa: bool | None = None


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
    tarifa_referencia_usd: Decimal | None = None
    meta_revpas_usd: Decimal | None = None
    meta_ocupacion_pct: Decimal | None = None
    cumple_meta_revpas: bool | None = None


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
    pelicula_id: int | None = None
    pelicula_titulo: str
    vista_film_code: str | None = None
    formato: str
    idioma: str
    inicio_utc: datetime
    fin_utc: datetime | None = None
    duracion_minutos: int = 130
    hora_vet: str
    hora_fin_vet: str | None = None
    fecha_vet: str
    fecha_iso_vet: str
    capacidad_sala: int
    boletos_vendidos: int
    ocupacion_pct: Decimal
    recaudacion_usd: Decimal
    estado: str
    origen: str = "vista_pos"
    notas_programacion: str | None = None


class ProgramacionCarteleraResponse(BaseModel):
    fecha: date
    cine_id: int | None = None
    total: int
    peliculas_disponibles: list[str]
    items: list[FuncionProgramadaRead]


class ProgramarFuncionCreate(BaseModel):
    cine_id: int = Field(gt=0)
    sala_id: int = Field(gt=0)
    pelicula_id: int | None = Field(default=None, gt=0)
    pelicula_titulo: str = Field(min_length=2, max_length=200)
    vista_film_code: str | None = Field(default=None, max_length=64)
    formato: FormatoOficialVE = "2D"
    idioma: IdiomaOficial = "SUB"
    fecha: date
    hora_inicio_vet: str = Field(pattern=r"^\d{2}:\d{2}$", description="HH:MM en hora Venezuela (VET)")
    duracion_minutos: int = Field(default=135, ge=45, le=260)
    notas_programacion: str | None = Field(default=None, max_length=280)


class FuncionProgramadaUpdate(BaseModel):
    sala_id: int | None = Field(default=None, gt=0)
    pelicula_id: int | None = Field(default=None, gt=0)
    pelicula_titulo: str | None = Field(default=None, min_length=2, max_length=200)
    vista_film_code: str | None = Field(default=None, max_length=64)
    formato: FormatoOficialVE | None = None
    idioma: IdiomaOficial | None = None
    fecha: date | None = None
    hora_inicio_vet: str | None = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    duracion_minutos: int | None = Field(default=None, ge=45, le=260)
    notas_programacion: str | None = Field(default=None, max_length=280)


class FuncionEstadoUpdate(BaseModel):
    estado: Literal["programada", "cancelada"]
