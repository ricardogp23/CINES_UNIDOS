/** EstadoTurno del backend (app/models/enums.py). */
export type EstadoTurno = "programado" | "en_curso" | "finalizado" | "cancelado";

/** AreaTurno del backend (app/models/enums.py). */
export type AreaTurno =
  | "administracion"
  | "sala"
  | "mantenimiento"
  | "carameleria"
  | "taquilla"
  | "lobby"
  | "proyeccion"
  | "supervision";

/** TurnoRead del backend (app/schemas/personal.py). */
export interface Turno {
  id: number;
  empleado_id: number;
  cine_id: number | null;
  sala_id: number | null;
  sala_ids?: number[];
  area: AreaTurno;
  notas: string | null;
  fecha_inicio: string;
  fecha_fin: string;
  estado: EstadoTurno;
}

/** TurnoCreate del backend. */
export interface TurnoCreatePayload {
  empleado_id: number;
  cine_id?: number | null;
  sala_id?: number | null;
  sala_ids?: number[];
  area?: AreaTurno;
  notas?: string | null;
  fecha_inicio: string;
  fecha_fin: string;
}

/** TurnoUpdate del backend. */
export interface TurnoUpdatePayload {
  empleado_id?: number;
  cine_id?: number | null;
  sala_id?: number | null;
  sala_ids?: number[];
  area?: AreaTurno;
  notas?: string | null;
  fecha_inicio?: string;
  fecha_fin?: string;
  estado?: EstadoTurno;
}

export interface TurnoLoteError {
  indice: number;
  fecha_inicio: string;
  empleado_id: number;
  motivo: string;
}

export interface TurnoLoteResultado {
  creados: Turno[];
  errores: TurnoLoteError[];
}

export interface CopiarSemanaPayload {
  cine_id: number;
  semana_origen_inicio: string;
  semana_destino_inicio: string;
  empleado_id?: number | null;
}

export interface CopiarSemanaResultado {
  creados: number;
  omitidos_solapamiento: number;
  turnos: Turno[];
}

export interface FiltrosTurnosParams {
  empleadoId?: number;
  cineId?: number;
  salaId?: number;
  area?: AreaTurno;
  estado?: EstadoTurno;
  fechaDesde?: string;
  fechaHasta?: string;
}
