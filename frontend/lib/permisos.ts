import { FEATURE_MANTENIMIENTO, MODULOS_MANTENIMIENTO } from "@/lib/features";
import type { CatalogoPermisos, PermisoOverride, Rol } from "@/types";

export const MODULO_LABEL: Record<string, string> = {
  resumen: "Resumen hoy",
  checklists: "Checklist Operativo",
  sedes: "Sedes y Salas",
  incidencias: "Incidencias",
  reclamos: "Reclamos y NPS",
  bitacora: "Bitácora y Circulares",
  activos: "Equipos de sala",
  ordenes: "Órdenes de trabajo",
  preventivo: "Preventivo y Horómetros",
  facturacion: "Facturación",
  cartelera: "Cartelera y Formatos",
  eventos: "Eventos y Salas B2B",
  productos: "Caramelería",
  movimientos: "Movimientos y Tránsito",
  mermas: "Mermas y Costos",
  compras: "Compras y OCs",
  turnos: "Turnos",
  empleados: "Empleados y Disponibilidad",
  ingesta_pos: "Integración POS",
  usuarios: "Usuarios y Permisos",
  auditoria: "Auditoría (Audit Log)",
  configuracion: "Configuración Maestra",
};

export interface PerfilPreconfigurado {
  rol: Rol;
  nombre: string;
  alcanceSugerido: "corporativo" | "sede";
  descripcion: string;
}

/** Los 8 perfiles oficiales pre-configurados de Cines Unidos Venezuela. */
export const PERFILES_PRECONFIGURADOS: readonly PerfilPreconfigurado[] = [
  {
    rol: "sistema",
    nombre: "Superusuario / TI",
    alcanceSugerido: "corporativo",
    descripcion: "Control total del circuito, catálogos maestros, integraciones y gestión exclusiva de permisos.",
  },
  {
    rol: "gerente_corporativo",
    nombre: "Gerente Corporativo",
    alcanceSugerido: "corporativo",
    descripcion: "Dirección ejecutiva de las 20 sedes, reportes PDF/Excel, aprobaciones de OCs y gestión de cuentas.",
  },
  {
    rol: "gerente_sede",
    nombre: "Gerente de Complejo",
    alcanceSugerido: "sede",
    descripcion: "Gestión integral de una sucursal: checklists (firma), incidencias, turnos, stock, mermas y facturación de su sede.",
  },
  {
    rol: "supervisor",
    nombre: "Supervisor de Turno",
    alcanceSugerido: "sede",
    descripcion: "Operación diaria en piso: checklists, incidencias, reclamos, bitácora, turnos, surtido de barra y merma operativa.",
  },
  {
    rol: "inventario_compras",
    nombre: "Jefe de Caramelería / Compras",
    alcanceSugerido: "sede",
    descripcion: "Control de caramelería, movimientos y tránsito, conteo físico, recetas BOM, mermas/Food Cost y órdenes de compra.",
  },
  {
    rol: "tecnico",
    nombre: "Técnico de Proyección y Mtto",
    alcanceSugerido: "sede",
    descripcion: "Equipos de sala, órdenes de trabajo, horómetros/preventivo de proyectores láser y HVAC, e incidencias técnicas.",
  },
  {
    rol: "finanzas_bi",
    nombre: "Analista de Finanzas / BI",
    alcanceSugerido: "corporativo",
    descripcion: "Solo consulta y exportación PDF/Excel en Facturación, Mermas/Costos, Kardex, Compras, Eventos B2B y Checklists.",
  },
  {
    rol: "comercial_b2b",
    nombre: "Ejecutivo Comercial B2B",
    alcanceSugerido: "corporativo",
    descripcion: "Gestión completa de Eventos y Salas B2B (cotizador, disponibilidad, pagos y presupuestos PDF) y consulta de sedes.",
  },
];

export const ROLES_PERFILES_8: readonly Rol[] = PERFILES_PRECONFIGURADOS.map((p) => p.rol);

