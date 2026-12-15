import type { CatalogoPermisos, PermisoOverride, Rol } from "@/types";

export const MODULO_LABEL: Record<string, string> = {
  incidencias: "Incidencias",
  activos: "Activos",
  ordenes: "Órdenes de trabajo",
  empleados: "Empleados",
  turnos: "Turnos",
  productos: "Productos",
  movimientos: "Movimientos",
  ingesta_pos: "Integración POS",
  usuarios: "Usuarios y permisos",
  sedes: "Sedes",
};

/** Espejo de PERMISOS_POR_ROL en app/core/permisos.py para distinguir "Heredado" vs "Personalizado". */
const PERMISOS_BASE_ROL: Record<Rol, Record<string, readonly string[]>> = {
  gerente: {
    incidencias: ["ver", "crear", "cambiar_estado"],
    activos: ["ver", "crear", "editar"],
    ordenes: ["ver", "generar_preventivas", "asignar_tecnico", "cambiar_estado", "completar"],
    empleados: ["ver", "crear", "editar", "desactivar", "ver_disponibilidad"],
    turnos: ["ver", "crear", "cancelar"],
    productos: ["ver", "crear", "editar"],
    movimientos: ["ver", "crear"],
    ingesta_pos: ["ingestar", "sync"],
    usuarios: ["ver", "admin"],
    sedes: ["ver", "crear", "editar"],
  },
  supervisor: {
    incidencias: ["ver", "crear", "cambiar_estado"],
    activos: ["ver"],
    ordenes: ["ver", "generar_preventivas", "asignar_tecnico", "cambiar_estado", "completar"],
    empleados: ["ver", "ver_disponibilidad"],
    turnos: ["ver", "crear", "cancelar"],
    productos: ["ver"],
    movimientos: ["ver", "crear"],
    ingesta_pos: [],
    usuarios: [],
    sedes: ["ver"],
  },
  tecnico: {
    incidencias: ["ver"],
    activos: ["ver"],
    ordenes: ["ver", "completar"],
    empleados: ["ver"],
    turnos: ["ver"],
    productos: ["ver"],
    movimientos: ["ver"],
    ingesta_pos: [],
    usuarios: [],
    sedes: ["ver"],
  },
  acomodador: {
    incidencias: ["ver", "crear"],
    activos: ["ver"],
    ordenes: ["ver"],
    empleados: ["ver"],
    turnos: ["ver"],
    productos: ["ver"],
    movimientos: ["ver"],
    ingesta_pos: [],
    usuarios: [],
    sedes: ["ver"],
  },
  sistema: {
    incidencias: [],
    activos: [],
    ordenes: [],
    empleados: [],
    turnos: [],
    productos: ["ver"],
    movimientos: ["ver"],
    ingesta_pos: ["ingestar"],
    usuarios: [],
    sedes: ["ver"],
  },
};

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
