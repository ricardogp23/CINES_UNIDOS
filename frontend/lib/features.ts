/**
 * Feature flags de módulos en frontend (Cines Unidos Operaciones).
 *
 * Módulos omitidos temporalmente sin borrar su código ni sus endpoints backend:
 * - Mantenimiento (/activos, /ordenes, /preventivo): NEXT_PUBLIC_ENABLE_MANTENIMIENTO=true
 * - Reclamos, Reembolsos y Cortesías (/reclamos):    NEXT_PUBLIC_ENABLE_RECLAMOS=true
 */
export const FEATURE_MANTENIMIENTO =
  process.env.NEXT_PUBLIC_ENABLE_MANTENIMIENTO === "true";

export const FEATURE_RECLAMOS =
  process.env.NEXT_PUBLIC_ENABLE_RECLAMOS === "true";

export const MODULOS_MANTENIMIENTO = new Set(["activos", "ordenes", "preventivo"]);
export const MODULOS_RECLAMOS = new Set(["reclamos"]);

export function isModuloHabilitado(modulo: string): boolean {
  if (!FEATURE_MANTENIMIENTO && MODULOS_MANTENIMIENTO.has(modulo)) return false;
  if (!FEATURE_RECLAMOS && MODULOS_RECLAMOS.has(modulo)) return false;
  return true;
}