const TODOS_PERMISOS: Record<string, readonly string[]> = {
  resumen: ["ver", "exportar"],
  checklists: ["ver", "ejecutar", "firmar", "exportar"],
  sedes: ["ver", "crear", "editar"],
  incidencias: ["ver", "crear", "cambiar_estado", "exportar"],
  reclamos: ["ver", "crear", "resolver", "exportar"],
  bitacora: ["ver", "crear", "editar"],
  activos: ["ver", "crear", "editar"],
  ordenes: ["ver", "generar_preventivas", "asignar_tecnico", "cambiar_estado", "completar"],
  preventivo: ["ver", "registrar_horometro", "crear_equipo", "exportar"],
  facturacion: ["ver", "exportar"],
  cartelera: ["ver", "programar", "exportar"],
  eventos: ["ver", "crear", "editar", "aprobar", "exportar"],
  productos: ["ver", "crear", "editar", "exportar"],
  movimientos: ["ver", "crear", "aprobar", "reversar", "conteo_fisico", "exportar"],
  mermas: ["ver", "crear", "cerrar", "editar_recetas", "exportar"],
  compras: ["ver", "crear", "aprobar", "recibir", "exportar"],
  turnos: ["ver", "crear", "cancelar", "exportar"],
  empleados: ["ver", "crear", "editar", "desactivar", "ver_disponibilidad"],
  ingesta_pos: ["ingestar", "sync"],
  usuarios: ["ver", "admin"],
  auditoria: ["ver", "exportar"],
  configuracion: ["ver", "admin"],
};

/** Espejo exacto de PERMISOS_POR_ROL en app/core/permisos.py. */
export const PERMISOS_BASE_ROL: Record<Rol, Record<string, readonly string[]>> = {
  sistema: TODOS_PERMISOS,
  gerente_corporativo: {
    ...TODOS_PERMISOS,
    configuracion: [],
  },
  gerente_sede: {
    resumen: ["ver", "exportar"],
    checklists: ["ver", "ejecutar", "firmar", "exportar"],
    sedes: ["ver"],
    incidencias: ["ver", "crear", "cambiar_estado", "exportar"],
    reclamos: ["ver", "crear", "resolver", "exportar"],
    bitacora: ["ver", "crear", "editar"],
    activos: ["ver"],
    ordenes: ["ver", "asignar_tecnico", "cambiar_estado", "completar"],
    preventivo: ["ver"],
    facturacion: ["ver", "exportar"],
    cartelera: ["ver", "programar", "exportar"],
    eventos: ["ver", "crear", "editar", "exportar"],
    productos: ["ver", "crear", "editar", "exportar"],
    movimientos: ["ver", "crear", "conteo_fisico", "exportar"],
    mermas: ["ver", "crear", "cerrar", "exportar"],
    compras: ["ver", "crear", "recibir", "exportar"],
    turnos: ["ver", "crear", "cancelar", "exportar"],
    empleados: ["ver", "ver_disponibilidad"],
    ingesta_pos: [],
    usuarios: [],
    configuracion: [],
  },
  supervisor: {
    resumen: ["ver"],
    checklists: ["ver", "ejecutar"],
    sedes: ["ver"],
    incidencias: ["ver", "crear", "cambiar_estado"],
    reclamos: ["ver", "crear"],
    bitacora: ["ver", "crear"],
    activos: ["ver"],
    ordenes: ["ver", "generar_preventivas", "asignar_tecnico", "cambiar_estado", "completar"],
    preventivo: [],
    facturacion: [],
    cartelera: ["ver"],
    eventos: ["ver"],
    productos: ["ver"],
    movimientos: ["ver", "crear"],
    mermas: ["ver", "crear"],
    compras: [],
    turnos: ["ver", "crear", "cancelar"],
    empleados: ["ver", "ver_disponibilidad"],
    ingesta_pos: [],
    usuarios: [],
    configuracion: [],
  },
  inventario_compras: {
    resumen: ["ver"],
    checklists: [],
    sedes: ["ver"],
    incidencias: ["ver"],
    reclamos: [],
    bitacora: [],
    activos: [],
    ordenes: [],
    preventivo: [],
    facturacion: [],
    eventos: [],
    productos: ["ver", "crear", "editar", "exportar"],
    movimientos: ["ver", "crear", "aprobar", "reversar", "conteo_fisico", "exportar"],
    mermas: ["ver", "crear", "cerrar", "editar_recetas", "exportar"],
    compras: ["ver", "crear", "aprobar", "recibir", "exportar"],
    turnos: [],
    empleados: ["ver"],
    ingesta_pos: ["ingestar", "sync"],
    usuarios: [],
    configuracion: [],
  },
  tecnico: {
    resumen: ["ver"],
    checklists: [],
    sedes: ["ver"],
    incidencias: ["ver", "cambiar_estado"],
    reclamos: [],
    bitacora: ["ver", "crear"],
    activos: ["ver", "crear", "editar"],
    ordenes: ["ver", "cambiar_estado", "completar"],
    preventivo: ["ver", "registrar_horometro", "crear_equipo", "exportar"],
    facturacion: [],
    eventos: [],
    productos: ["ver"],
    movimientos: ["ver"],
    mermas: [],
    compras: [],
    turnos: ["ver"],
    empleados: ["ver"],
    ingesta_pos: [],
    usuarios: [],
    configuracion: [],
  },
  finanzas_bi: {
    resumen: ["ver", "exportar"],
    checklists: ["ver", "exportar"],
    sedes: ["ver"],
    incidencias: ["ver", "exportar"],
    reclamos: ["ver", "exportar"],
    bitacora: ["ver"],
    activos: [],
    ordenes: ["ver"],
    preventivo: ["ver"],
    facturacion: ["ver", "exportar"],
    cartelera: ["ver", "exportar"],
    eventos: ["ver", "exportar"],
    productos: ["ver", "exportar"],
    movimientos: ["ver", "exportar"],
    mermas: ["ver", "exportar"],
    compras: ["ver", "exportar"],
    turnos: ["ver"],
    empleados: ["ver"],
    ingesta_pos: [],
    usuarios: [],
    auditoria: ["ver", "exportar"],
    configuracion: [],
  },
  comercial_b2b: {
    resumen: ["ver"],
    checklists: [],
    sedes: ["ver"],
    incidencias: [],
    reclamos: [],
    bitacora: [],
    activos: [],
    ordenes: [],
    preventivo: [],
    facturacion: ["ver"],
    cartelera: ["ver"],
    eventos: ["ver", "crear", "editar", "aprobar", "exportar"],
    productos: [],
    movimientos: [],
    mermas: [],
    compras: [],
    turnos: [],
    empleados: ["ver"],
    ingesta_pos: [],
    usuarios: [],
    configuracion: [],
  },
  gerente: TODOS_PERMISOS,
  acomodador: {
    resumen: [],
    checklists: [],
    sedes: ["ver"],
    incidencias: ["ver", "crear"],
    reclamos: [],
    bitacora: [],
    activos: ["ver"],
    ordenes: ["ver"],
    preventivo: [],
    facturacion: [],
    eventos: [],
    productos: ["ver"],
    movimientos: ["ver"],
    mermas: [],
    compras: [],
    turnos: ["ver"],
    empleados: ["ver"],
    ingesta_pos: [],
    usuarios: [],
    configuracion: [],
  },
};

