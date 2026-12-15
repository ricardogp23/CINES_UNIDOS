/** EstadoOrdenTrabajo del backend (app/models/enums.py). */
export type EstadoOrdenTrabajo =
  | "pendiente"
  | "asignada"
  | "en_proceso"
  | "completada"
  | "cancelada";

/** OrdenTrabajoRead del backend (app/schemas/mantenimiento.py). */
export interface OrdenTrabajo {
  id: number;
  activo_id: number;
  incidencia_id: number | null;
  tecnico_id: number | null;
  descripcion: string;
  estado: EstadoOrdenTrabajo;
  fecha_programada: string;
}

/** OrdenTrabajoUpdate del backend. */
export interface OrdenTrabajoUpdatePayload {
  estado: EstadoOrdenTrabajo;
  descripcion?: string;
  horas_adicionales?: number;
}

/** GenerarPreventivasResponse del backend. */
export interface GenerarPreventivasResponse {
  ordenes_creadas: number;
  activos_omitidos: number;
  ordenes: OrdenTrabajo[];
}

export interface FiltrosOrdenesParams {
  estado?: EstadoOrdenTrabajo;
  activoId?: number;
  tecnicoId?: number;
}
