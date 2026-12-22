"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

/* ============================================================================
 * MotionCharts — Primitivas animadas data-driven para Cines Unidos CRM
 * Inspirado en interfaces Operate de alta precisión (odómetro vertical,
 * medidor semicircular de 40 ticks, barras discretas de 20 segmentos,
 * micro-gráficos KPI y sparklines interactivas con hover magnético en tablas).
 * ============================================================================ */

const TONE_CSS: Record<"primary" | "success" | "warning" | "danger" | "heading", string> = {
  primary: "var(--color-primary)",
  success: "var(--color-success)",
  warning: "var(--color-warning)",
  danger: "var(--color-danger)",
  heading: "var(--text-heading)",
};

/* ----------------------------------------------------------------------------
 * 1. OdometerNumber — Dígitos que ruedan verticalmente hacia el valor final
 * ---------------------------------------------------------------------------- */
export function OdometerNumber({
  value,
  prefix = "",
  suffix = "",
  decimals = 0,
  locale = "en-US",
  className = "",
}: {
  value: number | string | null | undefined;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  locale?: "en-US" | "es-VE";
  className?: string;
}) {
  const numeric = Number(value ?? 0);
  const safeVal = Number.isFinite(numeric) ? numeric : 0;
  const formatted = useMemo(() => {
    const abs = Math.abs(safeVal);
    const sign = safeVal < 0 ? "-" : "";
    const body = new Intl.NumberFormat(locale, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(abs);
    return `${sign}${prefix}${body}${suffix}`;
  }, [safeVal, prefix, suffix, decimals, locale]);

  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setMounted(true));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, []);

  const chars = formatted.split("");

  return (
    <span
      className={`inline-flex items-baseline tabular-nums leading-none ${className}`}
      aria-label={formatted}
    >
      {chars.map((ch, idx) => {
        const isDigit = ch >= "0" && ch <= "9";
        if (!isDigit) {
          return (
            <span key={`sep-${idx}-${ch}`} aria-hidden="true" className="inline-block">
              {ch}
            </span>
          );
        }
        const digit = Number(ch);
        const offsetPct = mounted ? digit * 10 : 0;
        return (
          <span
            key={`dig-${idx}`}
            aria-hidden="true"
            className="odometer-slot relative inline-block h-[1em] overflow-hidden align-baseline"
          >
            <span
              style={{
                transform: `translate3d(0, -${offsetPct}%, 0)`,
                transitionDelay: `${Math.min(idx * 24, 180)}ms`,
              }}
              className="odometer-ribbon flex flex-col transition-transform duration-[540ms] ease-[cubic-bezier(0.23,1,0.32,1)]"
            >
              {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
                <span key={n} className="block h-[1em] leading-[1em]">
                  {n}
                </span>
              ))}
            </span>
          </span>
        );
      })}
    </span>
  );
}

/* ----------------------------------------------------------------------------
 * 2. MiniKpiVisual — Micro-gráfico integrado dentro de KPI cards
 *    variants: "sparkline" | "dots" | "bars"
 * ---------------------------------------------------------------------------- */
