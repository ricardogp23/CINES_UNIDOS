"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";

/* ============================================================================
 * Primitivas de diseño unificadas (Cines Unidos CRM)
 * Escala de espaciado 4px, tipografía cerrada y tokens CSS de marca.
 * ============================================================================ */

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-4 border-b border-subtle pb-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-h1 text-heading">{title}</h1>
        {subtitle && <p className="mt-1 max-w-prose text-body text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export interface MetricBandCell {
  label: string;
  value: ReactNode;
  subLeft?: ReactNode;
  subRight?: ReactNode;
  tone?: "default" | "primary" | "success" | "warning" | "danger";
  href?: string;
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
  variant = "default",
}: {
  items: MetricBandCell[];
  ariaLabel?: string;
  variant?: "default" | "compact";
}) {
  const colsClass =
    items.length === 3
      ? "sm:grid-cols-2 lg:grid-cols-3"
      : items.length === 2
        ? "sm:grid-cols-2"
        : "sm:grid-cols-2 lg:grid-cols-4";

  const isCompact = variant === "compact";

  return (
    <section
      aria-label={ariaLabel}
      className={`grid overflow-hidden rounded-lg border border-subtle bg-surface ${colsClass}`}
    >
      {items.map((item, idx) => {
        const isLast = idx === items.length - 1;
        const borderClasses =
          items.length === 3
            ? [
                !isLast ? "border-b border-subtle lg:border-b-0 lg:border-r" : "",
                idx === 0 ? "sm:border-r" : "",
                idx < 2 ? "sm:border-b lg:border-b-0" : "sm:border-b-0",
              ]
                .filter(Boolean)
                .join(" ")
            : items.length === 2
              ? !isLast
                ? "border-b border-subtle sm:border-b-0 sm:border-r"
                : ""
              : [
                  !isLast ? "border-b border-subtle lg:border-b-0 lg:border-r" : "",
                  idx === 0 || idx === 2 ? "sm:border-r" : "",
                  idx < 2 ? "sm:border-b lg:border-b-0" : "sm:border-b-0",
                ]
                  .filter(Boolean)
                  .join(" ");

        const content = isCompact ? (
          <>
            <div className="flex items-baseline justify-between gap-3">
              <p className="truncate text-small font-medium text-muted">{item.label}</p>
              {item.subRight && (
                <span className="shrink-0 font-mono text-small font-medium text-muted">
                  {item.subRight}
                </span>
              )}
            </div>
            <div className="mt-1.5 flex items-baseline justify-between gap-2">
              <div
                style={{ color: TONE_COLOR[item.tone ?? "default"] }}
                className="text-[22px] font-semibold leading-none tabular-nums"
              >
                {item.value}
              </div>
              {item.subLeft && (
                <span className="truncate text-small text-muted">{item.subLeft}</span>
              )}
            </div>
          </>
        ) : (
          <>
            <div>
              <p className="text-small font-medium text-muted">{item.label}</p>
              <div
                style={{ color: TONE_COLOR[item.tone ?? "default"] }}
                className="mt-2 text-[28px] font-semibold leading-none tabular-nums"
              >
                {item.value}
              </div>
            </div>
            {(item.subLeft || item.subRight) && (
              <div className="mt-4 flex items-center justify-between gap-2 border-t border-subtle pt-3 text-small tabular-nums text-muted">
                <span className="truncate">{item.subLeft}</span>
                {item.subRight && (
                  <span className="shrink-0 font-mono font-medium">{item.subRight}</span>
                )}
              </div>
            )}
          </>
        );

        const cellClass = isCompact
          ? `flex flex-col justify-center px-4 py-3 ${borderClasses}`
          : `flex flex-col justify-between p-4 sm:p-5 ${borderClasses}`;

        if (item.href) {
          return (
            <Link
              key={item.label}
              href={item.href}
              className={`${cellClass} transition-colors duration-150 hover:bg-page/60`}
            >
              {content}
            </Link>
          );
        }

        return (
          <div key={item.label} className={cellClass}>
            {content}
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
  function handleKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, idx: number) {
    if (items.length < 2) return;
    let nextIdx = -1;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % items.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + items.length) % items.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = items.length - 1;
    if (nextIdx >= 0 && items[nextIdx]) {
      e.preventDefault();
      onChange(items[nextIdx]!.id);
    }
  }

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-md border border-subtle bg-page p-1"
    >
      {items.map((item, idx) => {
        const active = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            onClick={() => onChange(item.id)}
            className={`press-tactile inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-sm px-3 py-2 text-control transition-colors duration-150 ${
              active
                ? "bg-surface font-semibold text-heading ring-1 ring-inset ring-subtle"
                : "font-medium text-muted hover:text-heading"
            }`}
          >
            <span>{item.label}</span>
            {item.count !== undefined && (
              <span
                className={`rounded-sm px-2 py-0.5 font-mono text-small font-medium tabular-nums ${
                  active ? "bg-page text-primary-ink" : "bg-surface text-muted"
                }`}
              >
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function ExportPairButtons({
  exportando,
  onExport,
}: {
  exportando: "pdf" | "excel" | null;
  onExport: (formato: "pdf" | "excel") => void;
}) {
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

  function trigger(formato: "pdf" | "excel") {
    setOpen(false);
    onExport(formato);
  }

  return (
    <div ref={menuRef} className="relative inline-flex shrink-0">
      <button
        type="button"
        disabled={exportando !== null}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((prev) => !prev)}
        className="press-tactile inline-flex h-10 items-center gap-2 rounded-sm border border-subtle bg-surface px-3 text-control font-semibold text-heading transition-colors duration-150 hover:border-primary hover:text-primary-ink disabled:opacity-60"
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
          {exportando === "excel"
            ? "Generando Excel…"
            : exportando === "pdf"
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
          className="absolute right-0 top-11 z-30 w-48 rounded-md border border-subtle bg-surface p-1.5 shadow-float"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => trigger("excel")}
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
                <line x1="8" y1="13" x2="16" y2="13" />
                <line x1="8" y1="17" x2="16" y2="17" />
              </svg>
              <span>Excel</span>
            </span>
            <span className="font-mono text-small text-muted">.xlsx</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => trigger("pdf")}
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
              <span>PDF ejecutivo</span>
            </span>
            <span className="font-mono text-small text-muted">.pdf</span>
          </button>
        </div>
      )}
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
      className="flex items-center gap-2 rounded-md border px-4 py-3 text-control font-medium"
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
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

export interface HorizontalMeterRow {
  id: string | number;
  label: string;
  value: number;
  max: number;
  valueText: string;
  deltaText?: string;
  deltaTone?: "success" | "warning" | "danger" | "muted";
  tone?: "primary" | "success" | "warning" | "heading";
}

const METER_FILL: Record<NonNullable<HorizontalMeterRow["tone"]>, string> = {
  primary: "var(--color-primary)",
  success: "var(--color-success)",
  warning: "var(--color-warning)",
  heading: "var(--text-heading)",
};

const DELTA_COLOR: Record<NonNullable<HorizontalMeterRow["deltaTone"]>, string> = {
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
  muted: "text-muted",
};

/**
 * Panel ejecutivo de cumplimiento/estado con barra principal horizontal y desglose por rubro.
 * Evita repetir RadialTickGauge en módulos secundarios y elimina vacíos verticales.
 */
export function HorizontalMeterPanel({
  title,
  subtitle,
  percentage,
  detail,
  tone = "primary",
  rows = [],
}: {
  title: string;
  subtitle?: string;
  percentage: number;
  detail?: string;
  tone?: "primary" | "success" | "warning";
  rows?: HorizontalMeterRow[];
}) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(percentage) ? percentage : 0));
  const mainFill =
    tone === "success"
      ? "var(--color-success)"
      : tone === "warning"
        ? "var(--color-warning)"
        : "var(--color-primary)";

  return (
    <section className="rounded-lg border border-subtle bg-surface p-5">
      <div className="flex items-start justify-between gap-4 border-b border-subtle pb-4">
        <div className="min-w-0">
          <h2 className="text-section font-semibold text-heading">{title}</h2>
          {subtitle && <p className="mt-1 text-small text-muted">{subtitle}</p>}
        </div>
        <div className="shrink-0 text-right">
          <p className="font-mono text-h1 font-semibold leading-none tabular-nums text-heading">
            {Math.round(clamped)}%
          </p>
          {detail && <p className="mt-1 text-small tabular-nums text-muted">{detail}</p>}
        </div>
      </div>

      <div className="mt-4">
        <div className="h-2.5 w-full overflow-hidden rounded-sm bg-page">
          <div
            style={{
              transform: `scaleX(${Math.max(0.02, clamped / 100)})`,
              backgroundColor: mainFill,
            }}
            className="h-full w-full origin-left transition-transform duration-300 ease-out"
          />
        </div>
      </div>

      {rows.length > 0 && (
        <ul className="mt-4 divide-y divide-subtle">
          {rows.map((row) => {
            const ratio = row.max > 0 ? Math.max(0.02, Math.min(1, row.value / row.max)) : 0;
            return (
              <li key={row.id} className="py-3 first:pt-1 last:pb-0">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="truncate text-control font-medium text-heading">
                    {row.label}
                  </span>
                  <div className="flex shrink-0 items-baseline gap-2 font-mono text-small tabular-nums">
                    <span className="font-semibold text-heading">{row.valueText}</span>
                    {row.deltaText && (
                      <span className={DELTA_COLOR[row.deltaTone ?? "muted"]}>
                        {row.deltaText}
                      </span>
                    )}
                  </div>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-sm bg-page">
                  <div
                    style={{
                      transform: `scaleX(${ratio})`,
                      backgroundColor: METER_FILL[row.tone ?? "heading"],
                    }}
                    className="h-full w-full origin-left transition-transform duration-300 ease-out"
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
