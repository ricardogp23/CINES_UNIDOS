export type TipoTurnoChecklist = "apertura" | "cierre";
export type EstadoAuditoriaChecklist = "en_progreso" | "completado" | "con_hallazgos";
export type EstadoRespuestaChecklist = "pendiente" | "ok" | "falla" | "na";

export interface ChecklistRespuestaItem {
  id: number;
  plantilla_item_id: number;
  codigo: string;
  area: string;
  area_label: string;
  titulo: string;
  descripcion?: string | null;
  es_critico: boolean;
  requiere_valor_numerico: boolean;
  unidad_medida?: string | null;
  rango_min?: string | number | null;
  rango_max?: string | number | null;
  orden: number;
  estado: EstadoRespuestaChecklist;
  valor_medido?: string | number | null;
  fuera_de_rango: boolean;
  observacion?: string | null;
  incidencia_generada_id?: number | null;
}

export interface ChecklistAuditoriaResumen {
  id: number;
  cine_id: number;
  sede_nombre: string;
  ciudad: string;
  fecha_operativa: string;
  tipo_turno: TipoTurnoChecklist;
  estado: EstadoAuditoriaChecklist;
  responsable_nombre?: string | null;
  score_cumplimiento: string | number;
  total_items: number;
  items_ok: number;
  items_falla: number;
  items_criticos_falla: number;
  observaciones_generales?: string | null;
  iniciado_at: string;
  completado_at?: string | null;
}

export interface ChecklistAuditoriaDetalle extends ChecklistAuditoriaResumen {
  respuestas: ChecklistRespuestaItem[];
}

export interface ChecklistSedeRanking {
  cine_id: number;
  sede_nombre: string;
  ciudad: string;
  auditorias_totales: number;
  aperturas_ok: number;
  cierres_ok: number;
  score_promedio: string | number;
  hallazgos_totales: number;
  hallazgos_criticos: number;
  ultimo_registro?: string | null;
}

export interface ChecklistAreaScore {
  area: string;
  area_label: string;
  total_checks: number;
  checks_ok: number;
  checks_falla: number;
  cumplimiento_pct: string | number;
}

export interface ChecklistHallazgoReciente {
  auditoria_id: number;
  fecha_operativa: string;
  tipo_turno: string;
  sede_nombre: string;
  ciudad: string;
  area_label: string;
  item_codigo: string;
  item_titulo: string;
  es_critico: boolean;
  valor_medido?: string | number | null;
  unidad_medida?: string | null;
  observacion?: string | null;
  incidencia_generada_id?: number | null;
}

export interface ChecklistDashboardResumen {
  fecha_desde: string;
  fecha_hasta: string;
  score_global_pct: string | number;
  auditorias_totales: number;
  auditorias_completadas: number;
  auditorias_con_hallazgos: number;
  hallazgos_criticos_totales: number;
  incidencias_auto_generadas: number;
  sedes_evaluadas: number;
  sedes_totales: number;
  sedes_cumplimiento_alto: number;
  ranking_sedes: ChecklistSedeRanking[];
  por_area: ChecklistAreaScore[];
  hallazgos_recientes: ChecklistHallazgoReciente[];
}
