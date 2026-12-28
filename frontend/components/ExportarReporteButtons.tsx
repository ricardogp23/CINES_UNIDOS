"use client";

import { useEffect, useRef, useState } from "react";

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
  labelPdf = "PDF ejecutivo",
  labelExcel = "Excel (.xlsx)",
  showExcel = true,
  onError,
}: ExportarReporteButtonsProps) {
  const [cargando, setCargando] = useState<"pdf" | "excel" | null>(null);
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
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

  async function handleExport(formato: "pdf" | "excel") {
    if (cargando) return;
    setOpen(false);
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

  if (!showExcel) {
    return (
      <button
        type="button"
        onClick={() => void handleExport("pdf")}
        disabled={cargando !== null}
        className="press-tactile inline-flex h-10 items-center gap-2 rounded-sm border border-subtle bg-surface px-3 text-control font-semibold text-heading transition-colors hover:border-primary hover:text-primary-ink disabled:cursor-wait disabled:opacity-60"
      >
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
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
    );
  }

  return (
    <div ref={menuRef} className="relative inline-flex shrink-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        disabled={cargando !== null}
        aria-expanded={open}
        aria-haspopup="menu"
        className="press-tactile inline-flex h-10 items-center gap-2 rounded-sm border border-subtle bg-surface px-3 text-control font-semibold text-heading transition-colors hover:border-primary hover:text-primary-ink disabled:cursor-wait disabled:opacity-60"
      >
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
          <polyline points="7 10 12 15 17 10" />
          <line x1="12" y1="15" x2="12" y2="3" />
        </svg>
        <span>
          {cargando === "excel"
            ? "Generando Excel…"
            : cargando === "pdf"
              ? "Generando PDF…"
              : "Exportar"}
        </span>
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
          role="menu"
          className="absolute right-0 top-11 z-30 w-52 rounded-md border border-subtle bg-surface p-1.5 shadow-float"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => void handleExport("excel")}
            className="flex w-full items-center justify-between gap-2 rounded-sm px-3 py-2 text-left text-control font-medium text-heading transition-colors hover:bg-page"
          >
            <span className="inline-flex items-center gap-2">
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                className="text-success"
              >
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
                <path d="M8 13h2l2 4 2-4h2" />
              </svg>
              <span>{labelExcel}</span>
            </span>
            <span className="font-mono text-small text-muted">.xlsx</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => void handleExport("pdf")}
            className="flex w-full items-center justify-between gap-2 rounded-sm px-3 py-2 text-left text-control font-medium text-heading transition-colors hover:bg-page"
          >
            <span className="inline-flex items-center gap-2">
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                className="text-primary-ink"
              >
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
                <line x1="8" y1="13" x2="16" y2="13" />
                <line x1="8" y1="17" x2="13" y2="17" />
              </svg>
              <span>{labelPdf}</span>
            </span>
            <span className="font-mono text-small text-muted">.pdf</span>
          </button>
        </div>
      )}
    </div>
  );
}
