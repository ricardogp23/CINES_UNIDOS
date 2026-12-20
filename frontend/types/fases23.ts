// --- Módulo 05: Reclamos, Reembolsos, Cortesías y NPS ---
export type TipoReclamo = "reclamo" | "reembolso" | "cortesia";
export type MotivoReclamo =
  | "falla_proyeccion"
  | "audio_sala"
  | "climatizacion"
  | "atencion_barra"
  | "error_boleteria"
  | "corte_electrico"
  | "otros";
export type EstadoReclamo = "abierto" | "en_revision" | "aprobado" | "rechazado" | "resuelto";
export type CanalNPS = "qr_sala" | "web" | "taquilla";

export interface IncidenciaVinculable {
  id: number;
  titulo: string;
  sede_nombre: string;
  estado: string;
  prioridad: string;
}

export interface ReclamoCaso {
  id: number;
  codigo: string;
  cine_id: number;
  sede_nombre: string;
  ciudad: string;
  sala_id: number | null;
  incidencia_id: number | null;
  fecha_evento: string;
  tipo: TipoReclamo;
  motivo: MotivoReclamo;
  motivo_label: string;
  estado: EstadoReclamo;
  pelicula_titulo: string | null;
  cliente_nombre: string;
  cliente_contacto: string | null;
  boletos_afectados: number;
  monto_usd: number;
  tasa_bcv: number;
  monto_bs: number;
  aprobado_por_nombre: string | null;
  observacion: string | null;
  registrado_por_nombre: string | null;
  created_at: string;
}

export interface EncuestaNPSItem {
  id: number;
  cine_id: number;
  sede_nombre: string;
  ciudad: string;
  fecha: string;
  pelicula_titulo: string | null;
  puntaje: number;
  categoria_nps: "promotor" | "pasivo" | "detractor";
  canal: CanalNPS;
  comentario: string | null;
  created_at: string;
}

export interface ReclamosSedeItem {
  cine_id: number;
  sede_nombre: string;
  ciudad: string;
  boletos_vendidos_periodo: number;
  casos_totales: number;
  reembolsos_count: number;
  cortesias_count: number;
  boletos_reembolsados: number;
  tasa_reembolso_por_1000: number;
  monto_impacto_usd: number;
  encuestas_nps: number;
  nps_score: number;
}

export interface ReclamosMotivoItem {
  motivo: string;
  motivo_label: string;
  casos: number;
  monto_usd: number;
  porcentaje: number;
}

export interface ReclamosResumen {
  fecha_desde: string;
  fecha_hasta: string;
  tasa_bcv_vigente: number;
  boletos_vendidos_circuito: number;
  casos_totales: number;
  casos_abiertos: number;
  reembolsos_totales: number;
  cortesias_totales: number;
  boletos_afectados_totales: number;
  tasa_reembolso_por_1000: number;
  monto_impacto_usd: number;
  monto_impacto_bs: number;
  nps_global: number;
  total_encuestas_nps: number;
  promotores_pct: number;
  pasivos_pct: number;
  detractores_pct: number;
  por_sede: ReclamosSedeItem[];
  por_motivo: ReclamosMotivoItem[];
}

// --- Módulo 06: Preventivo y Horas de Lámpara / Láser ---
export type TipoEquipoHorometro =
  | "proyector_laser"
  | "proyector_lampara"
  | "hvac_chiller"
  | "planta_electrica"
  | "cotufera";
export type EstadoSaludEquipo = "optimo" | "preventivo_proximo" | "critico" | "en_mantenimiento";
export type TipoEventoHorometro = "lectura_diaria" | "cambio_lampara" | "mantenimiento_preventivo";

export interface HorometroEquipo {
  id: number;
  codigo: string;
  cine_id: number;
  sede_nombre: string;
  ciudad: string;
  sala_id: number | null;
  tipo_equipo: TipoEquipoHorometro;
  tipo_label: string;
  nombre_equipo: string;
  modelo: string | null;
  horas_actuales: number;
  horas_vida_util: number;
  desgaste_pct: number;
  horas_restantes: number;
  umbral_alerta_pct: number;
  fecha_ultimo_preventivo: string | null;
  fecha_proximo_preventivo: string;
  dias_para_preventivo: number;
  frecuencia_dias: number;
  uptime_pct: number;
  estado_salud: EstadoSaludEquipo;
  ultima_orden_id: number | null;
}

