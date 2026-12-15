from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, Field

from app.models.enums import (
    EstadoDocumentoInventario,
    TipoAlmacen,
    TipoMovimiento,
    TipoOperacionInventario,
)
from app.schemas.common import ORMBaseSchema


# --- Almacenes ---

class AlmacenCreate(BaseModel):
    cine_id: int | None = Field(default=None, gt=0)
    codigo: str = Field(..., min_length=2, max_length=40)
    nombre: str = Field(..., min_length=2, max_length=140)
    tipo: TipoAlmacen = TipoAlmacen.DEPOSITO


class AlmacenUpdate(BaseModel):
    nombre: str | None = Field(default=None, min_length=2, max_length=140)
    activo: bool | None = None


class AlmacenRead(ORMBaseSchema):
    id: int
    cine_id: int | None = None
    sede_nombre: str | None = None
    codigo: str
    nombre: str
    tipo: TipoAlmacen
    es_virtual: bool
    es_transito: bool
    activo: bool
    created_at: datetime
    total_skus: int = 0
    total_unidades: int = 0
    valor_usd: Decimal = Decimal("0.00")
    valor_bs: Decimal = Decimal("0.00")


# --- Existencias (Quants) ---

class StockAlmacenRead(BaseModel):
    id: int
    almacen_id: int
    almacen_codigo: str
    almacen_nombre: str
    almacen_tipo: TipoAlmacen
    es_transito: bool
    cine_id: int | None = None
    sede_nombre: str | None = None
    producto_id: int
    producto_nombre: str
    categoria: str
    lote: str
    fecha_vencimiento: date | None = None
    cantidad_disponible: int
    cantidad_reservada: int
    stock_minimo: int
    costo_promedio_usd: Decimal
    valor_total_usd: Decimal
    valor_total_bs: Decimal
    updated_at: datetime


# --- Documentos de Inventario ---

class DocumentoLineaCreate(BaseModel):
    producto_id: int = Field(..., gt=0)
    cantidad: int = Field(..., gt=0)
    lote: str = Field(default="GENERAL", min_length=1, max_length=60)
    fecha_vencimiento: date | None = None
    costo_unitario_usd: Decimal | None = Field(default=None, ge=Decimal("0"))
    notas: str | None = Field(default=None, max_length=255)


class DocumentoInventarioCreate(BaseModel):
    tipo_operacion: TipoOperacionInventario
    almacen_origen_id: int | None = Field(default=None, gt=0)
    almacen_destino_id: int | None = Field(default=None, gt=0)
    usar_transito: bool | None = Field(
        default=None,
        description="Si es True, pasa por TRN-CIRCUITO en 2 pasos (Despacho -> Recepción). Por defecto True en transferencias entre sedes.",
    )
    referencia_externa: str | None = Field(default=None, max_length=120)
    motivo: str | None = Field(default=None, max_length=1000)
    validar_inmediatamente: bool = True
    lineas: list[DocumentoLineaCreate] = Field(..., min_length=1, max_length=200)


class RecepcionLineaInput(BaseModel):
    linea_id: int = Field(..., gt=0)
    cantidad_recibida: int = Field(..., ge=0)
    cantidad_merma: int = Field(default=0, ge=0)
    notas: str | None = Field(default=None, max_length=255)


class RecepcionTransitoRequest(BaseModel):
    motivo_diferencia: str | None = Field(default=None, max_length=500)
    lineas: list[RecepcionLineaInput] = Field(..., min_length=1)


class ReversoDocumentoRequest(BaseModel):
    motivo: str = Field(..., min_length=4, max_length=500)


class DocumentoLineaRead(BaseModel):
    id: int
    producto_id: int
    producto_nombre: str
    producto_destino_id: int | None = None
    lote: str
    fecha_vencimiento: date | None = None
    cantidad_enviada: int
    cantidad_recibida: int
    cantidad_merma_transito: int
    cantidad_pendiente_transito: int
    costo_unitario_usd: Decimal
    valor_total_usd: Decimal
    valor_pendiente_usd: Decimal
    notas: str | None = None


class DocumentoInventarioRead(BaseModel):
    id: int
    correlativo: str
    tipo_operacion: TipoOperacionInventario
    codigo_sap: str
    estado: EstadoDocumentoInventario
    almacen_origen_id: int
    almacen_origen_codigo: str
    almacen_origen_nombre: str
    sede_origen_nombre: str | None = None
    almacen_destino_id: int
    almacen_destino_codigo: str
    almacen_destino_nombre: str
    sede_destino_nombre: str | None = None
    almacen_transito_id: int | None = None
    usar_transito: bool
    referencia_externa: str | None = None
    motivo: str | None = None
    tasa_bcv: Decimal
    total_unidades: int
    unidades_pendientes_transito: int
    valor_total_usd: Decimal
    valor_total_bs: Decimal
    valor_pendiente_usd: Decimal
    documento_origen_id: int | None = None
    creado_por_nombre: str
    validado_por_nombre: str | None = None
    recibido_por_nombre: str | None = None
    fecha_despacho: datetime | None = None
    fecha_recepcion: datetime | None = None
    horas_en_transito: float | None = None
    created_at: datetime
    lineas: list[DocumentoLineaRead] = Field(default_factory=list)


