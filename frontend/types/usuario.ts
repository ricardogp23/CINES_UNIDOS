import type { CatalogoPermisos, PermisoOverride, Rol } from "@/types";

export interface Usuario {
  id: number;
  cine_id: number | null;
  nombre: string;
  email: string;
  rol: Rol;
  activo: boolean;
  debe_cambiar_password: boolean;
}

export interface UsuarioDetalle extends Usuario {
  permisos_efectivos: CatalogoPermisos;
  overrides: PermisoOverride[];
}

export interface UsuarioCreatePayload {
  nombre: string;
  email: string;
  rol: Rol;
  cine_id?: number | null;
  password?: string | null;
  permisos?: PermisoOverride[];
}

export interface UsuarioCreateResponse extends Usuario {
  password_temporal: string | null;
  permisos_efectivos: CatalogoPermisos;
}

export interface UsuarioUpdatePayload {
  nombre?: string;
  email?: string;
  rol?: Rol;
  cine_id?: number | null;
}

export interface ResetPasswordResponse {
  empleado_id: number;
  email: string;
  password_temporal: string;
  debe_cambiar_password: boolean;
}

export interface FiltrosUsuariosParams {
  rol?: Rol;
  activo?: boolean;
  email?: string;
  cine_id?: number;
  solo_corporativos?: boolean;
}
