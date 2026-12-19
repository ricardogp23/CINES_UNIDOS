"use client";

import { ViewportPortal } from "@/components/ViewportPortal";

interface CinesLoaderOverlayProps {
  visible: boolean;
  label?: string;
}

/**
 * Overlay traslúcido con el isotipo oficial de Cines Unidos animado en el centro.
 * Mantiene el contenido previo visible detrás sin flashear pantallas en blanco.
 */
export function CinesLoaderOverlay({
  visible,
  label = "Cargando datos…",
}: CinesLoaderOverlayProps) {
  if (!visible) return null;

  return (
    <ViewportPortal>
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        style={{
          backgroundColor: "color-mix(in srgb, var(--bg-page) 68%, transparent)",
          backdropFilter: "blur(5px)",
          WebkitBackdropFilter: "blur(5px)",
        }}
        className="fixed inset-0 z-50 flex flex-col items-center justify-center transition-opacity duration-200 ease-out"
      >
      <div className="flex flex-col items-center gap-3.5 rounded-[14px] border border-subtle bg-surface px-8 py-6 shadow-xl">
        {/* Anillo rotatorio + Isotipo oficial Cines Unidos */}
        <div className="relative flex h-20 w-20 items-center justify-center">
          <svg
            viewBox="0 0 80 80"
            className="absolute inset-0 h-20 w-20 animate-spin motion-reduce:animate-none"
            style={{ animationDuration: "1.1s" }}
            aria-hidden="true"
          >
            <circle
              cx="40"
              cy="40"
              r="36"
              fill="none"
              stroke="var(--border-subtle)"
              strokeWidth="2.5"
            />
            <circle
              cx="40"
              cy="40"
              r="36"
              fill="none"
              stroke="var(--color-accent)"
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeDasharray="62 170"
            />
          </svg>

          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="86.32 88.29 567.18 567.18"
            className="h-11 w-11 animate-pulse motion-reduce:animate-none"
            style={{ animationDuration: "1.6s" }}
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
        </div>

        <div className="text-center">
          <p className="text-[13px] font-semibold text-heading">{label}</p>
          <p className="mt-0.5 text-[11px] text-muted">Cines Unidos · Operaciones</p>
        </div>
      </div>
    </div>
    </ViewportPortal>
  );
}
