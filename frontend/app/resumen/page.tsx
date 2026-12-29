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
 * Donut Interactivo SVG: Mix Taquilla vs. Caramelería
 * - Hover o clic sobre cada segmento actualiza la cifra central al instante.
 * ============================================================================ */
function MixIngresosDonut({
  taquillaUsd,
  barraUsd,
}: {
  taquillaUsd: number;
  barraUsd: number;
}) {
  const [activo, setActivo] = useState<"todo" | "taquilla" | "barra">("todo");
  const total = taquillaUsd + barraUsd;
  const pctTaq = total > 0 ? (taquillaUsd / total) * 100 : 0;
  const pctBar = total > 0 ? (barraUsd / total) * 100 : 0;

  const r = 52;
  const c = 2 * Math.PI * r;
  const dashTaq = total > 0 ? (pctTaq / 100) * c : 0;
  const dashBar = total > 0 ? (pctBar / 100) * c : 0;

  const centerTitle =
    activo === "taquilla"
      ? "Taquilla"
      : activo === "barra"
        ? "Caramelería"
        : "Total";
  const centerValue =
    activo === "taquilla"
      ? fmtUsdCompact(taquillaUsd)
      : activo === "barra"
        ? fmtUsdCompact(barraUsd)
        : fmtUsdCompact(total);
  const centerSub =
    activo === "taquilla"
      ? `${pctTaq.toFixed(0)}% del total`
      : activo === "barra"
        ? `${pctBar.toFixed(0)}% del total`
        : "Taquilla + Barra";

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="relative flex h-36 w-36 shrink-0 items-center justify-center">
        <svg viewBox="0 0 132 132" className="h-36 w-36 -rotate-90" aria-hidden="true">
          <circle
            cx="66"
            cy="66"
            r={r}
            fill="none"
            stroke="var(--border-subtle)"
            strokeWidth="14"
          />
          {total > 0 && (
            <>
              <circle
                cx="66"
                cy="66"
                r={r}
                fill="none"
                stroke="var(--color-primary)"
                strokeWidth={activo === "taquilla" ? 17 : 14}
                strokeDasharray={`${dashTaq} ${c}`}
                strokeDashoffset={0}
                className="cursor-pointer transition-[stroke-width,opacity] duration-150"
                opacity={activo === "barra" ? 0.35 : 1}
                onMouseEnter={() => setActivo("taquilla")}
                onMouseLeave={() => setActivo("todo")}
                onClick={() => setActivo((prev) => (prev === "taquilla" ? "todo" : "taquilla"))}
              />
              <circle
                cx="66"
                cy="66"
                r={r}
                fill="none"
                stroke="var(--color-secondary)"
                strokeWidth={activo === "barra" ? 17 : 14}
                strokeDasharray={`${dashBar} ${c}`}
                strokeDashoffset={-dashTaq}
                className="cursor-pointer transition-[stroke-width,opacity] duration-150"
                opacity={activo === "taquilla" ? 0.35 : 1}
                onMouseEnter={() => setActivo("barra")}
                onMouseLeave={() => setActivo("todo")}
                onClick={() => setActivo((prev) => (prev === "barra" ? "todo" : "barra"))}
              />
            </>
          )}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-[11px] font-medium text-muted">{centerTitle}</span>
          <span className="mt-0.5 font-mono text-lg font-semibold leading-none tabular-nums text-heading">
            {centerValue}
          </span>
          <span className="mt-1 text-[11px] text-muted">{centerSub}</span>
        </div>
      </div>

      <div className="w-full flex-1 space-y-2">
        <button
          type="button"
          onMouseEnter={() => setActivo("taquilla")}
          onMouseLeave={() => setActivo("todo")}
          onClick={() => setActivo((prev) => (prev === "taquilla" ? "todo" : "taquilla"))}
          className={`flex w-full items-center justify-between gap-2 rounded-sm px-3 py-2 text-left transition-colors ${
            activo === "taquilla" ? "bg-page" : "hover:bg-page/60"
          }`}
        >
          <span className="flex items-center gap-2 text-control font-medium text-heading">
            <span className="h-2.5 w-2.5 rounded-sm bg-primary" aria-hidden="true" />
            <span>Taquilla</span>
          </span>
          <span className="font-mono text-control font-semibold tabular-nums text-heading">
            {fmtUsdCompact(taquillaUsd)}
            <span className="ml-1.5 text-small font-normal text-muted">
              {pctTaq.toFixed(0)}%
            </span>
          </span>
        </button>

        <button
          type="button"
          onMouseEnter={() => setActivo("barra")}
          onMouseLeave={() => setActivo("todo")}
          onClick={() => setActivo((prev) => (prev === "barra" ? "todo" : "barra"))}
          className={`flex w-full items-center justify-between gap-2 rounded-sm px-3 py-2 text-left transition-colors ${
            activo === "barra" ? "bg-page" : "hover:bg-page/60"
          }`}
        >
          <span className="flex items-center gap-2 text-control font-medium text-heading">
            <span className="h-2.5 w-2.5 rounded-sm bg-secondary" aria-hidden="true" />
            <span>Caramelería</span>
          </span>
          <span className="font-mono text-control font-semibold tabular-nums text-heading">
            {fmtUsdCompact(barraUsd)}
            <span className="ml-1.5 text-small font-normal text-muted">
              {pctBar.toFixed(0)}%
            </span>
          </span>
        </button>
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

  // 4 números claros, sin jerga técnica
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
              className="press-tactile inline-flex h-10 w-10 items-center justify-center rounded-sm border border-subtle bg-surface text-heading transition-colors duration-150 hover:border-primary hover:text-primary-ink disabled:opacity-60"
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
                className={cargando ? "animate-spin" : ""}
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

      {/* 1. Cuatro cifras directas y fáciles de entender */}
      <MetricSummaryBand
        variant="compact"
        ariaLabel="Resumen principal del circuito"
        items={kpiCells}
      />

      {/* 2. Escenario Gráfico Principal (8 cols) + Mix & Estado Rápido (4 cols) */}
      <div className="grid items-stretch gap-6 lg:grid-cols-12">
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
                  className={`rounded-sm px-3 py-1.5 text-small font-semibold transition-colors ${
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
                  className={`rounded-sm border px-2.5 py-1 text-small font-medium transition-colors ${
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

          <div className="flex-1 p-2">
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

        <section
          aria-label="Composición de ingresos y pulso diario"
          className="flex flex-col justify-between gap-5 rounded-lg border border-subtle bg-surface p-5 lg:col-span-4"
        >
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-section font-semibold text-heading">De dónde vienen las ventas</h2>
              <Link
                href="/facturacion"
                className="text-small font-semibold text-primary-ink hover:underline"
              >
                Detalle
              </Link>
            </div>
            <div className="mt-4">
              <MixIngresosDonut taquillaUsd={totalTaquillaUsd} barraUsd={totalBarraUsd} />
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
                  <span className="text-body">Incidencias abiertas</span>
                  <span
                    className={`font-mono font-semibold tabular-nums ${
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
                  <span className="text-body">Productos por reponer</span>
                  <span
                    className={`font-mono font-semibold tabular-nums ${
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
                    <span className="text-body">Checklists completados</span>
                    <span className="font-mono font-semibold tabular-nums text-heading">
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
                    <span className="text-body">Eventos B2B confirmados</span>
                    <span className="font-mono font-semibold tabular-nums text-heading">
                      {eventosConfirmados} · {fmtUsdCompact(eventosConfirmadosUsd)}
                    </span>
                  </Link>
                </li>
              )}
            </ul>
          </div>
        </section>
      </div>

      {/* 3. Rankings Interactivos (7 cols) + Ranking de Formatos VE (5 cols) */}
      <div className="grid items-start gap-6 lg:grid-cols-12">
        <section
          aria-label="Rankings interactivos del circuito"
          className="overflow-hidden rounded-lg border border-subtle bg-surface lg:col-span-7"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle px-5 py-4">
            <div>
              <h2 className="text-section font-semibold text-heading">Rankings</h2>
              <p className="mt-0.5 text-small text-muted">
                Pasa el cursor o selecciona una fila para ver el desglose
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
                  className={`rounded-sm px-3 py-1.5 text-small font-semibold transition-colors ${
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
                  <ol className="space-y-2">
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
                            className={`w-full rounded-sm px-3 py-2 text-left transition-colors ${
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
                                  transform: `scaleX(${ratio})`,
                                  backgroundColor:
                                    idx === 0 || isActive
                                      ? "var(--color-primary)"
                                      : "var(--text-heading)",
                                }}
                                className="h-full w-full origin-left transition-transform duration-200 ease-out"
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
                  <ol className="space-y-2">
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
                            className={`w-full rounded-sm px-3 py-2 text-left transition-colors ${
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
                                  transform: `scaleX(${ratio})`,
                                  backgroundColor:
                                    idx === 0 || isActive
                                      ? "var(--color-primary)"
                                      : "var(--color-secondary)",
                                }}
                                className="h-full w-full origin-left transition-transform duration-200 ease-out"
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
                              style={{ transform: `scaleX(${ratio})`, backgroundColor: barColor }}
                              className="h-full w-full origin-left"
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

        {/* Ranking de Formatos Oficiales VE (interactivo Ingresos vs Ocupación) */}
        <section
          aria-label="Rendimiento por formato oficial Cines Unidos Venezuela"
          className="overflow-hidden rounded-lg border border-subtle bg-surface lg:col-span-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle px-5 py-4">
            <div>
              <h2 className="text-section font-semibold text-heading">Formatos de sala</h2>
              <p className="mt-0.5 text-small text-muted">
                Desempeño por tipo de sala oficial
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
                  className={`rounded-sm px-2.5 py-1 text-small font-semibold transition-colors ${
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

          <div className="p-5">
            {rankingFormatos.length === 0 ? (
              <p className="py-8 text-center text-body text-muted">
                Sin funciones registradas en este período
              </p>
            ) : (
              <ol className="space-y-4">
                {rankingFormatos.map((fmt, idx) => {
                  const val =
                    ordenFormato === "ocupacion"
                      ? safeNum(fmt.ocupacion_pct)
                      : safeNum(fmt.recaudacion_usd);
                  const ratio = Math.max(0.06, val / maxFormatoMetric);
                  return (
                    <li key={fmt.formato}>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-semibold text-heading">{fmt.formato}</span>
                        <span className="font-mono text-control font-semibold tabular-nums text-heading">
                          {ordenFormato === "ocupacion"
                            ? fmtPct(fmt.ocupacion_pct)
                            : fmtUsdCompact(fmt.recaudacion_usd)}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2 text-small text-muted">
                        <span className="font-mono tabular-nums">
                          {fmtInt(fmt.funciones)} funciones · boleto prom.{" "}
                          {fmtUsd(fmt.ticket_promedio_usd, 2)}
                        </span>
                        <span className="font-mono tabular-nums">
                          {ordenFormato === "ocupacion"
                            ? fmtUsdCompact(fmt.recaudacion_usd)
                            : `${fmtPct(fmt.ocupacion_pct, 0)} ocup.`}
                        </span>
                      </div>
                      <div className="mt-2 h-2 w-full overflow-hidden rounded-sm bg-page">
                        <div
                          style={{
                            transform: `scaleX(${ratio})`,
                            backgroundColor:
                              idx === 0 ? "var(--color-primary)" : "var(--color-secondary)",
                          }}
                          className="h-full w-full origin-left transition-transform duration-200 ease-out"
                        />
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}

            <div className="mt-5 flex items-center justify-between border-t border-subtle pt-4 text-small">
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
