/**
 * Feature flags de módulos en frontend (Cines Unidos Operaciones).
 *
 * El módulo de Mantenimiento (/activos, /ordenes, /preventivo) queda omitido
 * del sistema sin borrar su código ni sus endpoints backend hasta su rediseño.
 * Para reactivarlo en cualquier entorno basta definir:
 *   NEXT_PUBLIC_ENABLE_MANTENIMIENTO=true
 */
export const FEATURE_MANTENIMIENTO =
  process.env.NEXT_PUBLIC_ENABLE_MANTENIMIENTO === "true";

export const MODULOS_MANTENIMIENTO = new Set(["activos", "ordenes", "preventivo"]);
