from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field

VistaFacturacionPdf = Literal["taquilla", "carameleria", "peliculas", "consolidado", "resumen_ejecutivo"]


class FacturacionDiaSemanaItem(BaseModel):
    dia_idx: int  # 0=Lunes .. 6=Domingo
    letra: str  # L, M, M, J, V, S, D
    nombre: str  # Lunes .. Domingo
    porcentaje: Decimal = Decimal("0.00")
    total_con_iva_usd: Decimal = Decimal("0.00")
    base_sin_iva_usd: Decimal = Decimal("0.00")
    total_con_iva_bs: Decimal = Decimal("0.00")
    volumen: int = 0  # boletos en taquilla o unidades/tickets en carameleria
    es_pico: bool = False


class FacturacionHorarioItem(BaseModel):
    hora: int  # 0..23 en VET (UTC-4)
    etiqueta: str  # ej. "14:00 - 14:59"
    etiqueta_corta: str  # ej. "2 PM"
    total_con_iva_usd: Decimal = Decimal("0.00")
    base_sin_iva_usd: Decimal = Decimal("0.00")
    total_con_iva_bs: Decimal = Decimal("0.00")
    volumen: int = 0
    operaciones: int = 0  # funciones o transacciones
    porcentaje: Decimal = Decimal("0.00")
    es_pico: bool = False


class FacturacionTiendaItem(BaseModel):
    cine_id: int
    codigo_externo: str | None = None
    sede_nombre: str
    ciudad: str
    operaciones: int = 0  # funciones o transacciones
    volumen: int = 0  # boletos o unidades
    ocupacion_pct: Decimal | None = None
    base_sin_iva_usd: Decimal = Decimal("0.00")
    iva_usd: Decimal = Decimal("0.00")
    total_con_iva_usd: Decimal = Decimal("0.00")
    base_sin_iva_bs: Decimal = Decimal("0.00")
    iva_bs: Decimal = Decimal("0.00")
    total_con_iva_bs: Decimal = Decimal("0.00")
    porcentaje_participacion: Decimal = Decimal("0.00")


class FacturacionInsights(BaseModel):
    base_sin_iva_usd: Decimal = Decimal("0.00")
    iva_usd: Decimal = Decimal("0.00")
    total_con_iva_usd: Decimal = Decimal("0.00")
    base_sin_iva_bs: Decimal = Decimal("0.00")
    iva_bs: Decimal = Decimal("0.00")
    total_con_iva_bs: Decimal = Decimal("0.00")
    operaciones_totales: int = 0  # funciones o transacciones
    volumen_total: int = 0  # boletos o unidades
    capacidad_total: int = 0
    ocupacion_pct: Decimal = Decimal("0.00")
    ticket_promedio_usd: Decimal = Decimal("0.00")
    ticket_promedio_bs: Decimal = Decimal("0.00")
    tiendas_con_venta: int = 0
    tiendas_totales: int = 0
    dia_pico_nombre: str | None = None
    dia_pico_pct: Decimal = Decimal("0.00")
    hora_pico_label: str | None = None
    hora_pico_usd: Decimal = Decimal("0.00")


class FacturacionTopProductoItem(BaseModel):
    sku: str
    nombre: str
    transacciones: int = 0
    unidades: int = 0
    base_sin_iva_usd: Decimal = Decimal("0.00")
    iva_usd: Decimal = Decimal("0.00")
    total_con_iva_usd: Decimal = Decimal("0.00")
    total_con_iva_bs: Decimal = Decimal("0.00")
    porcentaje_participacion: Decimal = Decimal("0.00")


class FacturacionTaquillaResponse(BaseModel):
    fecha_desde: date
    fecha_hasta: date
    cine_id: int | None = None
    tasa_bcv: Decimal
    fecha_bcv: str | None = None
    alicuota_iva_pct: Decimal = Decimal("16.00")
    insights: FacturacionInsights
    por_dia_semana: list[FacturacionDiaSemanaItem] = Field(default_factory=list)
    por_horario: list[FacturacionHorarioItem] = Field(default_factory=list)
    por_tienda: list[FacturacionTiendaItem] = Field(default_factory=list)


class FacturacionCarameleriaResponse(BaseModel):
    fecha_desde: date
    fecha_hasta: date
    cine_id: int | None = None
    tasa_bcv: Decimal
    fecha_bcv: str | None = None
    alicuota_iva_pct: Decimal = Decimal("16.00")
    insights: FacturacionInsights
    por_dia_semana: list[FacturacionDiaSemanaItem] = Field(default_factory=list)
    por_horario: list[FacturacionHorarioItem] = Field(default_factory=list)
    por_tienda: list[FacturacionTiendaItem] = Field(default_factory=list)
    top_productos: list[FacturacionTopProductoItem] = Field(default_factory=list)


class FacturacionPeliculaItem(BaseModel):
    pelicula_titulo: str
    vista_film_code: str | None = None
    formatos: list[str] = Field(default_factory=list)
    idiomas: list[str] = Field(default_factory=list)
    sedes_count: int = 0
    funciones: int = 0
    boletos_vendidos: int = 0
    capacidad_total: int = 0
    ocupacion_pct: Decimal = Decimal("0.00")
    base_sin_iva_usd: Decimal = Decimal("0.00")
    iva_usd: Decimal = Decimal("0.00")
    total_con_iva_usd: Decimal = Decimal("0.00")
    base_sin_iva_bs: Decimal = Decimal("0.00")
    iva_bs: Decimal = Decimal("0.00")
    total_con_iva_bs: Decimal = Decimal("0.00")
    porcentaje_participacion: Decimal = Decimal("0.00")


class FacturacionPeliculasResponse(BaseModel):
    fecha_desde: date
    fecha_hasta: date
    cine_id: int | None = None
    tasa_bcv: Decimal
    fecha_bcv: str | None = None
    alicuota_iva_pct: Decimal = Decimal("16.00")
    pelicula_lider: str | None = None
    pelicula_lider_pct: Decimal = Decimal("0.00")
    total_peliculas: int = 0
    insights: FacturacionInsights
    peliculas: list[FacturacionPeliculaItem] = Field(default_factory=list)


class DemoSemanaFacturacionResponse(BaseModel):
    dias_generados: int
    sedes_cubiertas: int
    funciones_insertadas: int
    funciones_actualizadas: int
    ventas_carameleria_insertadas: int
    fecha_desde: date
    fecha_hasta: date