export interface LecturaHorometroItem {
  id: number;
  equipo_id: number;
  fecha_lectura: string;
  horas_registradas: number;
  horas_delta: number;
  tipo_evento: string;
  observacion: string | null;
  registrado_por_nombre: string | null;
  created_at: string;
}

export interface PreventivoResumen {
  total_equipos: number;
  equipos_optimos: number;
  equipos_alerta: number;
  equipos_criticos: number;
  equipos_en_mantenimiento: number;
  cumplimiento_preventivo_pct: number;
  uptime_promedio_pct: number;
  equipos_vencidos_calendario: number;
  equipos: HorometroEquipo[];
}

// --- Módulo 07: Órdenes de Compra y Reabastecimiento ---
export type EstadoOC = "borrador" | "aprobada" | "enviada" | "recibida" | "cancelada";

export interface ProveedorCRM {
  id: number;
  codigo: string;
  razon_social: string;
  rif: string;
  categoria: string;
  categoria_label: string;
  contacto_nombre: string | null;
  telefono: string | null;
  email: string | null;
  lead_time_prom_dias: number;
  condicion_pago: string;
  rating_cumplimiento: number;
  activo: boolean;
}

export interface OrdenCompraItem {
  id: number;
  insumo_id: number | null;
  sku: string;
  descripcion: string;
  unidad: string;
  cantidad_solicitada: number;
  cantidad_recibida: number;
  costo_unitario_usd: number;
  subtotal_usd: number;
}

export interface OrdenCompra {
  id: number;
  codigo: string;
  proveedor_id: number;
  proveedor_nombre: string;
  proveedor_rif: string;
  cine_id: number | null;
  sede_nombre: string;
  fecha_emision: string;
  fecha_entrega_estimada: string;
  fecha_recepcion_real: string | null;
  estado: EstadoOC;
  subtotal_sin_iva_usd: number;
  iva_usd: number;
  total_con_iva_usd: number;
  tasa_bcv: number;
  total_con_iva_bs: number;
  lead_time_real_dias: number | null;
  observacion: string | null;
  creado_por_nombre: string | null;
  aprobado_por_nombre: string | null;
  documento_erp_codigo: string | null;
  items: OrdenCompraItem[];
  created_at: string;
}

export interface SugerenciaReposicion {
  producto_id: number;
  sku: string;
  cine_id: number;
  sede_nombre: string;
  producto_nombre: string;
  categoria: string;
  estado_stock: string;
  stock_actual: number;
  stock_minimo: number;
  deficit_unidades: number;
  precio_ref_usd: number;
  sede_excedente_id: number | null;
  sede_excedente_nombre: string | null;
  producto_excedente_id: number | null;
  stock_excedente: number;
}

export interface Traslado303Resultado {
  documento_id: number;
  correlativo: string;
  codigo_sap: string;
  estado: string;
  sede_origen: string;
  sede_destino: string;
  producto_nombre: string;
  cantidad: number;
}

export interface ComprasResumen {
  tasa_bcv_vigente: number;
  quiebres_stock_activos: number;
  ocs_activas_count: number;
  ocs_recibidas_count: number;
  monto_comprometido_usd: number;
  monto_comprometido_bs: number;
  lead_time_promedio_dias: number;
  otif_pct: number;
  proveedores_activos: number;
  ordenes: OrdenCompra[];
  proveedores: ProveedorCRM[];
  sugerencias_reposicion: SugerenciaReposicion[];
}

// --- Módulo 08: Bitácora Eléctrica, Seguridad y Circulares ---
export type CategoriaBitacora =
  | "falla_electrica"
  | "operacion_planta"
  | "recarga_combustible"
  | "seguridad_fisica"
  | "emergencia_evacuacion";
export type SeveridadBitacora = "informativa" | "media" | "alta" | "critica";
export type CategoriaCircular = "operaciones" | "seguridad" | "comercial" | "mantenimiento" | "rrhh";
export type PrioridadCircular = "normal" | "alta" | "urgente";

