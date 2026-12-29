import type { FacturacionDiaSemanaItem, FacturacionHorarioItem } from "./facturacion";

export interface ResumenKpis {
  ventas_totales_usd: string | number;
  taquilla_usd: string | number;
  barra_usd: string | number;
  boletos_vendidos: number;
  ocupacion_promedio_pct: string | number;
  funciones_hoy: number;
  pelicula_lider: string | null;
  salas_totales: number;
  salas_operativas: number;
  incidencias_abiertas: number;
  bajo_stock_count: number;
  checklists_score_pct: string | number | null;
  eventos_confirmados: number;
  eventos_confirmados_usd: string | number;
  sedes_activas: number;
}

export interface ResumenRankingComplejo {
  cine_id: number;
  nombre: string;
  ciudad: string;
  total_usd: string | number;
  taquilla_usd: string | number;
  barra_usd: string | number;
  boletos: number;
  ocupacion_pct: string | number;
  share_pct: string | number;
}

export interface ResumenRankingPelicula {
  pelicula_titulo: string;
  formatos: string[];
  funciones: number;
  boletos_vendidos: number;
  ocupacion_pct: string | number;
  recaudacion_usd: string | number;
}

export interface ResumenRankingFormato {
  formato: string;
  funciones: number;
  boletos_vendidos: number;
  ocupacion_pct: string | number;
  recaudacion_usd: string | number;
  ticket_promedio_usd: string | number;
  revpas_usd: string | number;
}

export interface ResumenRankingMerma {
  cine_id: number;
  sede_nombre: string;
  ciudad: string;
  variacion_pct: string | number;
  variacion_usd: string | number;
  estado_semaforo: "optimo" | "alerta" | "critico" | string;
}

export interface ResumenDashboardResponse {
  fecha_desde: string;
  fecha_hasta: string;
  cine_id: number | null;
  tasa_bcv: string | number;
  kpis: ResumenKpis;
  horarios_taquilla: FacturacionHorarioItem[];
  horarios_barra: FacturacionHorarioItem[];
  dias_taquilla: FacturacionDiaSemanaItem[];
  dias_barra: FacturacionDiaSemanaItem[];
  ranking_complejos: ResumenRankingComplejo[];
  ranking_peliculas: ResumenRankingPelicula[];
  ranking_formatos: ResumenRankingFormato[];
  ranking_mermas: ResumenRankingMerma[];
}
