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

function fmtBs(val: string | number | null | undefined): string {
  const n = Number(val ?? 0);
  return `Bs. ${new Intl.NumberFormat("es-VE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(n) ? n : 0)}`;
}

/* ============================================================================
 * 1. Tira de Porcentaje de Venta por Día de la Semana (L M M J V S D)
 *    Inspirado en mosaico de intensidad cinematográfica: día pico en carmesí
 *    Cines Unidos y resto graduado en luminosidad según su participación %.
 * ============================================================================ */
interface WeekdaySalesStripProps {
  dias: FacturacionDiaSemanaItem[];
  unidadLabel: string; // "boletos" | "unidades"
  titulo?: string;
}

export function WeekdaySalesStrip({
  dias,
  unidadLabel,
  titulo = "Distribución de venta por día de la semana",
}: WeekdaySalesStripProps) {
  const [mounted, setMounted] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  useEffect(() => {
    const id = requestAnimationFrame(() => setMounted(true));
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
    <div className="rounded-sm border border-subtle bg-[#0B0C10] p-4 text-white">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-small font-bold tracking-tight text-white">{titulo}</h3>
          <p className="text-[11px] text-white/65">
            Pase el cursor o haga clic en un día para ver el desglose Con IVA y Sin IVA
          </p>
        </div>
        {activeDay && Number(activeDay.total_con_iva_usd) > 0 && (
          <div className="rounded-sm border border-white/15 bg-white/5 px-3 py-1.5 text-right text-[11px] tabular-nums">
            <span className="font-bold text-white">{activeDay.nombre}:</span>{" "}
            <span className="font-extrabold text-[var(--color-accent)]">
              {fmtUsd(activeDay.total_con_iva_usd)}
            </span>{" "}
            <span className="text-white/70">
              (Sin IVA {fmtUsd(activeDay.base_sin_iva_usd)} · {activeDay.volumen.toLocaleString("es-VE")} {unidadLabel})
            </span>
          </div>
        )}
      </div>

      {/* Mosaico L M M J V S D */}
      <div className="grid grid-cols-7 gap-1.5 sm:gap-2.5" role="list" aria-label={titulo}>
        {dias.map((dia, index) => {
          const pct = Number(dia.porcentaje);
          const ratio = pct / maxPct;
          const isPeak = dia.es_pico && pct > 0;
          const isSelected = activeDay?.dia_idx === dia.dia_idx;

          // Tono de gris proporcional a la intensidad (como la referencia: más claro a mayor %)
          const grayChannel = Math.round(38 + ratio * 84); // 38 (#262626) .. 122 (#7A7A7A)
          const tileBg = isPeak
            ? "var(--color-accent)"
            : `rgb(${grayChannel}, ${grayChannel}, ${grayChannel})`;

          return (
            <button
              key={dia.dia_idx}
              type="button"
              role="listitem"
              onMouseEnter={() => setSelectedIdx(dia.dia_idx)}
              onFocus={() => setSelectedIdx(dia.dia_idx)}
              onClick={() => setSelectedIdx(dia.dia_idx)}
              style={{
                transitionDelay: mounted ? `${index * 45}ms` : "0ms",
              }}
              className="group flex flex-col items-center focus:outline-none"
            >
              <div
                style={{
                  backgroundColor: tileBg,
                  transform: mounted ? "translateY(0) scale(1)" : "translateY(8px) scale(0.95)",
                  opacity: mounted ? 1 : 0,
                }}
                className={`flex aspect-square w-full items-center justify-center rounded-[4px] transition-[transform,opacity,box-shadow] duration-300 ease-out group-hover:-translate-y-0.5 ${
                  isSelected
                    ? "ring-2 ring-white ring-offset-2 ring-offset-[#0B0C10]"
                    : "ring-1 ring-white/10"
                }`}
              >
                <span className="text-xl font-black tracking-tight text-white sm:text-3xl">
                  {dia.letra}
                </span>
              </div>
              <span
                className={`mt-2 text-xs font-extrabold tabular-nums sm:text-sm ${
                  isPeak ? "text-[var(--color-accent)]" : "text-white/90"
                }`}
              >
                {pct.toFixed(pct > 0 && pct < 10 ? 1 : 0)}%
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ============================================================================
 * 2. Gráfico Animado de Horario de Facturación (Hora Venezuela VET)
 * ============================================================================ */
interface HourlyBillingChartProps {
  horarios: FacturacionHorarioItem[];
  unidadLabel: string;
  titulo?: string;
}

export function HourlyBillingChart({
  horarios,
  unidadLabel,
  titulo = "Horario de facturación (Hora Venezuela · VET)",
}: HourlyBillingChartProps) {
  const [mounted, setMounted] = useState(false);
  const [hoveredHora, setHoveredHora] = useState<number | null>(null);

  useEffect(() => {
    setMounted(false);
    const id = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(id);
  }, [horarios]);

  const maxUsd = useMemo(
    () => Math.max(...horarios.map((h) => Number(h.total_con_iva_usd)), 0.01),
    [horarios],
  );

  const activeSlot = useMemo(() => {
    if (hoveredHora !== null) {
      return horarios.find((h) => h.hora === hoveredHora) ?? null;
    }
    return horarios.find((h) => h.es_pico && Number(h.total_con_iva_usd) > 0) ?? null;
  }, [horarios, hoveredHora]);

  return (
    <div className="flex flex-col justify-between rounded-sm border border-subtle bg-surface p-4">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-small font-bold text-heading">{titulo}</h3>
          <p className="text-[11px] text-body">
            Concentración de ingresos por franja horaria (Con IVA 16%)
          </p>
        </div>

        {activeSlot ? (
          <div className="rounded-sm border border-subtle bg-page px-3 py-1.5 text-right text-[11px] tabular-nums">
            <div className="font-bold text-heading">
              {activeSlot.etiqueta} {activeSlot.es_pico ? "· ★ Pico" : ""}
            </div>
            <div className="font-extrabold text-primary">
              {fmtUsd(activeSlot.total_con_iva_usd)}{" "}
              <span className="font-normal text-body">
                ({Number(activeSlot.porcentaje).toFixed(1)}% · {activeSlot.volumen.toLocaleString("es-VE")} {unidadLabel})
              </span>
            </div>
            <div className="text-[10px] text-body">
              Sin IVA: {fmtUsd(activeSlot.base_sin_iva_usd)} · {fmtBs(activeSlot.total_con_iva_bs)}
            </div>
          </div>
        ) : (
          <span className="text-[11px] text-body">Sin ventas en el rango</span>
        )}
      </div>

      {/* Barras verticales animadas */}
      <div className="relative mt-2 h-48 w-full pt-5">
        {/* Líneas guía horizontales */}
        <div className="pointer-events-none absolute inset-x-0 bottom-7 top-5 flex flex-col justify-between">
          <div className="border-t border-dashed border-subtle/80" />
          <div className="border-t border-dashed border-subtle/80" />
          <div className="border-t border-subtle" />
        </div>

        <div className="relative z-10 flex h-full items-end gap-1.5 sm:gap-2">
          {horarios.map((slot, idx) => {
            const val = Number(slot.total_con_iva_usd);
            const heightPct = val > 0 ? Math.max(8, (val / maxUsd) * 100) : 2;
            const isActive = activeSlot?.hora === slot.hora;
            const isPeak = slot.es_pico && val > 0;

            return (
              <button
                key={slot.hora}
                type="button"
                onMouseEnter={() => setHoveredHora(slot.hora)}
                onFocus={() => setHoveredHora(slot.hora)}
                onClick={() => setHoveredHora(slot.hora)}
                className="group flex h-full flex-1 flex-col items-center justify-end focus:outline-none"
                title={`${slot.etiqueta}: ${fmtUsd(val)} (${Number(slot.porcentaje).toFixed(1)}%)`}
              >
                <span
                  className={`mb-1 text-[10px] font-bold tabular-nums transition-opacity duration-200 ${
                    val > 0 && (isPeak || isActive) ? "opacity-100 text-primary" : "opacity-0 group-hover:opacity-100 text-heading"
                  }`}
                >
                  {Number(slot.porcentaje).toFixed(0)}%
                </span>

                <div className="flex h-[132px] w-full items-end justify-center">
                  <div
                    style={{
                      height: mounted ? `${heightPct}%` : "2%",
                      transitionDelay: `${idx * 28}ms`,
                    }}
                    className={`w-full max-w-[30px] rounded-t-[4px] transition-[height,background-color,transform] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      isPeak
                        ? "bg-[var(--color-primary)]"
                        : isActive
                          ? "bg-[var(--color-secondary)]"
                          : val > 0
                            ? "bg-[var(--color-secondary)]/55 group-hover:bg-[var(--color-primary)]/85"
                            : "bg-subtle/60"
                    }`}
                  />
                </div>

                <span
                  className={`mt-1.5 text-[10px] font-semibold tabular-nums ${
                    isPeak || isActive ? "text-heading font-bold" : "text-body"
                  }`}
                >
                  {slot.hora}h
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * 3. Ranking Animado de Taquilla por Película
 * ============================================================================ */
interface FilmRankingBarsProps {
  peliculas: FacturacionPeliculaItem[];
}

export function FilmRankingBars({ peliculas }: FilmRankingBarsProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(false);
    const id = requestAnimationFrame(() => setMounted(true));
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
    <div className="rounded-sm border border-subtle bg-surface p-4">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h3 className="text-small font-bold text-heading">Participación de Taquilla por Película</h3>
          <p className="text-[11px] text-body">
            Recaudación proporcional (Con IVA 16% · USD) y ocupación promedio en cartelera
          </p>
        </div>
        <span className="text-[11px] font-semibold text-body">{peliculas.length} títulos</span>
      </div>

      <div className="space-y-3">
        {peliculas.slice(0, 8).map((p, idx) => {
          const usd = Number(p.total_con_iva_usd);
          const barPct = Math.max(4, (usd / maxUsd) * 100);
          const isLeader = idx === 0;

          return (
            <div key={`${p.pelicula_titulo}-${idx}`} className="space-y-1">
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-small">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[4px] text-[11px] font-bold tabular-nums ${
                      isLeader
                        ? "bg-primary text-inverse"
                        : "bg-page text-heading border border-subtle"
                    }`}
                  >
                    {idx + 1}
                  </span>
                  <span className="truncate font-bold text-heading">{p.pelicula_titulo}</span>
                  {p.formatos.length > 0 && (
                    <span className="rounded bg-page px-1.5 py-0.5 text-[10px] font-semibold text-body border border-subtle">
                      {p.formatos.join(" · ")}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-3 tabular-nums text-[12px]">
                  <span className="text-body">
                    {p.boletos_vendidos.toLocaleString("es-VE")} bol. ({Number(p.ocupacion_pct).toFixed(0)}%)
                  </span>
                  <span className="font-extrabold text-heading">{fmtUsd(usd)}</span>
                  <span className={`w-12 text-right font-bold ${isLeader ? "text-primary" : "text-body"}`}>
                    {Number(p.porcentaje_participacion).toFixed(1)}%
                  </span>
                </div>
              </div>

              <div className="h-2.5 w-full overflow-hidden rounded-[3px] bg-page">
                <div
                  style={{
                    width: mounted ? `${barPct}%` : "0%",
                    transitionDelay: `${idx * 55}ms`,
                  }}
                  className={`h-full rounded-[3px] transition-[width] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    isLeader ? "bg-[var(--color-primary)]" : "bg-[var(--color-secondary)]/75"
                  }`}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
