from __future__ import annotations

from datetime import date
from decimal import Decimal

from pydantic import BaseModel, Field

from app.schemas.facturacion import FacturacionDiaSemanaItem, FacturacionHorarioItem


class ResumenKpis(BaseModel):
    ventas_totales_usd: Decimal = Decimal("0.00")
    taquilla_usd: Decimal = Decimal("0.00")
    barra_usd: Decimal = Decimal("0.00")
    boletos_vendidos: int = 0
    ocupacion_promedio_pct: Decimal = Decimal("0.00")
    funciones_hoy: int = 0
    pelicula_lider: str | None = None
    salas_totales: int = 0
    salas_operativas: int = 0
    incidencias_abiertas: int = 0
    bajo_stock_count: int = 0
    checklists_score_pct: Decimal | None = None
    eventos_confirmados: int = 0
    eventos_confirmados_usd: Decimal = Decimal("0.00")
    sedes_activas: int = 0


class ResumenRankingComplejo(BaseModel):
    cine_id: int
    nombre: str
    ciudad: str
    total_usd: Decimal
    taquilla_usd: Decimal
    barra_usd: Decimal
    boletos: int
    ocupacion_pct: Decimal
    share_pct: Decimal


class ResumenRankingPelicula(BaseModel):
    pelicula_titulo: str
    formatos: list[str] = Field(default_factory=list)
    funciones: int
    boletos_vendidos: int
    ocupacion_pct: Decimal
    recaudacion_usd: Decimal


class ResumenRankingFormato(BaseModel):
    formato: str
    funciones: int
    boletos_vendidos: int
    ocupacion_pct: Decimal
    recaudacion_usd: Decimal
    ticket_promedio_usd: Decimal
    revpas_usd: Decimal


class ResumenRankingMerma(BaseModel):
    cine_id: int
    sede_nombre: str
    ciudad: str
    variacion_pct: Decimal
    variacion_usd: Decimal
    estado_semaforo: str


class ResumenDashboardResponse(BaseModel):
    fecha_desde: date
    fecha_hasta: date
    cine_id: int | None = None
    tasa_bcv: Decimal
    kpis: ResumenKpis
    horarios_taquilla: list[FacturacionHorarioItem] = Field(default_factory=list)
    horarios_barra: list[FacturacionHorarioItem] = Field(default_factory=list)
    dias_taquilla: list[FacturacionDiaSemanaItem] = Field(default_factory=list)
    dias_barra: list[FacturacionDiaSemanaItem] = Field(default_factory=list)
    ranking_complejos: list[ResumenRankingComplejo] = Field(default_factory=list)
    ranking_peliculas: list[ResumenRankingPelicula] = Field(default_factory=list)
    ranking_formatos: list[ResumenRankingFormato] = Field(default_factory=list)
    ranking_mermas: list[ResumenRankingMerma] = Field(default_factory=list)
