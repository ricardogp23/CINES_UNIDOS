"use client";

import { useSedeActiva } from "@/context/SedeContext";
import { CATEGORIA_LABEL } from "@/lib/format";
import type { CategoriaProducto, Sede } from "@/types";

interface FiltrosProductosProps {
  cineId: number | null;
  sedes: Sede[];
  categoria: CategoriaProducto | null;
  busqueda: string;
  soloBajoStock: boolean;
  total: number | null;
  mostrados?: number;
  onCineChange: (cineId: number | null) => void;
  onCategoriaChange: (categoria: CategoriaProducto | null) => void;
  onBusquedaChange: (valor: string) => void;
  onSoloBajoStockChange: (valor: boolean) => void;
}

const OPCIONES_CATEGORIA: { valor: CategoriaProducto | null; etiqueta: string }[] = [
  { valor: null, etiqueta: "Todas las categorías" },
  { valor: "combo", etiqueta: CATEGORIA_LABEL.combo },
  { valor: "cotufas", etiqueta: CATEGORIA_LABEL.cotufas },
  { valor: "bebida", etiqueta: CATEGORIA_LABEL.bebida },
  { valor: "golosina", etiqueta: CATEGORIA_LABEL.golosina },
  { valor: "salado", etiqueta: CATEGORIA_LABEL.salado },
  { valor: "comida", etiqueta: CATEGORIA_LABEL.comida },
];

export function FiltrosProductos({
  cineId,
  sedes,
  categoria,
  busqueda,
  soloBajoStock,
  total,
  mostrados,
  onCineChange,
  onCategoriaChange,
  onBusquedaChange,
  onSoloBajoStockChange,
}: FiltrosProductosProps) {
  const { esCorporativo } = useSedeActiva();
  const hayFiltros = Boolean(
    (esCorporativo && cineId) || categoria || busqueda.trim() || soloBajoStock,
  );

  function limpiarTodo() {
    if (esCorporativo) onCineChange(null);
    onCategoriaChange(null);
    onBusquedaChange("");
    onSoloBajoStockChange(false);
  }

  return (
    <div className="space-y-3 border-b border-subtle pb-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
        {esCorporativo && (
          <div>
            <label htmlFor="filtro-prod-sede" className="mb-1 block text-small font-semibold text-heading">
              Sede
            </label>
            <select
              id="filtro-prod-sede"
              value={cineId ?? ""}
              onChange={(event) => onCineChange(event.target.value ? Number(event.target.value) : null)}
              className="min-w-52 rounded-sm border border-subtle bg-surface px-3 py-2 text-body text-heading"
            >
              <option value="">Todas las sedes ({sedes.length})</option>
              {sedes.map((sede) => (
                <option key={sede.id} value={sede.id}>
                  {sede.nombre} ({sede.ciudad})
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label htmlFor="filtro-prod-categoria" className="mb-1 block text-small font-semibold text-heading">
            Categoría
          </label>
          <select
            id="filtro-prod-categoria"
            value={categoria ?? ""}
            onChange={(event) =>
              onCategoriaChange(
                event.target.value ? (event.target.value as CategoriaProducto) : null,
              )
            }
            className="min-w-44 rounded-sm border border-subtle bg-surface px-3 py-2 text-body text-heading"
          >
            {OPCIONES_CATEGORIA.map((opcion) => (
              <option key={opcion.etiqueta} value={opcion.valor ?? ""}>
                {opcion.etiqueta}
              </option>
            ))}
          </select>
        </div>

        <div className="flex-1">
          <label htmlFor="filtro-prod-busqueda" className="mb-1 block text-small font-semibold text-heading">
            Buscar producto
          </label>
          <input
            id="filtro-prod-busqueda"
            type="search"
            value={busqueda}
            onChange={(event) => onBusquedaChange(event.target.value)}
            placeholder="Combo, cotufas, bebida…"
            className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body text-heading"
          />
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 rounded-sm border border-subtle bg-surface px-3 py-2 text-small font-semibold text-heading">
          <input
            type="checkbox"
            checked={soloBajoStock}
            onChange={(event) => onSoloBajoStockChange(event.target.checked)}
            className="h-4 w-4 accent-primary"
          />
          Solo bajo stock
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          {hayFiltros && (
            <button
              type="button"
              onClick={limpiarTodo}
              className="rounded-sm border border-subtle bg-surface px-3 py-1.5 text-small font-semibold text-heading transition-colors hover:bg-page"
            >
              Limpiar filtros
            </button>
          )}
        </div>

        <p className="text-small" aria-live="polite">
          {total === null ? (
            ""
          ) : mostrados !== undefined && mostrados < total ? (
            <>
              Mostrando{" "}
              <span className="tabular-nums font-semibold text-heading">
                {mostrados.toLocaleString("es-VE")}
              </span>{" "}
              de{" "}
              <span className="tabular-nums font-semibold text-heading">
                {total.toLocaleString("es-VE")}
              </span>{" "}
              productos
            </>
          ) : (
            <>
              <span className="tabular-nums font-semibold text-heading">
                {total.toLocaleString("es-VE")}
              </span>{" "}
              {total === 1 ? "producto" : "productos"}
            </>
          )}
        </p>
      </div>
    </div>
  );
}
