"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { getHoyVenezuelaIso } from "@/components/CalendarioVenezuelaRange";
import { ExportarReporteButtons } from "@/components/ExportarReporteButtons";
import { HourlyBillingChart, WeekdaySalesStrip } from "@/components/FacturacionCharts";
import {
  InlineAlertBanner,
  MetricSummaryBand,
  PageHeader,
  SegmentedTabs,
  type MetricBandCell,
} from "@/components/ModuloUI";
import { useAuth } from "@/context/AuthContext";
import { useSedeActiva } from "@/context/SedeContext";
import { api, errorMessage } from "@/lib/api";
import type {
  CarteleraRentabilidadResponse,
  ChecklistDashboardResumen,
  EventosPipelineResumen,
  FacturacionCarameleriaResponse,
  FacturacionDiaSemanaItem,
  FacturacionHorarioItem,
  FacturacionTaquillaResponse,
  Incidencia,
  MermasDashboardResumen,
  Producto,
  ProgramacionCarteleraResponse,
  Sala,
} from "@/types";

type PeriodoResumen = "hoy" | "7d" | "mes";
type VistaGrafico = "hora" | "semana";
type SerieGrafico = "todo" | "taquilla" | "barra";
type TabRanking = "complejos" | "peliculas" | "mermas";
type OrdenFormato = "ingresos" | "ocupacion";

