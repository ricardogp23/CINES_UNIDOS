"use client";

import { useMemo } from "react";

import { TIPO_ACTIVO_LABEL } from "@/lib/format";
import type { Sala, Sede, TipoActivo } from "@/types";

interface FiltrosActivosProps {
  tipo: TipoActivo | null;
  salaId: number | null;
  salas: Sala[];
  sedes: Sede[];
  total: number | null;
  onTipoChange: (tipo: TipoActivo | null) => void;
  onSalaChange: (salaId: number | null) => void;
  onLimpiar?: () => void;
}

const OPCIONES_TIPO: { valor: TipoActivo | null; etiqueta: string }[] = [
  { valor: null, etiqueta: "Todos" },
  { valor: "proyector", etiqueta: TIPO_ACTIVO_LABEL.proyector },
  { valor: "sonido", etiqueta: TIPO_ACTIVO_LABEL.sonido },
  { valor: "refrigeracion", etiqueta: TIPO_ACTIVO_LABEL.refrigeracion },
];

export function FiltrosActivos({
  tipo,
  salaId,
  salas,
  sedes,
  total,
  onTipoChange,
  onSalaChange,
  onLimpiar,
}: FiltrosActivosProps) {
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

  const hayFiltros = tipo !== null || salaId !== null;

  return (
    <div className="flex flex-col gap-3 border-b border-subtle pb-4 md:flex-row md:items-end">
      <fieldset>
        <legend className="mb-1 text-small font-semibold text-heading">Tipo de equipo</legend>
        <div className="inline-flex overflow-hidden rounded-sm border border-subtle bg-surface">
          {OPCIONES_TIPO.map((opcion) => {
            const activo = tipo === opcion.valor;
            return (
              <button
                key={opcion.etiqueta}
                type="button"
                aria-pressed={activo}
                onClick={() => onTipoChange(opcion.valor)}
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
        <label htmlFor="filtro-activo-sala" className="mb-1 block text-small font-semibold text-heading">
          Sede y sala
        </label>
        <select
          id="filtro-activo-sala"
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
            {total === 1 ? "equipo" : "equipos"}
          </>
        )}
      </p>
    </div>
  );
}
