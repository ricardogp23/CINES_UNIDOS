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

/** Cinta cinematográfica 35mm animada con la tasa oficial BCV (pausa al pasar el cursor). */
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

  const frames = [
    { label: "DÓLAR BCV (USD)", value: usdTexto, accent: true },
    ...(eurTexto ? [{ label: "EURO BCV (EUR)", value: eurTexto, accent: false }] : []),
    ...(fechaTexto ? [{ label: "FECHA VALOR", value: fechaTexto, accent: false }] : []),
    { label: "FUENTE", value: fuenteTexto, accent: false },
    { label: "CIRCUITO", value: "CINES UNIDOS OPERACIONES", accent: false },
  ];

  // Duplicamos bloques para un desplazamiento horizontal infinito sin cortes
  const stripItems = [...frames, ...frames, ...frames, ...frames];

  return (
    <div
      role="region"
      aria-label="Cinta cinematográfica de tasa oficial BCV"
      className="filmstrip-marquee-wrap relative flex h-11 flex-shrink-0 select-none items-center overflow-hidden border-b border-filmstrip-border bg-filmstrip text-filmstrip-text"
    >
      {/* Perforaciones superiores de cinta cinematográfica 35mm */}
      <div
        aria-hidden="true"
        className="filmstrip-perforations pointer-events-none absolute inset-x-0 top-[2px] h-[4px]"
      />
      {/* Perforaciones inferiores de cinta cinematográfica 35mm */}
      <div
        aria-hidden="true"
        className="filmstrip-perforations pointer-events-none absolute inset-x-0 bottom-[2px] h-[4px]"
      />

      {/* Placa fija izquierda estilo marquesina de cine */}
      <div className="relative z-10 flex h-full flex-shrink-0 items-center gap-2 border-r border-white/15 bg-primary px-3.5 text-small font-bold uppercase tracking-wider text-inverse">
        <span
          aria-hidden="true"
          className={`h-2 w-2 rounded-full ${
            tasa?.en_vivo ? "bg-[var(--color-filmstrip-dot)]" : "bg-white/60"
          }`}
        />
        <span>Tasa BCV</span>
      </div>

      {/* Cinta horizontal animada (pausa al pasar el cursor) */}
      <div className="relative flex-1 overflow-hidden py-1.5">
        <div className="filmstrip-marquee-track items-center">
          {stripItems.map((item, idx) => (
            <div
              key={`${item.label}-${idx}`}
              className="flex items-center gap-2.5 border-r border-white/15 px-5 text-small"
            >
              <span className="font-semibold uppercase tracking-wider text-filmstrip-muted">
                {item.label}:
              </span>
              <span
                className={`tabular-nums ${
                  item.accent
                    ? "font-bold text-filmstrip-text"
                    : "font-medium text-filmstrip-text/90"
                }`}
              >
                {item.value}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Botón discreto de actualización manual a la derecha */}
      <button
        type="button"
        onClick={() => void cargarTasa(true)}
        disabled={refrescando}
        title="Actualizar tasa BCV ahora"
        className="relative z-10 flex h-full flex-shrink-0 items-center gap-1.5 border-l border-white/15 bg-filmstrip-btn px-3 text-small font-semibold text-filmstrip-text/90 transition-colors hover:bg-secondary disabled:opacity-60"
      >
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.1"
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