function safeNum(val: unknown): number {
  const n = Number(val ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function shiftIso(baseIso: string, deltaDias: number): string {
  const [y, m, d] = baseIso.split("-").map(Number);
  const dt = new Date(y ?? 2026, (m ?? 1) - 1, d ?? 1);
  dt.setDate(dt.getDate() + deltaDias);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

function inicioMesIso(hoyIso: string): string {
  const [y, m] = hoyIso.split("-");
  return `${y}-${m}-01`;
}

function fmtUsd(val: unknown, digits = 0): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(safeNum(val));
}

function fmtUsdCompact(val: unknown): string {
  const n = safeNum(val);
  if (Math.abs(n) >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (Math.abs(n) >= 10_000) return `$${(n / 1_000).toFixed(1)}k`;
  return fmtUsd(n, 0);
}

function fmtInt(val: unknown): string {
  return new Intl.NumberFormat("es-VE", { maximumFractionDigits: 0 }).format(safeNum(val));
}

function fmtPct(val: unknown, digits = 1): string {
  return `${safeNum(val).toFixed(digits)}%`;
}

/* ============================================================================
 * 1. Donut Interactivo SVG: Mix Taquilla vs. Caramelería
 *    - Apilado verticalmente dentro de su columna (cero desborde horizontal).
 *    - Animación de trazado suave (520ms exp ease-out) al cargar o cambiar período.
 *    - Clic sincroniza el filtro de serie del gráfico principal.
 * ============================================================================ */
function MixIngresosDonut({
  taquillaUsd,
  barraUsd,
  serieActiva,
  onSelectSerie,
}: {
  taquillaUsd: number;
  barraUsd: number;
  serieActiva: SerieGrafico;
  onSelectSerie: (next: SerieGrafico) => void;
}) {
  const [hovered, setHovered] = useState<SerieGrafico | null>(null);
  const [drawn, setDrawn] = useState(false);

  const total = taquillaUsd + barraUsd;
  const pctTaq = total > 0 ? (taquillaUsd / total) * 100 : 0;
  const pctBar = total > 0 ? (barraUsd / total) * 100 : 0;

  useEffect(() => {
    setDrawn(false);
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setDrawn(true));
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, [taquillaUsd, barraUsd]);

  const foco: SerieGrafico = hovered ?? serieActiva;

  // Geometría amplia con margen interno generoso para que la cifra central respire
  const size = 180;
  const cx = 90;
  const cy = 90;
  const r = 68;
  const circ = 2 * Math.PI * r;
  const gap = total > 0 && pctTaq > 2 && pctBar > 2 ? 4 : 0;
  const lenTaq = drawn && total > 0 ? Math.max(0, (pctTaq / 100) * circ - gap) : 0;
  const lenBar = drawn && total > 0 ? Math.max(0, (pctBar / 100) * circ - gap) : 0;
  const offsetBar = -((pctTaq / 100) * circ);

  const centerLabel =
    foco === "taquilla" ? "Taquilla" : foco === "barra" ? "Caramelería" : "Ventas totales";
  const centerValue =
    foco === "taquilla"
      ? fmtUsdCompact(taquillaUsd)
      : foco === "barra"
        ? fmtUsdCompact(barraUsd)
        : fmtUsdCompact(total);
  const centerSub =
    foco === "taquilla"
      ? `${pctTaq.toFixed(0)}% del total`
      : foco === "barra"
        ? `${pctBar.toFixed(0)}% del total`
        : "Clic para filtrar";

  function toggle(seg: "taquilla" | "barra") {
    onSelectSerie(serieActiva === seg ? "todo" : seg);
  }

  return (
    <div className="flex flex-col items-center">
      <div className="relative flex h-44 w-44 items-center justify-center">
        <svg
          viewBox={`0 0 ${size} ${size}`}
          className="h-44 w-44 -rotate-90 overflow-visible"
          role="img"
          aria-label={`Distribución de ventas: Taquilla ${pctTaq.toFixed(0)}%, Caramelería ${pctBar.toFixed(0)}%`}
        >
          <circle
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke="var(--border-subtle)"
            strokeWidth="14"
            opacity={0.45}
          />
          {total > 0 && (
            <>
              <circle
                cx={cx}
                cy={cy}
                r={r}
                fill="none"
                stroke="var(--color-primary)"
                strokeWidth={foco === "taquilla" ? 18 : 14}
                strokeDasharray={`${lenTaq} ${circ}`}
                strokeDashoffset={0}
                opacity={foco === "barra" ? 0.28 : 1}
                className="cursor-pointer transition-[stroke-dasharray,stroke-width,opacity] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none"
                onMouseEnter={() => setHovered("taquilla")}
                onMouseLeave={() => setHovered(null)}
                onClick={() => toggle("taquilla")}
              />
              <circle
                cx={cx}
                cy={cy}
                r={r}
                fill="none"
                stroke="var(--color-secondary)"
                strokeWidth={foco === "barra" ? 18 : 14}
                strokeDasharray={`${lenBar} ${circ}`}
                strokeDashoffset={offsetBar}
                opacity={foco === "taquilla" ? 0.28 : 1}
                className="cursor-pointer transition-[stroke-dasharray,stroke-width,opacity] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none"
                onMouseEnter={() => setHovered("barra")}
                onMouseLeave={() => setHovered(null)}
                onClick={() => toggle("barra")}
              />
            </>
          )}
        </svg>

        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
          <span className="text-[11px] font-medium text-muted">{centerLabel}</span>
          <span className="mt-1 font-mono text-xl font-semibold leading-none tabular-nums text-heading">
            {centerValue}
          </span>
          <span className="mt-1 text-[11px] text-muted">{centerSub}</span>
        </div>
      </div>

      {/* Leyenda vertical compacta con ancho 100% contenido — nunca se desborda */}
      <div className="mt-4 w-full space-y-1.5">
        <button
          type="button"
          aria-pressed={serieActiva === "taquilla"}
          onMouseEnter={() => setHovered("taquilla")}
          onMouseLeave={() => setHovered(null)}
          onClick={() => toggle("taquilla")}
          className={`flex w-full min-w-0 items-center justify-between gap-2 rounded-sm border px-3 py-2 text-left transition-colors duration-150 ${
            serieActiva === "taquilla"
              ? "border-primary/40 bg-page"
              : "border-transparent hover:bg-page/70"
          }`}
        >
          <span className="flex min-w-0 items-center gap-2 text-control font-medium text-heading">
            <span className="h-2.5 w-2.5 shrink-0 rounded-sm bg-primary" aria-hidden="true" />
            <span className="truncate">Taquilla</span>
          </span>
          <span className="flex shrink-0 items-baseline gap-2 font-mono tabular-nums">
            <span className="text-control font-semibold text-heading">
              {fmtUsdCompact(taquillaUsd)}
            </span>
            <span className="w-9 text-right text-small text-muted">{pctTaq.toFixed(0)}%</span>
          </span>
        </button>

        <button
          type="button"
          aria-pressed={serieActiva === "barra"}
          onMouseEnter={() => setHovered("barra")}
          onMouseLeave={() => setHovered(null)}
          onClick={() => toggle("barra")}
          className={`flex w-full min-w-0 items-center justify-between gap-2 rounded-sm border px-3 py-2 text-left transition-colors duration-150 ${
            serieActiva === "barra"
              ? "border-secondary/40 bg-page"
              : "border-transparent hover:bg-page/70"
          }`}
        >
          <span className="flex min-w-0 items-center gap-2 text-control font-medium text-heading">
            <span className="h-2.5 w-2.5 shrink-0 rounded-sm bg-secondary" aria-hidden="true" />
            <span className="truncate">Caramelería</span>
          </span>
          <span className="flex shrink-0 items-baseline gap-2 font-mono tabular-nums">
            <span className="text-control font-semibold text-heading">
              {fmtUsdCompact(barraUsd)}
            </span>
            <span className="w-9 text-right text-small text-muted">{pctBar.toFixed(0)}%</span>
          </span>
        </button>
      </div>
    </div>
  );
}

/* ============================================================================
 * 2. Visor Cinematográfico de Butacas en Vivo (exclusivo de Resumen hoy)
 *    - Representa una sala real (pantalla curva arriba + 40 butacas en 4 filas).
 *    - Reacciona en vivo al pasar el cursor por cualquier formato, complejo o película.
 * ============================================================================ */
function CinemaSeatOccupationPreview({
  titulo,
  ocupacionPct,
  detalle,
}: {
  titulo: string;
  ocupacionPct: number;
  detalle: string;
}) {
  const clamped = Math.max(0, Math.min(100, safeNum(ocupacionPct)));
  const totalSeats = 40;
  const filledSeats = Math.round((clamped / 100) * totalSeats);

  return (
    <div className="rounded-md border border-subtle bg-page px-4 py-3.5">
      <div className="flex items-baseline justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-small font-semibold text-heading" title={titulo}>
            {titulo}
          </p>
          <p className="truncate text-[11px] text-muted">{detalle}</p>
        </div>
        <span className="shrink-0 font-mono text-lg font-semibold leading-none tabular-nums text-primary-ink">
          {clamped.toFixed(0)}%
        </span>
      </div>

      {/* Pantalla curva de cine + 4 filas × 10 butacas */}
      <div className="mt-3">
        <svg viewBox="0 0 220 14" className="mx-auto h-3.5 w-full max-w-[240px]" aria-hidden="true">
          <path
            d="M 10 11 Q 110 1 210 11"
            fill="none"
            stroke="var(--text-muted)"
            strokeWidth="2"
            strokeLinecap="round"
            opacity="0.55"
          />
        </svg>

        <div
          className="mx-auto mt-1 grid max-w-[240px] grid-cols-10 gap-1.5"
          role="img"
          aria-label={`Mapa visual de ocupación: ${clamped.toFixed(0)}% de butacas ocupadas`}
        >
          {Array.from({ length: totalSeats }).map((_, idx) => {
            const occupied = idx < filledSeats;
            return (
              <span
                key={idx}
                style={{
                  transitionDelay: `${(idx % 10) * 14 + Math.floor(idx / 10) * 20}ms`,
                  backgroundColor: occupied ? "var(--color-primary)" : "var(--border-subtle)",
                  opacity: occupied ? 1 : 0.45,
                }}
                className="block h-2.5 w-full rounded-t-[3px] rounded-b-[1px] transition-[background-color,opacity,transform] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none"
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default function ResumenPage() {
  const { hasPermission } = useAuth();
  const { sedes, sedeActivaId, sedeActiva } = useSedeActiva();

  const hoyIso = useMemo(() => getHoyVenezuelaIso(), []);
  const [periodo, setPeriodo] = useState<PeriodoResumen>("7d");
  const [vistaGrafico, setVistaGrafico] = useState<VistaGrafico>("hora");
  const [serieGrafico, setSerieGrafico] = useState<SerieGrafico>("todo");
  const [tabRanking, setTabRanking] = useState<TabRanking>("complejos");
  const [ordenFormato, setOrdenFormato] = useState<OrdenFormato>("ingresos");
  const [selectedComplejoId, setSelectedComplejoId] = useState<number | null>(null);
  const [selectedPelicula, setSelectedPelicula] = useState<string | null>(null);
  const [hoveredFormato, setHoveredFormato] = useState<string | null>(null);
  const [barsEntered, setBarsEntered] = useState(false);

  const { fechaDesde, fechaHasta, periodoLabel } = useMemo(() => {
    if (periodo === "hoy") {
      return { fechaDesde: hoyIso, fechaHasta: hoyIso, periodoLabel: "Hoy" };
    }
    if (periodo === "mes") {
      return {
        fechaDesde: inicioMesIso(hoyIso),
        fechaHasta: hoyIso,
        periodoLabel: "Este mes",
      };
    }
    return {
      fechaDesde: shiftIso(hoyIso, -6),
      fechaHasta: hoyIso,
      periodoLabel: "Últimos 7 días",
    };
  }, [periodo, hoyIso]);

  const [salas, setSalas] = useState<Sala[]>([]);
  const [incidencias, setIncidencias] = useState<Incidencia[]>([]);
  const [bajoStock, setBajoStock] = useState<Producto[]>([]);
  const [taquilla, setTaquilla] = useState<FacturacionTaquillaResponse | null>(null);
  const [carameleria, setCarameleria] = useState<FacturacionCarameleriaResponse | null>(null);
  const [cartelera, setCartelera] = useState<CarteleraRentabilidadResponse | null>(null);
  const [parrillaHoy, setParrillaHoy] = useState<ProgramacionCarteleraResponse | null>(null);
  const [checklists, setChecklists] = useState<ChecklistDashboardResumen | null>(null);
  const [eventos, setEventos] = useState<EventosPipelineResumen | null>(null);
  const [mermas, setMermas] = useState<MermasDashboardResumen | null>(null);

  const [cargando, setCargando] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const canFact = hasPermission("facturacion", "ver");
  const canCartelera = hasPermission("cartelera", "ver");
  const canChecklists = hasPermission("checklists", "ver");
  const canEventos = hasPermission("eventos", "ver");
  const canMermas = hasPermission("mermas", "ver");
  const canProductos = hasPermission("productos", "ver");
  const canIncidencias = hasPermission("incidencias", "ver");

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const [
        rSalas,
        rInc,
        rProd,
        rTaq,
        rCar,
        rCart,
        rParr,
        rChk,
        rEvt,
        rMer,
      ] = await Promise.all([
        api.listarSalas({ cineId: sedeActivaId ?? undefined }).catch(() => ({ items: [] as Sala[], total: 0 })),
        canIncidencias
          ? api.listarIncidencias({ cineId: sedeActivaId ?? undefined, estado: "abierta" }).catch(() => ({ items: [] as Incidencia[], total: 0 }))
          : Promise.resolve({ items: [] as Incidencia[], total: 0 }),
        canProductos
          ? api.getProductos({ cineId: sedeActivaId ?? undefined, bajoStock: true }).catch(() => ({ items: [] as Producto[], total: 0 }))
          : Promise.resolve({ items: [] as Producto[], total: 0 }),
        canFact
          ? api.obtenerFacturacionTaquilla({ fechaDesde, fechaHasta, cineId: sedeActivaId }).catch(() => null)
          : Promise.resolve(null),
        canFact
          ? api.obtenerFacturacionCarameleria({ fechaDesde, fechaHasta, cineId: sedeActivaId }).catch(() => null)
          : Promise.resolve(null),
        canCartelera
          ? api.obtenerRentabilidadCartelera({ fechaDesde, fechaHasta, cineId: sedeActivaId }).catch(() => null)
          : Promise.resolve(null),
        canCartelera
          ? api.obtenerProgramacionCartelera({ fecha: hoyIso, cineId: sedeActivaId, limit: 20 }).catch(() => null)
          : Promise.resolve(null),
        canChecklists
          ? api.obtenerResumenChecklists({ fechaDesde, fechaHasta, cineId: sedeActivaId }).catch(() => null)
          : Promise.resolve(null),
        canEventos
          ? api.obtenerResumenEventos({ fechaDesde, fechaHasta, cineId: sedeActivaId }).catch(() => null)
          : Promise.resolve(null),
        canMermas
          ? api.obtenerResumenMermas({ fechaDesde, fechaHasta, cineId: sedeActivaId }).catch(() => null)
          : Promise.resolve(null),
      ]);

      setSalas(Array.isArray(rSalas?.items) ? rSalas.items : []);
      setIncidencias(Array.isArray(rInc?.items) ? rInc.items : []);
      setBajoStock(Array.isArray(rProd?.items) ? rProd.items : []);
      setTaquilla(rTaq);
      setCarameleria(rCar);
      setCartelera(rCart);
      setParrillaHoy(rParr);
      setChecklists(rChk);
      setEventos(rEvt);
      setMermas(rMer);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCargando(false);
    }
  }, [
    sedeActivaId,
    fechaDesde,
    fechaHasta,
    hoyIso,
    canIncidencias,
    canProductos,
    canFact,
    canCartelera,
    canChecklists,
    canEventos,
    canMermas,
  ]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  // Animación GPU controlada al cambiar de pestaña de ranking o orden de formato
  useEffect(() => {
    setBarsEntered(false);
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setBarsEntered(true));
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, [tabRanking, ordenFormato, periodo, sedeActivaId]);

  const sedesActivasCount = useMemo(() => sedes.filter((s) => s.activo).length, [sedes]);
  const salasAfectadas = useMemo(() => new Set(incidencias.map((i) => i.sala_id)).size, [incidencias]);
  const salasOperativas = Math.max(0, salas.length - salasAfectadas);

  const totalTaquillaUsd = safeNum(taquilla?.insights?.total_con_iva_usd);
  const totalBarraUsd = safeNum(carameleria?.insights?.total_con_iva_usd);
  const ventasTotalesUsd = totalTaquillaUsd + totalBarraUsd;
  const boletosPeriodo = safeNum(
    taquilla?.insights?.volumen_total ?? cartelera?.kpis?.total_boletos,
  );
  const ocupacionPct = safeNum(
    cartelera?.kpis?.ocupacion_promedio_pct ?? taquilla?.insights?.ocupacion_pct,
  );
  const funcionesHoy = safeNum(parrillaHoy?.total);
  const peliculaTop = cartelera?.decisiones_peliculas?.[0]?.pelicula_titulo ?? null;
  const checklistPct = safeNum(checklists?.score_global_pct);
  const eventosConfirmados = safeNum(eventos?.eventos_confirmados);
  const eventosConfirmadosUsd = safeNum(eventos?.ingresos_confirmados_usd);

  // Series horarias según el filtro interactivo (Todo / Taquilla / Caramelería)
  const horariosActivos = useMemo<FacturacionHorarioItem[]>(() => {
    const taqHoras = taquilla?.por_horario ?? [];
    const barHoras = carameleria?.por_horario ?? [];
    if (serieGrafico === "taquilla") return taqHoras;
    if (serieGrafico === "barra") return barHoras;

    const map = new Map<number, FacturacionHorarioItem>();
    for (const h of taqHoras) {
      map.set(h.hora, {
        ...h,
        total_con_iva_usd: safeNum(h.total_con_iva_usd),
        base_sin_iva_usd: safeNum(h.base_sin_iva_usd),
        total_con_iva_bs: safeNum(h.total_con_iva_bs),
        volumen: safeNum(h.volumen),
        operaciones: safeNum(h.operaciones),
        porcentaje: 0,
        es_pico: false,
      });
    }
    for (const b of barHoras) {
      const prev = map.get(b.hora);
      if (prev) {
        prev.total_con_iva_usd = safeNum(prev.total_con_iva_usd) + safeNum(b.total_con_iva_usd);
        prev.base_sin_iva_usd = safeNum(prev.base_sin_iva_usd) + safeNum(b.base_sin_iva_usd);
        prev.total_con_iva_bs = safeNum(prev.total_con_iva_bs) + safeNum(b.total_con_iva_bs);
        prev.operaciones = safeNum(prev.operaciones) + safeNum(b.operaciones);
      } else {
        map.set(b.hora, {
          ...b,
          total_con_iva_usd: safeNum(b.total_con_iva_usd),
          base_sin_iva_usd: safeNum(b.base_sin_iva_usd),
          total_con_iva_bs: safeNum(b.total_con_iva_bs),
          volumen: safeNum(b.volumen),
          operaciones: safeNum(b.operaciones),
          porcentaje: 0,
          es_pico: false,
        });
      }
    }
    const arr = Array.from(map.values()).sort((a, b) => a.hora - b.hora);
    const total = arr.reduce((acc, x) => acc + safeNum(x.total_con_iva_usd), 0);
    const maxV = Math.max(...arr.map((x) => safeNum(x.total_con_iva_usd)), 0);
    return arr.map((x) => ({
      ...x,
      porcentaje: total > 0 ? Number(((safeNum(x.total_con_iva_usd) / total) * 100).toFixed(1)) : 0,
      es_pico: maxV > 0 && safeNum(x.total_con_iva_usd) === maxV,
    }));
  }, [taquilla, carameleria, serieGrafico]);

  // Serie semanal L–D según el filtro interactivo
  const diasActivos = useMemo<FacturacionDiaSemanaItem[]>(() => {
    const taqDias = taquilla?.por_dia_semana ?? [];
    const barDias = carameleria?.por_dia_semana ?? [];
    if (serieGrafico === "taquilla") return taqDias;
    if (serieGrafico === "barra") return barDias;

    const barMap = new Map<number, FacturacionDiaSemanaItem>();
    for (const d of barDias) barMap.set(d.dia_idx, d);

    const merged = taqDias.map((d) => {
      const b = barMap.get(d.dia_idx);
      return {
        ...d,
        total_con_iva_usd: safeNum(d.total_con_iva_usd) + safeNum(b?.total_con_iva_usd),
        base_sin_iva_usd: safeNum(d.base_sin_iva_usd) + safeNum(b?.base_sin_iva_usd),
        total_con_iva_bs: safeNum(d.total_con_iva_bs) + safeNum(b?.total_con_iva_bs),
        volumen: safeNum(d.volumen),
      };
    });
    const total = merged.reduce((acc, x) => acc + safeNum(x.total_con_iva_usd), 0);
    const maxV = Math.max(...merged.map((x) => safeNum(x.total_con_iva_usd)), 0);
    return merged.map((x) => ({
      ...x,
      porcentaje: total > 0 ? Number(((safeNum(x.total_con_iva_usd) / total) * 100).toFixed(1)) : 0,
      es_pico: maxV > 0 && safeNum(x.total_con_iva_usd) === maxV,
    }));
  }, [taquilla, carameleria, serieGrafico]);

  // Rankings ordenados
  const rankingComplejos = useMemo(() => {
    const barraMap = new Map<number, number>();
    for (const t of carameleria?.por_tienda ?? []) {
      barraMap.set(t.cine_id, safeNum(t.total_con_iva_usd));
    }
    return (taquilla?.por_tienda ?? [])
      .map((t) => {
        const taq = safeNum(t.total_con_iva_usd);
        const bar = barraMap.get(t.cine_id) ?? 0;
        const totalUsd = taq + bar;
        return {
          cine_id: t.cine_id,
          nombre: t.sede_nombre,
          ciudad: t.ciudad,
          totalUsd,
          taquillaUsd: taq,
          barraUsd: bar,
          boletos: safeNum(t.volumen),
          ocupacionPct: safeNum(t.ocupacion_pct),
          sharePct: ventasTotalesUsd > 0 ? (totalUsd / ventasTotalesUsd) * 100 : 0,
        };
      })
      .sort((a, b) => b.totalUsd - a.totalUsd)
      .slice(0, 8);
  }, [taquilla, carameleria, ventasTotalesUsd]);

  const rankingPeliculas = useMemo(
    () => (cartelera?.decisiones_peliculas ?? []).slice(0, 6),
    [cartelera],
  );

  const rankingMermas = useMemo(
    () =>
      [...(mermas?.ranking_sedes ?? [])]
        .sort((a, b) => safeNum(b.variacion_pct) - safeNum(a.variacion_pct))
        .slice(0, 6),
    [mermas],
  );

  const rankingFormatos = useMemo(() => {
    const list = [...(cartelera?.por_formato ?? [])];
    return list.sort((a, b) =>
      ordenFormato === "ocupacion"
        ? safeNum(b.ocupacion_pct) - safeNum(a.ocupacion_pct)
        : safeNum(b.recaudacion_usd) - safeNum(a.recaudacion_usd),
    );
  }, [cartelera, ordenFormato]);

  const complejoActivo = useMemo(() => {
    if (selectedComplejoId !== null) {
      return rankingComplejos.find((c) => c.cine_id === selectedComplejoId) ?? rankingComplejos[0] ?? null;
    }
    return rankingComplejos[0] ?? null;
  }, [rankingComplejos, selectedComplejoId]);

  const peliculaActiva = useMemo(() => {
    if (selectedPelicula !== null) {
      return rankingPeliculas.find((p) => p.pelicula_titulo === selectedPelicula) ?? rankingPeliculas[0] ?? null;
    }
    return rankingPeliculas[0] ?? null;
  }, [rankingPeliculas, selectedPelicula]);

  // Visor cinematográfico de butacas sincronizado al formato en hover o al promedio global
  const seatPreview = useMemo(() => {
    if (hoveredFormato) {
      const f = rankingFormatos.find((x) => x.formato === hoveredFormato);
      if (f) {
        return {
          titulo: `Sala ${f.formato}`,
          ocupacionPct: safeNum(f.ocupacion_pct),
          detalle: `${fmtInt(f.boletos_vendidos)} boletos · ${fmtInt(f.funciones)} funciones`,
        };
      }
    }
    return {
      titulo: sedeActiva ? `Ocupación en ${sedeActiva.nombre}` : "Ocupación promedio en salas",
      ocupacionPct,
      detalle: `${fmtInt(boletosPeriodo)} boletos vendidos (${periodoLabel})`,
    };
  }, [hoveredFormato, rankingFormatos, sedeActiva, ocupacionPct, boletosPeriodo, periodoLabel]);

  // 4 números claros y entendibles
  const kpiCells: MetricBandCell[] = useMemo(() => {
    const cells: MetricBandCell[] = [];
    if (canFact) {
      cells.push({
        label: "Ventas totales",
        href: "/facturacion",
        value: cargando && !taquilla ? "—" : fmtUsd(ventasTotalesUsd, 0),
        subLeft: `Taquilla ${fmtUsdCompact(totalTaquillaUsd)} · Barra ${fmtUsdCompact(totalBarraUsd)}`,
        tone: "primary",
      });
    }
    cells.push({
      label: "Boletos vendidos",
      href: "/facturacion",
      value: cargando && !taquilla && !cartelera ? "—" : fmtInt(boletosPeriodo),
      subLeft: `Ocupación promedio ${fmtPct(ocupacionPct)}`,
      tone: ocupacionPct >= 55 ? "success" : "default",
    });
    if (canCartelera) {
      cells.push({
        label: "Funciones hoy",
        href: "/cartelera",
        value: cargando && !parrillaHoy ? "—" : fmtInt(funcionesHoy),
        subLeft: peliculaTop ? `Líder: ${peliculaTop}` : "Parrilla del día",
      });
    }
    cells.push({
      label: "Salas operativas",
      href: incidencias.length > 0 ? "/incidencias" : "/sedes",
      value: `${salasOperativas} de ${salas.length || 39}`,
      subLeft:
        incidencias.length > 0
          ? `${incidencias.length} incidencias abiertas`
          : "Todas sin fallas",
      tone: incidencias.length > 0 ? "warning" : "success",
    });
    return cells.slice(0, 4);
  }, [
    canFact,
    canCartelera,
    cargando,
    taquilla,
    cartelera,
    parrillaHoy,
    ventasTotalesUsd,
    totalTaquillaUsd,
    totalBarraUsd,
    boletosPeriodo,
    ocupacionPct,
    funcionesHoy,
    peliculaTop,
    salasOperativas,
    salas.length,
    incidencias.length,
  ]);

  const maxComplejoUsd = Math.max(...rankingComplejos.map((c) => c.totalUsd), 1);
  const maxPeliculaUsd = Math.max(
    ...rankingPeliculas.map((p) => safeNum(p.recaudacion_usd)),
    1,
  );
  const maxMermaPct = Math.max(
    ...rankingMermas.map((m) => Math.abs(safeNum(m.variacion_pct))),
    1,
  );
  const maxFormatoMetric = Math.max(
    ...rankingFormatos.map((f) =>
      ordenFormato === "ocupacion" ? safeNum(f.ocupacion_pct) : safeNum(f.recaudacion_usd),
    ),
    1,
  );

  const desgloseTopSedes = useMemo(
    () =>
      rankingComplejos.slice(0, 4).map((c) => ({
        label: c.nombre,
        sharePct: c.sharePct,
      })),
    [rankingComplejos],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Resumen hoy"
        subtitle={
          sedeActiva
            ? `${sedeActiva.nombre} (${sedeActiva.ciudad}) · ${periodoLabel}`
            : `${sedesActivasCount || 20} complejos · ${periodoLabel}`
        }
        actions={
          <>
            <SegmentedTabs<PeriodoResumen>
              ariaLabel="Período del resumen"
              value={periodo}
              onChange={setPeriodo}
              items={[
                { id: "hoy", label: "Hoy" },
                { id: "7d", label: "7 días" },
                { id: "mes", label: "Mes" },
              ]}
            />
            <button
              type="button"
              disabled={cargando}
              onClick={() => void cargar()}
              aria-label="Actualizar datos"
              title="Actualizar datos"
              className="press-tactile inline-flex h-10 w-10 items-center justify-center rounded-sm border border-subtle bg-surface text-heading transition-colors duration-150 hover:border-primary hover:text-primary-ink active:scale-[0.98] disabled:opacity-60"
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
                className={cargando ? "animate-spin motion-reduce:animate-none" : ""}
              >
                <polyline points="23 4 23 10 17 10" />
                <polyline points="1 20 1 14 7 14" />
                <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
              </svg>
            </button>
            <ExportarReporteButtons
              path="/reportes/resumen-ejecutivo"
              params={{ cine_id: sedeActivaId }}
              fallbackName="resumen_ejecutivo_circuito"
              labelPdf="PDF"
              labelExcel="Excel"
              onError={(msg) => setError(msg)}
            />
          </>
        }
      />

      {error && <InlineAlertBanner message={error} />}

      {/* 1. Cuatro cifras directas */}
      <MetricSummaryBand
        variant="compact"
        ariaLabel="Resumen principal del circuito"
        items={kpiCells}
      />

      {/* 2. Escenario Gráfico Principal (8 cols) + Donut Sincronizado & Pulso (4 cols) */}
      <div className="grid items-start gap-6 lg:grid-cols-12">
        <section
          aria-label="Gráfico interactivo de ventas"
          className="flex flex-col rounded-lg border border-subtle bg-surface lg:col-span-8"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle px-5 py-3.5">
            <div className="inline-flex items-center gap-1 rounded-sm border border-subtle bg-page p-1">
              {(
                [
                  { id: "hora", label: "Por hora" },
                  { id: "semana", label: "Día a día (L–D)" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setVistaGrafico(opt.id)}
                  className={`rounded-sm px-3 py-1.5 text-small font-semibold transition-colors duration-150 ${
                    vistaGrafico === opt.id
                      ? "bg-surface text-heading ring-1 ring-inset ring-subtle"
                      : "text-muted hover:text-heading"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="inline-flex items-center gap-1">
              {(
                [
                  { id: "todo", label: "Todo" },
                  { id: "taquilla", label: "Taquilla" },
                  { id: "barra", label: "Caramelería" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSerieGrafico(opt.id)}
                  className={`rounded-sm border px-2.5 py-1 text-small font-medium transition-colors duration-150 ${
                    serieGrafico === opt.id
                      ? "border-primary bg-primary/10 font-semibold text-primary-ink"
                      : "border-transparent text-muted hover:bg-page hover:text-heading"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="p-2">
            {canFact && horariosActivos.length > 0 ? (
              vistaGrafico === "hora" ? (
                <HourlyBillingChart
                  horarios={horariosActivos}
                  unidadLabel={serieGrafico === "barra" ? "unidades" : "boletos"}
                  titulo={
                    serieGrafico === "taquilla"
                      ? "Ventas de taquilla por hora"
                      : serieGrafico === "barra"
                        ? "Ventas de caramelería por hora"
                        : "Ventas totales por hora"
                  }
                  desgloseTitulo="Complejos con mayor venta"
                  desgloseItems={desgloseTopSedes}
                />
              ) : (
                <WeekdaySalesStrip
                  dias={diasActivos}
                  unidadLabel={serieGrafico === "barra" ? "unidades" : "boletos"}
                  titulo={
                    serieGrafico === "taquilla"
                      ? "Taquilla de lunes a domingo"
                      : serieGrafico === "barra"
                        ? "Caramelería de lunes a domingo"
                        : "Ventas de lunes a domingo"
                  }
                />
              )
            ) : (
              <div className="flex h-64 items-center justify-center text-body text-muted">
                {cargando ? "Cargando gráfico de ventas…" : "Sin ventas registradas en este período"}
              </div>
            )}
          </div>
        </section>

        {/* Columna derecha: Donut centrado (sin desborde) + Pulso operativo compacto */}
        <section
          aria-label="Composición de ingresos y pulso diario"
          className="space-y-5 overflow-hidden rounded-lg border border-subtle bg-surface p-5 lg:col-span-4"
        >
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-section font-semibold text-heading">De dónde vienen las ventas</h2>
              <Link
                href="/facturacion"
                className="shrink-0 text-small font-semibold text-primary-ink hover:underline"
              >
                Detalle
              </Link>
            </div>
            <div className="mt-4">
              <MixIngresosDonut
                taquillaUsd={totalTaquillaUsd}
                barraUsd={totalBarraUsd}
                serieActiva={serieGrafico}
                onSelectSerie={setSerieGrafico}
              />
            </div>
          </div>

          <div className="border-t border-subtle pt-4">
            <p className="text-small font-semibold text-heading">Pulso operativo rápido</p>
            <ul className="mt-2 divide-y divide-subtle">
              <li className="py-2.5">
                <Link
                  href="/incidencias"
                  className="flex items-center justify-between gap-2 text-control transition-colors hover:text-primary-ink"
                >
                  <span className="truncate text-body">Incidencias abiertas</span>
                  <span
                    className={`shrink-0 font-mono font-semibold tabular-nums ${
                      incidencias.length > 0 ? "text-danger" : "text-success"
                    }`}
                  >
                    {incidencias.length === 0 ? "Sin fallas" : incidencias.length}
                  </span>
                </Link>
              </li>

              <li className="py-2.5">
                <Link
                  href="/productos?bajo_stock=1"
                  className="flex items-center justify-between gap-2 text-control transition-colors hover:text-primary-ink"
                >
                  <span className="truncate text-body">Productos por reponer</span>
                  <span
                    className={`shrink-0 font-mono font-semibold tabular-nums ${
                      bajoStock.length > 0 ? "text-warning" : "text-success"
                    }`}
                  >
                    {bajoStock.length === 0 ? "Al día" : bajoStock.length}
                  </span>
                </Link>
              </li>

              {canChecklists && (
                <li className="py-2.5">
                  <Link
                    href="/checklists"
                    className="flex items-center justify-between gap-2 text-control transition-colors hover:text-primary-ink"
                  >
                    <span className="truncate text-body">Checklists completados</span>
                    <span className="shrink-0 font-mono font-semibold tabular-nums text-heading">
                      {checklists ? fmtPct(checklistPct, 0) : "—"}
                    </span>
                  </Link>
                </li>
              )}

              {canEventos && (
                <li className="py-2.5 last:pb-0">
                  <Link
                    href="/eventos"
                    className="flex items-center justify-between gap-2 text-control transition-colors hover:text-primary-ink"
                  >
                    <span className="truncate text-body">Eventos B2B confirmados</span>
                    <span className="shrink-0 font-mono font-semibold tabular-nums text-heading">
                      {eventosConfirmados} · {fmtUsdCompact(eventosConfirmadosUsd)}
                    </span>
                  </Link>
                </li>
              )}
            </ul>
          </div>
        </section>
      </div>

      {/* 3. Rankings Interactivos (7 cols) + Visor Cinematográfico & Formatos VE (5 cols) */}
      <div className="grid items-start gap-6 lg:grid-cols-12">
        <section
          aria-label="Rankings interactivos del circuito"
          className="overflow-hidden rounded-lg border border-subtle bg-surface lg:col-span-7"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle px-5 py-4">
            <div>
              <h2 className="text-section font-semibold text-heading">Rankings</h2>
              <p className="mt-0.5 text-small text-muted">
                Selecciona una fila para explorar su desglose
              </p>
            </div>
            <div className="inline-flex items-center gap-1 rounded-sm border border-subtle bg-page p-1">
              {(
                [
                  { id: "complejos", label: "Complejos" },
                  { id: "peliculas", label: "Películas" },
                  ...(canMermas ? ([{ id: "mermas", label: "Mermas" }] as const) : []),
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTabRanking(opt.id)}
                  className={`rounded-sm px-3 py-1.5 text-small font-semibold transition-colors duration-150 ${
                    tabRanking === opt.id
                      ? "bg-surface text-heading ring-1 ring-inset ring-subtle"
                      : "text-muted hover:text-heading"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="p-5">
            {tabRanking === "complejos" && (
              <>
                {rankingComplejos.length === 0 ? (
                  <p className="py-8 text-center text-body text-muted">
                    Sin ventas de complejos en este período
                  </p>
                ) : (
                  <ol className="space-y-1.5">
                    {rankingComplejos.map((c, idx) => {
                      const ratio = Math.max(0.05, c.totalUsd / maxComplejoUsd);
                      const isActive = complejoActivo?.cine_id === c.cine_id;
                      return (
                        <li key={c.cine_id}>
                          <button
                            type="button"
                            onMouseEnter={() => setSelectedComplejoId(c.cine_id)}
                            onFocus={() => setSelectedComplejoId(c.cine_id)}
                            onClick={() => setSelectedComplejoId(c.cine_id)}
                            className={`w-full rounded-sm px-3 py-2 text-left transition-colors duration-150 ${
                              isActive ? "bg-page" : "hover:bg-page/60"
                            }`}
                          >
                            <div className="flex items-baseline justify-between gap-3">
                              <div className="flex min-w-0 items-baseline gap-2.5">
                                <span className="w-5 font-mono text-small font-semibold text-muted">
                                  {idx + 1}
                                </span>
                                <span className="truncate font-semibold text-heading">
                                  {c.nombre}
                                </span>
                                <span className="hidden truncate text-small text-muted sm:inline">
                                  {c.ciudad}
                                </span>
                              </div>
                              <div className="flex shrink-0 items-baseline gap-3 font-mono tabular-nums">
                                <span className="text-small text-muted">
                                  {fmtPct(c.ocupacionPct, 0)} ocup.
                                </span>
                                <span className="text-control font-semibold text-heading">
                                  {fmtUsdCompact(c.totalUsd)}
                                </span>
                              </div>
                            </div>
                            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-sm bg-page">
                              <div
                                style={{
                                  transform: `scaleX(${barsEntered ? ratio : 0.02})`,
                                  transitionDelay: `${Math.min(idx * 35, 220)}ms`,
                                  backgroundColor:
                                    idx === 0 || isActive
                                      ? "var(--color-primary)"
                                      : "var(--text-heading)",
                                }}
                                className="h-full w-full origin-left transition-[transform,background-color] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none"
                              />
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ol>
                )}

                {complejoActivo && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-subtle pt-4 text-small">
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                      <span className="font-semibold text-heading">{complejoActivo.nombre}</span>
                      <span className="font-mono tabular-nums text-body">
                        Taquilla {fmtUsdCompact(complejoActivo.taquillaUsd)}
                      </span>
                      <span className="font-mono tabular-nums text-body">
                        Caramelería {fmtUsdCompact(complejoActivo.barraUsd)}
                      </span>
                      <span className="font-mono tabular-nums text-muted">
                        {fmtInt(complejoActivo.boletos)} boletos
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <Link
                        href={`/productos?cine_id=${complejoActivo.cine_id}`}
                        className="font-semibold text-heading hover:text-primary-ink"
                      >
                        Stock
                      </Link>
                      <Link
                        href={`/turnos?cine_id=${complejoActivo.cine_id}`}
                        className="font-semibold text-primary-ink hover:underline"
                      >
                        Turnos
                      </Link>
                    </div>
                  </div>
                )}
              </>
            )}

            {tabRanking === "peliculas" && (
              <>
                {rankingPeliculas.length === 0 ? (
                  <p className="py-8 text-center text-body text-muted">
                    Sin funciones registradas en este período
                  </p>
                ) : (
                  <ol className="space-y-1.5">
                    {rankingPeliculas.map((p, idx) => {
                      const rec = safeNum(p.recaudacion_usd);
                      const ratio = Math.max(0.05, rec / maxPeliculaUsd);
                      const isActive = peliculaActiva?.pelicula_titulo === p.pelicula_titulo;
                      return (
                        <li key={`${p.pelicula_titulo}-${idx}`}>
                          <button
                            type="button"
                            onMouseEnter={() => setSelectedPelicula(p.pelicula_titulo)}
                            onFocus={() => setSelectedPelicula(p.pelicula_titulo)}
                            onClick={() => setSelectedPelicula(p.pelicula_titulo)}
                            className={`w-full rounded-sm px-3 py-2 text-left transition-colors duration-150 ${
                              isActive ? "bg-page" : "hover:bg-page/60"
                            }`}
                          >
                            <div className="flex items-baseline justify-between gap-3">
                              <div className="flex min-w-0 items-baseline gap-2.5">
                                <span className="w-5 font-mono text-small font-semibold text-muted">
                                  {idx + 1}
                                </span>
                                <span className="truncate font-semibold text-heading">
                                  {p.pelicula_titulo}
                                </span>
                              </div>
                              <div className="flex shrink-0 items-baseline gap-3 font-mono tabular-nums">
                                <span className="text-small text-muted">
                                  {fmtPct(p.ocupacion_pct, 0)} ocup.
                                </span>
                                <span className="text-control font-semibold text-heading">
                                  {fmtUsdCompact(rec)}
                                </span>
                              </div>
                            </div>
                            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-sm bg-page">
                              <div
                                style={{
                                  transform: `scaleX(${barsEntered ? ratio : 0.02})`,
                                  transitionDelay: `${Math.min(idx * 35, 220)}ms`,
                                  backgroundColor:
                                    idx === 0 || isActive
                                      ? "var(--color-primary)"
                                      : "var(--color-secondary)",
                                }}
                                className="h-full w-full origin-left transition-[transform,background-color] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none"
                              />
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ol>
                )}

                {peliculaActiva && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-subtle pt-4 text-small">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                      <span className="font-semibold text-heading">
                        {peliculaActiva.pelicula_titulo}
                      </span>
                      <span className="text-muted">
                        {peliculaActiva.formatos.join(" · ")}
                      </span>
                      <span className="font-mono tabular-nums text-body">
                        {fmtInt(peliculaActiva.boletos_vendidos)} boletos ·{" "}
                        {fmtInt(peliculaActiva.funciones)} funciones
                      </span>
                    </div>
                    <Link
                      href="/cartelera"
                      className="font-semibold text-primary-ink hover:underline"
                    >
                      Ver cartelera
                    </Link>
                  </div>
                )}
              </>
            )}

            {tabRanking === "mermas" && (
              <>
                {rankingMermas.length === 0 ? (
                  <p className="py-8 text-center text-body text-success">
                    Todos los complejos están dentro de la tolerancia de merma
                  </p>
                ) : (
                  <ol className="space-y-3">
                    {rankingMermas.map((m, idx) => {
                      const pct = safeNum(m.variacion_pct);
                      const ratio = Math.max(0.06, Math.abs(pct) / maxMermaPct);
                      const barColor =
                        m.estado_semaforo === "critico"
                          ? "var(--color-danger)"
                          : m.estado_semaforo === "alerta"
                            ? "var(--color-warning)"
                            : "var(--color-success)";
                      const pctColor =
                        m.estado_semaforo === "critico"
                          ? "text-danger"
                          : m.estado_semaforo === "alerta"
                            ? "text-warning"
                            : "text-success";
                      return (
                        <li key={m.cine_id} className="px-2">
                          <div className="flex items-baseline justify-between gap-3">
                            <div className="flex min-w-0 items-baseline gap-2.5">
                              <span className="w-5 font-mono text-small font-semibold text-muted">
                                {idx + 1}
                              </span>
                              <span className="truncate font-semibold text-heading">
                                {m.sede_nombre}
                              </span>
                              <span className="text-small text-muted">{m.ciudad}</span>
                            </div>
                            <span className={`shrink-0 font-mono text-small font-semibold tabular-nums ${pctColor}`}>
                              {pct >= 0 ? "+" : ""}
                              {pct.toFixed(1)}% · {fmtUsd(m.variacion_usd, 0)}
                            </span>
                          </div>
                          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-sm bg-page">
                            <div
                              style={{
                                transform: `scaleX(${barsEntered ? ratio : 0.02})`,
                                transitionDelay: `${Math.min(idx * 35, 220)}ms`,
                                backgroundColor: barColor,
                              }}
                              className="h-full w-full origin-left transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none"
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}

                <div className="mt-4 flex justify-end border-t border-subtle pt-4 text-small">
                  <Link href="/mermas" className="font-semibold text-primary-ink hover:underline">
                    Abrir Mermas y Costos
                  </Link>
                </div>
              </>
            )}
          </div>
        </section>

        {/* Formatos Oficiales VE + Visor Cinematográfico Interactivo de Butacas */}
        <section
          aria-label="Rendimiento por formato oficial Cines Unidos Venezuela"
          className="overflow-hidden rounded-lg border border-subtle bg-surface lg:col-span-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle px-5 py-4">
            <div>
              <h2 className="text-section font-semibold text-heading">Formatos de sala</h2>
              <p className="mt-0.5 text-small text-muted">
                Pasa el cursor para ver la sala llena
              </p>
            </div>
            <div className="inline-flex items-center gap-1 rounded-sm border border-subtle bg-page p-1">
              {(
                [
                  { id: "ingresos", label: "Ventas" },
                  { id: "ocupacion", label: "Ocupación" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setOrdenFormato(opt.id)}
                  className={`rounded-sm px-2.5 py-1 text-small font-semibold transition-colors duration-150 ${
                    ordenFormato === opt.id
                      ? "bg-surface text-heading ring-1 ring-inset ring-subtle"
                      : "text-muted hover:text-heading"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-4 p-5">
            {/* Mapa interactivo de butacas cinematográfico */}
            <CinemaSeatOccupationPreview
              titulo={seatPreview.titulo}
              ocupacionPct={seatPreview.ocupacionPct}
              detalle={seatPreview.detalle}
            />

            {rankingFormatos.length === 0 ? (
              <p className="py-6 text-center text-body text-muted">
                Sin funciones registradas en este período
              </p>
            ) : (
              <ol className="space-y-1.5">
                {rankingFormatos.map((fmt, idx) => {
                  const val =
                    ordenFormato === "ocupacion"
                      ? safeNum(fmt.ocupacion_pct)
                      : safeNum(fmt.recaudacion_usd);
                  const ratio = Math.max(0.06, val / maxFormatoMetric);
                  const isFocused = hoveredFormato === fmt.formato;
                  return (
                    <li key={fmt.formato}>
                      <button
                        type="button"
                        onMouseEnter={() => setHoveredFormato(fmt.formato)}
                        onMouseLeave={() => setHoveredFormato(null)}
                        onFocus={() => setHoveredFormato(fmt.formato)}
                        onBlur={() => setHoveredFormato(null)}
                        className={`w-full rounded-sm px-3 py-2 text-left transition-colors duration-150 ${
                          isFocused ? "bg-page" : "hover:bg-page/60"
                        }`}
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="truncate font-semibold text-heading">
                            {fmt.formato}
                          </span>
                          <span className="shrink-0 font-mono text-control font-semibold tabular-nums text-heading">
                            {ordenFormato === "ocupacion"
                              ? fmtPct(fmt.ocupacion_pct)
                              : fmtUsdCompact(fmt.recaudacion_usd)}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center justify-between gap-2 text-small text-muted">
                          <span className="font-mono tabular-nums">
                            {fmtInt(fmt.funciones)} funciones · {fmtUsd(fmt.ticket_promedio_usd, 2)}/bol.
                          </span>
                          <span className="font-mono tabular-nums">
                            {ordenFormato === "ocupacion"
                              ? fmtUsdCompact(fmt.recaudacion_usd)
                              : `${fmtPct(fmt.ocupacion_pct, 0)} ocup.`}
                          </span>
                        </div>
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-sm bg-page">
                          <div
                            style={{
                              transform: `scaleX(${barsEntered ? ratio : 0.02})`,
                              transitionDelay: `${Math.min(idx * 35, 210)}ms`,
                              backgroundColor:
                                idx === 0 || isFocused
                                  ? "var(--color-primary)"
                                  : "var(--color-secondary)",
                            }}
                            className="h-full w-full origin-left transition-[transform,background-color] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none"
                          />
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}

            <div className="flex items-center justify-between border-t border-subtle pt-4 text-small">
              <span className="text-muted">Formatos oficiales Cines Unidos VE</span>
              <Link href="/cartelera" className="font-semibold text-primary-ink hover:underline">
                Ver cartelera
              </Link>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