export function MiniKpiVisual({
  variant,
  data,
  filledCount,
  totalCount = 20,
  tone = "primary",
  height = 30,
}: {
  variant: "sparkline" | "dots" | "bars";
  data?: number[];
  filledCount?: number;
  totalCount?: number;
  tone?: "primary" | "success" | "warning" | "danger" | "heading";
  height?: number;
}) {
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    setEntered(false);
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setEntered(true));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [variant, filledCount, totalCount, data]);

  const activeColor = TONE_CSS[tone];

  if (variant === "dots") {
    const total = Math.max(4, Math.min(24, totalCount));
    const filled = Math.max(0, Math.min(total, filledCount ?? 0));
    return (
      <div
        className="grid grid-cols-10 gap-1"
        aria-hidden="true"
        style={{ maxWidth: 168 }}
      >
        {Array.from({ length: total }).map((_, idx) => {
          const isOn = idx < filled;
          return (
            <span
              key={idx}
              style={{
                backgroundColor: isOn ? activeColor : "var(--border-subtle)",
                opacity: entered ? (isOn ? 1 : 0.45) : 0,
                transform: entered ? "scale(1)" : "scale(0.55)",
                transitionDelay: `${idx * 18}ms`,
              }}
              className="block h-2 w-2 rounded-[2px] transition-[transform,opacity,background-color] duration-[280ms] ease-[cubic-bezier(0.23,1,0.32,1)]"
            />
          );
        })}
      </div>
    );
  }

  if (variant === "bars") {
    const vals =
      data && data.length > 0
        ? data
        : Array.from({ length: 16 }, (_, i) => {
            const ratio = filledCount !== undefined ? filledCount / Math.max(1, totalCount) : 0.65;
            return i / 16 < ratio ? 40 + ((i * 23) % 60) : 18;
          });
    const maxV = Math.max(...vals, 1);
    return (
      <div
        className="flex items-end gap-[3px]"
        style={{ height }}
        aria-hidden="true"
      >
        {vals.map((v, idx) => {
          const pct = Math.max(16, Math.round((v / maxV) * 100));
          const highlight = idx >= vals.length - 3;
          return (
            <span
              key={idx}
              style={{
                height: `${pct}%`,
                backgroundColor: highlight ? activeColor : "var(--text-heading)",
                opacity: entered ? (highlight ? 0.95 : 0.28) : 0,
                transform: entered ? "scaleY(1)" : "scaleY(0.1)",
                transitionDelay: `${idx * 20}ms`,
              }}
              className="block flex-1 origin-bottom rounded-t-[2px] transition-[transform,opacity] duration-[360ms] ease-[cubic-bezier(0.23,1,0.32,1)]"
            />
          );
        })}
      </div>
    );
  }

  // variant === "sparkline"
  const pts = data && data.length >= 2 ? data : [38, 44, 41, 52, 49, 58, 63, 60, 72, 78];
  const minV = Math.min(...pts);
  const maxV = Math.max(...pts);
  const span = Math.max(maxV - minV, 1);
  const w = 160;
  const h = height;
  const pad = 4;
  const coords = pts.map((v, i) => ({
    x: pad + (i / (pts.length - 1)) * (w - pad * 2),
    y: h - pad - ((v - minV) / span) * (h - pad * 2),
  }));
  const d = coords.reduce((acc, p, i) => {
    if (i === 0) return `M ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
    const prev = coords[i - 1]!;
    const cx = ((prev.x + p.x) / 2).toFixed(1);
    return `${acc} C ${cx} ${prev.y.toFixed(1)}, ${cx} ${p.y.toFixed(1)}, ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
  }, "");
  const last = coords[coords.length - 1]!;

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className="w-full overflow-visible"
      style={{ height, maxWidth: 180 }}
      aria-hidden="true"
    >
      <path
        d={d}
        fill="none"
        stroke={activeColor}
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        pathLength={100}
        strokeDasharray="100"
        strokeDashoffset={entered ? 0 : 100}
        className="transition-[stroke-dashoffset] duration-[680ms] ease-[cubic-bezier(0.23,1,0.32,1)]"
      />
      <circle
        cx={last.x}
        cy={last.y}
        r="3"
        fill="var(--bg-surface)"
        stroke={activeColor}
        strokeWidth="2"
        style={{
          opacity: entered ? 1 : 0,
          transitionDelay: "520ms",
        }}
        className="transition-opacity duration-200"
      />
    </svg>
  );
}

/* ----------------------------------------------------------------------------
 * 3. RadialTickGauge — Arco semicircular de 40 segmentos radiales animados
 *    + filas opcionales SegmentedTickRow (20 barritas verticales discretas)
 * ---------------------------------------------------------------------------- */
export interface SegmentedTickRowItem {
  id: string | number;
  label: string;
  value: number;
  max: number;
  valueText?: string;
  deltaText?: string;
  deltaTone?: "success" | "danger" | "warning" | "muted";
  tone?: "primary" | "success" | "warning" | "danger" | "heading";
}

