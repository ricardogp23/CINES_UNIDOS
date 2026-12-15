import Link from "next/link";

import { EstadoBadge } from "@/components/EstadoBadge";
import { ACCION_ESTADO, formatFecha, SIGUIENTE_ESTADO } from "@/lib/format";
import type { EstadoIncidencia, Incidencia } from "@/types";

interface IncidenciaCardProps {
  incidencia: Incidencia;
  salaNombre: string;
  puedeCambiarEstado: boolean;
  enProceso: boolean;
  onCambiarEstado: (incidencia: Incidencia, siguiente: EstadoIncidencia) => void;
}

export function IncidenciaCard({
  incidencia,
  salaNombre,
  puedeCambiarEstado,
  enProceso,
  onCambiarEstado,
}: IncidenciaCardProps) {
  const estadoBase: EstadoIncidencia =
    incidencia.estado === "abierta" ||
    incidencia.estado === "en_proceso" ||
    incidencia.estado === "cerrada"
      ? incidencia.estado
      : "en_proceso";
  const siguiente = SIGUIENTE_ESTADO[estadoBase];
  const ubicacion =
    incidencia.sede_nombre && incidencia.sala_nombre
      ? `${incidencia.sede_nombre} · ${incidencia.sala_nombre}`
      : salaNombre;
  const totalEventos = incidencia.total_eventos ?? 0;

  return (
    <li className="group relative grid gap-3 border-b border-subtle px-4 py-4 transition-colors last:border-b-0 hover:bg-page sm:grid-cols-[14rem_1fr_auto] sm:items-start sm:gap-6">
      <div className="min-w-0">
        <p className="font-semibold text-heading">
          <Link
            href={`/incidencias/${incidencia.id}`}
            className="transition-colors after:absolute after:inset-0 group-hover:text-primary-ink"
          >
            Ticket #{incidencia.id} · {ubicacion}
          </Link>
        </p>
        <p className="mt-0.5 text-small tabular-nums text-muted">
          {formatFecha(incidencia.created_at)}
        </p>
        {incidencia.empleado_reporta_nombre && (
          <p className="mt-0.5 text-small text-muted">
            Reportó: <span className="font-medium text-body">{incidencia.empleado_reporta_nombre}</span>
          </p>
        )}
      </div>

      <div className="min-w-0">
        <p className="max-w-prose break-words text-body">{incidencia.descripcion}</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-3 text-small text-muted">
          <span className="tabular-nums font-medium text-secondary-ink">
            ◆ {totalEventos} {totalEventos === 1 ? "registro en bitácora" : "registros en bitácora"}
          </span>
          {incidencia.orden_de_trabajo_id !== null && (
            <span>
              · Orden de mantenimiento{" "}
              <strong className="tabular-nums text-heading">#{incidencia.orden_de_trabajo_id}</strong>
            </span>
          )}
        </div>
      </div>

      <div className="relative z-10 flex flex-wrap items-center gap-2 sm:flex-col sm:items-end">
        <EstadoBadge estado={estadoBase} />
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/incidencias/${incidencia.id}`}
            className="rounded-sm border border-subtle bg-surface px-3 py-1.5 text-small font-semibold text-heading transition-colors hover:border-primary hover:text-primary-ink"
          >
            Ver bitácora
          </Link>
          {puedeCambiarEstado && siguiente && (
            <button
              type="button"
              disabled={enProceso}
              onClick={() => onCambiarEstado(incidencia, siguiente)}
              className="rounded-sm border border-primary bg-surface px-3 py-1.5 text-small font-semibold text-primary-ink transition-colors hover:bg-primary hover:text-inverse disabled:cursor-wait disabled:opacity-60"
            >
              {enProceso ? "Guardando…" : ACCION_ESTADO[estadoBase]}
            </button>
          )}
        </div>
      </div>
    </li>
  );
}
