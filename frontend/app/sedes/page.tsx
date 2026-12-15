"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { ModalDetalleSede } from "@/components/ModalDetalleSede";
import { SedeCard } from "@/components/SedeCard";
import { api, errorMessage } from "@/lib/api";
import type { Sede } from "@/types";

export default function SedesPage() {
  const [sedes, setSedes] = useState<Sede[]>([]);
  const [ciudad, setCiudad] = useState<string>("");
  const [busqueda, setBusqueda] = useState<string>("");
  const [vista, setVista] = useState<"cards" | "table">("cards");
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Ventana emergente solo informativa al hacer clic en una sede
  const [sedeDetalle, setSedeDetalle] = useState<Sede | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const res = await api.getSedes();
      setSedes(res.items);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const ciudades = useMemo(
    () => Array.from(new Set(sedes.map((s) => s.ciudad))).sort((a, b) => a.localeCompare(b)),
    [sedes],
  );

  const visibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return sedes.filter((s) => {
      if (ciudad && s.ciudad !== ciudad) return false;
      if (
        q &&
        !s.nombre.toLowerCase().includes(q) &&
        !s.ciudad.toLowerCase().includes(q) &&
        !(s.direccion ?? "").toLowerCase().includes(q) &&
        !(s.codigo_externo ?? "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [sedes, ciudad, busqueda]);

  const totalSalas = useMemo(
    () => sedes.reduce((acc, s) => acc + s.total_salas, 0),
    [sedes],
  );
  const sedesActivas = useMemo(
    () => sedes.filter((s) => s.activo).length,
    [sedes],
  );

  return (
    <div className="space-y-6">
      {/* Cabecera */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-subtle pb-4">
        <div>
          <h1 className="text-h1 text-heading">Sedes Cines Unidos</h1>
          <p className="mt-1 max-w-prose text-body">
            Consulta informativa de complejos del circuito nacional. Haz clic en cualquier sede para ver su ficha completa, salas y accesos a caramelería y turnos.
          </p>
        </div>

        <div className="inline-flex rounded-sm border border-subtle bg-surface p-0.5">
          <button
            type="button"
            onClick={() => setVista("cards")}
            className={`rounded-sm px-3 py-1.5 text-small font-semibold ${
              vista === "cards"
                ? "bg-secondary text-inverse"
                : "text-body hover:text-heading"
            }`}
          >
            Tarjetas
          </button>
          <button
            type="button"
            onClick={() => setVista("table")}
            className={`rounded-sm px-3 py-1.5 text-small font-semibold ${
              vista === "table"
                ? "bg-secondary text-inverse"
                : "text-body hover:text-heading"
            }`}
          >
            Tabla
          </button>
        </div>
      </div>

      {/* KPIs ejecutivos */}
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-sm border border-subtle bg-surface px-4 py-3">
          <p className="text-small font-semibold uppercase tracking-wide text-body">
            Sedes registradas
          </p>
          <p className="mt-1 text-h1 font-bold tabular-nums text-heading">{sedes.length}</p>
        </div>
        <div className="rounded-sm border border-subtle bg-surface px-4 py-3">
          <p className="text-small font-semibold uppercase tracking-wide text-body">
            Sedes activas
          </p>
          <p className="mt-1 text-h1 font-bold tabular-nums text-success">{sedesActivas}</p>
        </div>
        <div className="rounded-sm border border-subtle bg-surface px-4 py-3">
          <p className="text-small font-semibold uppercase tracking-wide text-body">
            Total salas activas
          </p>
          <p className="mt-1 text-h1 font-bold tabular-nums text-heading">{totalSalas}</p>
        </div>
        <div className="rounded-sm border border-subtle bg-surface px-4 py-3">
          <p className="text-small font-semibold uppercase tracking-wide text-body">
            Ciudades
          </p>
          <p className="mt-1 text-h1 font-bold tabular-nums text-heading">{ciudades.length}</p>
        </div>
      </div>

      {/* Búsqueda y filtro por ciudad */}
      <div className="grid gap-3 rounded-md border border-subtle bg-surface p-4 sm:grid-cols-3">
        <div className="sm:col-span-2">
          <label htmlFor="buscar-sede" className="mb-1 block text-small font-semibold text-heading">
            Buscar sede
          </label>
          <input
            id="buscar-sede"
            type="search"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Filtrar por nombre, ciudad, dirección o código…"
            className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-small text-heading focus:border-primary focus:outline-none"
          />
        </div>
        <div>
          <label htmlFor="filtro-sede-ciudad" className="mb-1 block text-small font-semibold text-heading">
            Ciudad
          </label>
          <select
            id="filtro-sede-ciudad"
            value={ciudad}
            onChange={(event) => setCiudad(event.target.value)}
            className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-small text-heading focus:border-primary focus:outline-none"
          >
            <option value="">Todas las ciudades ({sedes.length})</option>
            {ciudades.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      {cargando && (
        <p className="py-8 text-body" role="status" aria-live="polite">
          Cargando sedes oficiales…
        </p>
      )}

      {!cargando && error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-4 border-l-4 border-danger bg-surface px-4 py-4"
        >
          <p className="text-danger">
            <span aria-hidden="true">⚠ </span>
            {error}
          </p>
          <button
            type="button"
            onClick={() => void cargar()}
            className="rounded-sm border border-subtle px-3 py-1.5 text-small font-semibold hover:bg-page"
          >
            Reintentar
          </button>
        </div>
      )}

      {!cargando && !error && visibles.length === 0 && (
        <div className="rounded-md border border-subtle bg-surface px-6 py-10 text-center text-body">
          No se encontraron sedes que coincidan con el filtro aplicado.
        </div>
      )}

      {!cargando && !error && visibles.length > 0 && vista === "cards" && (
        <section
          aria-label="Directorio de sedes"
          className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3"
        >
          {visibles.map((sede) => (
            <SedeCard
              key={sede.id}
              sede={sede}
              onVerDetalle={(s) => setSedeDetalle(s)}
            />
          ))}
        </section>
      )}

      {!cargando && !error && visibles.length > 0 && vista === "table" && (
        <div className="overflow-x-auto rounded-md border border-subtle bg-surface">
          <table className="w-full border-collapse text-left text-body">
            <thead className="bg-secondary text-small font-semibold text-inverse">
              <tr>
                <th className="px-4 py-3">Sede</th>
                <th className="px-4 py-3">Ciudad</th>
                <th className="px-4 py-3 text-right">Salas</th>
                <th className="px-4 py-3 text-right">Productos</th>
                <th className="px-4 py-3">Estado</th>
                <th className="px-4 py-3 text-right">Accesos</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-subtle">
              {visibles.map((sede) => (
                <tr key={sede.id} className="hover:bg-page">
                  <td className="px-4 py-3 font-semibold text-heading">
                    <button
                      type="button"
                      onClick={() => setSedeDetalle(sede)}
                      className="text-left font-semibold text-heading transition-colors hover:text-primary-ink hover:underline"
                    >
                      {sede.nombre}
                    </button>
                    {sede.codigo_externo && (
                      <span className="ml-2 text-small font-normal text-muted">
                        #{sede.codigo_externo}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-body">{sede.ciudad}</td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums text-heading">
                    {sede.total_salas}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-body">
                    {sede.total_productos}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-small font-semibold text-inverse ${
                        sede.activo ? "bg-success" : "bg-danger"
                      }`}
                    >
                      {sede.activo ? "✓ Activa" : "✕ Inactiva"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex justify-end gap-1.5">
                      <Link
                        href={`/productos?cine_id=${sede.id}`}
                        className="rounded-sm bg-primary px-2.5 py-1 text-small font-semibold text-inverse transition-colors hover:bg-secondary"
                      >
                        Caramelería
                      </Link>
                      <Link
                        href={`/turnos?cine_id=${sede.id}`}
                        className="rounded-sm border border-subtle px-2.5 py-1 text-small font-semibold text-heading transition-colors hover:bg-page"
                      >
                        Turnos
                      </Link>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Ventana emergente solo informativa */}
      <ModalDetalleSede
        open={sedeDetalle !== null}
        sede={sedeDetalle}
        onClose={() => setSedeDetalle(null)}
      />
    </div>
  );
}
