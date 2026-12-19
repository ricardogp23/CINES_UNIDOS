"use client";

import { ViewportPortal } from "@/components/ViewportPortal";

interface CinesLoaderOverlayProps {
  visible: boolean;
  label?: string;
}

/**
 * Overlay traslúcido minimalista (sin caja/tarjeta): solo el isotipo oficial de Cines Unidos
 * animado con aro rotatorio fino y tipografía flotando sobre fondo esmerilado.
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
          backgroundColor: "color-mix(in srgb, var(--bg-page) 74%, transparent)",
          backdropFilter: "blur(8px)",
          WebkitBackdropFilter: "blur(8px)",
        }}
        className="backdrop-enter fixed inset-0 z-50 flex flex-col items-center justify-center px-6 select-none"
      >
        <div className="flex flex-col items-center gap-4">
          {/* Aro orbital fino + Isotipo oficial Cines Unidos en rojo puro */}
          <div className="relative flex h-[76px] w-[76px] items-center justify-center">
            <svg
              viewBox="0 0 80 80"
              className="absolute inset-0 h-full w-full animate-spin motion-reduce:animate-none"
              style={{ animationDuration: "0.95s" }}
              aria-hidden="true"
            >
              <circle
                cx="40"
                cy="40"
                r="36"
                fill="none"
                stroke="var(--border-subtle)"
                strokeWidth="2"
                opacity="0.65"
              />
              <circle
                cx="40"
                cy="40"
                r="36"
                fill="none"
                stroke="var(--color-accent)"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeDasharray="58 175"
              />
            </svg>

            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="86.32 88.29 567.18 567.18"
              className="cines-logo-breath h-11 w-11 motion-reduce:animate-none"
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
            <p className="text-[13.5px] font-semibold tracking-[-0.01em] text-heading">{label}</p>
            <p className="mt-1 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">
              Cines Unidos · Operaciones
            </p>
          </div>
        </div>
      </div>
    </ViewportPortal>
  );
}
