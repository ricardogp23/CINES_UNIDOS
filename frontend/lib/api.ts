import { clearSession, getToken } from "@/lib/session";
import type {
  Activo,
  ActivoCreatePayload,
  ActualizarFuncionPayload,
  AuthMeResponse,
  Almacen,
  AlmacenOrigenBOM,
  AprovisionarAlmacenesResultado,
  AuditoriaTransitoERP,
  AuditLogListResponse,
  BitacoraEvento,
  BitacoraResumen,
  CanalNPS,
  CarteleraRentabilidadResponse,
  CatalogoPermisos,
  CategoriaBitacora,
  CategoriaCircular,
  CausaMerma,
  ChecklistAuditoriaDetalle,
  ChecklistAuditoriaResumen,
  ChecklistDashboardResumen,
  CierreTeoricoReal,
  CircularOperativa,
  ComboReceta,
  CombosResumen,
  ComboVenderPosResultado,
  ComprasResumen,
  ConsultaDisponiblesParams,
  ConteoFisicoResultado,
  CopiarSemanaPayload,
  CopiarSemanaResultado,
  DemoSemanaFacturacionResponse,
  DisponibilidadSalasResponse,
  DocumentoInventario,
  Empleado,
  EncuestaNPSItem,
  EstadoDocumentoInventario,
  EstadoEventoB2B,
  EstadoIncidencia,
  EstadoOC,
  EstadoReclamo,
  EstadoRespuestaChecklist,
  EstadoTurno,
  EventoB2BDetalle,
  EventoB2BResumen,
  EventosPipelineResumen,
  FacturacionCarameleriaResponse,
  FacturacionPeliculasResponse,
  FacturacionTaquillaResponse,
  FiltrosActivosParams,
  FiltrosEmpleadosParams,
  FiltrosMovimientosParams,
  FiltrosOrdenesParams,
  FiltrosProductosConsolidadosParams,
  FiltrosProductosParams,
  FiltrosTurnosParams,
  FiltrosUsuariosParams,
  FuncionProgramadaRead,
  FuncionVista,
  GenerarPreventivasResponse,
  HorometroEquipo,
  Incidencia,
  IncidenciaBitacoraEvento,
  IncidenciaCreatePayload,
  IncidenciaDetalle,
  IncidenciaEstadoConfig,
  IncidenciaEstadoCreatePayload,
  IncidenciaEstadoUpdatePayload,
  IncidenciaUpdatePayload,
  IncidenciaVinculable,
  IngestaPOSResponse,
  InsumoControl,
  KardexMovimiento,
  LecturaHorometroItem,
  LoginResponse,
  MermaOperativa,
  MermasDashboardResumen,
  MetodoPagoEvento,
  ModoComboInventario,
  MotivoReclamo,
  Movimiento,
  MovimientoCreatePayload,
  OrdenCompra,
  OrdenTrabajo,
  OrdenTrabajoUpdatePayload,
  Paginated,
  PeliculaCartelera,
  PeliculaCarteleraPayload,
  PendientesPOSResponse,
  PermisoOverride,
  PreventivoResumen,
  PrioridadCircular,
  PrioridadIncidencia,
  ProcesarPOSErpResultado,
  ProgramacionCarteleraResponse,
  ProgramarFuncionPayload,
  Producto,
  ProductoConsolidadoResponse,
  ProductoCreatePayload,
  ProductoUpdatePayload,
  ProveedorCRM,
  RecetaBOM,
  RecetaEstandar,
  ReclamoCaso,
  ReclamosResumen,
  RegistroVentaPOSItem,
  ResetPasswordResponse,
  ResumenDashboardResponse,
  ResumenInventarioERP,
  Sala,
  SalaCreatePayload,
  SalaUpdatePayload,
  TarifaFormatoVE,
  TarifaFormatoVEUpdatePayload,
  Sede,
  SedeCreatePayload,
  SedeUpdatePayload,
  SeveridadBitacora,
  StockAlmacenItem,
  TaquillaKpiCircuito,
  TasaBcv,
  TipoAlmacen,
  TipoEquipoHorometro,
  TipoEventoB2B,
  TipoEventoHorometro,
  TipoOperacionInventario,
  TipoReclamo,
  TipoTurnoChecklist,
  Traslado303Resultado,
  Turno,
  TurnoCreatePayload,
  TurnoLoteResultado,
  TurnoMerma,
  TurnoUpdatePayload,
  Usuario,
  UsuarioCreatePayload,
  UsuarioCreateResponse,
  UsuarioDetalle,
  UsuarioPermisosResponse,
  UsuarioUpdatePayload,
  VistaEstadoConexion,
  VistaFacturacionPdf,
  VistaPushBatchResponse,
} from "@/types";

/**
 * Cliente HTTP centralizado.
 * - Adjunta `Authorization: Bearer <token>` automáticamente.
 * - Ante un 401 en endpoints protegidos: limpia la sesión y redirige a /login.
 * - Las rutas pasan por el rewrite /backend/* de next.config.ts (sin CORS).
 */

const BASE_URL = "/backend/v1";

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

interface RequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  /** false para endpoints públicos (login). */
  auth?: boolean;
}

function extractDetail(body: unknown, fallback: string): string {
  if (body === null || typeof body !== "object" || !("detail" in body)) return fallback;
  const detail = (body as { detail: unknown }).detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    const mensajes = detail
      .map((item: unknown) =>
        item !== null && typeof item === "object" && typeof (item as { msg?: unknown }).msg === "string"
          ? (item as { msg: string }).msg
          : null,
      )
      .filter((msg): msg is string => msg !== null);
    if (mensajes.length > 0) return mensajes.join(" · ");
  }
  return fallback;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { auth = true, body, headers, ...rest } = options;
  const finalHeaders = new Headers(headers);
  finalHeaders.set("Accept", "application/json");
  if (body !== undefined) finalHeaders.set("Content-Type", "application/json");
  if (auth) {
    const token = getToken();
    if (token) finalHeaders.set("Authorization", `Bearer ${token}`);
  }

  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      ...rest,
      headers: finalHeaders,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    throw new ApiError(0, "No se pudo conectar con la API. Verifique que el backend esté activo en el puerto 8011.");
  }

  if (response.status === 401 && auth) {
    clearSession();
    if (typeof window !== "undefined" && window.location.pathname !== "/login") {
      window.location.replace("/login?sesion=expirada");
    }
    throw new ApiError(401, "Su sesión expiró. Inicie sesión nuevamente.");
  }

  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    throw new ApiError(response.status, extractDetail(data, `Error ${response.status} al contactar la API.`));
  }
  return data as T;
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "Ocurrió un error inesperado.";
}

export interface FiltrosIncidencias {
  cineId?: number;
  salaId?: number;
  estado?: string;
  prioridad?: PrioridadIncidencia;
  q?: string;
  fechaDesde?: string;
  fechaHasta?: string;
  limit?: number;
  offset?: number;
}

