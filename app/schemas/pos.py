from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field, RootModel

from app.schemas.common import ORMBaseSchema

TipoTransaccionPOS = Literal["venta", "anulacion"]
EstadoErpPOS = Literal["pendiente", "aplicado", "discrepancia", "omitido"]
AlmacenOrigenBOM = Literal["carameleria", "cuarto_frio", "deposito"]


class RegistroVentaPOSBase(BaseModel):
    external_id: str = Field(..., min_length=1, max_length=120)
    fecha: datetime
    monto: Decimal = Field(..., ge=Decimal("0.00"), max_digits=12, decimal_places=2)
    producto_sku: str = Field(..., min_length=1, max_length=64)
    cine_id: int = Field(..., gt=0)
    cantidad: int = Field(default=1, gt=0)
    moneda: str = Field(default="USD", min_length=2, max_length=8)
    tasa_bcv_aplicada: Decimal | None = Field(default=None, ge=Decimal("0.0000"))
    tipo_transaccion: TipoTransaccionPOS = "venta"
    vista_order_id: str | None = Field(default=None, max_length=120)


class RegistroVentaPOSCreate(RegistroVentaPOSBase):
    pass


class RegistroVentaPOSRead(RegistroVentaPOSBase, ORMBaseSchema):
    id: int
    procesado_erp: bool = False
    estado_erp: str = "pendiente"
    error_erp: str | None = None
    documento_inventario_id: int | None = None
    sede_nombre: str | None = None
    documento_correlativo: str | None = None


class IngestaPOSRequest(RootModel[list[RegistroVentaPOSCreate]]):
    """Recibe una lista JSON directa de registros POS: [{external_id, fecha, monto, producto_sku, cine_id, ...}]."""


class IngestaPOSResponse(BaseModel):
    insertados: int
    duplicados: int
    errores: int


class ProcesarPOSErpRequest(BaseModel):
    cine_id: int | None = Field(default=None, gt=0)
    reprocesar_discrepancias: bool = False
    limite: int = Field(default=500, ge=1, le=5000)


class ProcesarPOSErpResultado(BaseModel):
    evaluados: int
    aplicados: int
    discrepancias: int
    documentos_generados: int
    correlativos: list[str] = Field(default_factory=list)
    errores_muestra: list[str] = Field(default_factory=list)


class PendientesPOSResponse(BaseModel):
    total: int
    pendientes: int
    aplicados: int
    discrepancias: int
    items: list[RegistroVentaPOSRead] = Field(default_factory=list)


# --- Recetas / Combos (BOM) ---
class RecetaBOMCreate(BaseModel):
    producto_padre_id: int = Field(..., gt=0)
    producto_insumo_id: int = Field(..., gt=0)
    cantidad_insumo: Decimal = Field(..., gt=Decimal("0.0000"), max_digits=12, decimal_places=4)
    almacen_origen_tipo: AlmacenOrigenBOM = "carameleria"


class RecetaBOMRead(ORMBaseSchema):
    id: int
    producto_padre_id: int
    producto_padre_nombre: str | None = None
    producto_padre_sku: str | None = None
    cine_id: int | None = None
    sede_nombre: str | None = None
    producto_insumo_id: int
    producto_insumo_nombre: str | None = None
    cantidad_insumo: Decimal
    almacen_origen_tipo: str
    activo: bool
    created_at: datetime


# --- Funciones / Cartelera VISTA ---
class FuncionVistaCreate(BaseModel):
    vista_session_id: str = Field(..., min_length=1, max_length=120)
    cine_id: int | None = Field(default=None, gt=0)
    vista_cinema_code: str | None = Field(default=None, max_length=20)
    sala_id: int | None = Field(default=None, gt=0)
    vista_screen_number: str | None = Field(default=None, max_length=32)
    vista_film_code: str | None = Field(default=None, max_length=64)
    pelicula_titulo: str = Field(..., min_length=1, max_length=200)
    formato: str | None = Field(default=None, max_length=40)
    idioma: str | None = Field(default=None, max_length=40)
    inicio_utc: datetime
    fin_utc: datetime | None = None
    capacidad_sala: int = Field(default=0, ge=0)
    boletos_vendidos: int = Field(default=0, ge=0)
    recaudacion_usd: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0.00"))
    recaudacion_bs: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0.00"))
    estado: str = Field(default="programada", max_length=30)


