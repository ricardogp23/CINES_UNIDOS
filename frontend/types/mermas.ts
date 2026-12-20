export type CategoriaInsumo = "cotufas" | "bebidas" | "comida_caliente" | "empaques" | "golosinas";
export type TurnoMerma = "apertura" | "tarde" | "estelar" | "cierre";
export type CausaMerma =
  | "quemado_produccion"
  | "derrame_barra"
  | "vencimiento"
  | "empaque_danado"
  | "corte_electrico"
  | "diferencia_conteo"
  | "cortesia_operativa";
export type EstadoSemaforoMerma = "optimo" | "alerta" | "critico";

export interface InsumoControl {
  id: number;
  codigo: string;
  nombre: string;
  categoria: string;
  unidad: string;
  costo_unitario_usd: number;
  tolerancia_merma_pct: number;
  activo: boolean;
}

export interface RecetaEstandar {
  id: number;
  patron_producto: string;
  categoria_producto: string;
  insumo_id: number;
  insumo_codigo: string;
  insumo_nombre: string;
  insumo_unidad: string;
  insumo_costo_usd: number;
  cantidad_por_unidad: number;
  costo_teorico_por_unidad_usd: number;
  activo: boolean;
}

export interface MermaOperativa {
  id: number;
  codigo: string;
  cine_id: number;
  sede_nombre: string;
  ciudad: string;
  insumo_id: number;
  insumo_codigo: string;
  insumo_nombre: string;
  insumo_categoria: string;
  fecha_operativa: string;
  turno: TurnoMerma;
  causa: CausaMerma;
  causa_label: string;
  cantidad: number;
  unidad: string;
  costo_unitario_usd: number;
  valor_merma_usd: number;
  tasa_bcv: number;
  valor_merma_bs: number;
  observacion: string | null;
  registrado_por_nombre: string | null;
  created_at: string;
}

export interface CierreTeoricoReal {
  id: number;
  cine_id: number;
  sede_nombre: string;
  ciudad: string;
  insumo_id: number;
  insumo_codigo: string;
  insumo_nombre: string;
  insumo_categoria: string;
  unidad: string;
  tolerancia_merma_pct: number;
  fecha_corte: string;
  periodo_dias: number;
  ventas_pos_usd: number;
  consumo_teorico_qty: number;
  consumo_teorico_usd: number;
  consumo_real_qty: number;
  consumo_real_usd: number;
  merma_declarada_qty: number;
  merma_declarada_usd: number;
  fuga_no_explicada_usd: number;
  variacion_qty: number;
  variacion_usd: number;
  variacion_pct: number;
  estado_semaforo: EstadoSemaforoMerma;
  observacion: string | null;
  registrado_por_nombre: string | null;
  created_at: string;
}

export interface MermasSedeRankingItem {
  cine_id: number;
  sede_nombre: string;
  ciudad: string;
  ventas_pos_usd: number;
  costo_teorico_usd: number;
  costo_real_usd: number;
  merma_declarada_usd: number;
  fuga_no_explicada_usd: number;
  variacion_usd: number;
  variacion_bs: number;
  variacion_pct: number;
  food_cost_teorico_pct: number;
  food_cost_real_pct: number;
  registros_merma: number;
  estado_semaforo: EstadoSemaforoMerma;
}

export interface MermasInsumoResumenItem {
  insumo_id: number;
  codigo: string;
  nombre: string;
  categoria: string;
  unidad: string;
  tolerancia_merma_pct: number;
  consumo_teorico_qty: number;
  consumo_real_qty: number;
  consumo_teorico_usd: number;
  consumo_real_usd: number;
  merma_declarada_usd: number;
  fuga_no_explicada_usd: number;
  variacion_usd: number;
  variacion_pct: number;
  estado_semaforo: EstadoSemaforoMerma;
}

export interface MermasCausaParetoItem {
  causa: string;
  causa_label: string;
  registros: number;
  valor_usd: number;
  valor_bs: number;
  porcentaje: number;
}

export interface MermasDashboardResumen {
  fecha_desde: string;
  fecha_hasta: string;
  tasa_bcv_vigente: number;
  ventas_carameleria_usd: number;
  costo_teorico_total_usd: number;
  costo_real_total_usd: number;
  food_cost_teorico_pct: number;
  food_cost_real_pct: number;
  variacion_total_usd: number;
  variacion_total_bs: number;
  variacion_total_pct: number;
  merma_declarada_usd: number;
  merma_declarada_bs: number;
  fuga_no_explicada_usd: number;
  registros_merma_totales: number;
  movimientos_erp_551_count: number;
  movimientos_erp_701_702_count: number;
  sedes_optimas: number;
  sedes_alerta: number;
  sedes_criticas: number;
  sedes_totales: number;
  ranking_sedes: MermasSedeRankingItem[];
  por_insumo: MermasInsumoResumenItem[];
  pareto_causas: MermasCausaParetoItem[];
}
