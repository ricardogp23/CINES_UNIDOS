import Link from "next/link";

import {
  ESTADO_ORDEN_LABEL,
  formatFecha,
  TRANSICIONES_ORDEN,
} from "@/lib/format";
import type { EstadoOrdenTrabajo, OrdenTrabajo } from "@/types";

interface OrdenCardProps {
  orden: OrdenTrabajo;
  activoEtiqueta: string;
  tecnicoNombre: string | null;
  puedeGestionar: boolean;
  esTecnico: boolean;
  usuarioId: number;
  enProceso: boolean;
  onAbrirAsignar: (orden: OrdenTrabajo) => void;
  onCambiarEstado: (orden: OrdenTrabajo, nuevoEstado: EstadoOrdenTrabajo) => void;
}

const ESTILO_ESTADO: Record<EstadoOrdenTrabajo, { icono: string; clase: string }> = {
  pendiente: { icono: "●", clase: "border-warning text-warning" },
  asignada: { icono: "◆", clase: "border-secondary text-secondary-ink" },
  en_proceso: { icono: "◐", clase: "border-primary text-primary-ink" },
  completada: { icono: "✓", clase: "border-success text-success" },
  cancelada: { icono: "✕", clase: "border-danger text-danger" },
};

const ACCION_ESTADO_LABEL: Record<EstadoOrdenTrabajo, string> = {
  pendiente: "Marcar pendiente",
  asignada: "Marcar asignada",
  en_proceso: "Iniciar atención",
  completada: "Completar orden",
  cancelada: "Cancelar orden",
};

export function OrdenCard({
  orden,
  activoEtiqueta,
  tecnicoNombre,
  puedeGestionar,
  esTecnico,
  usuarioId,
  enProceso,
  onAbrirAsignar,
  onCambiarEstado,
}: OrdenCardProps) {
  const badge = ESTILO_ESTADO[orden.estado];
  const transiciones = TRANSICIONES_ORDEN[orden.estado];
  const ordenAbierta = orden.estado !== "completada" && orden.estado !== "cancelada";

  const tecnicoPuedeCompletar =
    esTecnico && orden.estado === "en_proceso" && orden.tecnico_id === usuarioId;

  return (
    <li className="grid gap-3 border-b border-subtle px-4 py-4 last:border-b-0 sm:grid-cols-[14rem_1fr_auto] sm:items-start sm:gap-6">
      <div>
        <p className="font-semibold text-heading">{activoEtiqueta}</p>
        <p className="text-small tabular-nums text-body">
          Orden #{orden.id} · {formatFecha(orden.fecha_programada)}
        </p>
        {orden.incidencia_id !== null && (
          <Link
            href={`/incidencias/${orden.incidencia_id}`}
            className="mt-1 inline-flex items-center gap-1 text-small font-semibold tabular-nums text-primary-ink underline decoration-subtle underline-offset-2 transition-colors hover:text-heading"
          >
            Ver incidencia #{orden.incidencia_id}
          </Link>
        )}
      </div>

      <div className="min-w-0">
        <p className="max-w-prose break-words text-body">{orden.descripcion}</p>
        <p className="mt-1 text-small">
          Técnico:{" "}
          <strong className="text-heading">
            {tecnicoNombre ?? (orden.tecnico_id ? `Técnico #${orden.tecnico_id}` : "Sin asignar")}
          </strong>
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 sm:flex-col sm:items-end">
        <span
          className={`inline-flex items-center gap-1 whitespace-nowrap rounded-sm border bg-surface px-2 py-0.5 text-small font-semibold ${badge.clase}`}
        >
          <span aria-hidden="true">{badge.icono}</span>
          {ESTADO_ORDEN_LABEL[orden.estado]}
        </span>

        {puedeGestionar && ordenAbierta && (
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              disabled={enProceso}
              onClick={() => onAbrirAsignar(orden)}
              className="rounded-sm border border-secondary px-3 py-1.5 text-small font-semibold text-secondary-ink transition-colors hover:bg-secondary hover:text-inverse disabled:opacity-60"
            >
              {orden.tecnico_id ? "Reasignar técnico" : "Asignar técnico"}
            </button>

            {transiciones.map((destino) => (
              <button
                key={destino}
                type="button"
                disabled={enProceso}
                onClick={() => onCambiarEstado(orden, destino)}
                className={`rounded-sm border px-3 py-1.5 text-small font-semibold transition-colors disabled:cursor-wait disabled:opacity-60 ${
                  destino === "cancelada"
                    ? "border-danger text-danger hover:bg-danger hover:text-inverse"
                    : "border-primary text-primary-ink hover:bg-primary hover:text-inverse"
                }`}
              >
                {enProceso ? "Guardando…" : ACCION_ESTADO_LABEL[destino]}
              </button>
            ))}
          </div>
        )}

        {!puedeGestionar && tecnicoPuedeCompletar && (
          <button
            type="button"
            disabled={enProceso}
            onClick={() => onCambiarEstado(orden, "completada")}
            className="rounded-sm bg-primary px-3 py-1.5 text-small font-semibold text-inverse transition-colors hover:bg-secondary disabled:cursor-wait disabled:opacity-60"
          >
            {enProceso ? "Guardando…" : "Completar orden"}
          </button>
        )}
      </div>
    </li>
  );
}