class FuncionVistaRead(ORMBaseSchema):
    id: int
    vista_session_id: str
    cine_id: int
    sede_nombre: str | None = None
    sala_id: int | None = None
    sala_nombre: str | None = None
    vista_screen_number: str | None = None
    vista_film_code: str | None = None
    pelicula_titulo: str
    formato: str | None = None
    idioma: str | None = None
    inicio_utc: datetime
    fin_utc: datetime | None = None
    capacidad_sala: int
    boletos_vendidos: int
    ocupacion_pct: Decimal = Decimal("0.00")
    recaudacion_usd: Decimal
    recaudacion_bs: Decimal
    estado: str
    tiene_incidencia_activa: bool = False
    incidencias_activas_count: int = 0
    incidencia_alerta: str | None = None


class IngestaFuncionesRequest(RootModel[list[FuncionVistaCreate]]):
    """Lista JSON de funciones/sesiones de cartelera VISTA."""


class IngestaFuncionesResponse(BaseModel):
    insertadas: int
    actualizadas: int
    errores: int


# --- Resumen Taquilla + KPIs SPH / Strike Rate ---
class TaquillaResumenCreate(BaseModel):
    cine_id: int | None = Field(default=None, gt=0)
    vista_cinema_code: str | None = Field(default=None, max_length=20)
    fecha: date
    funciones_programadas: int = Field(default=0, ge=0)
    boletos_vendidos: int = Field(default=0, ge=0)
    capacidad_total: int = Field(default=0, ge=0)
    recaudacion_taquilla_usd: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0.00"))
    recaudacion_taquilla_bs: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0.00"))
    ventas_carameleria_usd: Decimal | None = Field(default=None, ge=Decimal("0.00"))
    transacciones_carameleria: int | None = Field(default=None, ge=0)
    fuente: str = Field(default="vista", max_length=40)


class TaquillaResumenRead(ORMBaseSchema):
    id: int
    cine_id: int
    sede_nombre: str | None = None
    fecha: date
    funciones_programadas: int
    boletos_vendidos: int
    capacidad_total: int
    ocupacion_pct: Decimal = Decimal("0.00")
    recaudacion_taquilla_usd: Decimal
    recaudacion_taquilla_bs: Decimal
    ventas_carameleria_usd: Decimal
    transacciones_carameleria: int
    sph_usd: Decimal
    strike_rate_pct: Decimal
    fuente: str


class TaquillaKpiCircuitoResponse(BaseModel):
    fecha_desde: date | None = None
    fecha_hasta: date | None = None
    total_funciones: int
    total_boletos: int
    capacidad_total: int
    ocupacion_promedio_pct: Decimal
    recaudacion_taquilla_usd: Decimal
    recaudacion_taquilla_bs: Decimal
    ventas_carameleria_usd: Decimal
    transacciones_carameleria: int
    sph_circuito_usd: Decimal
    strike_rate_circuito_pct: Decimal
    por_sede: list[TaquillaResumenRead] = Field(default_factory=list)


class VistaPushBatchRequest(BaseModel):
    """Paquete unificado que envía el Vista Sync Agent (on-premise) o Vista Connect vía HTTPS PUSH."""

    ventas: list[RegistroVentaPOSCreate] = Field(default_factory=list)
    funciones: list[FuncionVistaCreate] = Field(default_factory=list)
    taquilla: list[TaquillaResumenCreate] = Field(default_factory=list)
    procesar_erp: bool = True


class VistaPushBatchResponse(BaseModel):
    ventas: IngestaPOSResponse
    funciones: IngestaFuncionesResponse
    taquilla_actualizadas: int
    erp: ProcesarPOSErpResultado | None = None


class VistaEstadoConexionResponse(BaseModel):
    vista_source: str
    vista_db_dialect: str
    vista_connect_configurado: bool
    vista_db_configurado: bool
    vista_api_configurado: bool
    vista_csv_configurado: bool
    push_agent_habilitado: bool
    sedes_totales: int
    sedes_homologadas: int
    salas_totales: int
    salas_homologadas: int
    productos_totales: int
    productos_homologados: int
    combos_configurados: int
    recetas_bom_activas: int
    ventas_pos_pendientes: int
    ventas_pos_aplicadas: int
    ventas_pos_discrepancias: int
    funciones_registradas: int
    salas_con_incidencia_y_funcion: int
