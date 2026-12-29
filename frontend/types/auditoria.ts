export type AuditSeveridad = "info" | "media" | "alta" | "critica";

export interface AuditLogItem {
  id: number;
  created_at: string;
  usuario_id?: number | null;
  usuario_nombre: string;
  usuario_email: string;
  usuario_rol: string;
  cine_id?: number | null;
  sede_nombre?: string | null;
  modulo: string;
  accion: string;
  entidad?: string | null;
  entidad_id?: string | null;
  severidad: AuditSeveridad | string;
  metodo_http: string;
  ruta: string;
  status_code: number;
  ip_origen?: string | null;
  resumen: string;
  detalle_json?: Record<string, unknown> | null;
}

export interface AuditLogModuloCount {
  modulo: string;
  total: number;
  criticos_altos: number;
}

export interface AuditLogResumen {
  total_eventos: number;
  eventos_criticos: number;
  eventos_altos: number;
  accesos_denegados_403: number;
  usuarios_distintos: number;
  por_modulo: AuditLogModuloCount[];
}

export interface AuditLogListResponse {
  total: number;
  limit: number;
  offset: number;
  resumen: AuditLogResumen;
  items: AuditLogItem[];
}
