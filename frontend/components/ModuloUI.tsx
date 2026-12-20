"use client";

import type { CSSProperties, ReactNode } from "react";

/* ============================================================================
 * Primitivas de diseño unificadas (Estándar Operate — Cines Unidos CRM)
 * Alineadas con /facturacion: banda de métricas con divisores hairline,
 * segmented control con cápsula limpia y par de exportación SVG consistente.
 * ============================================================================ */

export interface MetricBandCell {
  label: string;
  value: ReactNode;
  subLeft?: ReactNode;
  subRight?: ReactNode;
  tone?: "default" | "primary" | "success" | "warning" | "danger";
}

const TONE_COLOR: Record<NonNullable<MetricBandCell["tone"]>, string> = {
  default: "var(--text-heading)",
  primary: "var(--color-primary-ink)",
  success: "var(--color-success)",
  warning: "var(--color-warning)",
  danger: "var(--color-danger)",
};

export function MetricSummaryBand({
  items,
  ariaLabel = "Indicadores clave del módulo",
}: {
  items: MetricBandCell[];
  ariaLabel?: string;
}) {
  return (
    <section
      aria-label={ariaLabel}
      className="grid overflow-hidden rounded-[12px] border border-subtle bg-surface sm:grid-cols-2 lg:grid-cols-4"
    >
      {items.map((item, idx) => {
        const isLast = idx === items.length - 1;
        const borderClasses = [
          !isLast ? "border-b border-subtle lg:border-b-0 lg:border-r" : "",
          idx === 0 || idx === 2 ? "sm:border-r" : "",
          idx < 2 ? "sm:border-b lg:border-b-0" : "sm:border-b-0",
        ]
          .filter(Boolean)
          .join(" ");

        return (
          <div
            key={item.label}
            style={{ "--stagger-delay": `${idx * 45}ms` } as CSSProperties}
            className={`panel-stagger flex flex-col justify-between p-4 sm:p-5 ${borderClasses}`}
          >
            <div>
              <p className="text-[12px] font-medium text-muted">{item.label}</p>
              <div
                style={{ color: TONE_COLOR[item.tone ?? "default"] }}
                className="mt-1.5 text-[24px] font-semibold leading-none tracking-[-0.02em] tabular-nums sm:text-[26px]"
              >
                {item.value}
              </div>
            </div>
            {(item.subLeft || item.subRight) && (
              <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-subtle pt-2.5 text-[11.5px] tabular-nums text-muted">
                <span className="truncate">{item.subLeft}</span>
                {item.subRight && <span className="shrink-0 font-medium">{item.subRight}</span>}
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}

export interface SegmentedTabItem<T extends string> {
  id: T;
  label: string;
  count?: number;
}

export function SegmentedTabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
}: {
  items: SegmentedTabItem<T>[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
}) {
  return (
    <nav
      aria-label={ariaLabel}
      className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-[10px] border border-subtle bg-page p-1"
    >
      {items.map((item) => {
        const active = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            aria-current={active ? "page" : undefined}
            onClick={() => onChange(item.id)}
            className={`press-tactile inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[7px] px-3.5 py-1.5 text-[13px] transition-colors duration-150 ${
              active
                ? "bg-surface font-semibold text-heading ring-1 ring-inset ring-subtle"
                : "font-medium text-muted hover:text-heading"
            }`}
          >
            <span>{item.label}</span>
            {item.count !== undefined && (
              <span
                className={`rounded-[5px] px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                  active ? "bg-page text-primary-ink" : "bg-surface text-muted"
                }`}
              >
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}

export function ExportPairButtons({
  exportando,
  onExport,
}: {
  exportando: "pdf" | "excel" | null;
  onExport: (formato: "pdf" | "excel") => void;
}) {
  return (
    <div className="inline-flex h-10 shrink-0 overflow-hidden rounded-[8px] border border-subtle bg-surface">
      <button
        type="button"
        disabled={exportando !== null}
        onClick={() => onExport("excel")}
        className="press-tactile inline-flex items-center gap-1.5 px-3 text-[13px] font-semibold text-heading transition-colors duration-150 hover:bg-page disabled:opacity-60"
      >
        <svg
          width="14"
          height="14"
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
          <line x1="8" y1="13" x2="16" y2="13" />
          <line x1="8" y1="17" x2="16" y2="17" />
        </svg>
        <span>{exportando === "excel" ? "Excel…" : "Excel"}</span>
      </button>
      <button
        type="button"
        disabled={exportando !== null}
        onClick={() => onExport("pdf")}
        className="press-tactile inline-flex items-center gap-1.5 border-l border-subtle px-3 text-[13px] font-semibold text-heading transition-colors duration-150 hover:bg-page disabled:opacity-60"
      >
        <svg
          width="14"
          height="14"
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
        <span>{exportando === "pdf" ? "PDF…" : "PDF"}</span>
      </button>
    </div>
  );
}

export function InlineAlertBanner({ message }: { message: string }) {
  return (
    <div
      role="alert"
      style={{
        borderColor: "color-mix(in srgb, var(--color-danger) 40%, transparent)",
        backgroundColor: "color-mix(in srgb, var(--color-danger) 8%, transparent)",
        color: "var(--color-danger)",
      }}
      className="flex items-center gap-2.5 rounded-[10px] border px-4 py-3 text-[13px] font-medium"
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className="shrink-0"
      >
        <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
        <line x1="12" y1="9" x2="12" y2="13" />
        <line x1="12" y1="17" x2="12.01" y2="17" />
      </svg>
      <span>{message}</span>
    </div>
  );
}
