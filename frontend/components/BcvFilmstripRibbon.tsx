"use client";

import { useCallback, useEffect, useState } from "react";

import { api } from "@/lib/api";
import type { TasaBcv } from "@/types";

function formatBs(value: number | null | undefined): string {
  if (value === null || value === undefined || value <= 0) return "Sin dato";
  return new Intl.NumberFormat("es-VE", {
    minimumFractionDigits: 4,
    maximumFractionDigits: 4,
  }).format(value);
}

function formatFechaVe(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

/** Indicador fijo de cabina con la tasa oficial BCV en fuente tabular monoespaciada. */
export function BcvFilmstripRibbon() {
  const [tasa, setTasa] = useState<TasaBcv | null>(null);
  const [cargando, setCargando] = useState(true);
  const [refrescando, setRefrescando] = useState(false);

  const cargarTasa = useCallback(async (force = false) => {
    if (force) setRefrescando(true);
    try {
      const data = await api.getTasaBcv(force);
      setTasa(data);
    } catch {
      // Mantiene última tasa conocida si hay error temporal de red
    } finally {
      setCargando(false);
      setRefrescando(false);
    }
  }, []);

  useEffect(() => {
    void cargarTasa(false);
    const interval = window.setInterval(() => void cargarTasa(false), 30 * 60 * 1000);
    return () => window.clearInterval(interval);
  }, [cargarTasa]);

  const usdTexto = cargando
    ? "Cargando…"
    : tasa && tasa.tasa_usd > 0
      ? `Bs. ${formatBs(tasa.tasa_usd)}`
      : "No disponible";
  const eurTexto = tasa?.tasa_eur ? `Bs. ${formatBs(tasa.tasa_eur)}` : null;
  const fechaTexto = tasa?.fecha ? formatFechaVe(tasa.fecha) : "";
  const fuenteTexto = tasa?.fuente ?? "BCV Oficial";

  return (
    <div
      role="region"
      aria-label="Tasa oficial BCV"
      className="flex h-10 flex-shrink-0 items-center justify-between gap-4 border-b border-filmstrip-border bg-filmstrip px-4 text-small text-filmstrip-text sm:px-6"
    >
      <div className="flex min-w-0 items-center gap-4 overflow-x-auto">
        <div className="flex shrink-0 items-center gap-2 font-medium text-filmstrip-text">
          <span
            aria-hidden="true"
            className={`h-2 w-2 rounded-full ${
              tasa?.en_vivo ? "bg-[var(--color-filmstrip-dot)]" : "bg-white/60"
            }`}
          />
          <span>Tasa BCV</span>
          {!cargando && (
            <span className="hidden rounded-sm border border-white/15 px-1.5 py-0.5 text-[11px] font-normal text-filmstrip-muted sm:inline">
              {tasa?.en_vivo ? "En vivo" : "Caché"}
            </span>
          )}
        </div>

        <span aria-hidden="true" className="h-3 w-px shrink-0 bg-white/15" />

        <div className="flex shrink-0 items-center gap-2">
          <span className="text-filmstrip-muted">USD</span>
          <span className="font-mono font-semibold tabular-nums text-filmstrip-text">
            {usdTexto}
          </span>
        </div>

        {eurTexto && (
          <>
            <span aria-hidden="true" className="hidden h-3 w-px shrink-0 bg-white/15 sm:block" />
            <div className="hidden shrink-0 items-center gap-2 sm:flex">
              <span className="text-filmstrip-muted">EUR</span>
              <span className="font-mono tabular-nums text-filmstrip-text/90">
                {eurTexto}
              </span>
            </div>
          </>
        )}

        {fechaTexto && (
          <>
            <span aria-hidden="true" className="hidden h-3 w-px shrink-0 bg-white/15 md:block" />
            <div className="hidden shrink-0 items-center gap-2 md:flex">
              <span className="text-filmstrip-muted">Fecha</span>
              <span className="font-mono tabular-nums text-filmstrip-muted">{fechaTexto}</span>
            </div>
          </>
        )}

        <span aria-hidden="true" className="hidden h-3 w-px shrink-0 bg-white/15 lg:block" />
        <span className="hidden shrink-0 text-filmstrip-muted lg:inline">{fuenteTexto}</span>
      </div>

      <button
        type="button"
        onClick={() => void cargarTasa(true)}
        disabled={refrescando}
        title="Actualizar tasa BCV ahora"
        className="flex h-8 shrink-0 items-center gap-2 rounded-sm border border-white/15 bg-filmstrip-btn px-3 text-small font-medium text-filmstrip-text/90 transition-colors hover:bg-secondary disabled:opacity-60"
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={refrescando ? "animate-spin" : ""}
        >
          <path d="M21 12a9 9 0 1 1-2.64-6.36" />
          <polyline points="21 3 21 9 15 9" />
        </svg>
        <span className="hidden sm:inline">{refrescando ? "Actualizando…" : "Actualizar"}</span>
      </button>
    </div>
  );
}
