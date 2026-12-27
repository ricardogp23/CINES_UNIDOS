"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

import { ViewportPortal } from "@/components/ViewportPortal";

interface ModalProps {
  open: boolean;
  title: string;
  description?: string;
  maxWidthClass?: string;
  /** Permite bloquear el cierre accidental al pulsar fuera (claves únicas o borradores). */
  closeOnBackdrop?: boolean;
  onClose: () => void;
  children: ReactNode;
}

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

/** Diálogo accesible: Escape cierra, focus trap cíclico Tab/Shift+Tab y restauración de foco. */
export function Modal({
  open,
  title,
  description,
  maxWidthClass = "max-w-lg",
  closeOnBackdrop = true,
  onClose,
  children,
}: ModalProps) {
  const titleId = useId();
  const descId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const panel = panelRef.current;
    // Enfocamos el diálogo (sin robar foco al escribir ni enfocar el botón Cerrar "X")
    panel?.focus({ preventScroll: true });

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }

      if (event.key === "Tab" && panel) {
        const focusables = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
          (el) => el.offsetParent !== null,
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (!first || !last) return;
        if (event.shiftKey) {
          if (document.activeElement === first || !panel.contains(document.activeElement)) {
            event.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last || !panel.contains(document.activeElement)) {
          event.preventDefault();
          first.focus();
        }
      }
    }

    document.addEventListener("keydown", onKeyDown);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = "";
      previous?.focus();
    };
  }, [open]);

  if (!open) return null;

  return (
    <ViewportPortal>
      <div
        className="backdrop-enter fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-overlay px-3 pb-6 pt-5 backdrop-blur-[2px] sm:px-5 sm:pt-8"
        onMouseDown={(event) => {
          if (closeOnBackdrop && event.target === event.currentTarget) onCloseRef.current();
        }}
      >
        <div
          ref={panelRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={description ? descId : undefined}
          className={`reveal-panel flex max-h-[calc(100dvh-3.5rem)] w-full flex-col overflow-hidden rounded-lg border border-subtle bg-surface shadow-float focus:outline-none ${maxWidthClass}`}
        >
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-subtle px-4 py-3 sm:px-6 sm:py-4">
            <div className="min-w-0">
              <h2 id={titleId} className="text-h2 text-heading">
                {title}
              </h2>
              {description && (
                <p id={descId} className="mt-1 text-small text-body sm:text-body">
                  {description}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar diálogo"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm text-body transition-colors hover:bg-page hover:text-heading"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="h-5 w-5" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
          <div className="overflow-y-auto px-4 py-4 sm:px-6">{children}</div>
        </div>
      </div>
    </ViewportPortal>
  );
}
