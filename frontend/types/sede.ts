/** SedeRead del backend (app/schemas/operaciones.py). */
export interface Sede {
  id: number;
  codigo_externo: string | null;
  nombre: string;
  ciudad: string;
  direccion: string | null;
  foto_url: string | null;
  activo: boolean;
  total_salas: number;
  total_productos: number;
}

export interface SedeCreatePayload {
  codigo_externo?: string | null;
  nombre: string;
  ciudad: string;
  direccion?: string | null;
  foto_url?: string | null;
  activo?: boolean;
  num_salas?: number;
  capacidad_default?: number;
}

export interface SedeUpdatePayload {
  codigo_externo?: string | null;
  nombre?: string;
  ciudad?: string;
  direccion?: string | null;
  foto_url?: string | null;
  activo?: boolean;
  num_salas?: number;
  capacidad_default?: number;
}

export interface SalaUpdatePayload {
  cine_id?: number;
  numero?: string;
  nombre?: string;
  capacidad?: number;
  activa?: boolean;
  vista_screen_number?: string | null;
}

export interface TasaBcv {
  fecha: string;
  tasa_usd: number;
  tasa_eur: number | null;
  fuente: string;
  actualizado_en: string;
  en_vivo: boolean;
}
