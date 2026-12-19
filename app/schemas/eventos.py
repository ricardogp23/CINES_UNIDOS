from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

TipoEventoB2B = Literal["cumpleanos", "colegio", "premiere", "corporativo", "privado"]
EstadoEventoB2B = Literal[
    "prospecto",
    "cotizado",
    "anticipo_recibido",
    "confirmado",
    "ejecutado",
    "cancelado",
]
CategoriaItemEvento = Literal["carameleria", "servicio"]
MetodoPagoEvento = Literal[
    "zelle",
    "transferencia_usd",
    "pago_movil",
    "punto_venta",
    "efectivo_usd",
    "transferencia_bs",
]
TipoSeguimientoEvento = Literal[
    "creacion",
    "llamada",
    "whatsapp",
    "correo",
    "visita",
    "cambio_estado",
    "anticipo",
    "nota",
]


class EventoItemInput(BaseModel):
    producto_id: int | None = None
    categoria: CategoriaItemEvento = "carameleria"
    descripcion: str = Field(..., min_length=2, max_length=180)
    cantidad: int = Field(..., ge=1, le=5000)
    precio_unitario_sin_iva_usd: Decimal = Field(..., ge=Decimal("0.00"))


class EventoItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    producto_id: int | None = None
    categoria: str
    descripcion: str
    cantidad: int
    precio_unitario_sin_iva_usd: Decimal
    subtotal_sin_iva_usd: Decimal


class EventoPagoCreate(BaseModel):
    fecha_pago: date | None = None
    monto_usd: Decimal = Field(..., gt=Decimal("0.00"))
    metodo_pago: MetodoPagoEvento
    referencia: str | None = Field(default=None, max_length=80)
    observacion: str | None = Field(default=None, max_length=300)


class EventoPagoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    fecha_pago: date
    monto_usd: Decimal
    tasa_bcv: Decimal
    monto_bs: Decimal
    metodo_pago: str
    referencia: str | None = None
    observacion: str | None = None
    registrado_por: str | None = None
    created_at: datetime


class EventoSeguimientoCreate(BaseModel):
    tipo: Literal["llamada", "whatsapp", "correo", "visita", "nota"] = "nota"
    comentario: str = Field(..., min_length=2, max_length=1200)


class EventoSeguimientoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    tipo: str
    comentario: str
    estado_anterior: str | None = None
    estado_nuevo: str | None = None
    autor_nombre: str | None = None
    created_at: datetime


class EventoB2BCreate(BaseModel):
    cine_id: int = Field(..., gt=0)
    sala_id: int | None = Field(default=None, gt=0)
    tipo_evento: TipoEventoB2B = "corporativo"
    estado: EstadoEventoB2B = "cotizado"
    titulo_evento: str = Field(..., min_length=3, max_length=180)
    cliente_nombre: str = Field(..., min_length=2, max_length=160)
    cliente_empresa: str | None = Field(default=None, max_length=160)
    cliente_rif: str | None = Field(default=None, max_length=40)
    cliente_telefono: str | None = Field(default=None, max_length=40)
    cliente_email: str | None = Field(default=None, max_length=160)
    fecha_evento: date
    hora_inicio: str = Field(default="10:00", pattern=r"^\d{2}:\d{2}$")
    hora_fin: str = Field(default="13:00", pattern=r"^\d{2}:\d{2}$")
    asistentes_estimados: int = Field(default=60, ge=5, le=1500)
    pelicula_o_contenido: str | None = Field(default=None, max_length=180)
    formato_proyeccion: str = Field(default="DCP", max_length=30)
    hora_prueba_tecnica: str | None = Field(default=None, max_length=8)
    notas_operativas: str | None = Field(default=None, max_length=2000)
    tarifa_sala_sin_iva_usd: Decimal = Field(default=Decimal("450.00"), ge=Decimal("0.00"))
    anticipo_requerido_pct: Decimal = Field(default=Decimal("50.00"), ge=Decimal("0.00"), le=Decimal("100.00"))
    validez_dias: int = Field(default=7, ge=1, le=60)
    items: list[EventoItemInput] = Field(default_factory=list)


