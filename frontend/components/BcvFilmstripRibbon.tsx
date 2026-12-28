"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { api } from "@/lib/api";
import type { TasaBcv } from "@/types";

function formatBs(value: number | null | undefined, decimals = 4): string {
  if (value === null || value === undefined || value <= 0) return "Sin dato";
  return new Intl.NumberFormat("es-VE", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

function formatFechaVe(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

/**
 * Indicador compacto de tasa oficial BCV integrado en el encabezado de AppShell.
 * Al hacer clic despliega el detalle completo (USD, EUR, fecha, fuente y actualización manual)
 * sin ocupar una franja superior permanente de 40px.
 */
export function BcvHeaderPill() {
  const [tasa, setTasa] = useState<TasaBcv | null>(null);
  const [cargando, setCargando] = useState(true);
  const [refrescando, setRefrescando] = useState(false);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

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

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const usdCompacto = cargando
    ? "…"
    : tasa && tasa.tasa_usd > 0
      ? `Bs. ${formatBs(tasa.tasa_usd, 2)}`
      : "Sin tasa";
  const usdExacto = cargando
    ? "Cargando…"
    : tasa && tasa.tasa_usd > 0
      ? `Bs. ${formatBs(tasa.tasa_usd, 4)}`
      : "No disponible";
  const eurExacto = tasa?.tasa_eur ? `Bs. ${formatBs(tasa.tasa_eur, 4)}` : null;
  const fechaTexto = tasa?.fecha ? formatFechaVe(tasa.fecha) : "Sin fecha";
  const fuenteTexto = tasa?.fuente ?? "BCV Oficial";

  return (
    <div ref={containerRef} className="relative flex-shrink-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`Tasa oficial BCV: ${usdExacto}. Ver detalle o actualizar`}
        title={`Tasa oficial BCV (${fechaTexto}): ${usdExacto}`}
        className="inline-flex h-9 items-center gap-2 rounded-sm border border-subtle bg-page px-2.5 text-small transition-colors hover:border-primary hover:text-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
      >
        <span
          aria-hidden="true"
          className={`h-2 w-2 shrink-0 rounded-full ${
            tasa?.en_vivo ? "bg-success" : "bg-muted"
          }`}
        />
        <span className="hidden font-medium text-muted sm:inline">BCV</span>
        <span className="font-mono font-semibold tabular-nums text-heading">{usdCompacto}</span>
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={`text-muted transition-transform duration-150 ${open ? "rotate-180" : ""}`}
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Detalle de tasa oficial BCV"
          className="absolute right-0 top-11 z-40 w-72 rounded-md border border-subtle bg-surface p-4 shadow-float"
        >
          <div className="flex items-center justify-between gap-2 border-b border-subtle pb-3">
            <div>
              <p className="text-small font-semibold text-heading">Tasa oficial BCV</p>
              <p className="text-small text-muted">{fuenteTexto}</p>
            </div>
            <span
              className={`inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-small font-medium ${
                tasa?.en_vivo
                  ? "border-success/40 bg-page text-success"
                  : "border-subtle bg-page text-muted"
              }`}
            >
              <span aria-hidden="true">●</span>
              {tasa?.en_vivo ? "En vivo" : "Caché"}
            </span>
          </div>

          <dl className="mt-3 space-y-2 text-small">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted">USD (Billetes / Ref.)</dt>
              <dd className="font-mono font-semibold tabular-nums text-heading">{usdExacto}</dd>
            </div>
            {eurExacto && (
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted">EUR (Ref.)</dt>
                <dd className="font-mono font-medium tabular-nums text-heading">{eurExacto}</dd>
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted">Fecha valor</dt>
              <dd className="font-mono tabular-nums text-body">{fechaTexto}</dd>
            </div>
          </dl>

          <button
            type="button"
            onClick={() => void cargarTasa(true)}
            disabled={refrescando}
            className="mt-4 flex h-9 w-full items-center justify-center gap-2 rounded-sm border border-subtle bg-page px-3 text-small font-semibold text-heading transition-colors hover:border-primary hover:text-primary-ink disabled:opacity-60"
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
            <span>{refrescando ? "Actualizando…" : "Actualizar tasa ahora"}</span>
          </button>
        </div>
      )}
    </div>
  );
}

/** Alias de compatibilidad hacia atrás */
export const BcvFilmstripRibbon = BcvHeaderPill;
