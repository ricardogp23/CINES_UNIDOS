export interface VistaEstadoConexion {
  vista_source: string;
  vista_db_dialect: string;
  vista_connect_configurado: boolean;
  vista_db_configurado: boolean;
  vista_api_configurado: boolean;
  vista_csv_configurado: boolean;
  push_agent_habilitado: boolean;
  sedes_totales: number;
  sedes_homologadas: number;
  salas_totales: number;
  salas_homologadas: number;
  productos_totales: number;
  productos_homologados: number;
  combos_configurados: number;
  recetas_bom_activas: number;
  ventas_pos_pendientes: number;
  ventas_pos_aplicadas: number;
  ventas_pos_discrepancias: number;
  funciones_registradas: number;
  salas_con_incidencia_y_funcion: number;
}

export interface RegistroVentaPOSVista {
  id: number;
  external_id: string;
  fecha: string;
  monto: string | number;
  producto_sku: string;
  cine_id: number;
  cantidad: number;
  moneda: string;
  tasa_bcv_aplicada?: string | number | null;
  tipo_transaccion: "venta" | "anulacion";
  vista_order_id?: string | null;
  procesado_erp: boolean;
  estado_erp: "pendiente" | "aplicado" | "discrepancia" | "omitido" | string;
  error_erp?: string | null;
  documento_inventario_id?: number | null;
  sede_nombre?: string | null;
  documento_correlativo?: string | null;
}

export interface PendientesPOSResponse {
  total: number;
  pendientes: number;
  aplicados: number;
  discrepancias: number;
  items: RegistroVentaPOSVista[];
}

export interface ProcesarPOSErpResultado {
  evaluados: number;
  aplicados: number;
  discrepancias: number;
  documentos_generados: number;
  correlativos: string[];
  errores_muestra: string[];
}

export interface RecetaBOM {
  id: number;
  producto_padre_id: number;
  producto_padre_nombre?: string | null;
  producto_padre_sku?: string | null;
  cine_id?: number | null;
  sede_nombre?: string | null;
  producto_insumo_id: number;
  producto_insumo_nombre?: string | null;
  cantidad_insumo: string | number;
  almacen_origen_tipo: "carameleria" | "cuarto_frio" | "deposito" | string;
  activo: boolean;
  created_at: string;
}

export interface FuncionVista {
  id: number;
  vista_session_id: string;
  cine_id: number;
  sede_nombre?: string | null;
  sala_id?: number | null;
  sala_nombre?: string | null;
  vista_screen_number?: string | null;
  vista_film_code?: string | null;
  pelicula_titulo: string;
  formato?: string | null;
  idioma?: string | null;
  inicio_utc: string;
  fin_utc?: string | null;
  capacidad_sala: number;
  boletos_vendidos: number;
  ocupacion_pct: string | number;
  recaudacion_usd: string | number;
  recaudacion_bs: string | number;
  estado: string;
  tiene_incidencia_activa: boolean;
  incidencias_activas_count: number;
  incidencia_alerta?: string | null;
}

export interface TaquillaResumen {
  id: number;
  cine_id: number;
  sede_nombre?: string | null;
  fecha: string;
  funciones_programadas: number;
  boletos_vendidos: number;
  capacidad_total: number;
  ocupacion_pct: string | number;
  recaudacion_taquilla_usd: string | number;
  recaudacion_taquilla_bs: string | number;
  ventas_carameleria_usd: string | number;
  transacciones_carameleria: number;
  sph_usd: string | number;
  strike_rate_pct: string | number;
  fuente: string;
}

export interface TaquillaKpiCircuito {
  fecha_desde?: string | null;
  fecha_hasta?: string | null;
  total_funciones: number;
  total_boletos: number;
  capacidad_total: number;
  ocupacion_promedio_pct: string | number;
  recaudacion_taquilla_usd: string | number;
  recaudacion_taquilla_bs: string | number;
  ventas_carameleria_usd: string | number;
  transacciones_carameleria: number;
  sph_circuito_usd: string | number;
  strike_rate_circuito_pct: string | number;
  por_sede: TaquillaResumen[];
}

export interface VistaPushBatchResponse {
  ventas: { insertados: number; duplicados: number; errores: number };
  funciones: { insertadas: number; actualizadas: number; errores: number };
  taquilla_actualizadas: number;
  erp?: ProcesarPOSErpResultado | null;
}
