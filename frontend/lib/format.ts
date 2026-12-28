import type {
  AreaTurno,
  CategoriaProducto,
  EstadoIncidencia,
  EstadoOrdenTrabajo,
  EstadoTurno,
  Rol,
  TipoActivo,
  TipoMovimiento,
} from "@/types";

export const ROL_LABEL: Record<Rol, string> = {
  sistema: "Superusuario / TI",
  gerente_corporativo: "Gerente Corporativo",
  gerente_sede: "Gerente de Complejo",
  supervisor: "Supervisor de Turno",
  inventario_compras: "Jefe de Caramelería / Compras",
  tecnico: "Técnico de Proyección y Mtto",
  finanzas_bi: "Analista de Finanzas / BI",
  comercial_b2b: "Ejecutivo Comercial B2B",
  gerente: "Gerente (Legado)",
  acomodador: "Operador / Acomodador",
};

export const ESTADO_LABEL: Record<EstadoIncidencia, string> = {
  abierta: "Abierta",
  en_proceso: "En proceso",
  cerrada: "Cerrada",
};

export const SIGUIENTE_ESTADO: Record<EstadoIncidencia, EstadoIncidencia | null> = {
  abierta: "en_proceso",
  en_proceso: "cerrada",
  cerrada: null,
};

export const ACCION_ESTADO: Record<EstadoIncidencia, string> = {
  abierta: "Tomar incidencia",
  en_proceso: "Cerrar incidencia",
  cerrada: "",
};

export const TIPO_ACTIVO_LABEL: Record<TipoActivo, string> = {
  proyector: "Proyector",
  sonido: "Sonido",
  refrigeracion: "Refrigeración",
};

/** Matriz RBAC espejo del backend (app/core/permisos.py). */
export const ROLES_REPORTAR: readonly Rol[] = [
  "acomodador",
  "supervisor",
  "gerente_sede",
  "gerente_corporativo",
  "gerente",
  "sistema",
];
export const ROLES_CAMBIAR_ESTADO: readonly Rol[] = [
  "supervisor",
  "tecnico",
  "gerente_sede",
  "gerente_corporativo",
  "gerente",
  "sistema",
];

/** Matriz RBAC CMMS (app/api/v1/activos.py y app/api/v1/ordenes_trabajo.py). */
export const ROLES_CREAR_ACTIVO: readonly Rol[] = [
  "tecnico",
  "gerente_corporativo",
  "gerente",
  "sistema",
];
export const ROLES_GESTIONAR_ORDEN: readonly Rol[] = [
  "supervisor",
  "tecnico",
  "gerente_sede",
  "gerente_corporativo",
  "gerente",
  "sistema",
];
export const ROLES_GENERAR_PREVENTIVAS: readonly Rol[] = [
  "supervisor",
  "gerente_corporativo",
  "gerente",
  "sistema",
];

/** Matriz RBAC Personal y Turnos (app/api/v1/turnos.py y app/api/v1/empleados.py). */
export const ROLES_GESTIONAR_TURNOS: readonly Rol[] = [
  "supervisor",
  "gerente_sede",
  "gerente_corporativo",
  "gerente",
  "sistema",
];

/** Matriz RBAC Caramelería e Inventario (app/api/v1/productos.py, movimientos.py, integracion_pos.py). */
export const ROLES_CRUD_PRODUCTO: readonly Rol[] = [
  "inventario_compras",
  "gerente_sede",
  "gerente_corporativo",
  "gerente",
  "sistema",
];
export const ROLES_REGISTRAR_MOVIMIENTO: readonly Rol[] = [
  "supervisor",
  "inventario_compras",
  "gerente_sede",
  "gerente_corporativo",
  "gerente",
  "sistema",
];
export const ROLES_INGESTA_POS: readonly Rol[] = [
  "inventario_compras",
  "gerente_corporativo",
  "gerente",
  "sistema",
];

export const CATEGORIA_LABEL: Record<CategoriaProducto, string> = {
  combo: "Combos",
  cotufas: "Cotufas",
  bebida: "Bebidas",
  golosina: "Golosinas",
  salado: "Salados",
  comida: "Comidas",
};

export const TIPO_MOVIMIENTO_LABEL: Record<TipoMovimiento, string> = {
  entrada: "Entrada",
  salida: "Salida",
  merma: "Merma",
  consumo_interno: "Consumo interno",
};

export type NivelStock = "critico" | "cerca" | "ok";

export function clasificarStock(actual: number, minimo: number): NivelStock {
  if (actual <= minimo) return "critico";
  if (actual <= Math.ceil(minimo * 1.25) + 5) return "cerca";
  return "ok";
}

const monedaFormatter = new Intl.NumberFormat("es-VE", {
  style: "currency",
  currency: "USD",
});

