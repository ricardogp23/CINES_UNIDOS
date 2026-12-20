from __future__ import annotations

from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field

ModoComboInventario = Literal["kit_virtual", "cupo_y_componentes"]
AlmacenOrigenBOM = Literal["carameleria", "cuarto_frio", "deposito"]


class ComboComponenteInput(BaseModel):
    producto_insumo_id: int = Field(..., gt=0)
    cantidad_insumo: Decimal = Field(..., gt=Decimal("0"), le=Decimal("100"))
    almacen_origen_tipo: AlmacenOrigenBOM = "carameleria"


class ComboComponenteOut(BaseModel):
    id: int
    producto_insumo_id: int
    producto_insumo_nombre: str
    categoria: str
    cantidad_insumo: Decimal
    almacen_origen_tipo: str
    precio_unitario_usd: Decimal
    costo_unitario_usd: Decimal
    costo_linea_usd: Decimal
    pvp_linea_usd: Decimal
    stock_disponible_sede: int
    combos_posibles_con_componente: int


class ComboRecetaOut(BaseModel):
    producto_id: int
    cine_id: int | None = None
    sede_nombre: str
    nombre: str
    descripcion: str | None = None
    foto_url: str | None = None
    categoria: str
    precio_usd: Decimal
    precio_bs: Decimal
    pvp_sin_iva_usd: Decimal
    stock_actual: int
    stock_minimo: int
    es_combo: bool
    modo_combo_inventario: ModoComboInventario
    tiene_receta: bool
    componentes: list[ComboComponenteOut]
    costo_bom_usd: Decimal
    costo_bom_bs: Decimal
    suma_pvp_unitarios_usd: Decimal
    ahorro_cliente_usd: Decimal
    ahorro_cliente_pct: Decimal
    margen_bruto_usd: Decimal
    margen_bruto_pct: Decimal
    food_cost_pct: Decimal
    stock_armable: int
    componente_cuello_botella: str | None = None


class ProductoUnitarioRef(BaseModel):
    id: int
    cine_id: int | None = None
    sede_nombre: str
    nombre: str
    categoria: str
    precio_usd: Decimal
    costo_erp_usd: Decimal
    stock_actual: int


class CombosResumenOut(BaseModel):
    tasa_bcv_vigente: Decimal
    sede_referencia_id: int | None = None
    sede_referencia_nombre: str
    total_combos: int
    combos_con_receta: int
    combos_sin_receta: int
    food_cost_promedio_pct: Decimal
    margen_promedio_pct: Decimal
    combos_bloqueados_stock: int
    combos: list[ComboRecetaOut]
    productos_unitarios: list[ProductoUnitarioRef]


class ComboGuardarRecetaRequest(BaseModel):
    modo_combo_inventario: ModoComboInventario = "kit_virtual"
    precio_usd: Decimal | None = Field(default=None, gt=Decimal("0"))
    stock_actual: int | None = Field(default=None, ge=0)
    replicar_todas_sedes: bool = False
    componentes: list[ComboComponenteInput] = Field(..., min_length=1)


class ComboCrearRequest(BaseModel):
    cine_id: int = Field(..., gt=0)
    nombre: str = Field(..., min_length=2, max_length=120)
    descripcion: str | None = Field(default=None, max_length=255)
    precio_usd: Decimal = Field(..., gt=Decimal("0"))
    modo_combo_inventario: ModoComboInventario = "kit_virtual"
    stock_actual: int = Field(default=0, ge=0)
    stock_minimo: int = Field(default=5, ge=0)
    replicar_todas_sedes: bool = True
    componentes: list[ComboComponenteInput] = Field(..., min_length=1)


class ComboVenderPosRequest(BaseModel):
    cantidad: int = Field(default=1, ge=1, le=500)
    referencia_externa: str | None = Field(default=None, max_length=80)
    motivo: str | None = Field(default=None, max_length=300)


class ComboVenderPosOut(BaseModel):
    documento_id: int
    correlativo: str
    codigo_sap: str
    combo_nombre: str
    cantidad_combos: int
    modo_combo_inventario: str
    cupo_combo_restante: int | None = None
    componentes_rebajados: list[str]
    valor_costo_rebajado_usd: Decimal
