import type { IncidenciaEstadoConfig } from "@/types";

export const COLORES_ESTADO_OPCIONES: { value: string; label: string }[] = [
  { value: "danger", label: "Rojo / Alerta" },
  { value: "warning", label: "Ámbar / Proceso" },
  { value: "secondary", label: "Borgoña / Taller" },
  { value: "amber", label: "Naranja / Espera" },
  { value: "success", label: "Verde / Cierre" },
  { value: "crimson", label: "Carmesí / Marca" },
];

export function getEstadoBadgeClass(color?: string | null, codigo?: string): string {
  const key = (color || "").toLowerCase();
  if (key === "success" || codigo === "cerrada") {
    return "border-success/40 bg-success/10 text-success";
  }
  if (key === "warning" || key === "amber" || codigo === "en_proceso" || codigo === "espera_repuesto") {
    return "border-warning/40 bg-warning/10 text-warning";
  }
  if (key === "danger" || codigo === "abierta") {
    return "border-danger/40 bg-danger/10 text-danger";
  }
  if (key === "crimson") {
    return "border-primary/40 bg-primary/10 text-primary-ink";
  }
  return "border-subtle bg-page text-heading";
}

export function getEstadoDotClass(color?: string | null, codigo?: string): string {
  const key = (color || "").toLowerCase();
  if (key === "success" || codigo === "cerrada") return "bg-success";
  if (key === "warning" || key === "amber" || codigo === "en_proceso" || codigo === "espera_repuesto") {
    return "bg-warning";
  }
  if (key === "danger" || codigo === "abierta") return "bg-danger";
  if (key === "crimson") return "bg-primary";
  return "bg-secondary";
}

export function resolverEstadoMeta(
  codigo: string,
  estados: IncidenciaEstadoConfig[],
  fallbackNombre?: string | null,
  fallbackColor?: string | null,
  fallbackCierre?: boolean,
): { nombre: string; color: string; esCierre: boolean } {
  const found = estados.find((e) => e.codigo === codigo);
  if (found) {
    return { nombre: found.nombre, color: found.color, esCierre: found.es_cierre };
  }
  const defaultName =
    fallbackNombre ||
    (codigo === "abierta"
      ? "Abierta"
      : codigo === "en_proceso"
        ? "En diagnóstico"
        : codigo === "cerrada"
          ? "Cerrada"
          : codigo.replace(/_/g, " "));
  return {
    nombre: defaultName,
    color: fallbackColor || (codigo === "cerrada" ? "success" : codigo === "abierta" ? "danger" : "warning"),
    esCierre: Boolean(fallbackCierre ?? codigo === "cerrada"),
  };
}
