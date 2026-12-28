export type VistaFacturacionPdf =
  | "taquilla"
  | "carameleria"
  | "peliculas"
  | "consolidado"
  | "resumen_ejecutivo";

export interface FacturacionDiaSemanaItem {
  dia_idx: number;
  letra: string;
  nombre: string;
  porcentaje: string | number;
  total_con_iva_usd: string | number;
  base_sin_iva_usd: string | number;
  total_con_iva_bs: string | number;
  volumen: number;
  es_pico: boolean;
}

export interface FacturacionHorarioItem {
  hora: number;
  etiqueta: string;
  etiqueta_corta: string;
  total_con_iva_usd: string | number;
  base_sin_iva_usd: string | number;
  total_con_iva_bs: string | number;
  volumen: number;
  operaciones: number;
  porcentaje: string | number;
  es_pico: boolean;
}

export interface FacturacionTiendaItem {
  cine_id: number;
  codigo_externo?: string | null;
  sede_nombre: string;
  ciudad: string;
  operaciones: number;
  volumen: number;
  ocupacion_pct?: string | number | null;
  base_sin_iva_usd: string | number;
  iva_usd: string | number;
  total_con_iva_usd: string | number;
  base_sin_iva_bs: string | number;
  iva_bs: string | number;
  total_con_iva_bs: string | number;
  porcentaje_participacion: string | number;
}

export interface FacturacionInsights {
  base_sin_iva_usd: string | number;
  iva_usd: string | number;
  total_con_iva_usd: string | number;
  base_sin_iva_bs: string | number;
  iva_bs: string | number;
  total_con_iva_bs: string | number;
  operaciones_totales: number;
  volumen_total: number;
  capacidad_total: number;
  ocupacion_pct: string | number;
  ticket_promedio_usd: string | number;
  ticket_promedio_bs: string | number;
  tiendas_con_venta: number;
  tiendas_totales: number;
  dia_pico_nombre?: string | null;
  dia_pico_pct: string | number;
  hora_pico_label?: string | null;
  hora_pico_usd: string | number;
}

export interface FacturacionTopProductoItem {
  sku: string;
  nombre: string;
  transacciones: number;
  unidades: number;
  base_sin_iva_usd: string | number;
  iva_usd: string | number;
  total_con_iva_usd: string | number;
  total_con_iva_bs: string | number;
  porcentaje_participacion: string | number;
}

export interface FacturacionTaquillaResponse {
  fecha_desde: string;
  fecha_hasta: string;
  cine_id?: number | null;
  tasa_bcv: string | number;
  fecha_bcv?: string | null;
  alicuota_iva_pct: string | number;
  insights: FacturacionInsights;
  por_dia_semana: FacturacionDiaSemanaItem[];
  por_horario: FacturacionHorarioItem[];
  por_tienda: FacturacionTiendaItem[];
}

export interface FacturacionCarameleriaResponse {
  fecha_desde: string;
  fecha_hasta: string;
  cine_id?: number | null;
  tasa_bcv: string | number;
  fecha_bcv?: string | null;
  alicuota_iva_pct: string | number;
  insights: FacturacionInsights;
  por_dia_semana: FacturacionDiaSemanaItem[];
  por_horario: FacturacionHorarioItem[];
  por_tienda: FacturacionTiendaItem[];
  top_productos: FacturacionTopProductoItem[];
}

export interface FacturacionPeliculaItem {
  pelicula_titulo: string;
  vista_film_code?: string | null;
  formatos: string[];
  idiomas?: string[];
  sedes_count: number;
  funciones: number;
  boletos_vendidos: number;
  capacidad_total: number;
  ocupacion_pct: string | number;
  base_sin_iva_usd: string | number;
  iva_usd: string | number;
  total_con_iva_usd: string | number;
  base_sin_iva_bs: string | number;
  iva_bs: string | number;
  total_con_iva_bs: string | number;
  porcentaje_participacion: string | number;
}

export interface FacturacionPeliculasResponse {
  fecha_desde: string;
  fecha_hasta: string;
  cine_id?: number | null;
  tasa_bcv: string | number;
  fecha_bcv?: string | null;
  alicuota_iva_pct: string | number;
  pelicula_lider?: string | null;
  pelicula_lider_pct: string | number;
  total_peliculas: number;
  insights: FacturacionInsights;
  peliculas: FacturacionPeliculaItem[];
}

export interface DemoSemanaFacturacionResponse {
  dias_generados: number;
  sedes_cubiertas: number;
  funciones_insertadas: number;
  funciones_actualizadas: number;
  ventas_carameleria_insertadas: number;
  fecha_desde: string;
  fecha_hasta: string;
}
