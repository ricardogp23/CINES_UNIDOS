from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

TipoTurnoChecklist = Literal["apertura", "cierre"]
EstadoAuditoriaChecklist = Literal["en_progreso", "completado", "con_hallazgos"]
EstadoRespuestaChecklist = Literal["pendiente", "ok", "falla", "na"]
AreaChecklist = Literal[
    "cuarto_frio",
    "proyeccion_audio",
    "salas_limpieza",
    "carameleria_bebidas",
    "taquilla_caja",
    "seguridad_energia",
]


class ChecklistPlantillaItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    codigo: str
    tipo_turno: str
    area: str
    area_label: str = ""
    titulo: str
    descripcion: str | None = None
    es_critico: bool
    requiere_valor_numerico: bool
    unidad_medida: str | None = None
    rango_min: Decimal | None = None
    rango_max: Decimal | None = None
    orden: int
    activo: bool


class ChecklistRespuestaOut(BaseModel):
    id: int
    plantilla_item_id: int
    codigo: str
    area: str
    area_label: str
    titulo: str
    descripcion: str | None = None
    es_critico: bool
    requiere_valor_numerico: bool
    unidad_medida: str | None = None
    rango_min: Decimal | None = None
    rango_max: Decimal | None = None
    orden: int
    estado: EstadoRespuestaChecklist
    valor_medido: Decimal | None = None
    fuera_de_rango: bool = False
    observacion: str | None = None
    incidencia_generada_id: int | None = None


class ChecklistAuditoriaResumenOut(BaseModel):
    id: int
    cine_id: int
    sede_nombre: str
    ciudad: str
    fecha_operativa: date
    tipo_turno: TipoTurnoChecklist
    estado: EstadoAuditoriaChecklist
    responsable_nombre: str | None = None
    score_cumplimiento: Decimal
    total_items: int
    items_ok: int
    items_falla: int
    items_criticos_falla: int
    observaciones_generales: str | None = None
    iniciado_at: datetime
    completado_at: datetime | None = None


class ChecklistAuditoriaDetalleOut(ChecklistAuditoriaResumenOut):
    respuestas: list[ChecklistRespuestaOut] = Field(default_factory=list)


class IniciarAuditoriaRequest(BaseModel):
    cine_id: int = Field(..., gt=0)
    fecha_operativa: date | None = None
    tipo_turno: TipoTurnoChecklist


class RespuestaUpdateItem(BaseModel):
    respuesta_id: int = Field(..., gt=0)
    estado: EstadoRespuestaChecklist
    valor_medido: Decimal | None = None
    observacion: str | None = Field(default=None, max_length=600)
    crear_incidencia: bool = False


class ActualizarRespuestasRequest(BaseModel):
    respuestas: list[RespuestaUpdateItem] = Field(..., min_length=1)
    observaciones_generales: str | None = Field(default=None, max_length=1000)


class CompletarAuditoriaRequest(BaseModel):
    observaciones_generales: str | None = Field(default=None, max_length=1000)
    auto_crear_incidencias_criticas: bool = True


class ChecklistSedeRankingItem(BaseModel):
    cine_id: int
    sede_nombre: str
    ciudad: str
    auditorias_totales: int
    aperturas_ok: int
    cierres_ok: int
    score_promedio: Decimal
    hallazgos_totales: int
    hallazgos_criticos: int
    ultimo_registro: date | None = None


class ChecklistAreaScoreItem(BaseModel):
    area: str
    area_label: str
    total_checks: int
    checks_ok: int
    checks_falla: int
    cumplimiento_pct: Decimal


class ChecklistHallazgoRecienteItem(BaseModel):
    auditoria_id: int
    fecha_operativa: date
    tipo_turno: str
    sede_nombre: str
    ciudad: str
    area_label: str
    item_codigo: str
    item_titulo: str
    es_critico: bool
    valor_medido: Decimal | None = None
    unidad_medida: str | None = None
    observacion: str | None = None
    incidencia_generada_id: int | None = None


class ChecklistDashboardResumenOut(BaseModel):
    fecha_desde: date
    fecha_hasta: date
    score_global_pct: Decimal
    auditorias_totales: int
    auditorias_completadas: int
    auditorias_con_hallazgos: int
    hallazgos_criticos_totales: int
    incidencias_auto_generadas: int
    sedes_evaluadas: int
    sedes_totales: int
    sedes_cumplimiento_alto: int
    ranking_sedes: list[ChecklistSedeRankingItem] = Field(default_factory=list)
    por_area: list[ChecklistAreaScoreItem] = Field(default_factory=list)
    hallazgos_recientes: list[ChecklistHallazgoRecienteItem] = Field(default_factory=list)
