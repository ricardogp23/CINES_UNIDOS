from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field

TipoEquipoHorometro = Literal["proyector_laser", "proyector_lampara", "hvac_chiller", "planta_electrica", "cotufera"]
EstadoSaludEquipo = Literal["optimo", "preventivo_proximo", "critico", "en_mantenimiento"]
TipoEventoHorometro = Literal["lectura_diaria", "cambio_lampara", "mantenimiento_preventivo"]


class HorometroEquipoCreate(BaseModel):
    cine_id: int = Field(..., gt=0)
    sala_id: int | None = Field(default=None, gt=0)
    tipo_equipo: TipoEquipoHorometro = "proyector_laser"
    nombre_equipo: str = Field(..., min_length=2, max_length=140)
    modelo: str | None = Field(default=None, max_length=100)
    horas_actuales: Decimal = Field(default=Decimal("0.0"), ge=Decimal("0"))
    horas_vida_util: Decimal = Field(default=Decimal("2000.0"), gt=Decimal("0"))
    umbral_alerta_pct: Decimal = Field(default=Decimal("80.00"), ge=Decimal("50"), le=Decimal("99"))
    frecuencia_dias: int = Field(default=30, ge=7, le=365)


class LecturaHorometroCreate(BaseModel):
    horas_registradas: Decimal = Field(..., ge=Decimal("0"))
    tipo_evento: TipoEventoHorometro = "lectura_diaria"
    observacion: str | None = Field(default=None, max_length=500)
    reiniciar_horometro: bool = False


class LecturaHorometroOut(BaseModel):
    id: int
    equipo_id: int
    fecha_lectura: date
    horas_registradas: Decimal
    horas_delta: Decimal
    tipo_evento: str
    observacion: str | None = None
    registrado_por_nombre: str | None = None
    created_at: datetime


class HorometroEquipoOut(BaseModel):
    id: int
    codigo: str
    cine_id: int
    sede_nombre: str
    ciudad: str
    sala_id: int | None = None
    tipo_equipo: str
    tipo_label: str
    nombre_equipo: str
    modelo: str | None = None
    horas_actuales: Decimal
    horas_vida_util: Decimal
    desgaste_pct: Decimal
    horas_restantes: Decimal
    umbral_alerta_pct: Decimal
    fecha_ultimo_preventivo: date | None = None
    fecha_proximo_preventivo: date
    dias_para_preventivo: int
    frecuencia_dias: int
    uptime_pct: Decimal
    estado_salud: EstadoSaludEquipo
    ultima_orden_id: int | None = None


class PreventivoResumenOut(BaseModel):
    total_equipos: int
    equipos_optimos: int
    equipos_alerta: int
    equipos_criticos: int
    equipos_en_mantenimiento: int
    cumplimiento_preventivo_pct: Decimal
    uptime_promedio_pct: Decimal
    equipos_vencidos_calendario: int
    equipos: list[HorometroEquipoOut]