const bsFormatter = new Intl.NumberFormat("es-VE", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatMoneda(valor: number | string): string {
  const num = typeof valor === "string" ? Number(valor) : valor;
  return Number.isNaN(num) ? "sin dato" : monedaFormatter.format(num);
}

export function formatBolivares(valor: number | string | null | undefined): string {
  if (valor === null || valor === undefined) return "sin dato";
  const num = typeof valor === "string" ? Number(valor) : valor;
  return Number.isNaN(num) ? "sin dato" : `Bs. ${bsFormatter.format(num)}`;
}

export const ESTADO_TURNO_LABEL: Record<EstadoTurno, string> = {
  programado: "Programado",
  en_curso: "En curso",
  finalizado: "Finalizado",
  cancelado: "Cancelado",
};

export const AREA_TURNO_LABEL: Record<AreaTurno, string> = {
  administracion: "Administración de la sede",
  sala: "Sala",
  mantenimiento: "Mantenimiento",
  carameleria: "Caramelería",
  taquilla: "Taquilla",
  lobby: "Lobby / Accesos",
  proyeccion: "Proyección / Técnico",
  supervision: "Supervisión",
};

export function obtenerSalaIdsTurno(turno: { sala_id: number | null; sala_ids?: number[] }): number[] {
  if (turno.sala_ids && turno.sala_ids.length > 0) return turno.sala_ids;
  return turno.sala_id !== null ? [turno.sala_id] : [];
}

export function formatCoberturaTurno(
  turno: { area: AreaTurno; sala_id: number | null; sala_ids?: number[] },
  salaPorId: Map<number, string>,
): { corto: string; completo: string; salas: string[] } {
  const areaLabel = AREA_TURNO_LABEL[turno.area] ?? turno.area;
  const ids = obtenerSalaIdsTurno(turno);
  const nombres = ids.map((id) => salaPorId.get(id) ?? `Sala #${id}`);

  if (turno.area === "administracion" && nombres.length === 0) {
    return {
      corto: "Administración · Toda la sede",
      completo: "Administración de la sede (todo el cine)",
      salas: [],
    };
  }

  if (nombres.length === 0) {
    return {
      corto: `${areaLabel} · Toda la sede`,
      completo: `${areaLabel} (toda la sede)`,
      salas: [],
    };
  }

  if (nombres.length === 1) {
    const unica = nombres[0] ?? "";
    if (turno.area === "sala") {
      return { corto: unica, completo: `Sala · ${unica}`, salas: nombres };
    }
    return {
      corto: `${areaLabel} · ${unica}`,
      completo: `${areaLabel} · ${unica}`,
      salas: nombres,
    };
  }

  const listado = nombres.join(", ");
  return {
    corto:
      turno.area === "sala"
        ? `${nombres.length} salas`
        : `${areaLabel} · ${nombres.length} salas`,
    completo: `${areaLabel} · ${listado}`,
    salas: nombres,
  };
}

export interface PlantillaHorario {
  id: string;
  nombre: string;
  horaInicio: string;
  horaFin: string;
  cruzaMedianoche?: boolean;
  horas: number;
}

export const PLANTILLAS_HORARIO: readonly PlantillaHorario[] = [
  { id: "apertura", nombre: "Apertura", horaInicio: "09:00", horaFin: "17:00", horas: 8 },
  { id: "intermedio", nombre: "Intermedio", horaInicio: "13:00", horaFin: "21:00", horas: 8 },
  {
    id: "cierre",
    nombre: "Cierre",
    horaInicio: "16:00",
    horaFin: "00:00",
    cruzaMedianoche: true,
    horas: 8,
  },
  { id: "media_am", nombre: "Media AM", horaInicio: "09:00", horaFin: "13:00", horas: 4 },
  { id: "media_pm", nombre: "Media PM", horaInicio: "18:00", horaFin: "22:00", horas: 4 },
];

export const ESTADO_ORDEN_LABEL: Record<EstadoOrdenTrabajo, string> = {
  pendiente: "Pendiente",
  asignada: "Asignada",
  en_proceso: "En proceso",
  completada: "Completada",
  cancelada: "Cancelada",
};

export const TRANSICIONES_ORDEN: Record<EstadoOrdenTrabajo, readonly EstadoOrdenTrabajo[]> = {
  pendiente: ["cancelada"],
  asignada: ["en_proceso", "cancelada"],
  en_proceso: ["completada", "cancelada"],
  completada: [],
  cancelada: [],
};

export type AlertaMantenimiento = "vencido" | "proximo" | "ok" | "sin_fecha";

/** Clasifica un activo según su próximo mantenimiento (vencido o dentro de 7 días). */
export function clasificarMantenimiento(iso: string | null): AlertaMantenimiento {
  if (!iso) return "sin_fecha";
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return "sin_fecha";
  const diffMs = fecha.getTime() - Date.now();
  const sieteDiasMs = 7 * 24 * 60 * 60 * 1000;
  if (diffMs < 0) return "vencido";
  if (diffMs <= sieteDiasMs) return "proximo";
  return "ok";
}

const fechaFormatter = new Intl.DateTimeFormat("es-VE", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** dd/MM/yyyy HH:mm en hora local. */
export function formatFecha(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "sin dato" : fechaFormatter.format(date).replace(",", "");
}
