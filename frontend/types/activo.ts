import type { TipoActivo } from "@/types";

/** ActivoRead del backend (app/schemas/mantenimiento.py). */
export interface Activo {
  id: number;
  sala_id: number;
  tipo: TipoActivo;
  modelo: string;
  horas_uso: number;
  proximo_mantenimiento: string | null;
}

/** ActivoCreate del backend. */
export interface ActivoCreatePayload {
  sala_id: number;
  tipo: TipoActivo;
  modelo: string;
  horas_uso: number;
  proximo_mantenimiento?: string | null;
}

export interface FiltrosActivosParams {
  salaId?: number;
  tipo?: TipoActivo;
}
