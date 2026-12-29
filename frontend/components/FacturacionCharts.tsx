"use client";

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { AnimatedNumber } from "@/components/AnimatedNumber";
import type {
  FacturacionDiaSemanaItem,
  FacturacionHorarioItem,
  FacturacionPeliculaItem,
} from "@/types";

function fmtUsd(val: string | number | null | undefined): string {
  const n = Number(val ?? 0);
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(n) ? n : 0);
}

function fmtUsdCompact(val: number): string {
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(1)}M`;
  if (val >= 1_000) return `$${(val / 1_000).toFixed(val >= 10_000 ? 0 : 1)}k`;
  return `$${val.toFixed(0)}`;
}

function fmtBs(val: string | number | null | undefined): string {
  const n = Number(val ?? 0);
  return `Bs. ${new Intl.NumberFormat("es-VE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(n) ? n : 0)}`;
}

/* ============================================================================
 * 1. Mosaico Semanal de Ventas (L M M J V S D) — Pieza Editorial Protagonista
 * ============================================================================ */
interface WeekdaySalesStripProps {
  dias: FacturacionDiaSemanaItem[];
  unidadLabel: string;
  titulo?: string;
}

export const WeekdaySalesStrip = memo(function WeekdaySalesStrip({
  dias,
  unidadLabel,
  titulo = "Distribución semanal",
}: WeekdaySalesStripProps) {
  const [entered, setEntered] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  useEffect(() => {
    setEntered(false);
    const id = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(id);
  }, [dias]);

  const maxPct = useMemo(
    () => Math.max(...dias.map((d) => Number(d.porcentaje)), 0.01),
    [dias],
  );

  const activeDay = useMemo(() => {
    if (selectedIdx !== null) {
      return dias.find((d) => d.dia_idx === selectedIdx) ?? null;
    }
    return dias.find((d) => d.es_pico && Number(d.porcentaje) > 0) ?? dias[0] ?? null;
  }, [dias, selectedIdx]);

  return (
    <section
      aria-label={titulo}
      className="flex h-full flex-col justify-between rounded-lg border border-subtle bg-surface p-5 text-body"
    >
      <div className="flex items-baseline justify-between gap-3">
        <div>
          <h3 className="text-section font-semibold text-heading">{titulo}</h3>
          <p className="mt-1 text-small text-muted">Participación diaria Lunes a Domingo</p>
        </div>
        {activeDay && Number(activeDay.porcentaje) > 0 && (
          <span className="font-mono text-small font-medium tabular-nums text-heading">
            {activeDay.nombre}
            {activeDay.es_pico ? " · Pico" : ""}
          </span>
        )}
      </div>

      <div className="my-6 grid grid-cols-7 gap-2" role="list" aria-label={titulo}>
        {dias.map((dia) => {
          const pct = Number(dia.porcentaje);
          const ratio = pct / maxPct;
          const isPeak = dia.es_pico && pct > 0;
          const isSelected = activeDay?.dia_idx === dia.dia_idx;
          const intensity = Math.round(6 + ratio * 14);

          return (
            <div key={dia.dia_idx} role="listitem">
              <button
                type="button"
                aria-pressed={isSelected}
                onMouseEnter={() => setSelectedIdx(dia.dia_idx)}
                onFocus={() => setSelectedIdx(dia.dia_idx)}
                onClick={() => setSelectedIdx(dia.dia_idx)}
                className="group flex w-full flex-col items-center rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
              >
                <div
                  style={{
                    backgroundColor: isPeak
                      ? undefined
                      : `color-mix(in srgb, var(--text-heading) ${intensity}%, var(--bg-page))`,
                  }}
                  className={`flex aspect-square w-full items-center justify-center rounded-sm transition-colors duration-150 ${
                    isPeak ? "bg-primary text-inverse" : "border border-subtle text-heading"
                  } ${
                    isSelected
                      ? "ring-2 ring-primary ring-offset-2 ring-offset-surface"
                      : ""
                  }`}
                >
                  <span className="text-lg font-semibold sm:text-2xl">{dia.letra}</span>
                </div>
                <span
                  className={`mt-2 text-small font-semibold tabular-nums transition-colors duration-150 ${
                    isPeak ? "text-primary-ink" : isSelected ? "text-heading" : "text-muted"
                  }`}
                >
                  <AnimatedNumber value={pct} format="percentSmart" duration={0} fromZero={false} />
                </span>
              </button>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-2 gap-3 border-t border-subtle pt-4 sm:grid-cols-3">
        <div>
          <p className="text-small font-medium text-muted">Con IVA (USD)</p>
          <p className="mt-1 text-body font-semibold tabular-nums text-heading">
            <AnimatedNumber
              value={activeDay ? activeDay.total_con_iva_usd : 0}
              format="usd"
              duration={320}
            />
          </p>
        </div>
        <div className="text-right sm:text-left">
          <p className="text-small font-medium text-muted">Base sin IVA</p>
          <p className="mt-1 text-body font-semibold tabular-nums text-body">
            <AnimatedNumber
              value={activeDay ? activeDay.base_sin_iva_usd : 0}
              format="usd"
              duration={320}
            />
          </p>
        </div>
        <div className="col-span-2 flex items-baseline justify-between border-t border-subtle pt-2 sm:col-span-1 sm:block sm:border-t-0 sm:pt-0 sm:text-right">
          <p className="text-small font-medium text-muted capitalize">{unidadLabel}</p>
          <p className="mt-1 text-body font-semibold tabular-nums text-heading">
            <AnimatedNumber
              value={activeDay ? activeDay.volumen : 0}
              format="int"
              duration={320}
            />
          </p>
        </div>
      </div>
    </section>
  );
});

/* ============================================================================
 * 2. Gráfico Ejecutivo de Horario de Facturación (Hora Venezuela · VET)
 *    - Muestra todas las horas operativas (11h–22h/23h) con barras visibles +
 *      curva de tendencia suave + etiqueta % en cada hora activa.
 *    - Incluye banda ejecutiva de 4 franjas cinematográficas:
 *      Matinée (11–14h) · Tarde (14–17h) · Estelar (17–21h) · Nocturna (21–24h).
 * ============================================================================ */
interface HourlyBillingChartProps {
  horarios: FacturacionHorarioItem[];
  unidadLabel: string;
  titulo?: string;
  desgloseTitulo?: string;
  desgloseItems?: { label: string; sharePct: number }[];
}

export const HourlyBillingChart = memo(function HourlyBillingChart({
  horarios,
  unidadLabel,
  titulo = "Horario de facturación (VET)",
  desgloseTitulo = "Top sedes en esta franja",
  desgloseItems = [],
}: HourlyBillingChartProps) {
  const [entered, setEntered] = useState(false);
  const [hoveredHora, setHoveredHora] = useState<number | null>(null);
  const [expandedHora, setExpandedHora] = useState<number | null>(null);
  const trendPathRef = useRef<SVGPathElement | null>(null);
  const [trendLen, setTrendLen] = useState<number>(0);

  useEffect(() => {
    setEntered(false);
    setExpandedHora(null);
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setEntered(true));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [horarios]);

  // Quitar horas vacías en los extremos (ej. 23h en $0) para que el gráfico llene el 100% del ancho útil
  const visibleHorarios = useMemo(() => {
    const firstActive = horarios.findIndex((h) => Number(h.total_con_iva_usd) > 0);
    let lastActive = -1;
    for (let i = horarios.length - 1; i >= 0; i--) {
      const item = horarios[i];
      if (item && Number(item.total_con_iva_usd) > 0) {
        lastActive = i;
        break;
      }
    }
    if (firstActive === -1 || lastActive === -1) return horarios;
    const start = Math.max(0, Math.min(firstActive, horarios.findIndex((h) => h.hora >= 11)));
    const end = Math.min(horarios.length - 1, Math.max(lastActive, horarios.findIndex((h) => h.hora === 22)));
    return horarios.slice(start, end + 1);
  }, [horarios]);

  const { maxUsd, avgUsd, totalUsd, franjas } = useMemo(() => {
    const vals = visibleHorarios.map((h) => Number(h.total_con_iva_usd));
    const maxV = Math.max(...vals, 0);
    const activos = vals.filter((v) => v > 0);
    const totV = vals.reduce((a, b) => a + b, 0);
    const avgV = activos.length > 0 ? totV / activos.length : 0;

    const defs = [
      { id: "matinee", nombre: "Matinée", rango: "11–14h", min: 0, max: 13 },
      { id: "tarde", nombre: "Tarde", rango: "14–17h", min: 14, max: 16 },
      { id: "estelar", nombre: "Estelar", rango: "17–21h", min: 17, max: 20 },
      { id: "nocturna", nombre: "Nocturna", rango: "21–24h", min: 21, max: 23 },
    ];
    const calcFranjas = defs.map((f) => {
      const sum = horarios
        .filter((h) => h.hora >= f.min && h.hora <= f.max)
        .reduce((acc, h) => acc + Number(h.total_con_iva_usd), 0);
      const pct = totV > 0 ? (sum / totV) * 100 : 0;
      return { ...f, usd: sum, pct };
    });
    const maxFranjaUsd = Math.max(...calcFranjas.map((f) => f.usd), 0);

    return {
      maxUsd: maxV > 0 ? maxV * 1.18 : 100,
      avgUsd: avgV,
      totalUsd: totV,
      franjas: calcFranjas.map((f) => ({ ...f, esPico: maxFranjaUsd > 0 && f.usd === maxFranjaUsd })),
    };
  }, [horarios, visibleHorarios]);

  const activeSlot = useMemo(() => {
    if (expandedHora !== null) {
      return visibleHorarios.find((h) => h.hora === expandedHora) ?? null;
    }
    if (hoveredHora !== null) {
      return visibleHorarios.find((h) => h.hora === hoveredHora) ?? null;
    }
    return visibleHorarios.find((h) => h.es_pico && Number(h.total_con_iva_usd) > 0) ?? visibleHorarios[0] ?? null;
  }, [visibleHorarios, hoveredHora, expandedHora]);

  const activeIndex = useMemo(
    () => (activeSlot ? visibleHorarios.findIndex((h) => h.hora === activeSlot.hora) : -1),
    [visibleHorarios, activeSlot],
  );
  // Geometría SVG (se define aquí para calcular la posición exacta del tooltip sin cubrir la barra activa)
  const vbW = 720;
  const vbH = 210;
  const padL = 54;
  const padR = 14;
  const padT = 24;
  const padB = 28;
  const plotW = vbW - padL - padR;
  const plotH = vbH - padT - padB;
  const count = Math.max(visibleHorarios.length, 1);
  const step = plotW / count;
  const barW = Math.min(34, Math.max(16, step * 0.58));

  const tooltipAnchor = useMemo(() => {
    if (activeIndex < 0 || visibleHorarios.length === 0) {
      return { leftPct: 50, alignRightOfBar: true };
    }
    const barCenterPx = padL + activeIndex * step + step / 2;
    const barCenterPct = (barCenterPx / vbW) * 100;
    const alignRightOfBar = activeIndex < Math.ceil(visibleHorarios.length / 2);
    const leftPct = alignRightOfBar
      ? Math.min(54, Math.max(12, barCenterPct + 3.2))
      : Math.max(46, Math.min(88, barCenterPct - 3.2));
    return { leftPct, alignRightOfBar };
  }, [activeIndex, visibleHorarios.length, step]);

  const topDesgloseHora = useMemo(() => {
    if (!activeSlot || desgloseItems.length === 0) return [];
    const horaUsd = Number(activeSlot.total_con_iva_usd);
    const top4 = desgloseItems.slice(0, 4);
    const maxShare = Math.max(...top4.map((d) => d.sharePct), 1);
    return top4.map((d) => ({
      label: d.label,
      usd: (horaUsd * d.sharePct) / 100,
      ratio: Math.max(0.12, d.sharePct / maxShare),
    }));
  }, [activeSlot, desgloseItems]);

  const yTicks = [0, 0.5, 1];
  const avgY = avgUsd > 0 ? padT + plotH - (avgUsd / maxUsd) * plotH : null;

  // Curva suave de tendencia sobre los centros superiores de las barras
  const { trendPath, trendPoints } = useMemo(() => {
    if (visibleHorarios.length < 2 || totalUsd <= 0) {
      return { trendPath: "", trendPoints: [] as { hora: number; x: number; y: number; esPico: boolean; activo: boolean }[] };
    }
    const pts = visibleHorarios.map((slot, idx) => {
      const val = Number(slot.total_con_iva_usd);
      const x = padL + idx * step + step / 2;
      const h = val > 0 ? Math.max(5, (val / maxUsd) * plotH) : 2;
      const y = padT + plotH - h;
      return { hora: slot.hora, x, y, esPico: slot.es_pico && val > 0, activo: val > 0 };
    });
    const first = pts[0];
    if (!first) return { trendPath: "", trendPoints: pts };
    let d = `M ${first.x.toFixed(1)} ${first.y.toFixed(1)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      if (!p0 || !p1) continue;
      const cx = ((p0.x + p1.x) / 2).toFixed(1);
      d += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
    }
    return { trendPath: d, trendPoints: pts };
  }, [visibleHorarios, totalUsd, step, maxUsd, plotH]);

  useLayoutEffect(() => {
    if (trendPathRef.current && trendPath) {
      try {
        setTrendLen(trendPathRef.current.getTotalLength());
      } catch {
        setTrendLen(0);
      }
    }
  }, [trendPath]);

  return (
    <section
      aria-label={titulo}
      className="flex h-full flex-col justify-between rounded-lg border border-subtle bg-surface p-5"
    >
      {/* Cabecera con lectura en vivo */}
      <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-subtle pb-3">
        <div>
          <h3 className="text-section font-semibold text-heading">{titulo}</h3>
          <p className="mt-1 text-small text-muted">
            Curva de facturación Con IVA 16% por hora (Venezuela VET)
          </p>
        </div>

        {activeSlot && Number(activeSlot.total_con_iva_usd) > 0 ? (
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-right tabular-nums">
            <span className="font-mono text-small font-medium text-muted">{activeSlot.etiqueta}</span>
            <span className="text-section font-semibold text-primary-ink">
              <AnimatedNumber value={activeSlot.total_con_iva_usd} format="usd" duration={280} />
            </span>
            <span className="text-small text-muted">
              Sin IVA <AnimatedNumber value={activeSlot.base_sin_iva_usd} format="usd" duration={280} /> ·{" "}
              <AnimatedNumber value={activeSlot.volumen} format="int" duration={280} /> {unidadLabel}
            </span>
          </div>
        ) : (
          <span className="text-small text-muted">Sin actividad en el rango</span>
        )}
      </div>

      {/* Gráfico SVG: barras + curva + Tooltip flotante expandible con morphing (estilo Operate) */}
      <div
        className="relative mt-3 w-full"
        onMouseLeave={() => {
          setHoveredHora(null);
        }}
      >
        {/* Tooltip interactivo con morphing: hover compacto (una línea por dato) -> click expandido suave */}
        {activeSlot && Number(activeSlot.total_con_iva_usd) > 0 && (hoveredHora !== null || expandedHora !== null) && (() => {
          const isExpanded = expandedHora !== null;
          const deltaVsAvg =
            avgUsd > 0 ? ((Number(activeSlot.total_con_iva_usd) - avgUsd) / avgUsd) * 100 : null;
          return (
            <div
              style={{
                left: `${tooltipAnchor.leftPct}%`,
                transform: tooltipAnchor.alignRightOfBar
                  ? "translate3d(0, 0, 0)"
                  : "translate3d(-100%, 0, 0)",
              }}
              className={`absolute top-2 z-30 rounded-md border border-subtle bg-surface p-4 text-left shadow-float transition-[width,left,transform,opacity] duration-[260ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                isExpanded
                  ? "w-[288px] sm:w-[308px]"
                  : "pointer-events-none w-[248px]"
              }`}
            >
              {/* Encabezado en una sola línea limpia */}
              <div className="flex items-center justify-between gap-2 border-b border-subtle pb-2">
                <span className="whitespace-nowrap font-mono text-small font-semibold text-heading">
                  {activeSlot.etiqueta}
                </span>
                {isExpanded ? (
                  <button
                    type="button"
                    aria-label="Cerrar detalle de franja"
                    onClick={(e) => {
                      e.stopPropagation();
                      setExpandedHora(null);
                    }}
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded-sm text-small font-semibold text-muted transition-colors hover:bg-page hover:text-heading"
                  >
                    ✕
                  </button>
                ) : (
                  <span className="whitespace-nowrap rounded-sm border border-subtle bg-page px-2 py-0.5 text-small font-medium text-muted">
                    Clic · desglose
                  </span>
                )}
              </div>

              {/* Métricas principales alineadas en filas limpias sin saltos */}
              <div className="mt-2 space-y-2 text-small tabular-nums">
                <div className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2 whitespace-nowrap text-muted">
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                    Facturado
                  </span>
                  <strong className="whitespace-nowrap text-control font-semibold text-heading">
                    {fmtUsd(activeSlot.total_con_iva_usd)}
                  </strong>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2 whitespace-nowrap text-muted">
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: "var(--text-heading)", opacity: 0.55 }}
                      aria-hidden="true"
                    />
                    <span className="capitalize">{unidadLabel}</span>
                  </span>
                  <span className="flex items-baseline gap-2 whitespace-nowrap">
                    <strong className="font-semibold text-heading">
                      {activeSlot.volumen.toLocaleString("es-VE")}
                    </strong>
                    <span className="text-small font-semibold text-primary-ink">
                      {Number(activeSlot.porcentaje).toFixed(1)}%
                    </span>
                  </span>
                </div>

                {deltaVsAvg !== null && (
                  <div className="flex items-center justify-between gap-3 text-small">
                    <span className="whitespace-nowrap text-muted">vs. promedio</span>
                    <span
                      className="whitespace-nowrap font-semibold"
                      style={{
                        color: deltaVsAvg >= 0 ? "var(--color-success)" : "var(--color-warning)",
                      }}
                    >
                      {deltaVsAvg >= 0 ? "▲ +" : "▼ "}
                      {Math.abs(deltaVsAvg).toFixed(0)}%
                    </span>
                  </div>
                )}
              </div>

              {/* Sección expandible animada con CSS Grid (morphing real 0fr -> 1fr) */}
              {topDesgloseHora.length > 0 && (
                <div
                  className={`grid transition-[grid-template-rows,opacity,margin] duration-[280ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    isExpanded ? "mt-3 grid-rows-[1fr] opacity-100" : "mt-0 grid-rows-[0fr] opacity-0"
                  }`}
                >
                  <div className="overflow-hidden">
                    <div className="border-t border-subtle pt-3">
                      <p className="mb-2 text-small font-medium text-muted">
                        {desgloseTitulo}
                      </p>
                      <div className="space-y-2">
                        {topDesgloseHora.map((it, idx) => (
                          <div key={it.label} className="space-y-1 text-small tabular-nums">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate font-medium text-heading" title={it.label}>
                                {it.label}
                              </span>
                              <span className="shrink-0 whitespace-nowrap font-semibold text-heading">
                                {fmtUsd(it.usd)}
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-sm bg-page">
                              <div
                                style={{
                                  transform: `scaleX(${isExpanded ? Math.max(0.02, it.ratio) : 0})`,
                                  backgroundColor: idx === 0 ? "var(--color-primary)" : "var(--text-heading)",
                                  opacity: idx === 0 ? 0.92 : 0.36,
                                  transitionDelay: `${idx * 45}ms`,
                                }}
                                className="h-full w-full origin-left transition-transform duration-[360ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        <div className="w-full overflow-x-auto">
          <div className="min-w-[460px] sm:min-w-0">
            <svg
              viewBox={`0 0 ${vbW} ${vbH}`}
              className="h-[210px] w-full select-none overflow-visible"
              role="img"
              aria-label={titulo}
            >
          {/* Rejilla horizontal + eje Y */}
          {yTicks.map((t) => {
            const y = padT + plotH * (1 - t);
            return (
              <g key={t}>
                <line
                  x1={padL}
                  x2={vbW - padR}
                  y1={y}
                  y2={y}
                  stroke="var(--border-subtle)"
                  strokeWidth={t === 0 ? 1 : 0.8}
                  strokeDasharray={t === 0 ? undefined : "3 4"}
                />
                <text
                  x={padL - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  fill="var(--text-muted)"
                  fontSize="10.5"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {fmtUsdCompact(maxUsd * t)}
                </text>
              </g>
            );
          })}

          {/* Línea de promedio horario */}
          {avgY !== null && (
            <g>
              <line
                x1={padL}
                x2={vbW - padR}
                y1={avgY}
                y2={avgY}
                stroke="var(--color-primary-ink)"
                strokeWidth="1"
                strokeDasharray="4 4"
                opacity="0.45"
              />
              <text
                x={vbW - padR}
                y={avgY - 5}
                textAnchor="end"
                fill="var(--color-primary-ink)"
                fontSize="9.5"
                fontWeight="600"
                opacity="0.85"
              >
                Prom. {fmtUsdCompact(avgUsd)}
              </text>
            </g>
          )}

          {/* Barras por hora */}
          {visibleHorarios.map((slot, idx) => {
            const val = Number(slot.total_con_iva_usd);
            const pct = Number(slot.porcentaje);
            const isPeak = slot.es_pico && val > 0;
            const isActive = activeSlot?.hora === slot.hora;
            const xCenter = padL + idx * step + step / 2;
            const xBar = xCenter - barW / 2;
            const rawH = val > 0 ? Math.max(5, (val / maxUsd) * plotH) : 2;
            const yBar = padT + plotH - rawH;

            const barFill = isPeak
              ? "var(--color-primary)"
              : val > 0
                ? "var(--text-heading)"
                : "var(--border-subtle)";
            const barOpacity = isPeak
              ? 1
              : val > 0
                ? isActive
                  ? 0.82
                  : 0.28
                : 0.35;

            return (
              <g
                key={slot.hora}
                className="cursor-pointer"
                tabIndex={0}
                role="button"
                aria-label={`${slot.etiqueta}: ${fmtUsd(val)} (${pct.toFixed(1)}%)`}
                onMouseEnter={() => setHoveredHora(slot.hora)}
                onFocus={() => setHoveredHora(slot.hora)}
                onClick={() =>
                  setExpandedHora((prev) => (prev === slot.hora ? null : slot.hora))
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setExpandedHora((prev) => (prev === slot.hora ? null : slot.hora));
                  }
                }}
              >
                <rect
                  x={padL + idx * step}
                  y={padT}
                  width={step}
                  height={plotH + padB}
                  fill="transparent"
                />

                <g
                  style={{
                    transformOrigin: `${xCenter}px ${padT + plotH}px`,
                    transform: entered ? "scaleY(1)" : "scaleY(0.04)",
                    transition: `transform 460ms cubic-bezier(0.23, 1, 0.32, 1) ${idx * 22}ms`,
                  }}
                >
                  <rect
                    x={xBar}
                    y={yBar}
                    width={barW}
                    height={rawH}
                    rx={val > 0 ? 4 : 1}
                    fill={barFill}
                    opacity={barOpacity}
                    style={{ transition: "opacity 160ms ease" }}
                  />
                </g>

                {/* Etiqueta % siempre visible en horas con venta para lectura ejecutiva inmediata */}
                {val > 0 && (
                  <text
                    x={xCenter}
                    y={yBar - 8}
                    textAnchor="middle"
                    fill={isPeak ? "var(--color-primary-ink)" : isActive ? "var(--text-heading)" : "var(--text-muted)"}
                    fontSize={isPeak || isActive ? "10.5" : "9.5"}
                    fontWeight={isPeak || isActive ? "600" : "500"}
                    style={{
                      fontVariantNumeric: "tabular-nums",
                      opacity: entered ? 1 : 0,
                      transition: `opacity 240ms cubic-bezier(0.23, 1, 0.32, 1) ${140 + idx * 24}ms`,
                    }}
                  >
                    {pct >= 1 ? `${pct.toFixed(0)}%` : "<1%"}
                  </text>
                )}

                <text
                  x={xCenter}
                  y={vbH - 7}
                  textAnchor="middle"
                  fill={isPeak || isActive ? "var(--text-heading)" : "var(--text-muted)"}
                  fontSize="11"
                  fontWeight={isPeak || isActive ? "600" : "400"}
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {slot.hora}h
                </text>
              </g>
            );
          })}

          {/* Curva suave de tendencia dibujándose de izquierda a derecha */}
          {trendPath && (
            <path
              ref={trendPathRef}
              d={trendPath}
              fill="none"
              stroke="var(--color-primary)"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeDasharray={trendLen > 0 ? trendLen : undefined}
              strokeDashoffset={entered || trendLen === 0 ? 0 : trendLen}
              opacity={entered ? 0.72 : 0}
              style={{
                pointerEvents: "none",
                transition: "stroke-dashoffset 640ms cubic-bezier(0.23, 1, 0.32, 1) 180ms, opacity 240ms ease 140ms",
              }}
            />
          )}

          {/* Nodos sutiles sobre la curva con foco en la hora activa */}
          {trendPoints.map((pt, idx) => {
            if (!pt.activo) return null;
            const isFocused = activeSlot?.hora === pt.hora;
            return (
              <circle
                key={`node-${pt.hora}`}
                cx={pt.x}
                cy={pt.y}
                r={isFocused ? 3.8 : pt.esPico ? 3.2 : 2.1}
                fill={isFocused || pt.esPico ? "var(--color-primary)" : "var(--bg-surface)"}
                stroke="var(--color-primary)"
                strokeWidth={isFocused ? 1.8 : 1.3}
                style={{
                  pointerEvents: "none",
                  opacity: entered ? 1 : 0,
                  transition: `opacity 260ms ease ${220 + idx * 24}ms, r 160ms cubic-bezier(0.23, 1, 0.32, 1)`,
                }}
              />
            );
          })}
            </svg>
          </div>
        </div>
      </div>

      {/* Banda ejecutiva de 4 Franjas Cinematográficas (Matinée · Tarde · Estelar · Nocturna) */}
      <div className="mt-4 grid grid-cols-2 gap-3 border-t border-subtle pt-3 sm:grid-cols-4">
        {franjas.map((f, idx) => (
          <div
            key={f.id}
            style={{
              opacity: entered ? 1 : 0,
              transform: entered ? "translate3d(0, 0, 0)" : "translate3d(0, 6px, 0)",
              transition: `opacity 280ms cubic-bezier(0.22, 1, 0.36, 1) ${120 + idx * 45}ms, transform 280ms cubic-bezier(0.22, 1, 0.36, 1) ${120 + idx * 45}ms`,
            }}
            className="min-w-0"
          >
            <div className="flex items-baseline justify-between gap-1 text-small">
              <span className={`font-medium ${f.esPico ? "text-primary-ink font-semibold" : "text-muted"}`}>
                {f.nombre} <span className="font-normal text-muted">({f.rango})</span>
              </span>
              <span className={`font-semibold tabular-nums ${f.esPico ? "text-primary-ink" : "text-heading"}`}>
                <AnimatedNumber value={f.pct} format="percent0" duration={520} />
              </span>
            </div>
            <p className="mt-1 truncate text-small font-semibold tabular-nums text-heading">
              <AnimatedNumber value={f.usd} format="usd" duration={520} />
            </p>
          </div>
        ))}
      </div>
    </section>
  );
});

/* ============================================================================
 * 3. Ranking Animado de Taquilla por Película
 * ============================================================================ */
interface FilmRankingBarsProps {
  peliculas: FacturacionPeliculaItem[];
}

export const FilmRankingBars = memo(function FilmRankingBars({ peliculas }: FilmRankingBarsProps) {
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    setEntered(false);
    const id = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(id);
  }, [peliculas]);

  const maxUsd = useMemo(
    () => Math.max(...peliculas.map((p) => Number(p.total_con_iva_usd)), 0.01),
    [peliculas],
  );

  if (peliculas.length === 0) {
    return null;
  }

  return (
    <section
      aria-label="Participación de Taquilla por Película"
      className="rounded-lg border border-subtle bg-surface p-5"
    >
      <div className="mb-5 flex items-baseline justify-between gap-3 border-b border-subtle pb-3">
        <div>
          <h3 className="text-section font-semibold text-heading">
            Participación de taquilla por película
          </h3>
          <p className="mt-1 text-small text-muted">
            Recaudación proporcional Con IVA 16% (USD) y porcentaje de ocupación en sala
          </p>
        </div>
        <span className="font-mono text-small font-medium tabular-nums text-muted">
          Top {Math.min(peliculas.length, 8)} de {peliculas.length} títulos
        </span>
      </div>

      <div className="space-y-4">
        {peliculas.slice(0, 8).map((p, idx) => {
          const usd = Number(p.total_con_iva_usd);
          const ratio = Math.max(0.03, usd / maxUsd);
          const isLeader = idx === 0;
          const barOpacity = isLeader ? 1 : Math.max(0.28, 0.72 - idx * 0.06);

          return (
            <div
              key={`${p.pelicula_titulo}-${idx}`}
              style={{
                opacity: entered ? 1 : 0,
                transform: entered ? "translate3d(0, 0, 0)" : "translate3d(-6px, 0, 0)",
                transition: `opacity 320ms cubic-bezier(0.22, 1, 0.36, 1) ${idx * 40}ms, transform 320ms cubic-bezier(0.22, 1, 0.36, 1) ${idx * 40}ms`,
              }}
              className="space-y-2"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <div className="flex min-w-0 items-baseline gap-2">
                  <span
                    className={`w-5 shrink-0 text-right font-mono text-small font-semibold tabular-nums ${
                      isLeader ? "text-primary-ink" : "text-muted"
                    }`}
                  >
                    {idx + 1}.
                  </span>
                  <span className="truncate text-body font-semibold text-heading">
                    {p.pelicula_titulo}
                  </span>
                  {p.formatos.length > 0 && (
                    <span className="shrink-0 text-small font-medium text-muted">
                      {p.formatos.join(" · ")}
                    </span>
                  )}
                </div>

                <div className="flex items-baseline gap-4 tabular-nums">
                  <span className="text-small text-muted">
                    <AnimatedNumber value={p.boletos_vendidos} format="int" duration={520} /> bol. ·{" "}
                    <AnimatedNumber value={p.ocupacion_pct} format="percent0" duration={520} /> ocup.
                  </span>
                  <span className="min-w-[92px] text-right text-control font-semibold text-heading">
                    <AnimatedNumber value={usd} format="usd" duration={560} />
                  </span>
                  <span
                    className={`w-12 text-right font-mono text-small font-semibold ${
                      isLeader ? "text-primary-ink" : "text-muted"
                    }`}
                  >
                    <AnimatedNumber value={p.porcentaje_participacion} format="percent1" duration={540} />
                  </span>
                </div>
              </div>

              <div className="h-2 w-full overflow-hidden rounded-sm bg-page">
                <div
                  style={{
                    width: "100%",
                    backgroundColor: isLeader ? "var(--color-primary)" : "var(--text-heading)",
                    opacity: barOpacity,
                    transformOrigin: "left center",
                    transform: entered ? `scaleX(${ratio})` : "scaleX(0)",
                    transition: `transform 580ms cubic-bezier(0.22, 1, 0.36, 1) ${idx * 45}ms`,
                  }}
                  className="h-full rounded-sm"
                />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
});
