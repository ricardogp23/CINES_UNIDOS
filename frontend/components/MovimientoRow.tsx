import { formatFecha, TIPO_MOVIMIENTO_LABEL } from "@/lib/format";
import type { Movimiento, TipoMovimiento } from "@/types";

interface MovimientoRowProps {
  movimiento: Movimiento;
  productoNombre: string;
  sedeNombre: string;
  empleadoNombre: string;
}

const ESTILO_TIPO: Record<TipoMovimiento, { icono: string; clase: string; signo: string }> = {
  entrada: { icono: "▲", clase: "border-success text-success", signo: "+" },
  salida: { icono: "▼", clase: "border-secondary text-secondary-ink", signo: "-" },
  merma: { icono: "✕", clase: "border-danger text-danger", signo: "-" },
  consumo_interno: { icono: "◆", clase: "border-warning text-warning", signo: "-" },
};

export function MovimientoRow({
  movimiento,
  productoNombre,
  sedeNombre,
  empleadoNombre,
}: MovimientoRowProps) {
  const estilo = ESTILO_TIPO[movimiento.tipo];

  return (
    <tr className="border-b border-subtle last:border-b-0 hover:bg-page">
      <td className="px-4 py-3 font-semibold text-heading">
        {productoNombre}
        <span className="ml-2 text-small font-normal text-body tabular-nums">#{movimiento.id}</span>
      </td>
      <td className="px-4 py-3">
        <span className="inline-flex items-center rounded-sm border border-subtle bg-page px-2 py-0.5 text-small font-semibold text-heading">
          {sedeNombre}
        </span>
      </td>
      <td className="px-4 py-3">
        <span
          className={`inline-flex items-center gap-1 whitespace-nowrap rounded-sm border bg-surface px-2 py-0.5 text-small font-semibold ${estilo.clase}`}
        >
          <span aria-hidden="true">{estilo.icono}</span>
          {TIPO_MOVIMIENTO_LABEL[movimiento.tipo]}
        </span>
      </td>
      <td className="px-4 py-3 text-right font-semibold tabular-nums text-heading">
        {estilo.signo}
        {movimiento.cantidad.toLocaleString("es-VE")}
      </td>
      <td className="px-4 py-3 text-body">{empleadoNombre}</td>
      <td className="px-4 py-3 text-right text-small tabular-nums text-body">
        {formatFecha(movimiento.created_at)}
      </td>
    </tr>
  );
}
