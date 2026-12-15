/** TipoMovimiento del backend (app/models/enums.py). */
export type TipoMovimiento = "entrada" | "salida" | "merma" | "consumo_interno";

/** MovimientoRead del backend (app/schemas/inventario.py). */
export interface Movimiento {
  id: number;
  producto_id: number;
  empleado_id: number;
  tipo: TipoMovimiento;
  cantidad: number;
  created_at: string;
  cine_id?: number | null;
  sede_nombre?: string | null;
  producto_nombre?: string | null;
}

/** MovimientoCreate del backend. */
export interface MovimientoCreatePayload {
  producto_id: number;
  empleado_id: number;
  tipo: TipoMovimiento;
  cantidad: number;
}

export interface FiltrosMovimientosParams {
  cineId?: number;
  productoId?: number;
  tipo?: TipoMovimiento;
  empleadoId?: number;
  fechaDesde?: string;
  fechaHasta?: string;
  limit?: number;
  offset?: number;
}

/** RegistroVentaPOSCreate del backend (app/schemas/pos.py). */
export interface RegistroVentaPOSItem {
  external_id: string;
  fecha: string;
  monto: number | string;
  producto_sku: string;
  cine_id: number;
}

/** IngestaPOSResponse del backend. */
export interface IngestaPOSResponse {
  insertados: number;
  duplicados: number;
  errores: number;
}