export const api = {
  login(email: string, password: string): Promise<LoginResponse> {
    return request<LoginResponse>("/auth/login", {
      method: "POST",
      body: { email, password },
      auth: false,
    });
  },

  getMe(): Promise<AuthMeResponse> {
    return request<AuthMeResponse>("/auth/me");
  },

  listarSalas(filtros: { cineId?: number; activa?: boolean; q?: string } = {}): Promise<Paginated<Sala>> {
    const params = new URLSearchParams({ limit: "500" });
    if (filtros.cineId) params.set("cine_id", String(filtros.cineId));
    if (filtros.activa !== undefined) params.set("activa", String(filtros.activa));
    if (filtros.q) params.set("q", filtros.q);
    return request<Paginated<Sala>>(`/salas?${params.toString()}`);
  },

  crearSala(payload: SalaCreatePayload): Promise<Sala> {
    return request<Sala>("/salas", { method: "POST", body: payload });
  },

  actualizarSala(salaId: number, payload: SalaUpdatePayload): Promise<Sala> {
    return request<Sala>(`/salas/${salaId}`, { method: "PATCH", body: payload });
  },

  getEstadosIncidencia(includeInactive = false): Promise<IncidenciaEstadoConfig[]> {
    const qs = includeInactive ? "?include_inactive=true" : "";
    return request<IncidenciaEstadoConfig[]>(`/incidencias/estados${qs}`);
  },

  crearEstadoIncidencia(
    payload: IncidenciaEstadoCreatePayload,
  ): Promise<IncidenciaEstadoConfig> {
    return request<IncidenciaEstadoConfig>("/incidencias/estados", {
      method: "POST",
      body: payload,
    });
  },

  actualizarEstadoIncidencia(
    estadoId: number,
    payload: IncidenciaEstadoUpdatePayload,
  ): Promise<IncidenciaEstadoConfig> {
    return request<IncidenciaEstadoConfig>(`/incidencias/estados/${estadoId}`, {
      method: "PATCH",
      body: payload,
    });
  },

  async descargarReporte(
    path: string,
    formato: "pdf" | "excel",
    params: Record<string, string | number | boolean | null | undefined> = {},
    fallbackName = "reporte_cines_unidos",
  ): Promise<void> {
    const qs = new URLSearchParams({ formato });
    for (const [key, val] of Object.entries(params)) {
      if (val === undefined || val === null || val === "") continue;
      qs.set(key, String(val));
    }

    const token = getToken();
    const res = await fetch(`${BASE_URL}${path}?${qs.toString()}`, {
      method: "GET",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      throw new ApiError(res.status, `No se pudo generar el reporte (${res.status}).`);
    }

    const disp = res.headers.get("Content-Disposition") ?? "";
    const match = /filename="?([^";]+)"?/i.exec(disp);
    const ext = formato === "excel" ? "xlsx" : "pdf";
    const filename = match?.[1] ?? `${fallbackName}.${ext}`;

    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  },

  async exportarIncidencias(
    formato: "pdf" | "excel",
    filtros: FiltrosIncidencias = {},
  ): Promise<void> {
    const params = new URLSearchParams({ formato });
    if (filtros.cineId) params.set("cine_id", String(filtros.cineId));
    if (filtros.salaId) params.set("sala_id", String(filtros.salaId));
    if (filtros.estado) params.set("estado", filtros.estado);
    if (filtros.prioridad) params.set("prioridad", filtros.prioridad);
    if (filtros.q && filtros.q.trim()) params.set("q", filtros.q.trim());
    if (filtros.fechaDesde) params.set("fecha_desde", filtros.fechaDesde);
    if (filtros.fechaHasta) params.set("fecha_hasta", filtros.fechaHasta);

    const token = getToken();
    const res = await fetch(`${BASE_URL}/incidencias/exportar?${params.toString()}`, {
      method: "GET",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      throw new ApiError(res.status, `No se pudo exportar el reporte (${res.status}).`);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download =
      formato === "excel"
        ? "reporte_incidencias_cines_unidos.xlsx"
        : "reporte_incidencias_cines_unidos.pdf";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  },

  listarIncidencias(filtros: FiltrosIncidencias = {}): Promise<Paginated<Incidencia>> {
    const params = new URLSearchParams({
      limit: String(filtros.limit ?? 20),
      offset: String(filtros.offset ?? 0),
    });
    if (filtros.cineId) params.set("cine_id", String(filtros.cineId));
    if (filtros.salaId) params.set("sala_id", String(filtros.salaId));
    if (filtros.estado) params.set("estado", filtros.estado);
    if (filtros.prioridad) params.set("prioridad", filtros.prioridad);
    if (filtros.q && filtros.q.trim()) params.set("q", filtros.q.trim());
    if (filtros.fechaDesde) params.set("fecha_desde", filtros.fechaDesde);
    if (filtros.fechaHasta) params.set("fecha_hasta", filtros.fechaHasta);
    return request<Paginated<Incidencia>>(`/incidencias?${params.toString()}`);
  },

  obtenerIncidencia(id: number): Promise<IncidenciaDetalle> {
    return request<IncidenciaDetalle>(`/incidencias/${id}`);
  },

  reportarIncidencia(payload: IncidenciaCreatePayload): Promise<Incidencia> {
    return request<Incidencia>("/incidencias", { method: "POST", body: payload });
  },

  actualizarIncidencia(
    id: number,
    payload: IncidenciaUpdatePayload,
  ): Promise<IncidenciaDetalle> {
    return request<IncidenciaDetalle>(`/incidencias/${id}`, {
      method: "PATCH",
      body: payload,
    });
  },

  cambiarEstadoIncidencia(
    id: number,
    estado: string,
    nota?: string,
  ): Promise<IncidenciaDetalle> {
    return request<IncidenciaDetalle>(`/incidencias/${id}`, {
      method: "PATCH",
      body: nota && nota.trim() ? { estado, nota: nota.trim() } : { estado },
    });
  },

  eliminarIncidencia(id: number): Promise<void> {
    return request<void>(`/incidencias/${id}`, { method: "DELETE" });
  },

  agregarNotaBitacora(
    id: number,
    mensaje: string,
    tipo_evento: "nota" | "llamada" | "whatsapp" | "correo" | "visita" = "nota",
  ): Promise<IncidenciaBitacoraEvento> {
    return request<IncidenciaBitacoraEvento>(`/incidencias/${id}/bitacora`, {
      method: "POST",
      body: { mensaje, tipo_evento },
    });
  },

  // --- Módulo CMMS (Activos y Órdenes de Trabajo) ---

  getActivos(filtros: FiltrosActivosParams = {}): Promise<Paginated<Activo>> {
    const params = new URLSearchParams({ limit: "200" });
    if (filtros.salaId) params.set("sala_id", String(filtros.salaId));
    if (filtros.tipo) params.set("tipo", filtros.tipo);
    return request<Paginated<Activo>>(`/activos?${params.toString()}`);
  },

  crearActivo(payload: ActivoCreatePayload): Promise<Activo> {
    return request<Activo>("/activos", { method: "POST", body: payload });
  },

  getOrdenes(filtros: FiltrosOrdenesParams = {}): Promise<Paginated<OrdenTrabajo>> {
    const params = new URLSearchParams({ limit: "200" });
    if (filtros.estado) params.set("estado", filtros.estado);
    if (filtros.activoId) params.set("activo_id", String(filtros.activoId));
    if (filtros.tecnicoId) params.set("tecnico_id", String(filtros.tecnicoId));
    return request<Paginated<OrdenTrabajo>>(`/ordenes?${params.toString()}`);
  },

  asignarTecnico(ordenId: number, tecnicoId: number): Promise<OrdenTrabajo> {
    return request<OrdenTrabajo>(`/ordenes/${ordenId}/asignar-tecnico`, {
      method: "PUT",
      body: { tecnico_id: tecnicoId },
    });
  },

  cambiarEstadoOrden(ordenId: number, payload: OrdenTrabajoUpdatePayload): Promise<OrdenTrabajo> {
    return request<OrdenTrabajo>(`/ordenes/${ordenId}/estado`, {
      method: "PATCH",
      body: payload,
    });
  },

  generarPreventivas(): Promise<GenerarPreventivasResponse> {
    return request<GenerarPreventivasResponse>("/ordenes/generar-preventivas", {
      method: "POST",
    });
  },

  getTecnicos(): Promise<Paginated<Empleado>> {
    return request<Paginated<Empleado>>("/empleados?rol=tecnico&activo=true&limit=200");
  },

  // --- Módulo Personal y Turnos ---

  getTurnos(filtros: FiltrosTurnosParams = {}): Promise<Paginated<Turno>> {
    const params = new URLSearchParams({ limit: "500" });
    if (filtros.empleadoId) params.set("empleado_id", String(filtros.empleadoId));
    if (filtros.cineId) params.set("cine_id", String(filtros.cineId));
    if (filtros.salaId) params.set("sala_id", String(filtros.salaId));
    if (filtros.area) params.set("area", filtros.area);
    if (filtros.estado) params.set("estado", filtros.estado);
    if (filtros.fechaDesde) params.set("fecha_desde", filtros.fechaDesde);
    if (filtros.fechaHasta) params.set("fecha_hasta", filtros.fechaHasta);
    return request<Paginated<Turno>>(`/turnos?${params.toString()}`);
  },

  crearTurno(payload: TurnoCreatePayload): Promise<Turno> {
    return request<Turno>("/turnos", { method: "POST", body: payload });
  },

  crearTurnosLote(turnos: TurnoCreatePayload[]): Promise<TurnoLoteResultado> {
    return request<TurnoLoteResultado>("/turnos/lote", {
      method: "POST",
      body: { turnos },
    });
  },

  actualizarTurno(turnoId: number, payload: TurnoUpdatePayload): Promise<Turno> {
    return request<Turno>(`/turnos/${turnoId}`, { method: "PATCH", body: payload });
  },

  copiarSemanaTurnos(payload: CopiarSemanaPayload): Promise<CopiarSemanaResultado> {
    return request<CopiarSemanaResultado>("/turnos/copiar-semana", {
      method: "POST",
      body: payload,
    });
  },

  cambiarEstadoTurno(turnoId: number, estado: EstadoTurno): Promise<Turno> {
    return request<Turno>(`/turnos/${turnoId}/estado`, {
      method: "PATCH",
      body: { estado },
    });
  },

  cancelarTurno(turnoId: number): Promise<Turno> {
    return request<Turno>(`/turnos/${turnoId}/estado`, {
      method: "PATCH",
      body: { estado: "cancelado" },
    });
  },

  getEmpleados(filtros: FiltrosEmpleadosParams = {}): Promise<Paginated<Empleado>> {
    const params = new URLSearchParams({ limit: "200" });
    if (filtros.rol) params.set("rol", filtros.rol);
    if (filtros.activo !== undefined) params.set("activo", String(filtros.activo));
    return request<Paginated<Empleado>>(`/empleados?${params.toString()}`);
  },

  getDisponibles(params: ConsultaDisponiblesParams): Promise<Empleado[]> {
    const query = new URLSearchParams({
      fecha_inicio: params.fechaInicio,
      fecha_fin: params.fechaFin,
    });
    if (params.rol) query.set("rol", params.rol);
    if (params.cineId) query.set("cine_id", String(params.cineId));
    return request<Empleado[]>(`/empleados/disponibles?${query.toString()}`);
  },

  // --- Módulo Sedes y Tasa BCV ---

  getSedes(ciudad?: string): Promise<Paginated<Sede>> {
    const params = new URLSearchParams({ limit: "100" });
    if (ciudad) params.set("ciudad", ciudad);
    return request<Paginated<Sede>>(`/sedes?${params.toString()}`);
  },

  crearSede(payload: SedeCreatePayload): Promise<Sede> {
    return request<Sede>("/sedes", { method: "POST", body: payload });
  },

  actualizarSede(sedeId: number, payload: SedeUpdatePayload): Promise<Sede> {
    return request<Sede>(`/sedes/${sedeId}`, { method: "PATCH", body: payload });
  },

  getSalasSede(sedeId: number): Promise<Sala[]> {
    return request<Sala[]>(`/sedes/${sedeId}/salas`);
  },

  actualizarSalaSede(
    sedeId: number,
    salaId: number,
    payload: SalaUpdatePayload,
  ): Promise<Sala> {
    return request<Sala>(`/sedes/${sedeId}/salas/${salaId}`, {
      method: "PATCH",
      body: payload,
    });
  },

  getTasaBcv(refresh = false): Promise<TasaBcv> {
    return request<TasaBcv>(refresh ? "/tasa-bcv?refresh=true" : "/tasa-bcv");
  },

  // --- Módulo Caramelería e Inventario ---

  getProductos(filtros: FiltrosProductosParams = {}): Promise<Paginated<Producto>> {
    const params = new URLSearchParams({ limit: "500" });
    if (filtros.cineId) params.set("cine_id", String(filtros.cineId));
    if (filtros.categoria) params.set("categoria", filtros.categoria);
    if (filtros.bajoStock !== undefined) params.set("bajo_stock", String(filtros.bajoStock));
    if (filtros.q) params.set("q", filtros.q);
    return request<Paginated<Producto>>(`/productos?${params.toString()}`);
  },

  getProductosConsolidados(
    filtros: FiltrosProductosConsolidadosParams = {},
  ): Promise<ProductoConsolidadoResponse> {
    const params = new URLSearchParams();
    if (filtros.cineId) params.set("cine_id", String(filtros.cineId));
    if (filtros.categoria) params.set("categoria", filtros.categoria);
    if (filtros.bajoStock !== undefined) params.set("bajo_stock", String(filtros.bajoStock));
    if (filtros.estadoStock) params.set("estado_stock", filtros.estadoStock);
    if (filtros.q && filtros.q.trim()) params.set("q", filtros.q.trim());
    const qs = params.toString();
    return request<ProductoConsolidadoResponse>(
      qs ? `/productos/consolidado?${qs}` : "/productos/consolidado",
    );
  },

  getBajoStock(): Promise<Producto[]> {
    return request<Producto[]>("/productos/bajo-stock");
  },

  crearProducto(payload: ProductoCreatePayload): Promise<Producto> {
    return request<Producto>("/productos", { method: "POST", body: payload });
  },

  actualizarProducto(productoId: number, payload: ProductoUpdatePayload): Promise<Producto> {
    return request<Producto>(`/productos/${productoId}`, { method: "PATCH", body: payload });
  },

  getMovimientos(filtros: FiltrosMovimientosParams = {}): Promise<Paginated<Movimiento>> {
    const params = new URLSearchParams({
      limit: String(filtros.limit ?? 20),
      offset: String(filtros.offset ?? 0),
    });
    if (filtros.cineId) params.set("cine_id", String(filtros.cineId));
    if (filtros.productoId) params.set("producto_id", String(filtros.productoId));
    if (filtros.tipo) params.set("tipo", filtros.tipo);
    if (filtros.empleadoId) params.set("empleado_id", String(filtros.empleadoId));
    if (filtros.fechaDesde) params.set("fecha_desde", filtros.fechaDesde);
    if (filtros.fechaHasta) params.set("fecha_hasta", filtros.fechaHasta);
    return request<Paginated<Movimiento>>(`/movimientos?${params.toString()}`);
  },

  crearMovimiento(payload: MovimientoCreatePayload): Promise<Movimiento> {
    return request<Movimiento>("/movimientos", { method: "POST", body: payload });
  },

  ingestaPOS(items: RegistroVentaPOSItem[]): Promise<IngestaPOSResponse> {
    return request<IngestaPOSResponse>("/integracion/pos/ingesta", {
      method: "POST",
      body: items,
    });
  },

  // --- Módulo Usuarios, Permisos y Cambio Obligatorio ---

  cambiarPasswordObligatorio(passwordNueva: string): Promise<{ message: string }> {
    return request<{ message: string }>("/auth/cambiar-password-obligatorio", {
      method: "POST",
      body: { password_nueva: passwordNueva },
    });
  },

  getUsuarios(filtros: FiltrosUsuariosParams = {}): Promise<Paginated<Usuario>> {
    const params = new URLSearchParams({ limit: "200" });
    if (filtros.rol) params.set("rol", filtros.rol);
    if (filtros.activo !== undefined) params.set("activo", String(filtros.activo));
    if (filtros.email && filtros.email.trim()) params.set("email", filtros.email.trim());
    if (filtros.cine_id !== undefined) params.set("cine_id", String(filtros.cine_id));
    if (filtros.solo_corporativos !== undefined) {
      params.set("solo_corporativos", String(filtros.solo_corporativos));
    }
    return request<Paginated<Usuario>>(`/usuarios?${params.toString()}`);
  },

  crearUsuario(payload: UsuarioCreatePayload): Promise<UsuarioCreateResponse> {
    return request<UsuarioCreateResponse>("/usuarios", {
      method: "POST",
      body: payload,
    });
  },

  actualizarUsuario(usuarioId: number, payload: UsuarioUpdatePayload): Promise<UsuarioDetalle> {
    return request<UsuarioDetalle>(`/usuarios/${usuarioId}`, {
      method: "PATCH",
      body: payload,
    });
  },

  activarDesactivarUsuario(usuarioId: number, activo: boolean): Promise<Usuario> {
    return request<Usuario>(`/usuarios/${usuarioId}/estado`, {
      method: "PATCH",
      body: { activo },
    });
  },

  resetPassword(usuarioId: number): Promise<ResetPasswordResponse> {
    return request<ResetPasswordResponse>(`/usuarios/${usuarioId}/reset-password`, {
      method: "POST",
    });
  },

  getPermisos(usuarioId: number): Promise<UsuarioPermisosResponse> {
    return request<UsuarioPermisosResponse>(`/usuarios/${usuarioId}/permisos`);
  },

  actualizarPermisos(
    usuarioId: number,
    overrides: PermisoOverride[],
  ): Promise<UsuarioPermisosResponse> {
    return request<UsuarioPermisosResponse>(`/usuarios/${usuarioId}/permisos`, {
      method: "PUT",
      body: {
        overrides: overrides.map((o) => ({
          modulo: o.modulo,
          accion: o.accion,
          permitido: o.permitido,
        })),
      },
    });
  },

  getCatalogoPermisos(): Promise<CatalogoPermisos> {
    return request<CatalogoPermisos>("/permisos/catalogo");
  },

  // --- Inventario ERP (Almacenes, Doble Partida, Tránsito y Conteo Físico) ---

  listarAlmacenes(params: {
    cineId?: number | null;
    incluirVirtuales?: boolean;
    incluirTransito?: boolean;
    soloActivos?: boolean;
  } = {}): Promise<Almacen[]> {
    const qs = new URLSearchParams();
    if (params.cineId) qs.set("cine_id", String(params.cineId));
    if (params.incluirVirtuales) qs.set("incluir_virtuales", "true");
    if (params.incluirTransito === false) qs.set("incluir_transito", "false");
    if (params.soloActivos === false) qs.set("solo_activos", "false");
    const q = qs.toString();
    return request<Almacen[]>(`/inventario/almacenes${q ? `?${q}` : ""}`);
  },

  crearAlmacen(payload: {
    cine_id?: number | null;
    codigo: string;
    nombre: string;
    tipo: TipoAlmacen;
  }): Promise<Almacen> {
    return request<Almacen>("/inventario/almacenes", {
      method: "POST",
      body: payload,
    });
  },

  actualizarAlmacen(
    almacenId: number,
    payload: { nombre?: string; activo?: boolean },
  ): Promise<Almacen> {
    return request<Almacen>(`/inventario/almacenes/${almacenId}`, {
      method: "PATCH",
      body: payload,
    });
  },

  aprovisionarAlmacenesFaltantes(): Promise<AprovisionarAlmacenesResultado> {
    return request<AprovisionarAlmacenesResultado>("/inventario/almacenes/aprovisionar-faltantes", {
      method: "POST",
    });
  },

  obtenerAuditoriaTransito(): Promise<AuditoriaTransitoERP> {
    return request<AuditoriaTransitoERP>("/inventario/transito/auditoria");
  },

  obtenerResumenInventarioErp(cineId?: number | null): Promise<ResumenInventarioERP> {
    const q = cineId ? `?cine_id=${cineId}` : "";
    return request<ResumenInventarioERP>(`/inventario/resumen${q}`);
  },

  listarExistenciasAlmacen(params: {
    cineId?: number | null;
    almacenId?: number | null;
    q?: string;
    soloConStock?: boolean;
    soloBajoMinimo?: boolean;
    incluirTransito?: boolean;
    limit?: number;
    offset?: number;
  } = {}): Promise<Paginated<StockAlmacenItem>> {
    const qs = new URLSearchParams({
      limit: String(params.limit ?? 100),
      offset: String(params.offset ?? 0),
    });
    if (params.cineId) qs.set("cine_id", String(params.cineId));
    if (params.almacenId) qs.set("almacen_id", String(params.almacenId));
    if (params.q && params.q.trim()) qs.set("q", params.q.trim());
    if (params.soloConStock === false) qs.set("solo_con_stock", "false");
    if (params.soloBajoMinimo) qs.set("solo_bajo_minimo", "true");
    if (params.incluirTransito === false) qs.set("incluir_transito", "false");
    return request<Paginated<StockAlmacenItem>>(`/inventario/existencias?${qs.toString()}`);
  },

  listarDocumentosInventario(params: {
    cineId?: number | null;
    almacenId?: number | null;
    tipoOperacion?: TipoOperacionInventario | null;
    estado?: EstadoDocumentoInventario | null;
    q?: string;
    limit?: number;
    offset?: number;
  } = {}): Promise<Paginated<DocumentoInventario>> {
    const qs = new URLSearchParams({
      limit: String(params.limit ?? 50),
      offset: String(params.offset ?? 0),
    });
    if (params.cineId) qs.set("cine_id", String(params.cineId));
    if (params.almacenId) qs.set("almacen_id", String(params.almacenId));
    if (params.tipoOperacion) qs.set("tipo_operacion", params.tipoOperacion);
    if (params.estado) qs.set("estado", params.estado);
    if (params.q && params.q.trim()) qs.set("q", params.q.trim());
    return request<Paginated<DocumentoInventario>>(`/inventario/documentos?${qs.toString()}`);
  },

  obtenerDocumentoInventario(id: number): Promise<DocumentoInventario> {
    return request<DocumentoInventario>(`/inventario/documentos/${id}`);
  },

  crearDocumentoInventario(payload: {
    tipo_operacion: TipoOperacionInventario;
    almacen_origen_id?: number | null;
    almacen_destino_id?: number | null;
    usar_transito?: boolean;
    referencia_externa?: string | null;
    motivo?: string | null;
    validar_inmediatamente?: boolean;
    lineas: {
      producto_id: number;
      cantidad: number;
      lote?: string;
      fecha_vencimiento?: string | null;
      costo_unitario_usd?: number | null;
      notas?: string | null;
    }[];
  }): Promise<DocumentoInventario> {
    return request<DocumentoInventario>("/inventario/documentos", {
      method: "POST",
      body: payload,
    });
  },

  validarDocumentoInventario(id: number): Promise<DocumentoInventario> {
    return request<DocumentoInventario>(`/inventario/documentos/${id}/validar`, {
      method: "POST",
    });
  },

  recibirTransito(
    id: number,
    payload: {
      motivo_diferencia?: string | null;
      lineas: {
        linea_id: number;
        cantidad_recibida: number;
        cantidad_merma?: number;
        notas?: string | null;
      }[];
    },
  ): Promise<DocumentoInventario> {
    return request<DocumentoInventario>(`/inventario/documentos/${id}/recibir`, {
      method: "POST",
      body: payload,
    });
  },

  reversarDocumentoInventario(id: number, motivo: string): Promise<DocumentoInventario> {
    return request<DocumentoInventario>(`/inventario/documentos/${id}/reversar`, {
      method: "POST",
      body: { motivo },
    });
  },

  aplicarConteoFisico(payload: {
    almacen_id: number;
    referencia_externa?: string | null;
    motivo: string;
    lineas: { producto_id: number; lote: string; cantidad_contada: number }[];
  }): Promise<ConteoFisicoResultado> {
    return request<ConteoFisicoResultado>("/inventario/conteo-fisico", {
      method: "POST",
      body: payload,
    });
  },

  listarKardexErp(params: {
    cineId?: number | null;
    almacenId?: number | null;
    codigoMovimiento?: string | null;
    fechaDesde?: string | null;
    fechaHasta?: string | null;
    q?: string;
    limit?: number;
    offset?: number;
  } = {}): Promise<Paginated<KardexMovimiento>> {
    const qs = new URLSearchParams({
      limit: String(params.limit ?? 80),
      offset: String(params.offset ?? 0),
    });
    if (params.cineId) qs.set("cine_id", String(params.cineId));
    if (params.almacenId) qs.set("almacen_id", String(params.almacenId));
    if (params.codigoMovimiento) qs.set("codigo_movimiento", params.codigoMovimiento);
    if (params.fechaDesde) qs.set("fecha_desde", params.fechaDesde);
    if (params.fechaHasta) qs.set("fecha_hasta", params.fechaHasta);
    if (params.q && params.q.trim()) qs.set("q", params.q.trim());
    return request<Paginated<KardexMovimiento>>(`/inventario/kardex?${qs.toString()}`);
  },

  // --- Integración VISTA Cinema (POS -> ERP, BOM, Cartelera, Taquilla SPH) ---

  estadoConexionVista(): Promise<VistaEstadoConexion> {
    return request<VistaEstadoConexion>("/integracion/pos/estado-conexion");
  },

  listarPendientesPos(params: {
    cineId?: number | null;
    estadoErp?: string | null;
    limit?: number;
  } = {}): Promise<PendientesPOSResponse> {
    const qs = new URLSearchParams({ limit: String(params.limit ?? 100) });
    if (params.cineId) qs.set("cine_id", String(params.cineId));
    if (params.estadoErp) qs.set("estado_erp", params.estadoErp);
    return request<PendientesPOSResponse>(`/integracion/pos/pendientes?${qs.toString()}`);
  },

  procesarPosAErp(payload: {
    cine_id?: number | null;
    reprocesar_discrepancias?: boolean;
    limite?: number;
  } = {}): Promise<ProcesarPOSErpResultado> {
    return request<ProcesarPOSErpResultado>("/integracion/pos/procesar-erp", {
      method: "POST",
      body: payload,
    });
  },

  listarFuncionesVista(params: {
    cineId?: number | null;
    fecha?: string | null;
    soloConIncidencia?: boolean;
    limit?: number;
  } = {}): Promise<FuncionVista[]> {
    const qs = new URLSearchParams({ limit: String(params.limit ?? 200) });
    if (params.cineId) qs.set("cine_id", String(params.cineId));
    if (params.fecha) qs.set("fecha", params.fecha);
    if (params.soloConIncidencia) qs.set("solo_con_incidencia", "true");
    return request<FuncionVista[]>(`/vista/funciones?${qs.toString()}`);
  },

  obtenerTaquillaKpi(params: {
    cineId?: number | null;
    fechaDesde?: string | null;
    fechaHasta?: string | null;
  } = {}): Promise<TaquillaKpiCircuito> {
    const qs = new URLSearchParams();
    if (params.cineId) qs.set("cine_id", String(params.cineId));
    if (params.fechaDesde) qs.set("fecha_desde", params.fechaDesde);
    if (params.fechaHasta) qs.set("fecha_hasta", params.fechaHasta);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<TaquillaKpiCircuito>(`/vista/taquilla-kpi${suffix}`);
  },

  listarRecetasBom(params: {
    productoPadreId?: number | null;
    cineId?: number | null;
  } = {}): Promise<RecetaBOM[]> {
    const qs = new URLSearchParams();
    if (params.productoPadreId) qs.set("producto_padre_id", String(params.productoPadreId));
    if (params.cineId) qs.set("cine_id", String(params.cineId));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<RecetaBOM[]>(`/vista/recetas${suffix}`);
  },

  crearRecetaBom(payload: {
    producto_padre_id: number;
    producto_insumo_id: number;
    cantidad_insumo: number;
    almacen_origen_tipo: "carameleria" | "cuarto_frio" | "deposito";
  }): Promise<RecetaBOM> {
    return request<RecetaBOM>("/vista/recetas", {
      method: "POST",
      body: payload,
    });
  },

  eliminarRecetaBom(recetaId: number): Promise<void> {
    return request<void>(`/vista/recetas/${recetaId}`, {
      method: "DELETE",
    });
  },

  autoHomologarVista(): Promise<{
    sedes_homologadas: number;
    salas_homologadas: number;
    productos_homologados: number;
  }> {
    return request("/vista/homologacion/auto", { method: "POST" });
  },

  ejecutarDemoVista(): Promise<VistaPushBatchResponse> {
    return request<VistaPushBatchResponse>("/vista/demo-payload", { method: "POST" });
  },

  // --- Módulo Facturación (Taquilla, Caramelería, Películas + PDF) ---

  obtenerFacturacionTaquilla(params: {
    fechaDesde?: string | null;
    fechaHasta?: string | null;
    cineId?: number | null;
  } = {}): Promise<FacturacionTaquillaResponse> {
    const qs = new URLSearchParams();
    if (params.fechaDesde) qs.set("fecha_desde", params.fechaDesde);
    if (params.fechaHasta) qs.set("fecha_hasta", params.fechaHasta);
    if (params.cineId) qs.set("cine_id", String(params.cineId));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<FacturacionTaquillaResponse>(`/facturacion/taquilla${suffix}`);
  },

  obtenerFacturacionCarameleria(params: {
    fechaDesde?: string | null;
    fechaHasta?: string | null;
    cineId?: number | null;
  } = {}): Promise<FacturacionCarameleriaResponse> {
    const qs = new URLSearchParams();
    if (params.fechaDesde) qs.set("fecha_desde", params.fechaDesde);
    if (params.fechaHasta) qs.set("fecha_hasta", params.fechaHasta);
    if (params.cineId) qs.set("cine_id", String(params.cineId));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<FacturacionCarameleriaResponse>(`/facturacion/carameleria${suffix}`);
  },

  obtenerFacturacionPeliculas(params: {
    fechaDesde?: string | null;
    fechaHasta?: string | null;
    cineId?: number | null;
  } = {}): Promise<FacturacionPeliculasResponse> {
    const qs = new URLSearchParams();
    if (params.fechaDesde) qs.set("fecha_desde", params.fechaDesde);
    if (params.fechaHasta) qs.set("fecha_hasta", params.fechaHasta);
    if (params.cineId) qs.set("cine_id", String(params.cineId));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<FacturacionPeliculasResponse>(`/facturacion/peliculas${suffix}`);
  },

  async descargarFacturacionPdf(params: {
    vista: VistaFacturacionPdf;
    fechaDesde?: string | null;
    fechaHasta?: string | null;
    cineId?: number | null;
  }): Promise<void> {
    const qs = new URLSearchParams({ vista: params.vista });
    if (params.fechaDesde) qs.set("fecha_desde", params.fechaDesde);
    if (params.fechaHasta) qs.set("fecha_hasta", params.fechaHasta);
    if (params.cineId) qs.set("cine_id", String(params.cineId));

    const token = getToken();
    const res = await fetch(`${BASE_URL}/facturacion/pdf?${qs.toString()}`, {
      method: "GET",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      throw new ApiError(res.status, `No se pudo generar el PDF de Facturación (${res.status}).`);
    }
    const cd = res.headers.get("Content-Disposition") ?? "";
    const match = cd.match(/filename="?([^"]+)"?/i);
    const filename = match?.[1] ?? `Facturacion_${params.vista}.pdf`;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  },

  poblarSemanaDemoFacturacion(): Promise<DemoSemanaFacturacionResponse> {
    return request<DemoSemanaFacturacionResponse>("/facturacion/demo-semana", {
      method: "POST",
    });
  },

  // --- Checklist Operativo (Apertura y Cierre de Sede) ---
  obtenerResumenChecklists(params: {
    fechaDesde?: string | null;
    fechaHasta?: string | null;
    cineId?: number | null;
    tipoTurno?: TipoTurnoChecklist | null;
  } = {}): Promise<ChecklistDashboardResumen> {
    const qs = new URLSearchParams();
    if (params.fechaDesde) qs.set("fecha_desde", params.fechaDesde);
    if (params.fechaHasta) qs.set("fecha_hasta", params.fechaHasta);
    if (params.cineId) qs.set("cine_id", String(params.cineId));
    if (params.tipoTurno) qs.set("tipo_turno", params.tipoTurno);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<ChecklistDashboardResumen>(`/checklists/resumen${suffix}`);
  },

  listarAuditoriasChecklist(params: {
    fechaDesde?: string | null;
    fechaHasta?: string | null;
    cineId?: number | null;
    tipoTurno?: TipoTurnoChecklist | null;
    estado?: string | null;
  } = {}): Promise<ChecklistAuditoriaResumen[]> {
    const qs = new URLSearchParams();
    if (params.fechaDesde) qs.set("fecha_desde", params.fechaDesde);
    if (params.fechaHasta) qs.set("fecha_hasta", params.fechaHasta);
    if (params.cineId) qs.set("cine_id", String(params.cineId));
    if (params.tipoTurno) qs.set("tipo_turno", params.tipoTurno);
    if (params.estado) qs.set("estado", params.estado);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<ChecklistAuditoriaResumen[]>(`/checklists/auditorias${suffix}`);
  },

  iniciarAuditoriaChecklist(payload: {
    cine_id: number;
    tipo_turno: TipoTurnoChecklist;
    fecha_operativa?: string | null;
  }): Promise<ChecklistAuditoriaDetalle> {
    return request<ChecklistAuditoriaDetalle>("/checklists/auditorias", {
      method: "POST",
      body: payload,
    });
  },

  obtenerAuditoriaChecklist(auditoriaId: number): Promise<ChecklistAuditoriaDetalle> {
    return request<ChecklistAuditoriaDetalle>(`/checklists/auditorias/${auditoriaId}`);
  },

  actualizarRespuestasChecklist(
    auditoriaId: number,
    payload: {
      respuestas: {
        respuesta_id: number;
        estado: EstadoRespuestaChecklist;
        valor_medido?: number | null;
        observacion?: string | null;
        crear_incidencia?: boolean;
      }[];
      observaciones_generales?: string | null;
    },
  ): Promise<ChecklistAuditoriaDetalle> {
    return request<ChecklistAuditoriaDetalle>(`/checklists/auditorias/${auditoriaId}/respuestas`, {
      method: "PATCH",
      body: payload,
    });
  },

  completarAuditoriaChecklist(
    auditoriaId: number,
    payload: {
      observaciones_generales?: string | null;
      auto_crear_incidencias_criticas?: boolean;
    } = {},
  ): Promise<ChecklistAuditoriaDetalle> {
    return request<ChecklistAuditoriaDetalle>(`/checklists/auditorias/${auditoriaId}/completar`, {
      method: "POST",
      body: payload,
    });
  },

  async descargarReporteChecklist(params: {
    formato: "pdf" | "excel";
    fechaDesde?: string | null;
    fechaHasta?: string | null;
    cineId?: number | null;
    tipoTurno?: TipoTurnoChecklist | null;
  }): Promise<void> {
    const qs = new URLSearchParams();
    if (params.fechaDesde) qs.set("fecha_desde", params.fechaDesde);
    if (params.fechaHasta) qs.set("fecha_hasta", params.fechaHasta);
    if (params.cineId) qs.set("cine_id", String(params.cineId));
    if (params.tipoTurno) qs.set("tipo_turno", params.tipoTurno);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";

    const token = getToken();
    const res = await fetch(`${BASE_URL}/checklists/reportes/${params.formato}${suffix}`, {
      method: "GET",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      throw new ApiError(res.status, `No se pudo descargar el reporte de Checklists (${res.status}).`);
    }
    const cd = res.headers.get("Content-Disposition") ?? "";
    const match = cd.match(/filename="?([^"]+)"?/i);
    const fallback = params.formato === "pdf" ? "Checklist_Operativo.pdf" : "Checklist_Operativo.xlsx";
    const filename = match?.[1] ?? fallback;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  },

  // --- Eventos B2B y Alquiler de Salas ---
  obtenerResumenEventos(params: {
    fechaDesde?: string | null;
    fechaHasta?: string | null;
    cineId?: number | null;
    tipoEvento?: TipoEventoB2B | null;
  } = {}): Promise<EventosPipelineResumen> {
    const qs = new URLSearchParams();
    if (params.fechaDesde) qs.set("fecha_desde", params.fechaDesde);
    if (params.fechaHasta) qs.set("fecha_hasta", params.fechaHasta);
    if (params.cineId) qs.set("cine_id", String(params.cineId));
    if (params.tipoEvento) qs.set("tipo_evento", params.tipoEvento);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<EventosPipelineResumen>(`/eventos/resumen${suffix}`);
  },

  consultarDisponibilidadSalas(params: {
    cineId: number;
    fechaEvento: string;
    horaInicio: string;
    horaFin: string;
    excludeEventoId?: number | null;
  }): Promise<DisponibilidadSalasResponse> {
    const qs = new URLSearchParams({
      cine_id: String(params.cineId),
      fecha_evento: params.fechaEvento,
      hora_inicio: params.horaInicio,
      hora_fin: params.horaFin,
    });
    if (params.excludeEventoId) qs.set("exclude_evento_id", String(params.excludeEventoId));
    return request<DisponibilidadSalasResponse>(`/eventos/disponibilidad?${qs.toString()}`);
  },

  listarEventosB2B(params: {
    fechaDesde?: string | null;
    fechaHasta?: string | null;
    cineId?: number | null;
    estado?: EstadoEventoB2B | null;
    tipoEvento?: TipoEventoB2B | null;
    q?: string | null;
  } = {}): Promise<EventoB2BResumen[]> {
    const qs = new URLSearchParams();
    if (params.fechaDesde) qs.set("fecha_desde", params.fechaDesde);
    if (params.fechaHasta) qs.set("fecha_hasta", params.fechaHasta);
    if (params.cineId) qs.set("cine_id", String(params.cineId));
    if (params.estado) qs.set("estado", params.estado);
    if (params.tipoEvento) qs.set("tipo_evento", params.tipoEvento);
    if (params.q && params.q.trim()) qs.set("q", params.q.trim());
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<EventoB2BResumen[]>(`/eventos${suffix}`);
  },

  obtenerEventoB2B(eventoId: number): Promise<EventoB2BDetalle> {
    return request<EventoB2BDetalle>(`/eventos/${eventoId}`);
  },

  crearEventoB2B(payload: Record<string, unknown>): Promise<EventoB2BDetalle> {
    return request<EventoB2BDetalle>("/eventos", {
      method: "POST",
      body: payload,
    });
  },

  actualizarEventoB2B(eventoId: number, payload: Record<string, unknown>): Promise<EventoB2BDetalle> {
    return request<EventoB2BDetalle>(`/eventos/${eventoId}`, {
      method: "PATCH",
      body: payload,
    });
  },

  registrarPagoEventoB2B(
    eventoId: number,
    payload: {
      fecha_pago?: string | null;
      monto_usd: number;
      metodo_pago: MetodoPagoEvento;
      referencia?: string | null;
      observacion?: string | null;
    },
  ): Promise<EventoB2BDetalle> {
    return request<EventoB2BDetalle>(`/eventos/${eventoId}/pagos`, {
      method: "POST",
      body: payload,
    });
  },

  agregarSeguimientoEventoB2B(
    eventoId: number,
    payload: {
      tipo: "llamada" | "whatsapp" | "correo" | "visita" | "nota";
      comentario: string;
    },
  ): Promise<EventoB2BDetalle> {
    return request<EventoB2BDetalle>(`/eventos/${eventoId}/seguimientos`, {
      method: "POST",
      body: payload,
    });
  },

  async descargarPdfEventoB2B(eventoId: number, tipo: "presupuesto" | "orden_servicio"): Promise<void> {
    const token = getToken();
    const res = await fetch(`${BASE_URL}/eventos/${eventoId}/pdf?tipo=${tipo}`, {
      method: "GET",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      throw new ApiError(res.status, `No se pudo generar el PDF (${res.status}).`);
    }
    const cd = res.headers.get("Content-Disposition") ?? "";
    const match = cd.match(/filename="?([^"]+)"?/i);
    const filename = match?.[1] ?? `${tipo}_evento_${eventoId}.pdf`;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  },

  async descargarReportePipelineEventos(params: {
    formato: "pdf" | "excel";
    fechaDesde?: string | null;
    fechaHasta?: string | null;
    cineId?: number | null;
    tipoEvento?: TipoEventoB2B | null;
  }): Promise<void> {
    const qs = new URLSearchParams();
    if (params.fechaDesde) qs.set("fecha_desde", params.fechaDesde);
    if (params.fechaHasta) qs.set("fecha_hasta", params.fechaHasta);
    if (params.cineId) qs.set("cine_id", String(params.cineId));
    if (params.tipoEvento) qs.set("tipo_evento", params.tipoEvento);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";

    const token = getToken();
    const res = await fetch(`${BASE_URL}/eventos/reportes/${params.formato}${suffix}`, {
      method: "GET",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      throw new ApiError(res.status, `No se pudo descargar el reporte de Eventos (${res.status}).`);
    }
    const cd = res.headers.get("Content-Disposition") ?? "";
    const match = cd.match(/filename="?([^"]+)"?/i);
    const filename =
      match?.[1] ?? (params.formato === "pdf" ? "Pipeline_Eventos_B2B.pdf" : "Pipeline_Eventos_B2B.xlsx");
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  },

  // --- Módulo 04: Control de Mermas y Costo Teórico vs. Real ---

  obtenerResumenMermas(params: {
    fechaDesde?: string | null;
    fechaHasta?: string | null;
    cineId?: number | null;
    categoria?: string | null;
  } = {}): Promise<MermasDashboardResumen> {
    const qs = new URLSearchParams();
    if (params.fechaDesde) qs.set("fecha_desde", params.fechaDesde);
    if (params.fechaHasta) qs.set("fecha_hasta", params.fechaHasta);
    if (params.cineId) qs.set("cine_id", String(params.cineId));
    if (params.categoria) qs.set("categoria", params.categoria);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<MermasDashboardResumen>(`/mermas/resumen${suffix}`);
  },

  listarInsumosControl(soloActivos = false): Promise<InsumoControl[]> {
    return request<InsumoControl[]>(`/mermas/insumos${soloActivos ? "?solo_activos=true" : ""}`);
  },

  actualizarInsumoControl(
    insumoId: number,
    payload: { costo_unitario_usd?: number; tolerancia_merma_pct?: number; activo?: boolean },
  ): Promise<InsumoControl> {
    return request<InsumoControl>(`/mermas/insumos/${insumoId}`, {
      method: "PATCH",
      body: payload,
    });
  },

  listarRecetasEstandar(): Promise<RecetaEstandar[]> {
    return request<RecetaEstandar[]>("/mermas/recetas");
  },

  crearRecetaEstandar(payload: {
    patron_producto: string;
    categoria_producto: string;
    insumo_id: number;
    cantidad_por_unidad: number;
  }): Promise<RecetaEstandar> {
    return request<RecetaEstandar>("/mermas/recetas", {
      method: "POST",
      body: payload,
    });
  },

  eliminarRecetaEstandar(recetaId: number): Promise<void> {
    return request<void>(`/mermas/recetas/${recetaId}`, {
      method: "DELETE",
    });
  },

  listarMermasOperativas(params: {
    fechaDesde?: string | null;
    fechaHasta?: string | null;
    cineId?: number | null;
    causa?: string | null;
    turno?: string | null;
    insumoId?: number | null;
  } = {}): Promise<MermaOperativa[]> {
    const qs = new URLSearchParams();
    if (params.fechaDesde) qs.set("fecha_desde", params.fechaDesde);
    if (params.fechaHasta) qs.set("fecha_hasta", params.fechaHasta);
    if (params.cineId) qs.set("cine_id", String(params.cineId));
    if (params.causa) qs.set("causa", params.causa);
    if (params.turno) qs.set("turno", params.turno);
    if (params.insumoId) qs.set("insumo_id", String(params.insumoId));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<MermaOperativa[]>(`/mermas/registros${suffix}`);
  },

  registrarMermaOperativa(payload: {
    cine_id: number;
    insumo_id: number;
    fecha_operativa?: string | null;
    turno: TurnoMerma;
    causa: CausaMerma;
    cantidad: number;
    observacion?: string | null;
  }): Promise<MermaOperativa> {
    return request<MermaOperativa>("/mermas/registros", {
      method: "POST",
      body: payload,
    });
  },

  listarCierresTeoricoReal(params: {
    fechaDesde?: string | null;
    fechaHasta?: string | null;
    cineId?: number | null;
    insumoId?: number | null;
  } = {}): Promise<CierreTeoricoReal[]> {
    const qs = new URLSearchParams();
    if (params.fechaDesde) qs.set("fecha_desde", params.fechaDesde);
    if (params.fechaHasta) qs.set("fecha_hasta", params.fechaHasta);
    if (params.cineId) qs.set("cine_id", String(params.cineId));
    if (params.insumoId) qs.set("insumo_id", String(params.insumoId));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<CierreTeoricoReal[]>(`/mermas/cierres${suffix}`);
  },

  registrarCierreTeoricoReal(payload: {
    cine_id: number;
    insumo_id: number;
    fecha_corte?: string | null;
    periodo_dias?: number;
    consumo_teorico_qty?: number | null;
    consumo_real_qty: number;
    merma_declarada_qty?: number | null;
    observacion?: string | null;
  }): Promise<CierreTeoricoReal> {
    return request<CierreTeoricoReal>("/mermas/cierres", {
      method: "POST",
      body: payload,
    });
  },

  async descargarReporteMermas(params: {
    formato: "pdf" | "excel";
    fechaDesde?: string | null;
    fechaHasta?: string | null;
    cineId?: number | null;
    categoria?: string | null;
  }): Promise<void> {
    const qs = new URLSearchParams();
    if (params.fechaDesde) qs.set("fecha_desde", params.fechaDesde);
    if (params.fechaHasta) qs.set("fecha_hasta", params.fechaHasta);
    if (params.cineId) qs.set("cine_id", String(params.cineId));
    if (params.categoria) qs.set("categoria", params.categoria);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";

    const token = getToken();
    const res = await fetch(`${BASE_URL}/mermas/reportes/${params.formato}${suffix}`, {
      method: "GET",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      throw new ApiError(res.status, `No se pudo generar el reporte de Mermas (${res.status}).`);
    }
    const cd = res.headers.get("Content-Disposition") ?? "";
    const match = cd.match(/filename="?([^"]+)"?/i);
    const filename =
      match?.[1] ??
      (params.formato === "pdf" ? "Control_Mermas_Teorico_Real.pdf" : "Control_Mermas_Teorico_Real.xlsx");
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  },

  // --- Módulo 05: Reclamos, Reembolsos, Cortesías y NPS ---

  obtenerResumenReclamos(params: { fechaDesde?: string; fechaHasta?: string; cineId?: number | null } = {}): Promise<ReclamosResumen> {
    const qs = new URLSearchParams();
    if (params.fechaDesde) qs.set("fecha_desde", params.fechaDesde);
    if (params.fechaHasta) qs.set("fecha_hasta", params.fechaHasta);
    if (params.cineId) qs.set("cine_id", String(params.cineId));
    const s = qs.toString();
    return request<ReclamosResumen>(`/reclamos/resumen${s ? `?${s}` : ""}`);
  },

  listarCasosReclamos(params: { fechaDesde?: string; fechaHasta?: string; cineId?: number | null; tipo?: string; estado?: string } = {}): Promise<ReclamoCaso[]> {
    const qs = new URLSearchParams();
    if (params.fechaDesde) qs.set("fecha_desde", params.fechaDesde);
    if (params.fechaHasta) qs.set("fecha_hasta", params.fechaHasta);
    if (params.cineId) qs.set("cine_id", String(params.cineId));
    if (params.tipo) qs.set("tipo", params.tipo);
    if (params.estado) qs.set("estado", params.estado);
    const s = qs.toString();
    return request<ReclamoCaso[]>(`/reclamos/casos${s ? `?${s}` : ""}`);
  },

  listarIncidenciasParaReclamo(cineId?: number | null): Promise<IncidenciaVinculable[]> {
    const qs = cineId ? `?cine_id=${cineId}` : "";
    return request<IncidenciaVinculable[]>(`/reclamos/incidencias-disponibles${qs}`);
  },

  crearCasoReclamo(payload: {
    cine_id: number;
    incidencia_id?: number | null;
    tipo: TipoReclamo;
    motivo: MotivoReclamo;
    pelicula_titulo?: string | null;
    cliente_nombre: string;
    cliente_contacto?: string | null;
    boletos_afectados: number;
    monto_usd: number;
    observacion?: string | null;
  }): Promise<ReclamoCaso> {
    return request<ReclamoCaso>("/reclamos/casos", { method: "POST", body: payload });
  },

  actualizarEstadoReclamo(casoId: number, payload: { estado: EstadoReclamo; observacion?: string | null }): Promise<ReclamoCaso> {
    return request<ReclamoCaso>(`/reclamos/casos/${casoId}/estado`, { method: "PATCH", body: payload });
  },

  listarEncuestasNPS(params: { fechaDesde?: string; fechaHasta?: string; cineId?: number | null } = {}): Promise<EncuestaNPSItem[]> {
    const qs = new URLSearchParams();
    if (params.fechaDesde) qs.set("fecha_desde", params.fechaDesde);
    if (params.fechaHasta) qs.set("fecha_hasta", params.fechaHasta);
    if (params.cineId) qs.set("cine_id", String(params.cineId));
    const s = qs.toString();
    return request<EncuestaNPSItem[]>(`/reclamos/nps${s ? `?${s}` : ""}`);
  },

  registrarEncuestaNPS(payload: { cine_id: number; pelicula_titulo?: string | null; puntaje: number; canal: CanalNPS; comentario?: string | null }): Promise<EncuestaNPSItem> {
    return request<EncuestaNPSItem>("/reclamos/nps", { method: "POST", body: payload });
  },

  // --- Módulo 06: Preventivo y Horas de Lámpara / Láser ---

  obtenerResumenPreventivo(params: { cineId?: number | null; tipoEquipo?: string; estadoSalud?: string } = {}): Promise<PreventivoResumen> {
    const qs = new URLSearchParams();
    if (params.cineId) qs.set("cine_id", String(params.cineId));
    if (params.tipoEquipo) qs.set("tipo_equipo", params.tipoEquipo);
    if (params.estadoSalud) qs.set("estado_salud", params.estadoSalud);
    const s = qs.toString();
    return request<PreventivoResumen>(`/preventivo/resumen${s ? `?${s}` : ""}`);
  },

  crearEquipoHorometro(payload: {
    cine_id: number;
    tipo_equipo: TipoEquipoHorometro;
    nombre_equipo: string;
    modelo?: string | null;
    horas_actuales: number;
    horas_vida_util: number;
    umbral_alerta_pct?: number;
    frecuencia_dias?: number;
  }): Promise<HorometroEquipo> {
    return request<HorometroEquipo>("/preventivo/equipos", { method: "POST", body: payload });
  },

  listarLecturasEquipo(equipoId: number): Promise<LecturaHorometroItem[]> {
    return request<LecturaHorometroItem[]>(`/preventivo/equipos/${equipoId}/lecturas`);
  },

  registrarLecturaHorometro(equipoId: number, payload: { horas_registradas: number; tipo_evento: TipoEventoHorometro; observacion?: string | null; reiniciar_horometro?: boolean }): Promise<HorometroEquipo> {
    return request<HorometroEquipo>(`/preventivo/equipos/${equipoId}/lectura`, { method: "POST", body: payload });
  },

  generarOrdenPreventivaCMMS(equipoId: number): Promise<HorometroEquipo> {
    return request<HorometroEquipo>(`/preventivo/equipos/${equipoId}/generar-orden`, { method: "POST" });
  },

  // --- Módulo 07: Órdenes de Compra y Reabastecimiento ---

  obtenerResumenCompras(params: { cineId?: number | null; estado?: string } = {}): Promise<ComprasResumen> {
    const qs = new URLSearchParams();
    if (params.cineId) qs.set("cine_id", String(params.cineId));
    if (params.estado) qs.set("estado", params.estado);
    const s = qs.toString();
    return request<ComprasResumen>(`/compras/resumen${s ? `?${s}` : ""}`);
  },

  crearProveedorCRM(payload: {
    razon_social: string;
    rif: string;
    categoria: string;
    contacto_nombre?: string | null;
    telefono?: string | null;
    email?: string | null;
    lead_time_prom_dias: number;
    condicion_pago: string;
  }): Promise<ProveedorCRM> {
    return request<ProveedorCRM>("/compras/proveedores", { method: "POST", body: payload });
  },

  crearOrdenCompra(payload: {
    proveedor_id: number;
    cine_id?: number | null;
    fecha_entrega_estimada?: string | null;
    observacion?: string | null;
    items: { sku?: string | null; descripcion: string; unidad: string; cantidad_solicitada: number; costo_unitario_usd: number }[];
  }): Promise<OrdenCompra> {
    return request<OrdenCompra>("/compras/ordenes", { method: "POST", body: payload });
  },

  actualizarEstadoOrdenCompra(ordenId: number, payload: { estado: EstadoOC; observacion?: string | null }): Promise<OrdenCompra> {
    return request<OrdenCompra>(`/compras/ordenes/${ordenId}/estado`, { method: "PATCH", body: payload });
  },

  dispararTraslado303(payload: {
    producto_origen_id: number;
    cine_origen_id: number;
    cine_destino_id: number;
    cantidad: number;
    motivo?: string | null;
  }): Promise<Traslado303Resultado> {
    return request<Traslado303Resultado>("/compras/traslado-303", { method: "POST", body: payload });
  },

  // --- Módulo 08: Bitácora Eléctrica, Seguridad y Circulares ---

  obtenerResumenBitacora(params: { fechaDesde?: string; fechaHasta?: string; cineId?: number | null; categoria?: string } = {}): Promise<BitacoraResumen> {
    const qs = new URLSearchParams();
    if (params.fechaDesde) qs.set("fecha_desde", params.fechaDesde);
    if (params.fechaHasta) qs.set("fecha_hasta", params.fechaHasta);
    if (params.cineId) qs.set("cine_id", String(params.cineId));
    if (params.categoria) qs.set("categoria", params.categoria);
    const s = qs.toString();
    return request<BitacoraResumen>(`/bitacora/resumen${s ? `?${s}` : ""}`);
  },

  registrarEventoBitacora(payload: {
    cine_id: number;
    fecha_evento?: string | null;
    hora_inicio: string;
    hora_fin?: string | null;
    categoria: CategoriaBitacora;
    severidad: SeveridadBitacora;
    horas_planta: number;
    nivel_combustible_pct?: number | null;
    litros_recargados?: number | null;
    funciones_afectadas?: number;
    descripcion: string;
    accion_tomada?: string | null;
  }): Promise<BitacoraEvento> {
    return request<BitacoraEvento>("/bitacora/eventos", { method: "POST", body: payload });
  },

  publicarCircularOperativa(payload: {
    titulo: string;
    categoria: CategoriaCircular;
    prioridad: PrioridadCircular;
    contenido: string;
    vigente_hasta?: string | null;
    requiere_acuse?: boolean;
  }): Promise<CircularOperativa> {
    return request<CircularOperativa>("/bitacora/circulares", { method: "POST", body: payload });
  },

  confirmarAcuseCircular(circularId: number, payload: { cine_id: number; comentario?: string | null }): Promise<CircularOperativa> {
    return request<CircularOperativa>(`/bitacora/circulares/${circularId}/acuse`, { method: "POST", body: payload });
  },

  // --- Combos con Receta (BOM), Costeo y Rebaje ERP 261 ---

  obtenerResumenCombos(params: { cineId?: number | null; q?: string } = {}): Promise<CombosResumen> {
    const qs = new URLSearchParams();
    if (params.cineId) qs.set("cine_id", String(params.cineId));
    if (params.q && params.q.trim()) qs.set("q", params.q.trim());
    const s = qs.toString();
    return request<CombosResumen>(`/combos/resumen${s ? `?${s}` : ""}`);
  },

  crearComboConReceta(payload: {
    cine_id: number;
    nombre: string;
    descripcion?: string | null;
    precio_usd: number;
    modo_combo_inventario: ModoComboInventario;
    stock_actual?: number;
    stock_minimo?: number;
    replicar_todas_sedes?: boolean;
    componentes: {
      producto_insumo_id: number;
      cantidad_insumo: number;
      almacen_origen_tipo: AlmacenOrigenBOM;
    }[];
  }): Promise<ComboReceta> {
    return request<ComboReceta>("/combos", { method: "POST", body: payload });
  },

  guardarRecetaCombo(
    productoId: number,
    payload: {
      modo_combo_inventario: ModoComboInventario;
      precio_usd?: number | null;
      stock_actual?: number | null;
      replicar_todas_sedes?: boolean;
      componentes: {
        producto_insumo_id: number;
        cantidad_insumo: number;
        almacen_origen_tipo: AlmacenOrigenBOM;
      }[];
    },
  ): Promise<ComboReceta> {
    return request<ComboReceta>(`/combos/${productoId}/receta`, { method: "PUT", body: payload });
  },

  venderComboPos261(
    productoId: number,
    payload: { cantidad: number; referencia_externa?: string | null; motivo?: string | null },
  ): Promise<ComboVenderPosResultado> {
    return request<ComboVenderPosResultado>(`/combos/${productoId}/vender-pos`, {
      method: "POST",
      body: payload,
    });
  },

  async descargarArchivoModulo(
    path: string,
    params: Record<string, string | number | null | undefined>,
    fallbackName: string,
  ): Promise<void> {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
    }
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    const token = getToken();
    const res = await fetch(`${BASE_URL}${path}${suffix}`, {
      method: "GET",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) throw new ApiError(res.status, `No se pudo generar el documento (${res.status}).`);
    const cd = res.headers.get("Content-Disposition") ?? "";
    const match = cd.match(/filename="?([^"]+)"?/i);
    const filename = match?.[1] ?? fallbackName;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  },

  // --- Módulo Programación de Cartelera y Rentabilidad por Formato ---
  obtenerRentabilidadCartelera(params: {
    fechaDesde?: string;
    fechaHasta?: string;
    cineId?: number | null;
    formato?: string;
    umbralOcupacionBaja?: number;
  } = {}): Promise<CarteleraRentabilidadResponse> {
    const qs = new URLSearchParams();
    if (params.fechaDesde) qs.set("fecha_desde", params.fechaDesde);
    if (params.fechaHasta) qs.set("fecha_hasta", params.fechaHasta);
    if (params.cineId) qs.set("cine_id", String(params.cineId));
    if (params.formato) qs.set("formato", params.formato);
    if (params.umbralOcupacionBaja !== undefined) {
      qs.set("umbral_ocupacion_baja", String(params.umbralOcupacionBaja));
    }
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<CarteleraRentabilidadResponse>(`/cartelera/rentabilidad${suffix}`);
  },

  obtenerProgramacionCartelera(params: {
    fecha?: string;
    cineId?: number | null;
    salaId?: number | null;
    formato?: string;
    estado?: string;
    pelicula?: string;
    limit?: number;
  } = {}): Promise<ProgramacionCarteleraResponse> {
    const qs = new URLSearchParams();
    if (params.fecha) qs.set("fecha", params.fecha);
    if (params.cineId) qs.set("cine_id", String(params.cineId));
    if (params.salaId) qs.set("sala_id", String(params.salaId));
    if (params.formato) qs.set("formato", params.formato);
    if (params.estado) qs.set("estado", params.estado);
    if (params.pelicula) qs.set("pelicula", params.pelicula);
    if (params.limit) qs.set("limit", String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<ProgramacionCarteleraResponse>(`/cartelera/programacion${suffix}`);
  },

  programarFuncionCartelera(payload: ProgramarFuncionPayload): Promise<FuncionProgramadaRead> {
    return request<FuncionProgramadaRead>("/cartelera/funciones", {
      method: "POST",
      body: payload,
    });
  },

  actualizarFuncionCartelera(
    funcionId: number,
    payload: ActualizarFuncionPayload,
  ): Promise<FuncionProgramadaRead> {
    return request<FuncionProgramadaRead>(`/cartelera/funciones/${funcionId}`, {
      method: "PUT",
      body: payload,
    });
  },

  cambiarEstadoFuncionCartelera(
    funcionId: number,
    estado: "programada" | "cancelada",
  ): Promise<FuncionProgramadaRead> {
    return request<FuncionProgramadaRead>(`/cartelera/funciones/${funcionId}/estado`, {
      method: "PATCH",
      body: { estado },
    });
  },

  eliminarFuncionCartelera(funcionId: number): Promise<void> {
    return request<void>(`/cartelera/funciones/${funcionId}`, { method: "DELETE" });
  },

  listarPeliculasCartelera(params: {
    estado?: string;
    q?: string;
    soloActivas?: boolean;
  } = {}): Promise<PeliculaCartelera[]> {
    const qs = new URLSearchParams();
    if (params.estado) qs.set("estado", params.estado);
    if (params.q) qs.set("q", params.q);
    if (params.soloActivas !== undefined) qs.set("solo_activas", String(params.soloActivas));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<PeliculaCartelera[]>(`/cartelera/peliculas${suffix}`);
  },

  crearPeliculaCartelera(payload: PeliculaCarteleraPayload): Promise<PeliculaCartelera> {
    return request<PeliculaCartelera>("/cartelera/peliculas", {
      method: "POST",
      body: payload,
    });
  },

  actualizarPeliculaCartelera(
    peliculaId: number,
    payload: Partial<PeliculaCarteleraPayload> & { activa?: boolean },
  ): Promise<PeliculaCartelera> {
    return request<PeliculaCartelera>(`/cartelera/peliculas/${peliculaId}`, {
      method: "PATCH",
      body: payload,
    });
  },

  listarTarifasFormatosVE(): Promise<TarifaFormatoVE[]> {
    return request<TarifaFormatoVE[]>("/cartelera/formatos-config");
  },

  actualizarTarifaFormatoVE(
    formato: string,
    payload: TarifaFormatoVEUpdatePayload,
  ): Promise<TarifaFormatoVE> {
    return request<TarifaFormatoVE>(
      `/cartelera/formatos-config/${encodeURIComponent(formato)}`,
      {
        method: "PUT",
        body: payload,
      },
    );
  },

  descargarExcelCartelera(params: {
    fechaDesde?: string;
    fechaHasta?: string;
    cineId?: number | null;
    formato?: string;
  } = {}): Promise<void> {
    return api.descargarArchivoModulo(
      "/cartelera/export/excel",
      {
        fecha_desde: params.fechaDesde,
        fecha_hasta: params.fechaHasta,
        cine_id: params.cineId ?? undefined,
        formato: params.formato,
      },
      "cartelera_rentabilidad.xlsx",
    );
  },

  // --- Módulo Resumen Consolidado (1 único request SQL GROUP BY) ---
  obtenerResumenDashboard(params: {
    fechaDesde?: string;
    fechaHasta?: string;
    cineId?: number | null;
  } = {}): Promise<ResumenDashboardResponse> {
    const qs = new URLSearchParams();
    if (params.fechaDesde) qs.set("fecha_desde", params.fechaDesde);
    if (params.fechaHasta) qs.set("fecha_hasta", params.fechaHasta);
    if (params.cineId) qs.set("cine_id", String(params.cineId));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<ResumenDashboardResponse>(`/resumen/dashboard${suffix}`);
  },

  // --- Módulo Auditoría del Sistema (Audit Log) ---
  listarAuditoria(params: {
    modulo?: string;
    severidad?: string;
    usuarioId?: number;
    cineId?: number | null;
    fechaDesde?: string;
    fechaHasta?: string;
    q?: string;
    limit?: number;
    offset?: number;
  } = {}): Promise<AuditLogListResponse> {
    const qs = new URLSearchParams();
    if (params.modulo) qs.set("modulo", params.modulo);
    if (params.severidad) qs.set("severidad", params.severidad);
    if (params.usuarioId) qs.set("usuario_id", String(params.usuarioId));
    if (params.cineId) qs.set("cine_id", String(params.cineId));
    if (params.fechaDesde) qs.set("fecha_desde", params.fechaDesde);
    if (params.fechaHasta) qs.set("fecha_hasta", params.fechaHasta);
    if (params.q) qs.set("q", params.q);
    if (params.limit !== undefined) qs.set("limit", String(params.limit));
    if (params.offset !== undefined) qs.set("offset", String(params.offset));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<AuditLogListResponse>(`/auditoria${suffix}`);
  },

  descargarExcelAuditoria(params: {
    modulo?: string;
    severidad?: string;
    cineId?: number | null;
    fechaDesde?: string;
    fechaHasta?: string;
    q?: string;
  } = {}): Promise<void> {
    return api.descargarArchivoModulo(
      "/auditoria/export/excel",
      {
        modulo: params.modulo,
        severidad: params.severidad,
        cine_id: params.cineId ?? undefined,
        fecha_desde: params.fechaDesde,
        fecha_hasta: params.fechaHasta,
        q: params.q,
      },
      "auditoria_cines_unidos.xlsx",
    );
  },
};
