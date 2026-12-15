import type { Rol } from "@/types";

export type CatalogoPermisos = Record<string, string[]>;

export interface PermisoOverride {
  id?: number;
  modulo: string;
  accion: string;
  permitido: boolean;
}

export interface UsuarioPermisosResponse {
  empleado_id: number;
  rol: Rol;
  permisos_efectivos: CatalogoPermisos;
  overrides: PermisoOverride[];
}