export interface BitacoraEvento {
  id: number;
  codigo: string;
  cine_id: number;
  sede_nombre: string;
  ciudad: string;
  fecha_evento: string;
  hora_inicio: string;
  hora_fin: string | null;
  categoria: CategoriaBitacora;
  categoria_label: string;
  severidad: SeveridadBitacora;
  horas_planta: number;
  nivel_combustible_pct: number | null;
  litros_recargados: number | null;
  funciones_afectadas: number;
  descripcion: string;
  accion_tomada: string | null;
  registrado_por_nombre: string | null;
  created_at: string;
}

export interface CircularAcuse {
  id: number;
  cine_id: number;
  sede_nombre: string;
  confirmado_por_nombre: string;
  comentario: string | null;
  confirmado_at: string;
}

export interface CircularOperativa {
  id: number;
  codigo: string;
  titulo: string;
  categoria: CategoriaCircular;
  prioridad: PrioridadCircular;
  contenido: string;
  fecha_publicacion: string;
  vigente_hasta: string | null;
  requiere_acuse: boolean;
  emitido_por_nombre: string | null;
  sedes_confirmadas: number;
  sedes_totales: number;
  porcentaje_lectura: number;
  acuses: CircularAcuse[];
  created_at: string;
}

export interface BitacoraResumen {
  fecha_desde: string;
  fecha_hasta: string;
  total_eventos: number;
  fallas_electricas_count: number;
  horas_planta_totales: number;
  litros_combustible_totales: number;
  nivel_combustible_promedio_pct: number;
  funciones_afectadas_totales: number;
  total_circulares: number;
  porcentaje_lectura_global: number;
  eventos: BitacoraEvento[];
  circulares: CircularOperativa[];
}

// --- Combos con Receta (BOM), Costeo y Rebaje ERP 261 ---
export type ModoComboInventario = "kit_virtual" | "cupo_y_componentes";
export type AlmacenOrigenBOM = "carameleria" | "cuarto_frio" | "deposito";

export interface ComboComponente {
  id: number;
  producto_insumo_id: number;
  producto_insumo_nombre: string;
  categoria: string;
  cantidad_insumo: number;
  almacen_origen_tipo: AlmacenOrigenBOM;
  precio_unitario_usd: number;
  costo_unitario_usd: number;
  costo_linea_usd: number;
  pvp_linea_usd: number;
  stock_disponible_sede: number;
  combos_posibles_con_componente: number;
}

export interface ComboReceta {
  producto_id: number;
  cine_id: number | null;
  sede_nombre: string;
  nombre: string;
  descripcion: string | null;
  foto_url: string | null;
  categoria: string;
  precio_usd: number;
  precio_bs: number;
  pvp_sin_iva_usd: number;
  stock_actual: number;
  stock_minimo: number;
  es_combo: boolean;
  modo_combo_inventario: ModoComboInventario;
  tiene_receta: boolean;
  componentes: ComboComponente[];
  costo_bom_usd: number;
  costo_bom_bs: number;
  suma_pvp_unitarios_usd: number;
  ahorro_cliente_usd: number;
  ahorro_cliente_pct: number;
  margen_bruto_usd: number;
  margen_bruto_pct: number;
  food_cost_pct: number;
  stock_armable: number;
  componente_cuello_botella: string | null;
}

export interface ProductoUnitarioRef {
  id: number;
  cine_id: number | null;
  sede_nombre: string;
  nombre: string;
  categoria: string;
  precio_usd: number;
  costo_erp_usd: number;
  stock_actual: number;
}

export interface CombosResumen {
  tasa_bcv_vigente: number;
  sede_referencia_id: number | null;
  sede_referencia_nombre: string;
  total_combos: number;
  combos_con_receta: number;
  combos_sin_receta: number;
  food_cost_promedio_pct: number;
  margen_promedio_pct: number;
  combos_bloqueados_stock: number;
  combos: ComboReceta[];
  productos_unitarios: ProductoUnitarioRef[];
}

export interface ComboVenderPosResultado {
  documento_id: number;
  correlativo: string;
  codigo_sap: string;
  combo_nombre: string;
  cantidad_combos: number;
  modo_combo_inventario: string;
  cupo_combo_restante: number | null;
  componentes_rebajados: string[];
  valor_costo_rebajado_usd: number;
}
