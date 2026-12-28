"use client";

import { useState } from "react";

import { useSedeActiva } from "@/context/SedeContext";
import { TIPO_MOVIMIENTO_LABEL } from "@/lib/format";
import type { Empleado, Producto, Sede, TipoMovimiento } from "@/types";

interface FiltrosMovimientosProps {
  sedeId: number | null;
  productoId: number | null;
  tipo: TipoMovimiento | null;
  empleadoId: number | null;
  fechaDesde: string;
  fechaHasta: string;
  sedes: Sede[];
  productos: Producto[];
  cargandoProductos: boolean;
  empleados: Empleado[];
  total: number | null;
  onSedeChange: (id: number | null) => void;
  onProductoChange: (id: number | null) => void;
  onTipoChange: (tipo: TipoMovimiento | null) => void;
  onEmpleadoChange: (id: number | null) => void;
  onFechaDesdeChange: (valor: string) => void;
  onFechaHastaChange: (valor: string) => void;
  onLimpiar: () => void;
}

const TIPOS: TipoMovimiento[] = ["entrada", "salida", "merma", "consumo_interno"];

export function FiltrosMovimientos({
  sedeId,
  productoId,
  tipo,
  empleadoId,
  fechaDesde,
  fechaHasta,
  sedes,
  productos,
  cargandoProductos,
  empleados,
  total,
  onSedeChange,
  onProductoChange,
  onTipoChange,
  onEmpleadoChange,
  onFechaDesdeChange,
  onFechaHastaChange,
  onLimpiar,
}: FiltrosMovimientosProps) {
  const { esCorporativo } = useSedeActiva();
  const [verMas, setVerMas] = useState(false);

  const secundariosActivos = [tipo, empleadoId, fechaDesde, fechaHasta].filter(Boolean).length;
  const hayFiltros = Boolean((esCorporativo && sedeId) || productoId || secundariosActivos > 0);

  return (
    <div className="space-y-3 border-b border-subtle pb-4">
      <div className="flex flex-wrap items-end gap-3">
        {esCorporativo && (
          <div>
            <label htmlFor="f-mov-sede" className="mb-1 block text-small font-semibold text-heading">
              Sede
            </label>
            <select
              id="f-mov-sede"
              value={sedeId ?? ""}
              onChange={(event) => onSedeChange(event.target.value ? Number(event.target.value) : null)}
              className="min-w-48 rounded-sm border border-subtle bg-surface px-3 py-2 text-body text-heading"
            >
              <option value="">Todas las sedes</option>
              {sedes.map((sede) => (
                <option key={sede.id} value={sede.id}>
                  {sede.nombre} ({sede.ciudad})
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label htmlFor="f-mov-prod" className="mb-1 block text-small font-semibold text-heading">
            Producto
          </label>
          <select
            id="f-mov-prod"
            value={productoId ?? ""}
            disabled={cargandoProductos}
            onChange={(event) =>
              onProductoChange(event.target.value ? Number(event.target.value) : null)
            }
            className="min-w-48 rounded-sm border border-subtle bg-surface px-3 py-2 text-body text-heading disabled:bg-page disabled:opacity-60"
          >
            <option value="">{cargandoProductos ? "Buscando productos…" : "Todos"}</option>
            {productos.map((prod) => (
              <option key={prod.id} value={prod.id}>
                {prod.nombre}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => setVerMas((prev) => !prev)}
          aria-expanded={verMas}
          className="rounded-sm border border-subtle bg-surface px-3 py-2 text-small font-semibold text-heading transition-colors hover:border-primary"
        >
          {verMas ? "Ocultar filtros" : `Más filtros${secundariosActivos > 0 ? ` (${secundariosActivos})` : ""}`}
        </button>

        {hayFiltros && (
          <button
            type="button"
            onClick={onLimpiar}
            className="rounded-sm border border-subtle bg-page px-3 py-2 text-small font-semibold text-heading transition-colors hover:bg-surface"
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
              {total === 1 ? "movimiento" : "movimientos"}
            </>
          )}
        </p>
      </div>

      {verMas && (
        <div className="flex flex-wrap items-end gap-3 rounded-sm border border-subtle bg-page p-3">
          <div>
            <label htmlFor="f-mov-tipo" className="mb-1 block text-small font-semibold text-heading">
              Tipo
            </label>
            <select
              id="f-mov-tipo"
              value={tipo ?? ""}
              onChange={(event) =>
                onTipoChange(event.target.value ? (event.target.value as TipoMovimiento) : null)
              }
              className="min-w-36 rounded-sm border border-subtle bg-surface px-3 py-2 text-body text-heading"
            >
              <option value="">Todos</option>
              {TIPOS.map((item) => (
                <option key={item} value={item}>
                  {TIPO_MOVIMIENTO_LABEL[item]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="f-mov-emp" className="mb-1 block text-small font-semibold text-heading">
              Empleado
            </label>
            <select
              id="f-mov-emp"
              value={empleadoId ?? ""}
              onChange={(event) =>
                onEmpleadoChange(event.target.value ? Number(event.target.value) : null)
              }
              className="min-w-44 rounded-sm border border-subtle bg-surface px-3 py-2 text-body text-heading"
            >
              <option value="">Todos</option>
              {empleados.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.nombre}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="f-mov-desde" className="mb-1 block text-small font-semibold text-heading">
              Desde
            </label>
            <input
              id="f-mov-desde"
              type="date"
              value={fechaDesde}
              onChange={(event) => onFechaDesdeChange(event.target.value)}
              className="rounded-sm border border-subtle bg-surface px-3 py-2 text-body text-heading"
            />
          </div>

          <div>
            <label htmlFor="f-mov-hasta" className="mb-1 block text-small font-semibold text-heading">
              Hasta
            </label>
            <input
              id="f-mov-hasta"
              type="date"
              value={fechaHasta}
              onChange={(event) => onFechaHastaChange(event.target.value)}
              className="rounded-sm border border-subtle bg-surface px-3 py-2 text-body text-heading"
            />
          </div>
        </div>
      )}
    </div>
  );
}
