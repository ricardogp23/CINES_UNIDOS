from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field

EstadoOC = Literal["borrador", "aprobada", "enviada", "recibida", "cancelada"]


class ProveedorCreate(BaseModel):
    razon_social: str = Field(..., min_length=2, max_length=160)
    rif: str = Field(..., min_length=4, max_length=32)
    categoria: str = Field(default="maiz_insumos", max_length=40)
    contacto_nombre: str | None = Field(default=None, max_length=120)
    telefono: str | None = Field(default=None, max_length=40)
    email: str | None = Field(default=None, max_length=140)
    lead_time_prom_dias: int = Field(default=4, ge=1, le=90)
    condicion_pago: str = Field(default="Crédito 15 días", max_length=60)


class ProveedorOut(BaseModel):
    id: int
    codigo: str
    razon_social: str
    rif: str
    categoria: str
    categoria_label: str
    contacto_nombre: str | None = None
    telefono: str | None = None
    email: str | None = None
    lead_time_prom_dias: int
    condicion_pago: str
    rating_cumplimiento: Decimal
    activo: bool


class OrdenCompraItemCreate(BaseModel):
    insumo_id: int | None = Field(default=None, gt=0)
    sku: str | None = Field(default=None, max_length=48)
    descripcion: str = Field(..., min_length=2, max_length=180)
    unidad: str = Field(default="und", max_length=20)
    cantidad_solicitada: Decimal = Field(..., gt=Decimal("0"))
    costo_unitario_usd: Decimal = Field(..., ge=Decimal("0"))


class OrdenCompraItemOut(BaseModel):
    id: int
    insumo_id: int | None = None
    sku: str
    descripcion: str
    unidad: str
    cantidad_solicitada: Decimal
    cantidad_recibida: Decimal
    costo_unitario_usd: Decimal
    subtotal_usd: Decimal


class OrdenCompraCreate(BaseModel):
    proveedor_id: int = Field(..., gt=0)
    cine_id: int | None = Field(default=None, gt=0)
    fecha_entrega_estimada: date | None = None
    observacion: str | None = Field(default=None, max_length=600)
    items: list[OrdenCompraItemCreate] = Field(..., min_length=1)


class OrdenCompraEstadoUpdate(BaseModel):
    estado: EstadoOC
    observacion: str | None = Field(default=None, max_length=600)


class OrdenCompraOut(BaseModel):
    id: int
    codigo: str
    proveedor_id: int
    proveedor_nombre: str
    proveedor_rif: str
    cine_id: int | None = None
    sede_nombre: str
    fecha_emision: date
    fecha_entrega_estimada: date
    fecha_recepcion_real: date | None = None
    estado: EstadoOC
    subtotal_sin_iva_usd: Decimal
    iva_usd: Decimal
    total_con_iva_usd: Decimal
    tasa_bcv: Decimal
    total_con_iva_bs: Decimal
    lead_time_real_dias: int | None = None
    observacion: str | None = None
    creado_por_nombre: str | None = None
    aprobado_por_nombre: str | None = None
    documento_erp_codigo: str | None = None
    items: list[OrdenCompraItemOut]
    created_at: datetime


class SugerenciaReposicionItem(BaseModel):
    producto_id: int
    sku: str
    cine_id: int
    sede_nombre: str
    producto_nombre: str
    categoria: str
    estado_stock: str = "critico"
    stock_actual: int
    stock_minimo: int
    deficit_unidades: int
    precio_ref_usd: Decimal
    sede_excedente_id: int | None = None
    sede_excedente_nombre: str | None = None
    producto_excedente_id: int | None = None
    stock_excedente: int = 0


class Traslado303Create(BaseModel):
    producto_origen_id: int = Field(..., gt=0)
    cine_origen_id: int = Field(..., gt=0)
    cine_destino_id: int = Field(..., gt=0)
    cantidad: int = Field(..., gt=0, le=50000)
    motivo: str | None = Field(default=None, max_length=400)


class Traslado303Out(BaseModel):
    documento_id: int
    correlativo: str
    codigo_sap: str
    estado: str
    sede_origen: str
    sede_destino: str
    producto_nombre: str
    cantidad: int


class ComprasResumenOut(BaseModel):
    tasa_bcv_vigente: Decimal
    quiebres_stock_activos: int
    ocs_activas_count: int
    ocs_recibidas_count: int
    monto_comprometido_usd: Decimal
    monto_comprometido_bs: Decimal
    lead_time_promedio_dias: Decimal
    otif_pct: Decimal
    proveedores_activos: int
    ordenes: list[OrdenCompraOut]
    proveedores: list[ProveedorOut]
    sugerencias_reposicion: list[SugerenciaReposicionItem]
