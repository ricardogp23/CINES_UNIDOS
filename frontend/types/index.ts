/**
 * Tipos derivados manualmente de los schemas Pydantic del backend
 * (app/schemas/*.py y app/models/enums.py).
 */

export type Rol =
  | "sistema"
  | "gerente_corporativo"
  | "gerente_sede"
  | "supervisor"
  | "inventario_compras"
  | "tecnico"
  | "finanzas_bi"
  | "comercial_b2b"
  | "gerente"
  | "acomodador";

export type EstadoIncidencia = "abierta" | "en_proceso" | "cerrada";

export type PrioridadIncidencia = "baja" | "media" | "alta";

export type TipoActivo = "proyector" | "sonido" | "refrigeracion";

/** EmpleadoRead */
export interface Empleado {
  id: number;
  cine_id?: number | null;
  nombre: string;
  email: string;
  rol: Rol;
  activo: boolean;
}

/** SalaRead */
export interface Sala {
  id: number;
  cine_id: number;
  nombre: string;
  capacidad: number;
  activa: boolean;
  vista_screen_number?: string | null;
  sede_nombre?: string | null;
  sede_ciudad?: string | null;
}

export interface SalaCreatePayload {
  cine_id: number;
  numero?: string;
  nombre?: string;
  capacidad: number;
  activa?: boolean;
  vista_screen_number?: string | null;
}

/** EquipoAfectadoItem */
export interface EquipoAfectadoItem {
  activo_id?: number | null;
  tipo: string;
  modelo: string;
  serial_nota?: string | null;
}

/** IncidenciaEstadoRead */
export interface IncidenciaEstadoConfig {
  id: number;
  codigo: string;
  nombre: string;
  color: string;
  es_cierre: boolean;
  orden: number;
  activo: boolean;
}

export interface IncidenciaEstadoCreatePayload {
  nombre: string;
  codigo?: string;
  color?: string;
  es_cierre?: boolean;
  orden?: number;
}

export interface IncidenciaEstadoUpdatePayload {
  nombre?: string;
  color?: string;
  es_cierre?: boolean;
  orden?: number;
  activo?: boolean;
}

export type TipoSeguimientoIncidencia =
  | "nota"
  | "llamada"
  | "whatsapp"
  | "correo"
  | "visita";

/** IncidenciaBitacoraRead */
export interface IncidenciaBitacoraEvento {
  id: number;
  incidencia_id: number;
  autor_id: number | null;
  autor_nombre: string;
  autor_rol: string | null;
  tipo_evento:
    | "creacion"
    | "equipos"
    | "orden_creada"
    | "cambio_estado"
    | "prioridad"
    | "asignacion"
    | "nota"
    | "llamada"
    | "whatsapp"
    | "correo"
    | "visita"
    | "cierre"
    | string;
  estado_anterior: string | null;
  estado_nuevo: string | null;
  mensaje: string;
  created_at: string;
}

/** IncidenciaRead */
export interface Incidencia {
  id: number;
  sala_id: number;
  empleado_reporta_id: number;
  asunto: string;
  prioridad: PrioridadIncidencia;
  responsable_id?: number | null;
  responsable_nombre?: string | null;
  descripcion: string;
  estado: string;
  estado_nombre?: string | null;
  estado_color?: string | null;
  estado_es_cierre?: boolean;
  equipos_afectados?: EquipoAfectadoItem[];
  created_at: string;
  orden_de_trabajo_id: number | null;
  orden_de_trabajo_estado?: string | null;
  activo_tipo?: string | null;
  activo_modelo?: string | null;
  sala_nombre?: string | null;
  sede_id?: number | null;
  sede_nombre?: string | null;
  sede_ciudad?: string | null;
  empleado_reporta_nombre?: string | null;
  total_eventos?: number;
}

/** IncidenciaDetalleRead */
export interface IncidenciaDetalle extends Incidencia {
  bitacora: IncidenciaBitacoraEvento[];
}

/** IncidenciaCreate */
export interface IncidenciaCreatePayload {
  sala_id: number;
  empleado_reporta_id: number;
  asunto?: string | null;
  estado?: string;
  prioridad?: PrioridadIncidencia;
  responsable_id?: number | null;
  equipos_afectados?: EquipoAfectadoItem[];
  descripcion: string;
  tipo_activo?: TipoActivo | null;
  activo_id?: number | null;
}

