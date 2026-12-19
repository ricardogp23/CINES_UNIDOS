/** CategoriaProducto del backend (app/models/enums.py). */
export type CategoriaProducto =
  | "cotufas"
  | "bebida"
  | "combo"
  | "golosina"
  | "salado"
  | "comida";

export type EstadoStock = "agotado" | "critico" | "proximo" | "normal";

/** ProductoRead del backend (app/schemas/inventario.py). */
export interface Producto {
  id: number;
  cine_id: number | null;
  nombre: string;
  descripcion: string | null;
  foto_url: string | null;
  categoria: CategoriaProducto;
  precio: string | number;
  precio_bs?: string | number | null;
  stock_actual: number;
  stock_minimo: number;
  vista_item_code?: string | null;
  es_combo?: boolean;
}

/** ProductoSedeStockRead */
export interface ProductoSedeStock {
  producto_id: number;
  cine_id: number | null;
  sede_nombre: string;
  sede_ciudad: string | null;
  precio: string | number;
  precio_bs?: string | number | null;
  stock_actual: number;
  stock_minimo: number;
  stock_deposito: number;
  stock_carameleria: number;
  stock_cuarto_frio: number;
  stock_en_transito: number;
  estado_stock: EstadoStock;
}

/** ProductoConsolidadoRead */
export interface ProductoConsolidado {
  clave: string;
  nombre: string;
  descripcion: string | null;
  foto_url: string | null;
  categoria: CategoriaProducto;
  precio_min: string | number;
  precio_max: string | number;
  precio_bs_min?: string | number | null;
  precio_bs_max?: string | number | null;
  stock_total: number;
  stock_minimo_total: number;
  stock_en_transito_red: number;
  estado_general: EstadoStock;
  total_sedes: number;
  sedes_agotado: number;
  sedes_critico: number;
  sedes_proximo: number;
  sedes_normal: number;
  sedes: ProductoSedeStock[];
}

/** ProductoConsolidadoResponse */
export interface ProductoConsolidadoResponse {
  total_productos_unicos: number;
  total_registros_sede: number;
  stock_total_red: number;
  stock_en_transito_total: number;
  productos_con_critico: number;
  productos_agotados: number;
  productos_proximo: number;
  productos_normales: number;
  items: ProductoConsolidado[];
}

/** ProductoCreate del backend. */
export interface ProductoCreatePayload {
  cine_id?: number | null;
  nombre: string;
  descripcion?: string | null;
  foto_url?: string | null;
  categoria: CategoriaProducto;
  precio: number;
  precio_bs?: number | null;
  stock_actual: number;
  stock_minimo: number;
  vista_item_code?: string | null;
  es_combo?: boolean;
}

/** ProductoUpdate del backend. */
export interface ProductoUpdatePayload {
  cine_id?: number | null;
  nombre?: string;
  descripcion?: string | null;
  foto_url?: string | null;
  categoria?: CategoriaProducto;
  precio?: number;
  precio_bs?: number | null;
  stock_actual?: number;
  stock_minimo?: number;
  vista_item_code?: string | null;
  es_combo?: boolean;
}

export interface FiltrosProductosParams {
  cineId?: number;
  categoria?: CategoriaProducto;
  bajoStock?: boolean;
  q?: string;
}

export interface FiltrosProductosConsolidadosParams extends FiltrosProductosParams {
  estadoStock?: EstadoStock;
}
