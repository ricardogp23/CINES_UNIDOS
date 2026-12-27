import Link from "next/link";

import type { Sede } from "@/types";

interface SedeCardProps {
  sede: Sede;
  onVerDetalle: (sede: Sede) => void;
}

export function SedeCard({ sede, onVerDetalle }: SedeCardProps) {
  return (
    <article className="group relative flex flex-col overflow-hidden rounded-md border border-subtle bg-surface transition-colors duration-150 hover:border-primary focus-within:border-primary focus-within:ring-2 focus-within:ring-primary-ink">
      <div className="relative h-48 w-full overflow-hidden bg-secondary">
        {sede.foto_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={sede.foto_url}
            alt={`Sede Cines Unidos ${sede.nombre}`}
            loading="lazy"
            className="h-full w-full object-cover object-top"
          />
        ) : (
          <div className="flex h-full items-center justify-center text-small font-semibold text-inverse">
            Cines Unidos · {sede.nombre}
          </div>
        )}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/55 to-transparent"
        />
        <span className="absolute left-3 top-3 rounded-sm bg-secondary px-2 py-0.5 text-small font-semibold text-inverse">
          {sede.ciudad}
        </span>
        <span
          className={`absolute right-3 top-3 rounded-sm px-2 py-0.5 text-small font-semibold text-inverse ${
            sede.activo ? "bg-success" : "bg-danger"
          }`}
        >
          {sede.activo ? "✓ Activa" : "✕ Inactiva"}
        </span>
      </div>

      <div className="flex flex-1 flex-col gap-3 p-4">
        <div>
          <div className="flex items-start justify-between gap-2">
            <h2 className="text-h2 text-heading">
              <button
                type="button"
                onClick={() => onVerDetalle(sede)}
                className="text-left transition-colors after:absolute after:inset-0 hover:text-primary-ink focus-visible:outline-none"
              >
                {sede.nombre}
              </button>
            </h2>
            {sede.codigo_externo && (
              <span className="relative z-10 rounded-sm border border-subtle bg-page px-2 py-0.5 text-small font-semibold tabular-nums text-body">
                #{sede.codigo_externo}
              </span>
            )}
          </div>
          {sede.direccion && (
            <p className="mt-1 line-clamp-2 text-small text-body">{sede.direccion}</p>
          )}
        </div>

        <dl className="grid grid-cols-2 gap-2 border-y border-subtle py-2 text-small">
          <div>
            <dt className="text-body">Salas activas</dt>
            <dd className="font-semibold tabular-nums text-heading">{sede.total_salas}</dd>
          </div>
          <div>
            <dt className="text-body">Caramelería</dt>
            <dd className="font-semibold tabular-nums text-heading">
              {sede.total_productos} prod.
            </dd>
          </div>
        </dl>

        <div className="relative z-10 mt-auto flex flex-wrap gap-2">
          <Link
            href={`/productos?cine_id=${sede.id}`}
            className="flex-1 rounded-sm bg-primary px-3 py-2 text-center text-small font-semibold text-inverse transition-colors hover:bg-secondary"
          >
            Caramelería
          </Link>
          <Link
            href={`/turnos?cine_id=${sede.id}`}
            className="rounded-sm border border-subtle bg-surface px-3 py-2 text-small font-semibold text-heading transition-colors hover:border-primary hover:text-primary-ink"
          >
            Turnos
          </Link>
        </div>
      </div>
    </article>
  );
}