class EventoB2BUpdate(BaseModel):
    sala_id: int | None = None
    tipo_evento: TipoEventoB2B | None = None
    estado: EstadoEventoB2B | None = None
    titulo_evento: str | None = Field(default=None, min_length=3, max_length=180)
    cliente_nombre: str | None = Field(default=None, min_length=2, max_length=160)
    cliente_empresa: str | None = None
    cliente_rif: str | None = None
    cliente_telefono: str | None = None
    cliente_email: str | None = None
    fecha_evento: date | None = None
    hora_inicio: str | None = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    hora_fin: str | None = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    asistentes_estimados: int | None = Field(default=None, ge=5, le=1500)
    pelicula_o_contenido: str | None = None
    formato_proyeccion: str | None = None
    hora_prueba_tecnica: str | None = None
    notas_operativas: str | None = None
    tarifa_sala_sin_iva_usd: Decimal | None = Field(default=None, ge=Decimal("0.00"))
    anticipo_requerido_pct: Decimal | None = Field(default=None, ge=Decimal("0.00"), le=Decimal("100.00"))
    validez_dias: int | None = Field(default=None, ge=1, le=60)
    items: list[EventoItemInput] | None = None
    motivo_cambio: str | None = Field(default=None, max_length=400)


class EventoB2BResumenOut(BaseModel):
    id: int
    codigo: str
    cine_id: int
    sede_nombre: str
    ciudad: str
    sala_id: int | None = None
    sala_nombre: str | None = None
    sala_capacidad: int | None = None
    tipo_evento: TipoEventoB2B
    estado: EstadoEventoB2B
    titulo_evento: str
    cliente_nombre: str
    cliente_empresa: str | None = None
    cliente_rif: str | None = None
    cliente_telefono: str | None = None
    cliente_email: str | None = None
    fecha_evento: date
    hora_inicio: str
    hora_fin: str
    asistentes_estimados: int
    pelicula_o_contenido: str | None = None
    formato_proyeccion: str
    hora_prueba_tecnica: str | None = None
    notas_operativas: str | None = None
    tarifa_sala_sin_iva_usd: Decimal
    subtotal_combos_sin_iva_usd: Decimal
    subtotal_servicios_sin_iva_usd: Decimal
    base_sin_iva_usd: Decimal
    iva_usd: Decimal
    total_con_iva_usd: Decimal
    tasa_bcv: Decimal
    base_sin_iva_bs: Decimal
    iva_bs: Decimal
    total_con_iva_bs: Decimal
    anticipo_requerido_pct: Decimal
    anticipo_requerido_usd: Decimal
    anticipo_pagado_usd: Decimal
    saldo_pendiente_usd: Decimal
    porcentaje_pagado: Decimal
    validez_dias: int
    responsable_nombre: str | None = None
    created_at: datetime
    updated_at: datetime


class EventoB2BDetalleOut(EventoB2BResumenOut):
    items: list[EventoItemOut] = Field(default_factory=list)
    pagos: list[EventoPagoOut] = Field(default_factory=list)
    seguimientos: list[EventoSeguimientoOut] = Field(default_factory=list)


class SalaDisponibilidadItem(BaseModel):
    sala_id: int
    sala_nombre: str
    capacidad: int
    disponible: bool
    tarifa_sugerida_sin_iva_usd: Decimal
    conflicto_codigo: str | None = None
    conflicto_titulo: str | None = None
    conflicto_horario: str | None = None


class DisponibilidadSalasOut(BaseModel):
    cine_id: int
    sede_nombre: str
    ciudad: str
    fecha_evento: date
    hora_inicio: str
    hora_fin: str
    salas_disponibles: int
    salas_totales: int
    salas: list[SalaDisponibilidadItem] = Field(default_factory=list)


class EventosPipelineResumenOut(BaseModel):
    fecha_desde: date
    fecha_hasta: date
    tasa_bcv_vigente: Decimal
    total_eventos: int
    eventos_confirmados: int
    pipeline_total_con_iva_usd: Decimal
    pipeline_total_con_iva_bs: Decimal
    ingresos_confirmados_usd: Decimal
    ingresos_confirmados_bs: Decimal
    anticipos_cobrados_usd: Decimal
    saldo_por_cobrar_usd: Decimal
    tasa_cierre_pct: Decimal
    asistentes_totales: int
    por_estado: dict[str, int] = Field(default_factory=dict)
    por_tipo: dict[str, int] = Field(default_factory=dict)
