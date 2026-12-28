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
 * Confirmación operativa no bloqueante (toast inferior derecho) para modo Operate.
 * Permite continuar trabajando sin congelar el viewport y se cierra con clic o Escape.
 */
export function CinesSuccessOverlay({
  visible,
  title,
  detail,
  subtitle,
  durationMs = 2600,
  onComplete,
}: CinesSuccessOverlayProps) {
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    if (!visible) {
      setExiting(false);
      return;
    }
    setExiting(false);
    const fadeStart = Math.max(400, durationMs - 200);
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
        style={{
          opacity: exiting ? 0 : 1,
          transform: exiting ? "translate3d(0, 6px, 0)" : "translate3d(0, 0, 0)",
          transition: "opacity 180ms var(--ease-out), transform 180ms var(--ease-out)",
        }}
        className="pointer-events-auto fixed bottom-5 right-5 z-[60] flex max-w-sm items-start gap-3 rounded-md border border-success/40 bg-surface px-4 py-3.5 shadow-float"
      >
        <span
          aria-hidden="true"
          className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-sm bg-success/15 text-success"
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="20 6 9 17 4 12" />
          </svg>
        </span>

        <div className="min-w-0 flex-1">
          <p className="text-control font-semibold text-heading">{title}</p>
          {detail && <p className="mt-0.5 text-small text-body">{detail}</p>}
          {subtitle && <p className="mt-1 text-small text-muted">{subtitle}</p>}
        </div>

        <button
          type="button"
          aria-label="Cerrar confirmación"
          onClick={() => onComplete?.()}
          className="shrink-0 rounded-sm px-1 text-small text-muted transition-colors hover:text-heading"
        >
          ✕
        </button>
      </div>
    </ViewportPortal>
  );
}
