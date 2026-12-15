"use client";

import { useMemo } from "react";

import { ESTADO_ORDEN_LABEL, TIPO_ACTIVO_LABEL } from "@/lib/format";
import type { Activo, EstadoOrdenTrabajo } from "@/types";

interface FiltrosOrdenesProps {
  estado: EstadoOrdenTrabajo | null;
  activoId: number | null;
  activos: Activo[];
  salaPorId: Map<number, string>;
  sedePorSalaId?: Map<number, string>;
  total: number | null;
  onEstadoChange: (estado: EstadoOrdenTrabajo | null) => void;
  onActivoChange: (activoId: number | null) => void;
  onLimpiar?: () => void;
}

const OPCIONES_ESTADO: { valor: EstadoOrdenTrabajo | null; etiqueta: string }[] = [
  { valor: null, etiqueta: "Todas" },
  { valor: "pendiente", etiqueta: ESTADO_ORDEN_LABEL.pendiente },
  { valor: "asignada", etiqueta: ESTADO_ORDEN_LABEL.asignada },
  { valor: "en_proceso", etiqueta: ESTADO_ORDEN_LABEL.en_proceso },
  { valor: "completada", etiqueta: ESTADO_ORDEN_LABEL.completada },
  { valor: "cancelada", etiqueta: ESTADO_ORDEN_LABEL.cancelada },
];

export function FiltrosOrdenes({
  estado,
  activoId,
  activos,
  salaPorId,
  sedePorSalaId,
  total,
  onEstadoChange,
  onActivoChange,
  onLimpiar,
}: FiltrosOrdenesProps) {
  const activosPorSede = useMemo(() => {
    const grupos = new Map<string, Activo[]>();
    for (const item of activos) {
      const grupo = sedePorSalaId?.get(item.sala_id) ?? "Circuitos y salas";
      const lista = grupos.get(grupo);
      if (lista) lista.push(item);
      else grupos.set(grupo, [item]);
    }
    return Array.from(grupos.entries()).sort((a, b) => a[0].localeCompare(b[0], "es"));
  }, [activos, sedePorSalaId]);

  const hayFiltros = estado !== null || activoId !== null;

  return (
    <div className="flex flex-col gap-3 border-b border-subtle pb-4 lg:flex-row lg:items-end">
      <div>
        <label htmlFor="filtro-orden-estado" className="mb-1 block text-small font-semibold text-heading">
          Estado
        </label>
        <select
          id="filtro-orden-estado"
          value={estado ?? ""}
          onChange={(event) =>
            onEstadoChange(event.target.value ? (event.target.value as EstadoOrdenTrabajo) : null)
          }
          className="min-w-44 rounded-sm border border-subtle bg-surface px-3 py-2 text-body text-heading"
        >
          {OPCIONES_ESTADO.map((opcion) => (
            <option key={opcion.etiqueta} value={opcion.valor ?? ""}>
              {opcion.etiqueta}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor="filtro-orden-activo" className="mb-1 block text-small font-semibold text-heading">
          Equipo de sala
        </label>
        <select
          id="filtro-orden-activo"
          value={activoId ?? ""}
          onChange={(event) => onActivoChange(event.target.value ? Number(event.target.value) : null)}
          className="min-w-64 rounded-sm border border-subtle bg-surface px-3 py-2 text-body text-heading"
        >
          <option value="">Todos los equipos</option>
          {activosPorSede.map(([sedeLabel, lista]) => (
            <optgroup key={sedeLabel} label={sedeLabel}>
              {lista.map((item) => {
                const sala = salaPorId.get(item.sala_id) ?? `Sala #${item.sala_id}`;
                return (
                  <option key={item.id} value={item.id}>
                    {sala} · {TIPO_ACTIVO_LABEL[item.tipo]} ({item.modelo})
                  </option>
                );
              })}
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

      <p className="text-small lg:ml-auto" aria-live="polite">
        {total === null ? (
          ""
        ) : (
          <>
            <span className="tabular-nums font-semibold text-heading">{total}</span>{" "}
            {total === 1 ? "orden" : "órdenes"}
          </>
        )}
      </p>
    </div>
  );
}