export function RadialTickGauge({
  title,
  subtitle,
  percentage,
  centerDetail,
  tone = "primary",
  ticks = 40,
  rows = [],
  actionLabel,
  onAction,
}: {
  title: string;
  subtitle?: string;
  percentage: number;
  centerDetail: string;
  tone?: "primary" | "success" | "warning" | "danger" | "heading";
  ticks?: number;
  rows?: SegmentedTickRowItem[];
  actionLabel?: string;
  onAction?: () => void;
}) {
  const safePct = Math.max(0, Math.min(100, Number.isFinite(percentage) ? percentage : 0));
  const activeTicks = Math.round((safePct / 100) * ticks);
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    setEntered(false);
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setEntered(true));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [safePct, ticks]);

  const activeColor = TONE_CSS[tone];
  const cx = 130;
  const cy = 114;
  const rInner = 74;
  const rOuter = 96;

  return (
    <section
      aria-label={title}
      className="flex h-full flex-col justify-between rounded-[12px] border border-subtle bg-surface p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-heading">{title}</h3>
          {subtitle && <p className="mt-0.5 text-[12px] text-muted">{subtitle}</p>}
        </div>
        {actionLabel && onAction && (
          <button
            type="button"
            onClick={onAction}
            className="press-tactile shrink-0 rounded-[6px] border border-subtle bg-page px-2.5 py-1 text-[11.5px] font-semibold text-heading transition-colors hover:border-primary"
          >
            {actionLabel}
          </button>
        )}
      </div>

      {/* Arco semicircular de 40 ticks radiales */}
      <div className="relative mx-auto my-2 flex w-full max-w-[270px] flex-col items-center">
        <svg viewBox="0 0 260 132" className="w-full select-none overflow-visible" role="img" aria-label={`${title}: ${safePct.toFixed(1)}%`}>
          {Array.from({ length: ticks }).map((_, i) => {
            // De 180 deg (izquierda) hasta 0 deg (derecha)
            const frac = i / (ticks - 1);
            const angleRad = Math.PI * (1 - frac);
            const x1 = cx + rInner * Math.cos(angleRad);
            const y1 = cy - rInner * Math.sin(angleRad);
            const x2 = cx + rOuter * Math.cos(angleRad);
            const y2 = cy - rOuter * Math.sin(angleRad);
            const isLit = i < activeTicks;
            return (
              <line
                key={i}
                x1={x1.toFixed(2)}
                y1={y1.toFixed(2)}
                x2={x2.toFixed(2)}
                y2={y2.toFixed(2)}
                stroke={isLit ? activeColor : "var(--border-subtle)"}
                strokeWidth="3.2"
                strokeLinecap="round"
                style={{
                  opacity: entered ? (isLit ? 1 : 0.45) : 0.2,
                  transitionDelay: `${i * 12}ms`,
                }}
                className="transition-[stroke,opacity] duration-[240ms] ease-[cubic-bezier(0.23,1,0.32,1)]"
              />
            );
          })}
        </svg>

        <div className="-mt-12 text-center">
          <div className="text-[28px] font-semibold tracking-[-0.03em] text-heading sm:text-[32px]">
            <OdometerNumber value={safePct} decimals={safePct % 1 === 0 ? 0 : 1} suffix="%" />
          </div>
          <p className="mt-1 text-[12px] text-muted">{centerDetail}</p>
        </div>
      </div>

      {/* Filas con barras discretas de 20 palitos verticales */}
      {rows.length > 0 && (
        <div className="mt-4 space-y-2 border-t border-subtle pt-3.5">
          {rows.map((row, rowIdx) => (
            <SegmentedTickRow key={row.id} item={row} entered={entered} rowDelayMs={rowIdx * 55} />
          ))}
        </div>
      )}
    </section>
  );
}

