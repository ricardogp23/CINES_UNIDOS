export type TipoAlmacen =
  | "deposito"
  | "carameleria"
  | "cuarto_frio"
  | "transito"
  | "virtual";

export type TipoOperacionInventario =
  | "recepcion"
  | "traslado_interno"
  | "transferencia_sede"
  | "salida_pos"
  | "consumo_interno"
  | "merma"
  | "ajuste_fisico"
  | "reverso";

export type EstadoDocumentoInventario =
  | "borrador"
  | "en_transito"
  | "validado"
  | "reversado";

export interface Almacen {
  id: number;
  cine_id: number | null;
  sede_nombre: string | null;
  codigo: string;
  nombre: string;
  tipo: TipoAlmacen;
  es_virtual: boolean;
  es_transito: boolean;
  activo: boolean;
  created_at: string;
  total_skus: number;
  total_unidades: number;
  valor_usd: string;
  valor_bs: string;
}

export interface StockAlmacenItem {
  id: number;
  almacen_id: number;
  almacen_codigo: string;
  almacen_nombre: string;
  almacen_tipo: TipoAlmacen;
  es_transito: boolean;
  cine_id: number | null;
  sede_nombre: string | null;
  producto_id: number;
  producto_nombre: string;
  categoria: string;
  lote: string;
  fecha_vencimiento: string | null;
  cantidad_disponible: number;
  cantidad_reservada: number;
  stock_minimo: number;
  costo_promedio_usd: string;
  valor_total_usd: string;
  valor_total_bs: string;
  updated_at: string;
}

export interface DocumentoLinea {
  id: number;
  producto_id: number;
  producto_nombre: string;
  producto_destino_id: number | null;
  lote: string;
  fecha_vencimiento: string | null;
  cantidad_enviada: number;
  cantidad_recibida: number;
  cantidad_merma_transito: number;
  cantidad_pendiente_transito: number;
  costo_unitario_usd: string;
  valor_total_usd: string;
  valor_pendiente_usd: string;
  notas: string | null;
}

export interface DocumentoInventario {
  id: number;
  correlativo: string;
  tipo_operacion: TipoOperacionInventario;
  codigo_sap: string;
  estado: EstadoDocumentoInventario;
  almacen_origen_id: number;
  almacen_origen_codigo: string;
  almacen_origen_nombre: string;
  sede_origen_nombre: string | null;
  almacen_destino_id: number;
  almacen_destino_codigo: string;
  almacen_destino_nombre: string;
  sede_destino_nombre: string | null;
  almacen_transito_id: number | null;
  usar_transito: boolean;
  referencia_externa: string | null;
  motivo: string | null;
  tasa_bcv: string;
  total_unidades: number;
  unidades_pendientes_transito: number;
  valor_total_usd: string;
  valor_total_bs: string;
  valor_pendiente_usd: string;
  documento_origen_id: number | null;
  creado_por_nombre: string;
  validado_por_nombre: string | null;
  recibido_por_nombre: string | null;
  fecha_despacho: string | null;
  fecha_recepcion: string | null;
  horas_en_transito: number | null;
  created_at: string;
  lineas: DocumentoLinea[];
}

export interface KardexMovimiento {
  id: number;
  documento_id: number | null;
  documento_correlativo: string | null;
  codigo_movimiento: string | null;
  tipo: string;
  almacen_origen_id: number | null;
  almacen_origen_nombre: string | null;
  almacen_destino_id: number | null;
  almacen_destino_nombre: string | null;
  cine_id: number | null;
  sede_nombre: string | null;
  producto_id: number;
  producto_nombre: string;
  lote: string;
  fecha_vencimiento: string | null;
  cantidad: number;
  stock_origen_antes: number | null;
  stock_origen_despues: number | null;
  stock_destino_antes: number | null;
  stock_destino_despues: number | null;
  costo_unitario_usd: string | null;
  valor_total_usd: string | null;
  valor_total_bs: string | null;
  tasa_bcv: string | null;
  referencia: string | null;
  motivo: string | null;
  empleado_id: number;
  empleado_nombre: string;
  created_at: string;
}

export interface ItemEnTransito {
  documento_id: number;
  correlativo: string;
  linea_id: number;
  producto_id: number;
  producto_nombre: string;
  lote: string;
  fecha_vencimiento: string | null;
  almacen_origen_nombre: string;
  sede_origen_nombre: string | null;
  almacen_destino_nombre: string;
  sede_destino_nombre: string | null;
  cantidad_enviada: number;
  cantidad_recibida: number;
  cantidad_merma_transito: number;
  cantidad_pendiente: number;
  costo_unitario_usd: string;
  valor_pendiente_usd: string;
  valor_pendiente_bs: string;
  referencia_externa: string | null;
  fecha_despacho: string | null;
  horas_en_transito: number;
}

export interface ResumenInventarioERP {
  tasa_bcv: string;
  fecha_bcv: string | null;
  total_unidades_sedes: number;
  valor_sedes_usd: string;
  valor_sedes_bs: string;
  total_unidades_transito: number;
  valor_transito_usd: string;
  valor_transito_bs: string;
  documentos_en_transito: number;
  total_unidades_empresa: number;
  valor_total_empresa_usd: string;
  valor_total_empresa_bs: string;
  items_en_transito: ItemEnTransito[];
}

export interface ConteoFisicoResultado {
  documento: DocumentoInventario | null;
  items_evaluados: number;
  items_con_diferencia: number;
  unidades_sobrantes: number;
  unidades_faltantes: number;
  impacto_neto_usd: string;
  impacto_neto_bs: string;
}

export interface AprovisionarAlmacenesResultado {
  sedes_evaluadas: number;
  almacenes_creados: number;
  codigos_creados: string[];
}

export interface AuditoriaTransitoERP {
  almacen_transito: Almacen;
  unidades_en_stock_transito: number;
  unidades_pendientes_documentos: number;
  diferencia_unidades: number;
  cuadrado: boolean;
  valor_transito_usd: string;
  valor_transito_bs: string;
  tasa_bcv: string;
  documentos_activos: number;
  documentos_demorados_24h: number;
  documentos_criticos_48h: number;
  total_transferencias_historicas: number;
  transferencias_completadas: number;
  transferencias_con_merma: number;
  transferencias_reversadas: number;
  almacenes_virtuales: Almacen[];
}