/** IncidenciaUpdate */
export interface IncidenciaUpdatePayload {
  estado?: string;
  prioridad?: PrioridadIncidencia;
  responsable_id?: number | null;
  quitar_responsable?: boolean;
  asunto?: string;
  descripcion?: string;
  nota?: string;
}

/** TokenResponse de POST /v1/auth/login */
export interface LoginResponse {
  access_token: string;
  token_type: string;
  rol: Rol;
  nombre: string;
  cine_id?: number | null;
  cine_nombre?: string | null;
  debe_cambiar_password?: boolean;
  permisos_efectivos?: Record<string, string[]>;
}

/** AuthMeResponse de GET /v1/auth/me */
export interface AuthMeResponse {
  id: number;
  nombre: string;
  email: string;
  rol: Rol;
  cine_id: number | null;
  cine_nombre: string | null;
  debe_cambiar_password: boolean;
  permisos_efectivos: Record<string, string[]>;
}

/** PaginatedResponse[T] */
export interface Paginated<T> {
  total: number;
  limit: number;
  offset: number;
  items: T[];
}

/** Usuario de sesión en el frontend (id extraído del claim `sub` del JWT). */
export interface SessionUser {
  id: number;
  nombre: string;
  rol: Rol;
  cine_id: number | null;
  cine_nombre?: string | null;
  debe_cambiar_password?: boolean;
  permisos_efectivos?: Record<string, string[]>;
}

export type { CatalogoPermisos, PermisoOverride, UsuarioPermisosResponse } from "./permiso";
export type {
  FiltrosUsuariosParams,
  ResetPasswordResponse,
  Usuario,
  UsuarioCreatePayload,
  UsuarioCreateResponse,
  UsuarioDetalle,
  UsuarioUpdatePayload,
} from "./usuario";

export type { Activo, ActivoCreatePayload, FiltrosActivosParams } from "./activo";
export type {
  ConsultaDisponiblesParams,
  FiltrosEmpleadosParams,
} from "./empleado";
export type {
  EstadoOrdenTrabajo,
  FiltrosOrdenesParams,
  GenerarPreventivasResponse,
  OrdenTrabajo,
  OrdenTrabajoUpdatePayload,
} from "./ordenTrabajo";
export type {
  AreaTurno,
  CopiarSemanaPayload,
  CopiarSemanaResultado,
  EstadoTurno,
  FiltrosTurnosParams,
  Turno,
  TurnoCreatePayload,
  TurnoLoteError,
  TurnoLoteResultado,
  TurnoUpdatePayload,
} from "./turno";
export type {
  CategoriaProducto,
  EstadoStock,
  FiltrosProductosConsolidadosParams,
  FiltrosProductosParams,
  Producto,
  ProductoConsolidado,
  ProductoConsolidadoResponse,
  ProductoCreatePayload,
  ProductoSedeStock,
  ProductoUpdatePayload,
} from "./producto";
export type {
  SalaUpdatePayload,
  Sede,
  SedeCreatePayload,
  SedeUpdatePayload,
  TasaBcv,
} from "./sede";
export type {
  Almacen,
  AprovisionarAlmacenesResultado,
  AuditoriaTransitoERP,
  ConteoFisicoResultado,
  DocumentoInventario,
  DocumentoLinea,
  EstadoDocumentoInventario,
  ItemEnTransito,
  KardexMovimiento,
  ResumenInventarioERP,
  StockAlmacenItem,
  TipoAlmacen,
  TipoOperacionInventario,
} from "./inventarioErp";
export type {
  FiltrosMovimientosParams,
  IngestaPOSResponse,
  Movimiento,
  MovimientoCreatePayload,
  RegistroVentaPOSItem,
  TipoMovimiento,
} from "./movimiento";
export type {
  FuncionVista,
  PendientesPOSResponse,
  ProcesarPOSErpResultado,
  RecetaBOM,
  RegistroVentaPOSVista,
  TaquillaKpiCircuito,
  TaquillaResumen,
  VistaEstadoConexion,
  VistaPushBatchResponse,
} from "./vista";
export type {
  DemoSemanaFacturacionResponse,
  FacturacionCarameleriaResponse,
  FacturacionDiaSemanaItem,
  FacturacionHorarioItem,
  FacturacionInsights,
  FacturacionPeliculaItem,
  FacturacionPeliculasResponse,
  FacturacionTaquillaResponse,
  FacturacionTiendaItem,
  FacturacionTopProductoItem,
  VistaFacturacionPdf,
} from "./facturacion";
export type {
  ChecklistAreaScore,
  ChecklistAuditoriaDetalle,
  ChecklistAuditoriaResumen,
  ChecklistDashboardResumen,
  ChecklistHallazgoReciente,
  ChecklistRespuestaItem,
  ChecklistSedeRanking,
  EstadoAuditoriaChecklist,
  EstadoRespuestaChecklist,
  TipoTurnoChecklist,
} from "./checklist";
export type {
  CategoriaItemEvento,
  DisponibilidadSalasResponse,
  EstadoEventoB2B,
  EventoB2BDetalle,
  EventoB2BResumen,
  EventoItem,
  EventoPago,
  EventoSeguimiento,
  EventosPipelineResumen,
  MetodoPagoEvento,
  SalaDisponibilidadItem,
  TipoEventoB2B,
  TipoSeguimientoEvento,
} from "./eventos";

