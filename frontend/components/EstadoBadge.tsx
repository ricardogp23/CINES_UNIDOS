import { ESTADO_LABEL } from "@/lib/format";
import type { EstadoIncidencia } from "@/types";

/** Estado comunicado con forma + texto + color (no solo color). */
const ESTILO: Record<EstadoIncidencia, { icono: string; clase: string }> = {
  abierta: { icono: "●", clase: "border-warning text-warning" },
  en_proceso: { icono: "◐", clase: "border-primary text-primary-ink" },
  cerrada: { icono: "✓", clase: "border-success text-success" },
};

export function EstadoBadge({ estado }: { estado: EstadoIncidencia }) {
  const { icono, clase } = ESTILO[estado];
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-sm border bg-surface px-2 py-0.5 text-small font-semibold ${clase}`}
    >
      <span aria-hidden="true">{icono}</span>
      {ESTADO_LABEL[estado]}
    </span>
  );
}