export function SegmentedTickRow({
  item,
  entered = true,
  rowDelayMs = 0,
  segments = 20,
}: {
  item: SegmentedTickRowItem;
  entered?: boolean;
  rowDelayMs?: number;
  segments?: number;
}) {
  const ratio = item.max > 0 ? Math.max(0, Math.min(1, item.value / item.max)) : 0;
  const lit = Math.round(ratio * segments);
  const barColor = TONE_CSS[item.tone ?? "heading"];
  const deltaColor =
    item.deltaTone === "success"
      ? "var(--color-success)"
      : item.deltaTone === "danger"
        ? "var(--color-danger)"
        : item.deltaTone === "warning"
          ? "var(--color-warning)"
          : "var(--text-muted)";

  return (
    <div className="flex items-center justify-between gap-3 rounded-[8px] border border-subtle bg-page px-3 py-2 text-[12px]">
      <span className="min-w-0 flex-1 truncate font-medium text-heading" title={item.label}>
        {item.label}
      </span>

      <div className="hidden items-center gap-[2.5px] sm:flex" aria-hidden="true">
        {Array.from({ length: segments }).map((_, i) => {
          const isLit = i < lit;
          return (
            <span
              key={i}
              style={{
                backgroundColor: isLit ? barColor : "var(--border-subtle)",
                opacity: entered ? (isLit ? 0.92 : 0.45) : 0.15,
                transitionDelay: `${rowDelayMs + i * 14}ms`,
              }}
              className="block h-3.5 w-[2.5px] rounded-[1px] transition-[opacity,background-color] duration-200"
            />
          );
        })}
      </div>

      <div className="flex shrink-0 items-center gap-2 tabular-nums">
        <span className="font-semibold text-heading">
          {item.valueText ?? `${item.value} / ${item.max}`}
        </span>
        {item.deltaText && (
          <span
            style={{
              color: deltaColor,
              opacity: entered ? 1 : 0,
              transitionDelay: `${rowDelayMs + 280}ms`,
            }}
            className="min-w-[36px] text-right text-[11px] font-semibold transition-opacity duration-200"
          >
            {item.deltaText}
          </span>
        )}
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------------------
 * 4. InteractiveRowSparkline — Mini-sparkline con tooltip magnético en tablas
 * ---------------------------------------------------------------------------- */
export interface SparklinePoint {
  label: string;
  value: number;
  formattedValue?: string;
}

export function InteractiveRowSparkline({
  points,
  tone = "success",
  width = 112,
  height = 28,
  ariaLabel,
}: {
  points: SparklinePoint[];
  tone?: "primary" | "success" | "warning" | "danger" | "heading";
  width?: number;
  height?: number;
  ariaLabel?: string;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [entered, setEntered] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setEntered(true));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, []);

  const strokeColor = TONE_CSS[tone];
  const padX = 5;
  const padY = 5;

  const { pathD, coords } = useMemo(() => {
    if (points.length < 2) {
      return { pathD: "", coords: [] as { x: number; y: number }[] };
    }
    const vals = points.map((p) => p.value);
    const minV = Math.min(...vals);
    const maxV = Math.max(...vals);
    const span = Math.max(maxV - minV, 0.01);
    const c = points.map((p, i) => ({
      x: padX + (i / (points.length - 1)) * (width - padX * 2),
      y: height - padY - ((p.value - minV) / span) * (height - padY * 2),
    }));
    const d = c.reduce((acc, pt, i) => {
      if (i === 0) return `M ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
      const prev = c[i - 1]!;
      const cx = ((prev.x + pt.x) / 2).toFixed(1);
      return `${acc} C ${cx} ${prev.y.toFixed(1)}, ${cx} ${pt.y.toFixed(1)}, ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
    }, "");
    return { pathD: d, coords: c };
  }, [points, width, height]);

  if (points.length < 2) {
    return <span className="text-[11px] text-muted">—</span>;
  }

  function handleMove(e: React.MouseEvent<HTMLDivElement>) {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect || points.length < 2) return;
    const relX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const idx = Math.round((relX / rect.width) * (points.length - 1));
    setHoverIdx(Math.max(0, Math.min(points.length - 1, idx)));
  }

  const activePoint = hoverIdx !== null ? points[hoverIdx] : null;
  const activeCoord = hoverIdx !== null ? coords[hoverIdx] : null;

  return (
    <div
      ref={wrapRef}
      onMouseMove={handleMove}
      onMouseLeave={() => setHoverIdx(null)}
      className="relative inline-flex cursor-crosshair items-center justify-center py-0.5"
      style={{ width, height }}
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        width={width}
        height={height}
        className="overflow-visible"
        role={ariaLabel ? "img" : undefined}
        aria-label={ariaLabel}
      >
        <path
          d={pathD}
          fill="none"
          stroke={strokeColor}
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          pathLength={100}
          strokeDasharray="100"
          strokeDashoffset={entered ? 0 : 100}
          className="transition-[stroke-dashoffset] duration-[580ms] ease-[cubic-bezier(0.23,1,0.32,1)]"
        />
        {activeCoord && (
          <>
            <line
              x1={activeCoord.x}
              x2={activeCoord.x}
              y1={2}
              y2={height - 2}
              stroke="var(--border-subtle)"
              strokeWidth="1"
              strokeDasharray="2 2"
            />
            <circle
              cx={activeCoord.x}
              cy={activeCoord.y}
              r="3.2"
              fill="var(--bg-surface)"
              stroke={strokeColor}
              strokeWidth="2"
            />
          </>
        )}
      </svg>

      {activePoint && activeCoord && (
        <div
          style={
            {
              left: `${Math.max(12, Math.min(width - 12, activeCoord.x))}px`,
              transform: "translate3d(-50%, -100%, 0)",
            } as CSSProperties
          }
          className="pointer-events-none absolute -top-1.5 z-30 whitespace-nowrap rounded-[7px] border border-subtle bg-surface px-2.5 py-1 text-[11px] tabular-nums shadow-md"
        >
          <span className="font-medium text-muted">{activePoint.label}</span>{" "}
          <strong style={{ color: strokeColor }} className="font-semibold">
            {activePoint.formattedValue ?? activePoint.value.toLocaleString("en-US")}
          </strong>
        </div>
      )}
    </div>
  );
}