export type {
  CategoriaInsumo,
  CausaMerma,
  CierreTeoricoReal,
  EstadoSemaforoMerma,
  InsumoControl,
  MermaOperativa,
  MermasCausaParetoItem,
  MermasDashboardResumen,
  MermasInsumoResumenItem,
  MermasSedeRankingItem,
  RecetaEstandar,
  TurnoMerma,
} from "./mermas";

export type {
  AlmacenOrigenBOM,
  BitacoraEvento,
  BitacoraResumen,
  CanalNPS,
  CategoriaBitacora,
  CategoriaCircular,
  CircularAcuse,
  CircularOperativa,
  ComboComponente,
  ComboReceta,
  CombosResumen,
  ComboVenderPosResultado,
  ComprasResumen,
  EncuestaNPSItem,
  EstadoOC,
  EstadoReclamo,
  EstadoSaludEquipo,
  HorometroEquipo,
  IncidenciaVinculable,
  LecturaHorometroItem,
  ModoComboInventario,
  MotivoReclamo,
  OrdenCompra,
  OrdenCompraItem,
  PreventivoResumen,
  PrioridadCircular,
  ProductoUnitarioRef,
  ProveedorCRM,
  ReclamoCaso,
  ReclamosMotivoItem,
  ReclamosResumen,
  ReclamosSedeItem,
  SeveridadBitacora,
  SugerenciaReposicion,
  TipoEquipoHorometro,
  TipoEventoHorometro,
  TipoReclamo,
  Traslado303Resultado,
} from "./fases23";

export {
  CLASIFICACIONES_VE,
  FORMATOS_OFICIALES_VE,
  IDIOMAS_OFICIALES,
} from "./cartelera";
export type {
  ActualizarFuncionPayload,
  CarteleraKpis,
  CarteleraRentabilidadResponse,
  ClasificacionVE,
  DecisionPeliculaItem,
  EstadoPelicula,
  FormatoOficialVE,
  FuncionProgramadaRead,
  IdiomaOficial,
  PeliculaCartelera,
  PeliculaCarteleraPayload,
  ProgramacionCarteleraResponse,
  ProgramarFuncionPayload,
  RecomendacionCartelera,
  RentabilidadFormatoItem,
  RentabilidadFranjaItem,
  RentabilidadSedeItem,
  TarifaFormatoVE,
  TarifaFormatoVEUpdatePayload,
} from "./cartelera";

export type {
  AuditLogItem,
  AuditLogListResponse,
  AuditLogModuloCount,
  AuditLogResumen,
  AuditSeveridad,
} from "./auditoria";

export type {
  ResumenDashboardResponse,
  ResumenKpis,
  ResumenRankingComplejo,
  ResumenRankingFormato,
  ResumenRankingMerma,
  ResumenRankingPelicula,
} from "./resumen";
