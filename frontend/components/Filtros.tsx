"use client";

import { useMemo } from "react";

import { ESTADO_LABEL } from "@/lib/format";
import type { EstadoIncidencia, Sala, Sede } from "@/types";

interface FiltrosProps {
  estado: EstadoIncidencia | null;
  salaId: number | null;
  salas: Sala[];
  sedes: Sede[];
  total: number | null;
  onEstadoChange: (estado: EstadoIncidencia | null) => void;
  onSalaChange: (salaId: number | null) => void;
  onLimpiar?: () => void;
}

const OPCIONES: { valor: EstadoIncidencia | null; etiqueta: string }[] = [
  { valor: null, etiqueta: "Todas" },
  { valor: "abierta", etiqueta: ESTADO_LABEL.abierta },
  { valor: "en_proceso", etiqueta: ESTADO_LABEL.en_proceso },
  { valor: "cerrada", etiqueta: ESTADO_LABEL.cerrada },
];

export function Filtros({
  estado,
  salaId,
  salas,
  sedes,
  total,
  onEstadoChange,
  onSalaChange,
  onLimpiar,
}: FiltrosProps) {
  const salasPorSede = useMemo(() => {
    const sedeNombre = new Map(sedes.map((s) => [s.id, s.nombre]));
    const grupos = new Map<string, Sala[]>();
    for (const sala of salas) {
      const grupo = sala.sede_nombre ?? sedeNombre.get(sala.cine_id) ?? `Sede #${sala.cine_id}`;
      const lista = grupos.get(grupo);
      if (lista) lista.push(sala);
      else grupos.set(grupo, [sala]);
    }
    return Array.from(grupos.entries()).sort((a, b) => a[0].localeCompare(b[0], "es"));
  }, [salas, sedes]);

  const hayFiltros = estado !== null || salaId !== null;

  return (
    <div className="flex flex-col gap-3 border-b border-subtle pb-4 md:flex-row md:items-end">
      <fieldset>
        <legend className="mb-1 text-small font-semibold text-heading">Estado</legend>
        <div className="inline-flex overflow-hidden rounded-sm border border-subtle bg-surface">
          {OPCIONES.map((opcion) => {
            const activo = estado === opcion.valor;
            return (
              <button
                key={opcion.etiqueta}
                type="button"
                aria-pressed={activo}
                onClick={() => onEstadoChange(opcion.valor)}
                className={`border-r border-subtle px-3 py-2 text-small font-semibold transition-colors last:border-r-0 ${
                  activo ? "bg-secondary text-inverse" : "text-body hover:bg-page"
                }`}
              >
                {opcion.etiqueta}
              </button>
            );
          })}
        </div>
      </fieldset>

      <div>
        <label htmlFor="filtro-sala" className="mb-1 block text-small font-semibold text-heading">
          Sede y sala
        </label>
        <select
          id="filtro-sala"
          value={salaId ?? ""}
          onChange={(event) => onSalaChange(event.target.value ? Number(event.target.value) : null)}
          className="min-w-56 rounded-sm border border-subtle bg-surface px-3 py-2 text-body text-heading"
        >
          <option value="">Todas las salas</option>
          {salasPorSede.map(([sedeLabel, lista]) => (
            <optgroup key={sedeLabel} label={sedeLabel}>
              {lista.map((sala) => (
                <option key={sala.id} value={sala.id}>
                  {sedeLabel} · {sala.nombre}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>

      {hayFiltros && onLimpiar && (
        <button
          type="button"
          onClick={onLimpiar}
          className="rounded-sm border border-subtle bg-surface px-3 py-2 text-small font-semibold text-heading transition-colors hover:bg-page"
        >
          Limpiar filtros
        </button>
      )}

      <p className="text-small md:ml-auto" aria-live="polite">
        {total === null ? (
          ""
        ) : (
          <>
            <span className="tabular-nums font-semibold text-heading">{total}</span>{" "}
            {total === 1 ? "incidencia" : "incidencias"}
          </>
        )}
      </p>
    </div>
  );
}
