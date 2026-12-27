"use client";

import { useEffect, useState } from "react";

import { ViewportPortal } from "@/components/ViewportPortal";

export interface CinesSuccessOverlayProps {
  visible: boolean;
  title: string;
  detail?: string;
  subtitle?: string;
  durationMs?: number;
  onComplete?: () => void;
}

/**
 * Animación central minimalista (sin caja/tarjeta) con el isotipo oficial de Cines Unidos,
 * aro de confirmación animado y sello de verificación.
 * Usada al generar presupuestos B2B y al firmar checklists operativos.
 */
export function CinesSuccessOverlay({
  visible,
  title,
  detail,
  subtitle = "Cines Unidos · Operaciones",
  durationMs = 1750,
  onComplete,
}: CinesSuccessOverlayProps) {
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    if (!visible) {
      setExiting(false);
      return;
    }
    setExiting(false);
    const fadeStart = Math.max(400, durationMs - 220);
    const tFade = window.setTimeout(() => setExiting(true), fadeStart);
    const tDone = window.setTimeout(() => {
      onComplete?.();
    }, durationMs);
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onComplete?.();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(tFade);
      window.clearTimeout(tDone);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [visible, durationMs, onComplete]);

  if (!visible) return null;

  return (
    <ViewportPortal>
      <div
        role="status"
        aria-live="polite"
        onClick={() => onComplete?.()}
        style={{
          backgroundColor: "color-mix(in srgb, var(--bg-page) 80%, transparent)",
          backdropFilter: "blur(10px)",
          WebkitBackdropFilter: "blur(10px)",
          opacity: exiting ? 0 : 1,
          transition: "opacity 200ms cubic-bezier(0.23, 1, 0.32, 1)",
        }}
        className="backdrop-enter fixed inset-0 z-[60] flex cursor-pointer flex-col items-center justify-center px-6 select-none"
      >
        <div className="flex flex-col items-center gap-4">
          {/* Composición central sin caja: onda expansiva + aro de trazo + isotipo Cines Unidos + check */}
          <div className="relative flex h-[92px] w-[92px] items-center justify-center">
            {/* Onda concéntrica sutil en carmesí */}
            <span
              aria-hidden="true"
              className="cines-success-pulse pointer-events-none absolute inset-0 rounded-full border-2 border-accent"
            />

            {/* Aro circular animado */}
            <svg
              viewBox="0 0 96 96"
              className="absolute inset-0 h-full w-full -rotate-90"
              aria-hidden="true"
            >
              <circle
                cx="48"
                cy="48"
                r="43"
                fill="none"
                stroke="var(--border-subtle)"
                strokeWidth="2"
                opacity="0.55"
              />
              <circle
                cx="48"
                cy="48"
                r="43"
                fill="none"
                stroke="var(--color-accent)"
                strokeWidth="2.8"
                strokeLinecap="round"
                className="cines-ring-draw"
              />
            </svg>

            {/* Isotipo oficial Cines Unidos (#1) con entrada elástica */}
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="86.32 88.29 567.18 567.18"
              className="cines-success-pop h-12 w-12"
              aria-hidden="true"
            >
              <path
                fill="var(--color-accent)"
                d="M369.91,138.3c31.55,0,62.14,6.17,90.9,18.33,27.81,11.76,52.79,28.61,74.26,50.08,21.47,21.47,38.32,46.45,50.08,74.26,12.17,28.76,18.33,59.35,18.33,90.9s-6.17,62.14-18.33,90.9c-11.76,27.81-28.61,52.79-50.08,74.26-21.47,21.47-46.45,38.32-74.26,50.08-28.76,12.17-59.35,18.33-90.9,18.33s-62.14-6.17-90.9-18.33c-27.81-11.76-52.79-28.61-74.26-50.08-21.47-21.47-38.32-46.45-50.08-74.26-12.17-28.76-18.33-59.35-18.33-90.9s6.17-62.14,18.33-90.9c11.76-27.81,28.61-52.79,50.08-74.26,21.47-21.47,46.45-38.32,74.26-50.08,28.76-12.17,59.35-18.33,90.9-18.33M369.91,88.29c-156.62,0-283.59,126.97-283.59,283.59s126.97,283.59,283.59,283.59,283.59-126.97,283.59-283.59S526.53,88.29,369.91,88.29h0Z"
              />
              <path
                fill="var(--color-accent)"
                d="M338.54,525.08v-234.76l-66.48,20.67v-63.52l148.5-49.71v327.32h-82.01Z"
              />
            </svg>

            {/* Insignia de verificación con check animado */}
            <span
              aria-hidden="true"
              className="cines-badge-pop absolute -bottom-0.5 -right-0.5 flex h-7 w-7 items-center justify-center rounded-full bg-success text-inverse ring-2 ring-page"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-3.5 w-3.5"
              >
                <polyline points="20 6 9 17 4 12" className="cines-check-draw" />
              </svg>
            </span>
          </div>

          {/* Mensaje limpio y legible flotando sobre el fondo esmerilado */}
          <div className="cines-text-rise flex max-w-sm flex-col items-center text-center">
            <p className="text-h2 font-semibold text-heading">{title}</p>
            {detail && (
              <p className="mt-2 rounded-sm border border-subtle bg-surface px-3 py-1 text-control font-semibold tabular-nums text-heading">
                {detail}
              </p>
            )}
            <p className="mt-2 text-small font-medium text-muted">
              {subtitle}
            </p>
          </div>
        </div>
      </div>
    </ViewportPortal>
  );
}
