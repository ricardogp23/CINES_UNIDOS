import type { Rol } from "@/types";

/** EmpleadoRead del backend (app/schemas/personal.py). */
export interface Empleado {
  id: number;
  cine_id?: number | null;
  nombre: string;
  email: string;
  rol: Rol;
  activo: boolean;
}

export interface FiltrosEmpleadosParams {
  rol?: Rol;
  activo?: boolean;
}

export interface ConsultaDisponiblesParams {
  fechaInicio: string;
  fechaFin: string;
  rol?: Rol;
  cineId?: number;
}