# --- Kardex Inmutable ---

class KardexMovimientoRead(BaseModel):
    id: int
    documento_id: int | None = None
    documento_correlativo: str | None = None
    codigo_movimiento: str | None = None
    tipo: TipoMovimiento
    almacen_origen_id: int | None = None
    almacen_origen_nombre: str | None = None
    almacen_destino_id: int | None = None
    almacen_destino_nombre: str | None = None
    cine_id: int | None = None
    sede_nombre: str | None = None
    producto_id: int
    producto_nombre: str
    lote: str
    fecha_vencimiento: date | None = None
    cantidad: int
    stock_origen_antes: int | None = None
    stock_origen_despues: int | None = None
    stock_destino_antes: int | None = None
    stock_destino_despues: int | None = None
    costo_unitario_usd: Decimal | None = None
    valor_total_usd: Decimal | None = None
    valor_total_bs: Decimal | None = None
    tasa_bcv: Decimal | None = None
    referencia: str | None = None
    motivo: str | None = None
    empleado_id: int
    empleado_nombre: str
    created_at: datetime


# --- Conteo Físico ---

class ConteoLineaInput(BaseModel):
    producto_id: int = Field(..., gt=0)
    lote: str = Field(default="GENERAL", min_length=1, max_length=60)
    cantidad_contada: int = Field(..., ge=0)


class ConteoFisicoRequest(BaseModel):
    almacen_id: int = Field(..., gt=0)
    referencia_externa: str | None = Field(default=None, max_length=120)
    motivo: str = Field(..., min_length=4, max_length=500)
    lineas: list[ConteoLineaInput] = Field(..., min_length=1, max_length=500)


class ConteoFisicoResultado(BaseModel):
    documento: DocumentoInventarioRead | None = None
    items_evaluados: int
    items_con_diferencia: int
    unidades_sobrantes: int
    unidades_faltantes: int
    impacto_neto_usd: Decimal
    impacto_neto_bs: Decimal


# --- Resumen Valorizado + Control de Inventario en Tránsito ---

class ItemEnTransitoRead(BaseModel):
    documento_id: int
    correlativo: str
    linea_id: int
    producto_id: int
    producto_nombre: str
    lote: str
    fecha_vencimiento: date | None = None
    almacen_origen_nombre: str
    sede_origen_nombre: str | None = None
    almacen_destino_nombre: str
    sede_destino_nombre: str | None = None
    cantidad_enviada: int
    cantidad_recibida: int
    cantidad_merma_transito: int
    cantidad_pendiente: int
    costo_unitario_usd: Decimal
    valor_pendiente_usd: Decimal
    valor_pendiente_bs: Decimal
    referencia_externa: str | None = None
    fecha_despacho: datetime | None = None
    horas_en_transito: float


class ResumenInventarioERP(BaseModel):
    tasa_bcv: Decimal
    fecha_bcv: str | None = None
    total_unidades_sedes: int
    valor_sedes_usd: Decimal
    valor_sedes_bs: Decimal
    total_unidades_transito: int
    valor_transito_usd: Decimal
    valor_transito_bs: Decimal
    documentos_en_transito: int
    total_unidades_empresa: int
    valor_total_empresa_usd: Decimal
    valor_total_empresa_bs: Decimal
    items_en_transito: list[ItemEnTransitoRead] = Field(default_factory=list)


class AprovisionarAlmacenesResultado(BaseModel):
    sedes_evaluadas: int
    almacenes_creados: int
    codigos_creados: list[str] = Field(default_factory=list)


class AuditoriaTransitoERP(BaseModel):
    almacen_transito: AlmacenRead
    unidades_en_stock_transito: int
    unidades_pendientes_documentos: int
    diferencia_unidades: int
    cuadrado: bool
    valor_transito_usd: Decimal
    valor_transito_bs: Decimal
    tasa_bcv: Decimal
    documentos_activos: int
    documentos_demorados_24h: int
    documentos_criticos_48h: int
    total_transferencias_historicas: int
    transferencias_completadas: int
    transferencias_con_merma: int
    transferencias_reversadas: int
    almacenes_virtuales: list[AlmacenRead] = Field(default_factory=list)
