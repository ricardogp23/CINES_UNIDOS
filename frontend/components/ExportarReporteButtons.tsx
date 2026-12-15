"use client";

import { useState } from "react";

import { api, errorMessage } from "@/lib/api";

interface ExportarReporteButtonsProps {
  path: string;
  params?: Record<string, string | number | boolean | null | undefined>;
  fallbackName: string;
  labelPdf?: string;
  labelExcel?: string;
  showExcel?: boolean;
  onError?: (msg: string) => void;
}

export function ExportarReporteButtons({
  path,
  params,
  fallbackName,
  labelPdf = "PDF",
  labelExcel = "Excel",
  showExcel = true,
  onError,
}: ExportarReporteButtonsProps) {
  const [cargando, setCargando] = useState<"pdf" | "excel" | null>(null);

  async function handleExport(formato: "pdf" | "excel") {
    if (cargando) return;
    setCargando(formato);
    try {
      await api.descargarReporte(path, formato, params ?? {}, fallbackName);
    } catch (err) {
      const msg = errorMessage(err);
      if (onError) onError(msg);
      else console.error(msg);
    } finally {
      setCargando(null);
    }
  }

  return (
    <div className="inline-flex items-center gap-2">
      {showExcel && (
        <button
          type="button"
          onClick={() => void handleExport("excel")}
          disabled={cargando !== null}
          className="press-tactile inline-flex h-9 items-center gap-1.5 rounded-sm border border-subtle bg-surface px-3 text-small font-semibold text-heading hover:border-primary hover:text-primary-ink disabled:cursor-wait disabled:opacity-60"
        >
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <polyline points="14 2 14 8 20 8" />
            <path d="M8 13h2l2 4 2-4h2" />
          </svg>
          <span>{cargando === "excel" ? "Generando…" : labelExcel}</span>
        </button>
      )}

      <button
        type="button"
        onClick={() => void handleExport("pdf")}
        disabled={cargando !== null}
        className="press-tactile inline-flex h-9 items-center gap-1.5 rounded-sm border border-subtle bg-surface px-3 text-small font-semibold text-heading hover:border-primary hover:text-primary-ink disabled:cursor-wait disabled:opacity-60"
      >
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
          <polyline points="7 10 12 15 17 10" />
          <line x1="12" y1="15" x2="12" y2="3" />
        </svg>
        <span>{cargando === "pdf" ? "Generando…" : labelPdf}</span>
      </button>
    </div>
  );
}
