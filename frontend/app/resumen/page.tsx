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
import { ROLES_REPORTAR } from "@/lib/format";
import type {
  AuditLogListResponse,
  BitacoraResumen,
  CarteleraRentabilidadResponse,
  ChecklistDashboardResumen,
  ComprasResumen,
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
  const n = safeNum(val);
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(n);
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

function formatoBadgeClass(formato: string): string {
  const norm = formato.toLowerCase();
  if (norm.includes("infinity") || norm.includes("atmos")) {
    return "border-primary/35 bg-primary/10 text-primary-ink font-semibold";
  }
  if (norm.includes("premium")) {
    return "border-warning/40 bg-warning/10 text-warning font-semibold";
  }
  return "border-subtle bg-page text-heading font-medium";
}

interface ExecutiveInsight {
  id: string;
  categoria: string;
  texto: string;
  metrica: string;
  href: string;
  tone: "primary" | "success" | "warning" | "danger";
}

const INSIGHT_BORDER: Record<ExecutiveInsight["tone"], string> = {
  primary: "border-l-primary",
  success: "border-l-success",
  warning: "border-l-warning",
  danger: "border-l-danger",
};

const INSIGHT_TEXT: Record<ExecutiveInsight["tone"], string> = {
  primary: "text-primary-ink",
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
};

export default function ResumenPage() {
  const { hasRole, hasPermission } = useAuth();
  const { sedes, sedeActivaId, sedeActiva } = useSedeActiva();
  const puedeReportar = hasRole(ROLES_REPORTAR);

  const hoyIso = useMemo(() => getHoyVenezuelaIso(), []);
  const [periodo, setPeriodo] = useState<PeriodoResumen>("7d");

  const { fechaDesde, fechaHasta, periodoLabel } = useMemo(() => {
    if (periodo === "hoy") {
      return { fechaDesde: hoyIso, fechaHasta: hoyIso, periodoLabel: "Hoy" };
    }
    if (periodo === "mes") {
      return {
        fechaDesde: inicioMesIso(hoyIso),
        fechaHasta: hoyIso,
        periodoLabel: "Mes actual",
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
  const [compras, setCompras] = useState<ComprasResumen | null>(null);
  const [bitacora, setBitacora] = useState<BitacoraResumen | null>(null);
  const [auditoria, setAuditoria] = useState<AuditLogListResponse | null>(null);

  const [cargando, setCargando] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const canFact = hasPermission("facturacion", "ver");
  const canCartelera = hasPermission("cartelera", "ver");
  const canChecklists = hasPermission("checklists", "ver");
  const canEventos = hasPermission("eventos", "ver");
  const canMermas = hasPermission("mermas", "ver");
  const canCompras = hasPermission("compras", "ver");
  const canBitacora = hasPermission("bitacora", "ver");
  const canAuditoria = hasPermission("auditoria", "ver");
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
        rComp,
        rBit,
        rAud,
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
          ? api.obtenerProgramacionCartelera({ fecha: hoyIso, cineId: sedeActivaId, limit: 30 }).catch(() => null)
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
        canCompras
          ? api.obtenerResumenCompras({ cineId: sedeActivaId }).catch(() => null)
          : Promise.resolve(null),
        canBitacora
          ? api.obtenerResumenBitacora({ fechaDesde, fechaHasta, cineId: sedeActivaId }).catch(() => null)
          : Promise.resolve(null),
        canAuditoria
          ? api.listarAuditoria({ cineId: sedeActivaId, limit: 10 }).catch(() => null)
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
      setCompras(rComp);
      setBitacora(rBit);
      setAuditoria(rAud);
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
    canCompras,
    canBitacora,
    canAuditoria,
  ]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const sedePorId = useMemo(() => new Map(sedes.map((s) => [s.id, s.nombre])), [sedes]);

  const salaEtiquetaPorId = useMemo(() => {
    const mapa = new Map<number, string>();
    for (const s of salas) {
      const sede = s.sede_nombre ?? sedePorId.get(s.cine_id);
      mapa.set(s.id, sede ? `${sede} · ${s.nombre}` : s.nombre);
    }
    return mapa;
  }, [salas, sedePorId]);

  const sedesActivasCount = useMemo(() => sedes.filter((s) => s.activo).length, [sedes]);
  const salasAfectadas = useMemo(() => new Set(incidencias.map((i) => i.sala_id)).size, [incidencias]);
  const salasOperativas = Math.max(0, salas.length - salasAfectadas);
  const pctSalasOperativas =
    salas.length > 0 ? Math.round((salasOperativas / salas.length) * 100) : 100;

  // Totales financieros consolidados (100% safeNum)
  const totalTaquillaUsd = safeNum(taquilla?.insights?.total_con_iva_usd);
  const totalBarraUsd = safeNum(carameleria?.insights?.total_con_iva_usd);
  const totalEventosConfirmadosUsd = safeNum(eventos?.ingresos_confirmados_usd);
  const facturacionTotalUsd = totalTaquillaUsd + totalBarraUsd;
  const pctTaquillaMix =
    facturacionTotalUsd > 0 ? (totalTaquillaUsd / facturacionTotalUsd) * 100 : 0;
  const pctBarraMix =
    facturacionTotalUsd > 0 ? (totalBarraUsd / facturacionTotalUsd) * 100 : 0;

  const boletosPeriodo = safeNum(
    taquilla?.insights?.volumen_total ?? cartelera?.kpis?.total_boletos,
  );
  const sphUsd = boletosPeriodo > 0 ? totalBarraUsd / boletosPeriodo : 0;
  const ocupacionPct = safeNum(
    cartelera?.kpis?.ocupacion_promedio_pct ?? taquilla?.insights?.ocupacion_pct,
  );
  const revpasUsd = safeNum(cartelera?.kpis?.revpas_promedio_usd);
  const foodCostPct = safeNum(mermas?.food_cost_real_pct);
  const varMermaPct = safeNum(mermas?.variacion_total_pct);
  const varMermaUsd = safeNum(mermas?.variacion_total_usd);
  const checklistScorePct = safeNum(checklists?.score_global_pct);
  const bloqueos403 = safeNum(auditoria?.resumen?.accesos_denegados_403);

  // Serie horaria consolidada (Taquilla + Caramelería) para el gráfico principal
  const horariosConsolidados = useMemo<FacturacionHorarioItem[]>(() => {
    const map = new Map<number, FacturacionHorarioItem>();
    const taqHoras = taquilla?.por_horario ?? [];
    const barHoras = carameleria?.por_horario ?? [];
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
  }, [taquilla, carameleria]);

  // Serie semanal L-D consolidada (Taquilla + Caramelería)
  const diasConsolidados = useMemo<FacturacionDiaSemanaItem[]>(() => {
    const taqDias = taquilla?.por_dia_semana ?? [];
    const barMap = new Map<number, FacturacionDiaSemanaItem>();
    for (const d of carameleria?.por_dia_semana ?? []) {
      barMap.set(d.dia_idx, d);
    }
    const merged = taqDias.map((d) => {
      const b = barMap.get(d.dia_idx);
      const totUsd = safeNum(d.total_con_iva_usd) + safeNum(b?.total_con_iva_usd);
      const baseUsd = safeNum(d.base_sin_iva_usd) + safeNum(b?.base_sin_iva_usd);
      const totBs = safeNum(d.total_con_iva_bs) + safeNum(b?.total_con_iva_bs);
      return {
        ...d,
        total_con_iva_usd: totUsd,
        base_sin_iva_usd: baseUsd,
        total_con_iva_bs: totBs,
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
  }, [taquilla, carameleria]);

  // Ranking Top 6 Complejos por facturación combinada
  const rankingComplejos = useMemo(() => {
    const barraMap = new Map<number, number>();
    for (const t of carameleria?.por_tienda ?? []) {
      barraMap.set(t.cine_id, safeNum(t.total_con_iva_usd));
    }
    return (taquilla?.por_tienda ?? [])
      .map((t) => {
        const taq = safeNum(t.total_con_iva_usd);
        const bar = barraMap.get(t.cine_id) ?? 0;
        const tot = taq + bar;
        return {
          cine_id: t.cine_id,
          nombre: t.sede_nombre,
          ciudad: t.ciudad,
          totalUsd: tot,
          taquillaUsd: taq,
          barraUsd: bar,
          boletos: safeNum(t.volumen),
          ocupacionPct: safeNum(t.ocupacion_pct),
          sharePct: facturacionTotalUsd > 0 ? (tot / facturacionTotalUsd) * 100 : 0,
        };
      })
      .sort((a, b) => b.totalUsd - a.totalUsd)
      .slice(0, 6);
  }, [taquilla, carameleria, facturacionTotalUsd]);

  // Ranking de Formatos oficiales VE ordenado por RevPAS ($/butaca)
  const rankingFormatos = useMemo(() => {
    return [...(cartelera?.por_formato ?? [])].sort(
      (a, b) => safeNum(b.revpas_usd) - safeNum(a.revpas_usd),
    );
  }, [cartelera]);

  // Ranking Top 5 Películas por recaudación
  const rankingPeliculas = useMemo(() => {
    return (cartelera?.decisiones_peliculas ?? []).slice(0, 5);
  }, [cartelera]);

  // Ranking Top 5 Sedes con mayor desvío de merma (para foco de auditoría)
  const rankingMermas = useMemo(() => {
    return [...(mermas?.ranking_sedes ?? [])]
      .sort((a, b) => safeNum(b.variacion_pct) - safeNum(a.variacion_pct))
      .slice(0, 5);
  }, [mermas]);

  // Insights ejecutivos generados dinámicamente con los datos reales
  const insights = useMemo<ExecutiveInsight[]>(() => {
    const list: ExecutiveInsight[] = [];

    const franjaPico = [...(cartelera?.por_franja ?? [])].sort(
      (a, b) => safeNum(b.ocupacion_pct) - safeNum(a.ocupacion_pct),
    )[0];
    const topPel = rankingPeliculas[0];
    if (topPel || franjaPico) {
      list.push({
        id: "comercial",
        categoria: "Taquilla y cartelera",
        texto: topPel
          ? `«${topPel.pelicula_titulo}» lidera la taquilla (${fmtPct(topPel.ocupacion_pct)} ocup.)${
              franjaPico ? ` · Franja más fuerte: ${franjaPico.franja} (${fmtPct(franjaPico.ocupacion_pct)})` : ""
            }`
          : `Franja ${franjaPico?.franja} lidera con ${fmtPct(franjaPico?.ocupacion_pct)} de ocupación`,
        metrica: topPel ? fmtUsdCompact(topPel.recaudacion_usd) : fmtUsd(franjaPico?.revpas_usd, 2),
        href: "/cartelera",
        tone: "primary",
      });
    }

    const fmtTop = rankingFormatos[0];
    const fmt2d = rankingFormatos.find((f) => f.formato === "2D");
    if (fmtTop) {
      const spreadPct =
        fmt2d && safeNum(fmt2d.revpas_usd) > 0 && fmtTop.formato !== "2D"
          ? Math.round(
              ((safeNum(fmtTop.revpas_usd) - safeNum(fmt2d.revpas_usd)) /
                safeNum(fmt2d.revpas_usd)) *
                100,
            )
          : null;
      list.push({
        id: "formatos",
        categoria: "Rentabilidad VE",
        texto:
          spreadPct !== null && spreadPct > 0
            ? `${fmtTop.formato} genera +${spreadPct}% más RevPAS que 2D (${fmtUsd(fmtTop.revpas_usd, 2)} vs ${fmtUsd(fmt2d?.revpas_usd, 2)} por butaca)`
            : `${fmtTop.formato} lidera rentabilidad con ${fmtUsd(fmtTop.revpas_usd, 2)} por butaca y ${fmtPct(fmtTop.ocupacion_pct)} ocup.`,
        metrica: `${fmtUsd(fmtTop.revpas_usd, 2)}/but.`,
        href: "/cartelera",
        tone: fmtTop.cumple_meta_revpas === false ? "warning" : "success",
      });
    }

    if (mermas || compras || bajoStock.length > 0) {
      const crit = safeNum(mermas?.sedes_criticas);
      const ocsAct = safeNum(compras?.ocs_activas_count);
      list.push({
        id: "costos",
        categoria: "Caramelería y costos",
        texto: mermas
          ? `Food Cost en ${fmtPct(foodCostPct)} (${varMermaPct >= 0 ? "+" : ""}${varMermaPct.toFixed(1)}% desvío · ${crit} sedes críticas) · ${bajoStock.length} SKUs bajo stock y ${ocsAct} OCs activas`
          : `${bajoStock.length} productos bajo stock mínimo y ${ocsAct} órdenes de compra en curso`,
        metrica: mermas ? fmtUsdCompact(varMermaUsd) : `${bajoStock.length} SKUs`,
        href: mermas ? "/mermas" : "/productos",
        tone: crit > 2 || bajoStock.length > 10 ? "danger" : crit > 0 || bajoStock.length > 0 ? "warning" : "success",
      });
    }

    if (eventos || checklists || incidencias.length > 0) {
      const conf = safeNum(eventos?.eventos_confirmados);
      const pipe = safeNum(eventos?.pipeline_total_con_iva_usd);
      list.push({
        id: "operacion",
        categoria: "Operación y B2B",
        texto: `${salasOperativas}/${salas.length || 39} salas sin fallas${
          checklists ? ` · Checklist ${fmtPct(checklistScorePct)}` : ""
        }${eventos ? ` · Eventos B2B: ${conf} confirmados (${fmtUsdCompact(pipe)} pipeline)` : ""}`,
        metrica: incidencias.length > 0 ? `${incidencias.length} inc.` : "Estable",
        href: incidencias.length > 0 ? "/incidencias" : eventos ? "/eventos" : "/checklists",
        tone: incidencias.length > 0 || bloqueos403 > 0 ? "warning" : "success",
      });
    }

    return list.slice(0, 4);
  }, [
    cartelera,
    rankingPeliculas,
    rankingFormatos,
    mermas,
    compras,
    bajoStock.length,
    foodCostPct,
    varMermaPct,
    varMermaUsd,
    eventos,
    checklists,
    incidencias.length,
    salasOperativas,
    salas.length,
    checklistScorePct,
    bloqueos403,
  ]);

  // 4 KPIs de cabecera (directos, numéricos y clicables)
  const kpiCells: MetricBandCell[] = useMemo(() => {
    const cells: MetricBandCell[] = [];
    if (canFact) {
      cells.push({
        label: `Ingresos consolidados (${periodoLabel})`,
        href: "/facturacion",
        value: cargando && !taquilla ? "—" : fmtUsd(facturacionTotalUsd, 0),
        subLeft: `SPH Barra ${fmtUsd(sphUsd, 2)} · ${fmtInt(boletosPeriodo)} bol.`,
        subRight: `${Math.round(pctTaquillaMix)}/${Math.round(pctBarraMix)}%`,
        tone: "primary",
      });
    }
    if (canCartelera) {
      cells.push({
        label: "RevPAS y ocupación",
        href: "/cartelera",
        value: cargando && !cartelera ? "—" : fmtUsd(revpasUsd, 2),
        subLeft: `${fmtPct(ocupacionPct)} ocup. · ${fmtInt(parrillaHoy?.total ?? 0)} func. hoy`,
        subRight: cartelera?.kpis?.formato_mas_rentable ?? undefined,
        tone: ocupacionPct >= 55 ? "success" : "default",
      });
    }
    if (canMermas || canProductos) {
      cells.push({
        label: "Food Cost y mermas",
        href: canMermas ? "/mermas" : "/productos",
        value: mermas ? fmtPct(foodCostPct) : `${fmtInt(bajoStock.length)} alertas`,
        subLeft: mermas
          ? `Desvío ${varMermaPct >= 0 ? "+" : ""}${varMermaPct.toFixed(1)}% (${fmtUsdCompact(varMermaUsd)})`
          : `${bajoStock.length} SKUs bajo stock`,
        subRight: `${bajoStock.length} bajo stock`,
        tone:
          safeNum(mermas?.sedes_criticas) > 2
            ? "danger"
            : varMermaPct > 3 || bajoStock.length > 0
              ? "warning"
              : "success",
      });
    }
    cells.push({
      label: "Salud operativa",
      href: incidencias.length > 0 ? "/incidencias" : "/checklists",
      value: `${pctSalasOperativas}%`,
      subLeft: `${salasOperativas}/${salas.length || 39} salas · Checklist ${
        checklists ? fmtPct(checklistScorePct) : "—"
      }`,
      subRight:
        incidencias.length > 0
          ? `${incidencias.length} inc.`
          : totalEventosConfirmadosUsd > 0
            ? `B2B ${fmtUsdCompact(totalEventosConfirmadosUsd)}`
            : "OK",
      tone: incidencias.length > 0 ? "warning" : "success",
    });
    return cells.slice(0, 4);
  }, [
    canFact,
    canCartelera,
    canMermas,
    canProductos,
    periodoLabel,
    cargando,
    taquilla,
    cartelera,
    facturacionTotalUsd,
    sphUsd,
    boletosPeriodo,
    pctTaquillaMix,
    pctBarraMix,
    revpasUsd,
    ocupacionPct,
    parrillaHoy,
    mermas,
    foodCostPct,
    varMermaPct,
    varMermaUsd,
    bajoStock.length,
    incidencias.length,
    pctSalasOperativas,
    salasOperativas,
    salas.length,
    checklists,
    checklistScorePct,
    totalEventosConfirmadosUsd,
  ]);

  const maxComplejoUsd = Math.max(...rankingComplejos.map((c) => c.totalUsd), 1);
  const maxPeliculaUsd = Math.max(
    ...rankingPeliculas.map((p) => safeNum(p.recaudacion_usd)),
    1,
  );
  const maxFormatoRevpas = Math.max(
    ...rankingFormatos.map((f) => safeNum(f.revpas_usd)),
    1,
  );
  const maxMermaVarPct = Math.max(
    ...rankingMermas.map((m) => safeNum(m.variacion_pct)),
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

  const totalAlertas = incidencias.length + bajoStock.length + bloqueos403;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Resumen hoy"
        subtitle={
          sedeActiva
            ? `Pulso ejecutivo de ${sedeActiva.nombre} (${sedeActiva.ciudad}) · ${periodoLabel}.`
            : `Inteligencia ejecutiva de ${sedesActivasCount || 20} complejos · ${periodoLabel} (${fechaDesde} → ${fechaHasta}).`
        }
        actions={
          <>
            <SegmentedTabs<PeriodoResumen>
              ariaLabel="Período del tablero"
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
              className="press-tactile inline-flex h-10 items-center rounded-sm border border-subtle bg-surface px-3 text-control font-semibold text-heading transition-all duration-150 hover:border-primary hover:text-primary-ink active:scale-[0.98] disabled:opacity-60"
            >
              {cargando ? "Actualizando…" : "Actualizar"}
            </button>
            <ExportarReporteButtons
              path="/reportes/resumen-ejecutivo"
              params={{ cine_id: sedeActivaId }}
              fallbackName="resumen_ejecutivo_circuito"
              labelPdf="PDF"
              labelExcel="Excel"
              onError={(msg) => setError(msg)}
            />
            {puedeReportar && (
              <Link
                href="/incidencias?nuevo=1"
                className="press-tactile inline-flex h-10 items-center rounded-sm bg-primary px-3.5 text-control font-semibold text-inverse transition-all duration-150 hover:bg-primary-hover active:scale-[0.98]"
              >
                + Incidencia
              </Link>
            )}
          </>
        }
      />

      {error && <InlineAlertBanner message={error} />}

      {/* 1. Banda KPI Principal (4 cifras dominantes) */}
      <MetricSummaryBand
        variant="compact"
        ariaLabel="KPIs principales de Cines Unidos"
        items={kpiCells}
      />

      {/* 2. Insights Ejecutivos Automáticos (lectura inmediata en 1 línea cada uno) */}
      {insights.length > 0 && (
        <section
          aria-label="Insights clave del período"
          className="grid gap-3 md:grid-cols-2"
        >
          {insights.map((ins) => (
            <Link
              key={ins.id}
              href={ins.href}
              className={`group flex items-center justify-between gap-4 rounded-r-md border border-subtle border-l-4 ${INSIGHT_BORDER[ins.tone]} bg-surface px-4 py-3 transition-colors hover:bg-page/70`}
            >
              <div className="min-w-0">
                <p className="text-small font-semibold text-muted">
                  {ins.categoria}
                </p>
                <p className="mt-0.5 text-control font-medium text-heading group-hover:text-primary-ink">
                  {ins.texto}
                </p>
              </div>
              <span
                className={`shrink-0 font-mono text-control font-semibold tabular-nums ${INSIGHT_TEXT[ins.tone]}`}
              >
                {ins.metrica}
              </span>
            </Link>
          ))}
        </section>
      )}

      {/* 3. Mix de Ingresos (barra proporcional única Taquilla vs Caramelería + B2B) */}
      {canFact && facturacionTotalUsd > 0 && (
        <section
          aria-label="Composición de ingresos"
          className="rounded-lg border border-subtle bg-surface px-5 py-4"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="flex items-baseline gap-3">
              <h2 className="text-section font-semibold text-heading">
                Composición de ingresos ({periodoLabel})
              </h2>
              <span className="font-mono text-small tabular-nums text-muted">
                Taquilla {fmtUsd(totalTaquillaUsd, 0)} ({pctTaquillaMix.toFixed(1)}%) · Caramelería{" "}
                {fmtUsd(totalBarraUsd, 0)} ({pctBarraMix.toFixed(1)}%)
                {totalEventosConfirmadosUsd > 0
                  ? ` · Eventos B2B confirmados ${fmtUsd(totalEventosConfirmadosUsd, 0)}`
                  : ""}
              </span>
            </div>
            <Link
              href="/facturacion"
              className="text-small font-semibold text-primary-ink hover:underline"
            >
              Ver detalle →
            </Link>
          </div>
          <div className="mt-3 flex h-3 w-full overflow-hidden rounded-sm bg-page">
            <div
              style={{ width: `${Math.max(2, pctTaquillaMix)}%`, backgroundColor: "var(--color-primary)" }}
              title={`Taquilla: ${fmtUsd(totalTaquillaUsd, 0)}`}
            />
            <div
              style={{ width: `${Math.max(2, pctBarraMix)}%`, backgroundColor: "var(--color-secondary)" }}
              title={`Caramelería: ${fmtUsd(totalBarraUsd, 0)}`}
            />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-small text-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-primary" aria-hidden="true" />
              <span>Taquilla ({pctTaquillaMix.toFixed(0)}%)</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-secondary" aria-hidden="true" />
              <span>Caramelería ({pctBarraMix.toFixed(0)}%)</span>
            </span>
            <span className="font-mono tabular-nums text-heading">
              SPH Caramelería: <strong>{fmtUsd(sphUsd, 2)}</strong> / boleto
            </span>
            {bitacora && safeNum(bitacora.fallas_electricas_count) > 0 && (
              <span className="text-warning">
                ● {bitacora.fallas_electricas_count} eventos eléctricos en bitácora
              </span>
            )}
          </div>
        </section>
      )}

      {/* 4. Gráficos Principales: Curva Horaria (7 cols) + Mosaico Semanal L-D (5 cols) */}
      {canFact && horariosConsolidados.length > 0 && (
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <HourlyBillingChart
              horarios={horariosConsolidados}
              unidadLabel="boletos"
              titulo="Curva de facturación por hora (VET · Taquilla + Barra)"
              desgloseTitulo="Participación top complejos"
              desgloseItems={desgloseTopSedes}
            />
          </div>
          <div className="lg:col-span-5">
            <WeekdaySalesStrip
              dias={diasConsolidados}
              unidadLabel="boletos"
              titulo="Ritmo semanal de ventas (L–D)"
            />
          </div>
        </div>
      )}

      {/* 5. Rankings Visuales con Barras Proporcionales (3 pilares ejecutivos) */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Ranking 1: Top Complejos (4 cols) */}
        <section
          aria-label="Ranking Top Complejos"
          className="rounded-lg border border-subtle bg-surface p-5 lg:col-span-4"
        >
          <div className="flex items-baseline justify-between gap-2 border-b border-subtle pb-3">
            <div>
              <h2 className="text-section font-semibold text-heading">Top complejos</h2>
              <p className="text-small text-muted">Facturación combinada y ocupación</p>
            </div>
            <Link href="/facturacion" className="text-small font-semibold text-primary-ink hover:underline">
              Ver 20
            </Link>
          </div>
          {rankingComplejos.length === 0 ? (
            <p className="py-8 text-small text-muted">Sin ventas registradas en este período.</p>
          ) : (
            <ol className="mt-3 space-y-3">
              {rankingComplejos.map((c, idx) => {
                const ratio = Math.max(0.05, c.totalUsd / maxComplejoUsd);
                return (
                  <li key={c.cine_id}>
                    <div className="flex items-baseline justify-between gap-2">
                      <div className="flex min-w-0 items-baseline gap-2">
                        <span className="font-mono text-small font-semibold text-muted">
                          {String(idx + 1).padStart(2, "0")}
                        </span>
                        <span className="truncate font-semibold text-heading">{c.nombre}</span>
                      </div>
                      <span className="shrink-0 font-mono text-control font-semibold tabular-nums text-heading">
                        {fmtUsdCompact(c.totalUsd)}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-sm bg-page">
                        <div
                          style={{
                            transform: `scaleX(${ratio})`,
                            backgroundColor: idx === 0 ? "var(--color-primary)" : "var(--text-heading)",
                          }}
                          className="h-full w-full origin-left"
                        />
                      </div>
                      <span className="w-12 shrink-0 text-right font-mono text-[11px] tabular-nums text-muted">
                        {fmtPct(c.ocupacionPct, 0)}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        {/* Ranking 2: Top Películas en Cartelera (4 cols) */}
        <section
          aria-label="Ranking Top Películas"
          className="rounded-lg border border-subtle bg-surface p-5 lg:col-span-4"
        >
          <div className="flex items-baseline justify-between gap-2 border-b border-subtle pb-3">
            <div>
              <h2 className="text-section font-semibold text-heading">Top películas</h2>
              <p className="text-small text-muted">Taquilla USD, ocupación y acción</p>
            </div>
            <Link href="/cartelera" className="text-small font-semibold text-primary-ink hover:underline">
              Cartelera
            </Link>
          </div>
          {rankingPeliculas.length === 0 ? (
            <p className="py-8 text-small text-muted">Sin funciones en este período.</p>
          ) : (
            <ol className="mt-3 space-y-3">
              {rankingPeliculas.map((p, idx) => {
                const rec = safeNum(p.recaudacion_usd);
                const ratio = Math.max(0.05, rec / maxPeliculaUsd);
                const recColor =
                  p.recomendacion === "mantener_ampliar"
                    ? "text-success"
                    : p.recomendacion === "reducir_retirar"
                      ? "text-danger"
                      : "text-warning";
                const recIcon =
                  p.recomendacion === "mantener_ampliar"
                    ? "▲"
                    : p.recomendacion === "reducir_retirar"
                      ? "▼"
                      : "◆";
                return (
                  <li key={`${p.pelicula_titulo}-${idx}`}>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate font-semibold text-heading" title={p.pelicula_titulo}>
                        {p.pelicula_titulo}
                      </span>
                      <span className="shrink-0 font-mono text-control font-semibold tabular-nums text-heading">
                        {fmtUsdCompact(rec)}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-muted">
                      <span className="truncate">
                        {p.formatos.slice(0, 2).join(" · ")} · {fmtInt(p.funciones)} func.
                      </span>
                      <span className={`shrink-0 font-mono font-semibold tabular-nums ${recColor}`}>
                        {recIcon} {fmtPct(p.ocupacion_pct)}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-sm bg-page">
                      <div
                        style={{
                          transform: `scaleX(${ratio})`,
                          backgroundColor: idx === 0 ? "var(--color-primary)" : "var(--color-secondary)",
                        }}
                        className="h-full w-full origin-left"
                      />
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        {/* Ranking 3: Rentabilidad por Formato Oficial VE (4 cols) */}
        <section
          aria-label="Ranking de formatos oficiales VE por RevPAS"
          className="rounded-lg border border-subtle bg-surface p-5 lg:col-span-4"
        >
          <div className="flex items-baseline justify-between gap-2 border-b border-subtle pb-3">
            <div>
              <h2 className="text-section font-semibold text-heading">Formatos VE · RevPAS</h2>
              <p className="text-small text-muted">USD por butaca ofrecida vs meta</p>
            </div>
            <Link href="/cartelera" className="text-small font-semibold text-primary-ink hover:underline">
              Metas
            </Link>
          </div>
          {rankingFormatos.length === 0 ? (
            <p className="py-8 text-small text-muted">Sin datos de formatos en el período.</p>
          ) : (
            <ol className="mt-3 space-y-3">
              {rankingFormatos.map((fmt) => {
                const rev = safeNum(fmt.revpas_usd);
                const ratio = Math.max(0.05, rev / maxFormatoRevpas);
                return (
                  <li key={fmt.formato}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`inline-flex rounded-sm border px-2 py-0.5 text-[11px] ${formatoBadgeClass(fmt.formato)}`}
                        >
                          {fmt.formato}
                        </span>
                        <span className="font-mono text-[11px] tabular-nums text-muted">
                          {fmtPct(fmt.ocupacion_pct, 0)}
                        </span>
                      </div>
                      <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
                        <span className="text-control font-semibold text-primary-ink">
                          {fmtUsd(rev, 2)}
                        </span>
                        {fmt.cumple_meta_revpas === true && (
                          <span className="text-[11px] font-semibold text-success" title="Sobre meta">
                            ▲
                          </span>
                        )}
                        {fmt.cumple_meta_revpas === false && (
                          <span className="text-[11px] font-semibold text-warning" title="Bajo meta">
                            ◆
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-sm bg-page">
                      <div
                        style={{
                          transform: `scaleX(${ratio})`,
                          backgroundColor:
                            fmt.cumple_meta_revpas === false
                              ? "var(--color-warning)"
                              : "var(--color-primary)",
                        }}
                        className="h-full w-full origin-left"
                      />
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </div>

      {/* 6. Franja Final: Foco de Mermas por Sede (6 cols) + Alertas Prioritarias (6 cols) */}
      <div className="grid gap-5 lg:grid-cols-12">
        {canMermas && (
          <section
            aria-label="Sedes con mayor variación de merma"
            className="rounded-lg border border-subtle bg-surface p-5 lg:col-span-6"
          >
            <div className="flex items-baseline justify-between gap-2 border-b border-subtle pb-3">
              <div>
                <h2 className="text-section font-semibold text-heading">
                  Foco de mermas y costos (Top 5 desvío)
                </h2>
                <p className="text-small text-muted">
                  Complejos con mayor variación teórico vs. real en barra
                </p>
              </div>
              <Link href="/mermas" className="text-small font-semibold text-primary-ink hover:underline">
                Auditar mermas →
              </Link>
            </div>
            {rankingMermas.length === 0 ? (
              <p className="py-6 text-small text-success">
                ✓ Todas las sedes dentro de tolerancia de merma.
              </p>
            ) : (
              <ul className="mt-3 space-y-3">
                {rankingMermas.map((m) => {
                  const pct = safeNum(m.variacion_pct);
                  const ratio = Math.max(0.06, Math.min(1, Math.abs(pct) / maxMermaVarPct));
                  const colorBar =
                    m.estado_semaforo === "critico"
                      ? "var(--color-danger)"
                      : m.estado_semaforo === "alerta"
                        ? "var(--color-warning)"
                        : "var(--color-success)";
                  const textTone =
                    m.estado_semaforo === "critico"
                      ? "text-danger"
                      : m.estado_semaforo === "alerta"
                        ? "text-warning"
                        : "text-success";
                  return (
                    <li key={m.cine_id}>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate font-semibold text-heading">
                          {m.sede_nombre}{" "}
                          <span className="font-normal text-muted">· {m.ciudad}</span>
                        </span>
                        <span className={`shrink-0 font-mono text-small font-semibold tabular-nums ${textTone}`}>
                          {pct >= 0 ? "+" : ""}
                          {pct.toFixed(2)}% ({fmtUsd(m.variacion_usd, 0)})
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-sm bg-page">
                        <div
                          style={{ transform: `scaleX(${ratio})`, backgroundColor: colorBar }}
                          className="h-full w-full origin-left"
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}

        <section
          aria-label="Alertas prioritarias del circuito"
          className={`rounded-lg border border-subtle bg-surface p-5 ${canMermas ? "lg:col-span-6" : "lg:col-span-12"}`}
        >
          <div className="flex items-baseline justify-between gap-2 border-b border-subtle pb-3">
            <div>
              <h2 className="text-section font-semibold text-heading">Atención inmediata</h2>
              <p className="text-small text-muted">
                {totalAlertas === 0
                  ? "Sin alertas críticas abiertas"
                  : `${incidencias.length} incidencias · ${bajoStock.length} bajo stock${
                      bloqueos403 > 0 ? ` · ${bloqueos403} bloqueos 403` : ""
                    }`}
              </p>
            </div>
            <div className="flex items-center gap-3 text-small">
              {canCompras && compras && safeNum(compras.ocs_activas_count) > 0 && (
                <Link href="/compras" className="font-semibold text-heading hover:text-primary-ink">
                  {compras.ocs_activas_count} OCs
                </Link>
              )}
              <Link href="/incidencias" className="font-semibold text-primary-ink hover:underline">
                Ver incidencias
              </Link>
            </div>
          </div>

          {totalAlertas === 0 ? (
            <p className="py-6 text-small text-success">
              ✓ Circuito estable: sin incidencias abiertas, quiebres de inventario ni alertas de seguridad.
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-subtle">
              {incidencias.slice(0, 3).map((inc) => (
                <li key={`inc-${inc.id}`} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-control font-semibold text-heading">
                      <span className="mr-1.5 text-danger" aria-hidden="true">
                        ▲
                      </span>
                      {salaEtiquetaPorId.get(inc.sala_id) ?? `Sala #${inc.sala_id}`}
                    </p>
                    <p className="truncate text-small text-muted" title={inc.descripcion}>
                      {inc.descripcion}
                    </p>
                  </div>
                  <Link
                    href={`/incidencias/${inc.id}`}
                    className="shrink-0 rounded-sm border border-subtle bg-page px-2.5 py-1 text-small font-semibold text-heading hover:border-primary hover:text-primary-ink"
                  >
                    Ver
                  </Link>
                </li>
              ))}

              {bajoStock.slice(0, 2).map((prod) => (
                <li key={`stk-${prod.id}`} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-control font-semibold text-heading">
                      <span className="mr-1.5 text-warning" aria-hidden="true">
                        ◆
                      </span>
                      {prod.nombre}
                    </p>
                    <p className="font-mono text-small tabular-nums text-muted">
                      {prod.cine_id ? `${sedePorId.get(prod.cine_id) ?? "Sede"} · ` : ""}
                      Stock {prod.stock_actual} / Mín. {prod.stock_minimo}
                    </p>
                  </div>
                  <Link
                    href={
                      prod.cine_id
                        ? `/productos?cine_id=${prod.cine_id}&bajo_stock=1&q=${encodeURIComponent(prod.nombre)}`
                        : `/productos?bajo_stock=1&q=${encodeURIComponent(prod.nombre)}`
                    }
                    className="shrink-0 rounded-sm border border-subtle bg-page px-2.5 py-1 text-small font-semibold text-heading hover:border-primary hover:text-primary-ink"
                  >
                    Reponer
                  </Link>
                </li>
              ))}

              {canAuditoria && bloqueos403 > 0 && (
                <li className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-control font-semibold text-heading">
                      <span className="mr-1.5 text-danger" aria-hidden="true">
                        ✕
                      </span>
                      {bloqueos403} accesos bloqueados (403)
                    </p>
                    <p className="text-small text-muted">
                      Revisar detalle e IP en Auditoría del Sistema
                    </p>
                  </div>
                  <Link
                    href="/auditoria"
                    className="shrink-0 rounded-sm border border-subtle bg-page px-2.5 py-1 text-small font-semibold text-heading hover:border-primary hover:text-primary-ink"
                  >
                    Auditar
                  </Link>
                </li>
              )}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
