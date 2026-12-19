export type TipoEventoB2B = "cumpleanos" | "colegio" | "premiere" | "corporativo" | "privado";
export type EstadoEventoB2B =
  | "prospecto"
  | "cotizado"
  | "anticipo_recibido"
  | "confirmado"
  | "ejecutado"
  | "cancelado";
export type CategoriaItemEvento = "carameleria" | "servicio";
export type MetodoPagoEvento =
  | "zelle"
  | "transferencia_usd"
  | "pago_movil"
  | "punto_venta"
  | "efectivo_usd"
  | "transferencia_bs";
export type TipoSeguimientoEvento =
  | "creacion"
  | "llamada"
  | "whatsapp"
  | "correo"
  | "visita"
  | "cambio_estado"
  | "anticipo"
  | "nota";

export interface EventoItem {
  id: number;
  producto_id?: number | null;
  categoria: CategoriaItemEvento;
  descripcion: string;
  cantidad: number;
  precio_unitario_sin_iva_usd: string | number;
  subtotal_sin_iva_usd: string | number;
}

export interface EventoPago {
  id: number;
  fecha_pago: string;
  monto_usd: string | number;
  tasa_bcv: string | number;
  monto_bs: string | number;
  metodo_pago: MetodoPagoEvento;
  referencia?: string | null;
  observacion?: string | null;
  registrado_por?: string | null;
  created_at: string;
}

export interface EventoSeguimiento {
  id: number;
  tipo: TipoSeguimientoEvento;
  comentario: string;
  estado_anterior?: string | null;
  estado_nuevo?: string | null;
  autor_nombre?: string | null;
  created_at: string;
}

export interface EventoB2BResumen {
  id: number;
  codigo: string;
  cine_id: number;
  sede_nombre: string;
  ciudad: string;
  sala_id?: number | null;
  sala_nombre?: string | null;
  sala_capacidad?: number | null;
  tipo_evento: TipoEventoB2B;
  estado: EstadoEventoB2B;
  titulo_evento: string;
  cliente_nombre: string;
  cliente_empresa?: string | null;
  cliente_rif?: string | null;
  cliente_telefono?: string | null;
  cliente_email?: string | null;
  fecha_evento: string;
  hora_inicio: string;
  hora_fin: string;
  asistentes_estimados: number;
  pelicula_o_contenido?: string | null;
  formato_proyeccion: string;
  hora_prueba_tecnica?: string | null;
  notas_operativas?: string | null;
  tarifa_sala_sin_iva_usd: string | number;
  subtotal_combos_sin_iva_usd: string | number;
  subtotal_servicios_sin_iva_usd: string | number;
  base_sin_iva_usd: string | number;
  iva_usd: string | number;
  total_con_iva_usd: string | number;
  tasa_bcv: string | number;
  base_sin_iva_bs: string | number;
  iva_bs: string | number;
  total_con_iva_bs: string | number;
  anticipo_requerido_pct: string | number;
  anticipo_requerido_usd: string | number;
  anticipo_pagado_usd: string | number;
  saldo_pendiente_usd: string | number;
  porcentaje_pagado: string | number;
  validez_dias: number;
  responsable_nombre?: string | null;
  created_at: string;
  updated_at: string;
}

export interface EventoB2BDetalle extends EventoB2BResumen {
  items: EventoItem[];
  pagos: EventoPago[];
  seguimientos: EventoSeguimiento[];
}

export interface SalaDisponibilidadItem {
  sala_id: number;
  sala_nombre: string;
  capacidad: number;
  disponible: boolean;
  tarifa_sugerida_sin_iva_usd: string | number;
  conflicto_codigo?: string | null;
  conflicto_titulo?: string | null;
  conflicto_horario?: string | null;
}

export interface DisponibilidadSalasResponse {
  cine_id: number;
  sede_nombre: string;
  ciudad: string;
  fecha_evento: string;
  hora_inicio: string;
  hora_fin: string;
  salas_disponibles: number;
  salas_totales: number;
  salas: SalaDisponibilidadItem[];
}

export interface EventosPipelineResumen {
  fecha_desde: string;
  fecha_hasta: string;
  tasa_bcv_vigente: string | number;
  total_eventos: number;
  eventos_confirmados: number;
  pipeline_total_con_iva_usd: string | number;
  pipeline_total_con_iva_bs: string | number;
  ingresos_confirmados_usd: string | number;
  ingresos_confirmados_bs: string | number;
  anticipos_cobrados_usd: string | number;
  saldo_por_cobrar_usd: string | number;
  tasa_cierre_pct: string | number;
  asistentes_totales: number;
  por_estado: Record<string, number>;
  por_tipo: Record<string, number>;
}
