"use client";

import { useEffect, useMemo, useState } from "react";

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
 *    - Altura sincronizada con el gráfico horario (h-full flex-col justify-between).
 *    - Día pico iluminado en carmesí Cines Unidos (#E4002B), resto en escala tonal
 *      de grafito proporcional al % real.
 *    - Solo anima transform y opacity (GPU, sin layout thrashing).
 * ============================================================================ */
interface WeekdaySalesStripProps {
  dias: FacturacionDiaSemanaItem[];
  unidadLabel: string;
  titulo?: string;
}

export function WeekdaySalesStrip({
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
      className="flex h-full flex-col justify-between rounded-[12px] border border-[#27272A] bg-[#111113] p-5 text-[#F4F4F5]"
    >
      {/* Cabecera limpia sin ruido */}
      <div className="flex items-baseline justify-between gap-3">
        <div>
          <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-white">{titulo}</h3>
          <p className="mt-0.5 text-[12px] text-[#A1A1AA]">Participación diaria Lunes a Domingo</p>
        </div>
        {activeDay && Number(activeDay.porcentaje) > 0 && (
          <span className="text-[12px] font-medium tabular-nums text-[#E4E4E7]">
            {activeDay.nombre}
            {activeDay.es_pico ? " · Pico" : ""}
          </span>
        )}
      </div>

      {/* Mosaico L M M J V S D */}
      <div className="my-6 grid grid-cols-7 gap-2" role="list" aria-label={titulo}>
        {dias.map((dia, index) => {
          const pct = Number(dia.porcentaje);
          const ratio = pct / maxPct;
          const isPeak = dia.es_pico && pct > 0;
          const isSelected = activeDay?.dia_idx === dia.dia_idx;

          // Rampa tonal grafito fiel a la referencia visual (más luminoso = mayor venta)
          const channel = Math.round(36 + ratio * 84); // 36 (#242424) .. 120 (#787878)
          const tileBg = isPeak ? "#E4002B" : `rgb(${channel}, ${channel}, ${channel + 2})`;

          return (
            <button
              key={dia.dia_idx}
              type="button"
              role="listitem"
              aria-pressed={isSelected}
              onMouseEnter={() => setSelectedIdx(dia.dia_idx)}
              onFocus={() => setSelectedIdx(dia.dia_idx)}
              onClick={() => setSelectedIdx(dia.dia_idx)}
              className="group flex flex-col items-center focus:outline-none"
            >
              <div
                style={{
                  backgroundColor: tileBg,
                  opacity: entered ? 1 : 0,
                  transform: entered ? "translateY(0)" : "translateY(6px)",
                  transitionDelay: `${index * 35}ms`,
                }}
                className={`flex aspect-square w-full items-center justify-center rounded-[6px] transition-[transform,opacity,box-shadow] duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] group-hover:-translate-y-0.5 ${
                  isSelected
                    ? "ring-2 ring-white/90 ring-offset-2 ring-offset-[#111113]"
                    : "ring-1 ring-white/[0.08]"
                }`}
              >
                <span className="text-lg font-semibold tracking-tight text-white sm:text-2xl">
                  {dia.letra}
                </span>
              </div>
              <span
                className={`mt-2.5 text-[12px] font-semibold tabular-nums sm:text-[13px] ${
                  isPeak ? "text-[#FF4D6A]" : isSelected ? "text-white" : "text-[#A1A1AA]"
                }`}
              >
                {pct >= 10 || pct === 0 ? `${pct.toFixed(0)}%` : `${pct.toFixed(1)}%`}
              </span>
            </button>
          );
        })}
      </div>

      {/* Lectura estructurada del día activo (sin cajas anidadas; solo hairline superior) */}
      <div className="grid grid-cols-3 gap-3 border-t border-white/10 pt-4">
        <div>
          <p className="text-[11px] font-medium text-[#A1A1AA]">Con IVA (USD)</p>
          <p className="mt-0.5 text-[15px] font-semibold tabular-nums text-white">
            {activeDay ? fmtUsd(activeDay.total_con_iva_usd) : "$0.00"}
          </p>
        </div>
        <div>
          <p className="text-[11px] font-medium text-[#A1A1AA]">Base sin IVA</p>
          <p className="mt-0.5 text-[15px] font-semibold tabular-nums text-[#D4D4D8]">
            {activeDay ? fmtUsd(activeDay.base_sin_iva_usd) : "$0.00"}
          </p>
        </div>
        <div className="text-right">
          <p className="text-[11px] font-medium text-[#A1A1AA] capitalize">{unidadLabel}</p>
          <p className="mt-0.5 text-[15px] font-semibold tabular-nums text-white">
            {activeDay ? activeDay.volumen.toLocaleString("es-VE") : "0"}
          </p>
        </div>
      </div>
    </section>
  );
}

/* ============================================================================
 * 2. Gráfico SVG de Horario de Facturación (Hora Venezuela · VET)
 *    - Usa colores SVG explícitos con opacity real (corrige el bug de Tailwind
 *      v3 donde bg-[var(--...)]/55 renderizaba transparente).
 *    - Eje Y legible ($k), línea de promedio horario y lectura interactiva
 *      limpia sin cajas anidadas.
 * ============================================================================ */
interface HourlyBillingChartProps {
  horarios: FacturacionHorarioItem[];
  unidadLabel: string;
  titulo?: string;
}

export function HourlyBillingChart({
  horarios,
  unidadLabel,
  titulo = "Horario de facturación (VET)",
}: HourlyBillingChartProps) {
  const [entered, setEntered] = useState(false);
  const [hoveredHora, setHoveredHora] = useState<number | null>(null);

  useEffect(() => {
    setEntered(false);
    const id = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(id);
  }, [horarios]);

  const { maxUsd, avgUsd } = useMemo(() => {
    const vals = horarios.map((h) => Number(h.total_con_iva_usd));
    const maxV = Math.max(...vals, 0);
    const activos = vals.filter((v) => v > 0);
    const avgV = activos.length > 0 ? activos.reduce((a, b) => a + b, 0) / activos.length : 0;
    return { maxUsd: maxV > 0 ? maxV * 1.12 : 100, avgUsd: avgV };
  }, [horarios]);

  const activeSlot = useMemo(() => {
    if (hoveredHora !== null) {
      return horarios.find((h) => h.hora === hoveredHora) ?? null;
    }
    return horarios.find((h) => h.es_pico && Number(h.total_con_iva_usd) > 0) ?? horarios[0] ?? null;
  }, [horarios, hoveredHora]);

  // Geometría SVG limpia (viewBox fijo con proporciones generosas)
  const vbW = 680;
  const vbH = 220;
  const padL = 52;
  const padR = 14;
  const padT = 22;
  const padB = 30;
  const plotW = vbW - padL - padR;
  const plotH = vbH - padT - padB;
  const count = Math.max(horarios.length, 1);
  const step = plotW / count;
  const barW = Math.min(28, Math.max(12, step * 0.56));

  const yTicks = [0, 0.5, 1];
  const avgY = avgUsd > 0 ? padT + plotH - (avgUsd / maxUsd) * plotH : null;

  return (
    <section
      aria-label={titulo}
      className="flex h-full flex-col justify-between rounded-[12px] border border-subtle bg-surface p-5"
    >
      {/* Cabecera con lectura en vivo integrada (sin caja anidada con borde) */}
      <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-subtle pb-3">
        <div>
          <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-heading">{titulo}</h3>
          <p className="mt-0.5 text-[12px] text-muted">
            Ingresos Con IVA 16% por franja horaria
          </p>
        </div>

        {activeSlot && Number(activeSlot.total_con_iva_usd) > 0 ? (
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-right tabular-nums">
            <span className="text-[12px] font-medium text-muted">{activeSlot.etiqueta}</span>
            <span className="text-[16px] font-semibold text-primary-ink">
              {fmtUsd(activeSlot.total_con_iva_usd)}
            </span>
            <span className="text-[12px] text-muted">
              Sin IVA {fmtUsd(activeSlot.base_sin_iva_usd)} · {activeSlot.volumen.toLocaleString("es-VE")} {unidadLabel}
            </span>
          </div>
        ) : (
          <span className="text-[12px] text-muted">Sin actividad en el rango</span>
        )}
      </div>

      {/* Gráfico de barras SVG */}
      <div className="mt-3 w-full">
        <svg
          viewBox={`0 0 ${vbW} ${vbH}`}
          className="h-[220px] w-full select-none overflow-visible"
          role="img"
          aria-label={titulo}
        >
          {/* Líneas guía horizontales y etiquetas del eje Y */}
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

          {/* Línea punteada de promedio horario activo */}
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
                opacity="0.8"
              >
                Prom. {fmtUsdCompact(avgUsd)}
              </text>
            </g>
          )}

          {/* Barras por hora */}
          {horarios.map((slot, idx) => {
            const val = Number(slot.total_con_iva_usd);
            const pct = Number(slot.porcentaje);
            const isPeak = slot.es_pico && val > 0;
            const isActive = activeSlot?.hora === slot.hora;
            const xCenter = padL + idx * step + step / 2;
            const xBar = xCenter - barW / 2;
            const rawH = val > 0 ? Math.max(5, (val / maxUsd) * plotH) : 2;
            const yBar = padT + plotH - rawH;

            // Color explícito sin Tailwind /opacity sobre CSS vars
            const barFill = isPeak
              ? "var(--color-primary)"
              : val > 0
                ? "var(--text-heading)"
                : "var(--border-subtle)";
            const barOpacity = isPeak
              ? 1
              : val > 0
                ? isActive
                  ? 0.88
                  : 0.34
                : 0.45;

            return (
              <g
                key={slot.hora}
                className="cursor-pointer"
                tabIndex={0}
                role="button"
                aria-label={`${slot.etiqueta}: ${fmtUsd(val)} (${pct.toFixed(1)}%)`}
                onMouseEnter={() => setHoveredHora(slot.hora)}
                onFocus={() => setHoveredHora(slot.hora)}
                onClick={() => setHoveredHora(slot.hora)}
              >
                {/* Hit area amplia e invisible para hover cómodo */}
                <rect
                  x={padL + idx * step}
                  y={padT}
                  width={step}
                  height={plotH + padB}
                  fill="transparent"
                />

                {/* Barra con animación GPU (scaleY desde la línea base) */}
                <g
                  style={{
                    transformOrigin: `${xCenter}px ${padT + plotH}px`,
                    transform: entered ? "scaleY(1)" : "scaleY(0.04)",
                    transition: `transform 460ms cubic-bezier(0.23, 1, 0.32, 1) ${idx * 24}ms`,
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
                    style={{ transition: "opacity 160ms ease, fill 160ms ease" }}
                  />
                </g>

                {/* Etiqueta % encima de la barra si es pico o activa */}
                {val > 0 && (isPeak || isActive) && (
                  <text
                    x={xCenter}
                    y={yBar - 6}
                    textAnchor="middle"
                    fill={isPeak ? "var(--color-primary-ink)" : "var(--text-heading)"}
                    fontSize="10.5"
                    fontWeight="600"
                    style={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    {pct.toFixed(0)}%
                  </text>
                )}

                {/* Etiqueta eje X (mismo tamaño siempre para evitar saltos visuales) */}
                <text
                  x={xCenter}
                  y={vbH - 8}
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
        </svg>
      </div>

      {/* Pie contextual con conversión en Bs. de la franja seleccionada */}
      <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted tabular-nums">
        <span>
          {activeSlot && Number(activeSlot.total_con_iva_usd) > 0
            ? `Equivalente Bs. (${activeSlot.etiqueta}): ${fmtBs(activeSlot.total_con_iva_bs)}`
            : "Franja operativa 11:00 – 23:00 VET"}
        </span>
        <span>
          {activeSlot && activeSlot.operaciones > 0
            ? `${activeSlot.operaciones.toLocaleString("es-VE")} operaciones en esta franja`
            : ""}
        </span>
      </div>
    </section>
  );
}

/* ============================================================================
 * 3. Ranking Animado de Taquilla por Película
 *    - Corrige el bug de barras invisibles: usa colores directos con opacity real
 *      y animación GPU scaleX desde la izquierda.
 *    - Sin cajas repetidas alrededor de cada número o formato.
 * ============================================================================ */
interface FilmRankingBarsProps {
  peliculas: FacturacionPeliculaItem[];
}

export function FilmRankingBars({ peliculas }: FilmRankingBarsProps) {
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
      className="rounded-[12px] border border-subtle bg-surface p-5"
    >
      <div className="mb-5 flex items-baseline justify-between gap-3 border-b border-subtle pb-3">
        <div>
          <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-heading">
            Participación de taquilla por película
          </h3>
          <p className="mt-0.5 text-[12px] text-muted">
            Recaudación proporcional Con IVA 16% (USD) y porcentaje de ocupación en sala
          </p>
        </div>
        <span className="text-[12px] font-medium tabular-nums text-muted">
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
            <div key={`${p.pelicula_titulo}-${idx}`} className="space-y-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <div className="flex min-w-0 items-baseline gap-2.5">
                  <span
                    className={`w-5 shrink-0 text-right text-[12px] font-semibold tabular-nums ${
                      isLeader ? "text-primary-ink" : "text-muted"
                    }`}
                  >
                    {idx + 1}.
                  </span>
                  <span className="truncate text-[14px] font-semibold text-heading">
                    {p.pelicula_titulo}
                  </span>
                  {p.formatos.length > 0 && (
                    <span className="shrink-0 text-[11px] font-medium text-muted">
                      {p.formatos.join(" · ")}
                    </span>
                  )}
                </div>

                <div className="flex items-baseline gap-4 tabular-nums">
                  <span className="text-[12px] text-muted">
                    {p.boletos_vendidos.toLocaleString("es-VE")} bol. · {Number(p.ocupacion_pct).toFixed(0)}% ocup.
                  </span>
                  <span className="min-w-[92px] text-right text-[13px] font-semibold text-heading">
                    {fmtUsd(usd)}
                  </span>
                  <span
                    className={`w-12 text-right text-[12px] font-semibold ${
                      isLeader ? "text-primary-ink" : "text-muted"
                    }`}
                  >
                    {Number(p.porcentaje_participacion).toFixed(1)}%
                  </span>
                </div>
              </div>

              {/* Pista de barra con color y opacidad garantizados */}
              <div className="h-2 w-full overflow-hidden rounded-[4px] bg-page">
                <div
                  style={{
                    width: "100%",
                    backgroundColor: isLeader ? "var(--color-primary)" : "var(--text-heading)",
                    opacity: barOpacity,
                    transformOrigin: "left center",
                    transform: entered ? `scaleX(${ratio})` : "scaleX(0)",
                    transition: `transform 580ms cubic-bezier(0.23, 1, 0.32, 1) ${idx * 45}ms`,
                  }}
                  className="h-full rounded-[4px]"
                />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
