from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

CategoriaInsumo = Literal["cotufas", "bebidas", "comida_caliente", "empaques", "golosinas"]
TurnoMerma = Literal["apertura", "tarde", "estelar", "cierre"]
CausaMerma = Literal[
    "quemado_produccion",
    "derrame_barra",
    "vencimiento",
    "empaque_danado",
    "corte_electrico",
    "diferencia_conteo",
    "cortesia_operativa",
]
EstadoSemaforoMerma = Literal["optimo", "alerta", "critico"]


class InsumoControlOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    codigo: str
    nombre: str
    categoria: str
    unidad: str
    costo_unitario_usd: Decimal
    tolerancia_merma_pct: Decimal
    activo: bool


class InsumoControlUpdate(BaseModel):
    costo_unitario_usd: Decimal | None = Field(default=None, ge=Decimal("0"))
    tolerancia_merma_pct: Decimal | None = Field(default=None, ge=Decimal("0"), le=Decimal("50"))
    activo: bool | None = None


class RecetaEstandarOut(BaseModel):
    id: int
    patron_producto: str
    categoria_producto: str
    insumo_id: int
    insumo_codigo: str
    insumo_nombre: str
    insumo_unidad: str
    insumo_costo_usd: Decimal
    cantidad_por_unidad: Decimal
    costo_teorico_por_unidad_usd: Decimal
    activo: bool


class RecetaEstandarCreate(BaseModel):
    patron_producto: str = Field(..., min_length=2, max_length=120)
    categoria_producto: str = Field(default="combo", min_length=2, max_length=40)
    insumo_id: int = Field(..., gt=0)
    cantidad_por_unidad: Decimal = Field(..., gt=Decimal("0"))


class MermaOperativaCreate(BaseModel):
    cine_id: int = Field(..., gt=0)
    insumo_id: int = Field(..., gt=0)
    fecha_operativa: date | None = None
    turno: TurnoMerma = "estelar"
    causa: CausaMerma = "quemado_produccion"
    cantidad: Decimal = Field(..., gt=Decimal("0"))
    observacion: str | None = Field(default=None, max_length=600)


class MermaOperativaOut(BaseModel):
    id: int
    codigo: str
    cine_id: int
    sede_nombre: str
    ciudad: str
    insumo_id: int
    insumo_codigo: str
    insumo_nombre: str
    insumo_categoria: str
    fecha_operativa: date
    turno: str
    causa: str
    causa_label: str
    cantidad: Decimal
    unidad: str
    costo_unitario_usd: Decimal
    valor_merma_usd: Decimal
    tasa_bcv: Decimal
    valor_merma_bs: Decimal
    observacion: str | None = None
    registrado_por_nombre: str | None = None
    created_at: datetime


class CierreTeoricoRealCreate(BaseModel):
    cine_id: int = Field(..., gt=0)
    insumo_id: int = Field(..., gt=0)
    fecha_corte: date | None = None
    periodo_dias: int = Field(default=7, ge=1, le=60)
    consumo_teorico_qty: Decimal | None = Field(default=None, ge=Decimal("0"))
    consumo_real_qty: Decimal = Field(..., ge=Decimal("0"))
    merma_declarada_qty: Decimal | None = Field(default=None, ge=Decimal("0"))
    observacion: str | None = Field(default=None, max_length=600)


class CierreTeoricoRealOut(BaseModel):
    id: int
    cine_id: int
    sede_nombre: str
    ciudad: str
    insumo_id: int
    insumo_codigo: str
    insumo_nombre: str
    insumo_categoria: str
    unidad: str
    tolerancia_merma_pct: Decimal
    fecha_corte: date
    periodo_dias: int
    ventas_pos_usd: Decimal
    consumo_teorico_qty: Decimal
    consumo_teorico_usd: Decimal
    consumo_real_qty: Decimal
    consumo_real_usd: Decimal
    merma_declarada_qty: Decimal
    merma_declarada_usd: Decimal
    fuga_no_explicada_usd: Decimal
    variacion_qty: Decimal
    variacion_usd: Decimal
    variacion_pct: Decimal
    estado_semaforo: EstadoSemaforoMerma
    observacion: str | None = None
    registrado_por_nombre: str | None = None
    created_at: datetime


class MermasSedeRankingItem(BaseModel):
    cine_id: int
    sede_nombre: str
    ciudad: str
    ventas_pos_usd: Decimal
    costo_teorico_usd: Decimal
    costo_real_usd: Decimal
    merma_declarada_usd: Decimal
    fuga_no_explicada_usd: Decimal
    variacion_usd: Decimal
    variacion_bs: Decimal
    variacion_pct: Decimal
    food_cost_teorico_pct: Decimal
    food_cost_real_pct: Decimal
    registros_merma: int
    estado_semaforo: EstadoSemaforoMerma


class MermasInsumoResumenItem(BaseModel):
    insumo_id: int
    codigo: str
    nombre: str
    categoria: str
    unidad: str
    tolerancia_merma_pct: Decimal
    consumo_teorico_qty: Decimal
    consumo_real_qty: Decimal
    consumo_teorico_usd: Decimal
    consumo_real_usd: Decimal
    merma_declarada_usd: Decimal
    fuga_no_explicada_usd: Decimal
    variacion_usd: Decimal
    variacion_pct: Decimal
    estado_semaforo: EstadoSemaforoMerma


class MermasCausaParetoItem(BaseModel):
    causa: str
    causa_label: str
    registros: int
    valor_usd: Decimal
    valor_bs: Decimal
    porcentaje: Decimal


class MermasDashboardResumenOut(BaseModel):
    fecha_desde: date
    fecha_hasta: date
    tasa_bcv_vigente: Decimal
    ventas_carameleria_usd: Decimal
    costo_teorico_total_usd: Decimal
    costo_real_total_usd: Decimal
    food_cost_teorico_pct: Decimal
    food_cost_real_pct: Decimal
    variacion_total_usd: Decimal
    variacion_total_bs: Decimal
    variacion_total_pct: Decimal
    merma_declarada_usd: Decimal
    merma_declarada_bs: Decimal
    fuga_no_explicada_usd: Decimal
    registros_merma_totales: int
    movimientos_erp_551_count: int
    movimientos_erp_701_702_count: int
    sedes_optimas: int
    sedes_alerta: int
    sedes_criticas: int
    sedes_totales: int
    ranking_sedes: list[MermasSedeRankingItem]
    por_insumo: list[MermasInsumoResumenItem]
    pareto_causas: list[MermasCausaParetoItem]