export function obtenerPerfilMeta(rol: Rol): PerfilPreconfigurado | undefined {
  return PERFILES_PRECONFIGURADOS.find((p) => p.rol === rol);
}

export function resumenModulosDeRol(rol: Rol): { modulo: string; label: string; acciones: readonly string[] }[] {
  const mapa = PERMISOS_BASE_ROL[rol] ?? {};
  return Object.entries(mapa)
    .filter(([modulo, acciones]) => acciones.length > 0 && (FEATURE_MANTENIMIENTO || !MODULOS_MANTENIMIENTO.has(modulo)))
    .map(([modulo, acciones]) => ({
      modulo,
      label: MODULO_LABEL[modulo] ?? modulo,
      acciones,
    }));
}

export function tienePermisoBase(rol: Rol, modulo: string, accion: string): boolean {
  const acciones = PERMISOS_BASE_ROL[rol]?.[modulo];
  return Array.isArray(acciones) && acciones.includes(accion);
}

/** Calcula los overrides mínimos respecto al rol base a partir del mapa de checkboxes efectivos. */
export function calcularOverridesDesdeMapa(
  rol: Rol,
  catalogo: CatalogoPermisos,
  efectivos: Record<string, boolean>,
): PermisoOverride[] {
  const result: PermisoOverride[] = [];
  for (const [modulo, acciones] of Object.entries(catalogo)) {
    for (const accion of acciones) {
      const key = `${modulo}:${accion}`;
      const base = tienePermisoBase(rol, modulo, accion);
      const actual = Boolean(efectivos[key]);
      if (actual !== base) {
        result.push({ modulo, accion, permitido: actual });
      }
    }
  }
  return result;
}
