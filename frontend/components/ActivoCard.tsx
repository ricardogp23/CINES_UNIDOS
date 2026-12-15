import Link from "next/link";

import {
  clasificarMantenimiento,
  formatFecha,
  TIPO_ACTIVO_LABEL,
  type AlertaMantenimiento,
} from "@/lib/format";
import type { Activo } from "@/types";

interface ActivoCardProps {
  activo: Activo;
  salaNombre: string;
}

const BADGE_MTTO: Record<AlertaMantenimiento, { icono: string; texto: string; clase: string }> = {
  vencido: {
    icono: "⚠",
    texto: "Mantenimiento vencido",
    clase: "border-danger text-danger",
  },
  proximo: {
    icono: "●",
    texto: "Próximo (≤ 7 días)",
    clase: "border-warning text-warning",
  },
  ok: {
    icono: "✓",
    texto: "Al día",
    clase: "border-success text-success",
  },
  sin_fecha: {
    icono: "◆",
    texto: "Sin fecha programada",
    clase: "border-subtle text-body",
  },
};

export function ActivoCard({ activo, salaNombre }: ActivoCardProps) {
  const alerta = clasificarMantenimiento(activo.proximo_mantenimiento);
  const badge = BADGE_MTTO[alerta];

  return (
    <li className="grid gap-3 border-b border-subtle px-4 py-4 last:border-b-0 sm:grid-cols-[10rem_1fr_auto] sm:items-center sm:gap-6">
      <div>
        <p className="font-semibold text-heading">{salaNombre}</p>
        <p className="text-small tabular-nums">
          #{activo.id} · {TIPO_ACTIVO_LABEL[activo.tipo]}
        </p>
      </div>

      <div className="min-w-0">
        <p className="font-semibold text-heading">{activo.modelo}</p>
        <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-small">
          <span>
            Horas de uso:{" "}
            <strong className="tabular-nums text-heading">{activo.horas_uso.toLocaleString("es-VE")} h</strong>
          </span>
          <span>
            Próximo mtto.:{" "}
            <strong className="tabular-nums text-heading">
              {activo.proximo_mantenimiento ? formatFecha(activo.proximo_mantenimiento) : "sin dato"}
            </strong>
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 sm:flex-col sm:items-end">
        <span
          className={`inline-flex items-center gap-1 whitespace-nowrap rounded-sm border bg-surface px-2 py-0.5 text-small font-semibold ${badge.clase}`}
        >
          <span aria-hidden="true">{badge.icono}</span>
          {badge.texto}
        </span>

        <Link
          href={`/ordenes?activo_id=${activo.id}`}
          className="rounded-sm border border-primary px-3 py-1.5 text-small font-semibold text-primary hover:bg-primary hover:text-inverse"
        >
          Ver órdenes
        </Link>
      </div>
    </li>
  );
}
