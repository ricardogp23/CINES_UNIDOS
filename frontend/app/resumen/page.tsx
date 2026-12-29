"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { getHoyVenezuelaIso } from "@/components/CalendarioVenezuelaRange";
import { ExportarReporteButtons } from "@/components/ExportarReporteButtons";
import {
  HorizontalMeterPanel,
  InlineAlertBanner,
  MetricSummaryBand,
  PageHeader,
  SegmentedTabs,
  type HorizontalMeterRow,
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
  FacturacionTaquillaResponse,
  Incidencia,
  MermasDashboardResumen,
  Producto,
  ProgramacionCarteleraResponse,
  Sala,
} from "@/types";

type PeriodoResumen = "hoy" | "7d" | "mes";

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

function fmtUsd(val: string | number | null | undefined, digits = 0): string {
  const n = Number(val ?? 0);
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(Number.isFinite(n) ? n : 0);
}

function fmtInt(val: string | number | null | undefined): string {
  const n = Number(val ?? 0);
  return new Intl.NumberFormat("es-VE", { maximumFractionDigits: 0 }).format(
    Number.isFinite(n) ? n : 0,
  );
}

function fmtPct(val: string | number | null | undefined): string {
  const n = Number(val ?? 0);
  return `${(Number.isFinite(n) ? n : 0).toFixed(1)}%`;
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

function StatusPill({
  tone,
  label,
}: {
  tone: "ok" | "warn" | "danger" | "neutral";
  label: string;
}) {
  if (tone === "danger") {
    return (
      <span className="inline-flex items-center gap-1 rounded-sm border border-danger/35 bg-danger/10 px-2 py-0.5 text-[11px] font-semibold text-danger">
        <span aria-hidden="true">✕</span>
        <span>{label}</span>
      </span>
    );
  }
  if (tone === "warn") {
    return (
      <span className="inline-flex items-center gap-1 rounded-sm border border-warning/40 bg-warning/10 px-2 py-0.5 text-[11px] font-semibold text-warning">
        <span aria-hidden="true">◆</span>
        <span>{label}</span>
      </span>
    );
  }
  if (tone === "ok") {
    return (
      <span className="inline-flex items-center gap-1 rounded-sm border border-success/35 bg-success/10 px-2 py-0.5 text-[11px] font-semibold text-success">
        <span aria-hidden="true">✓</span>
        <span>{label}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-sm border border-subtle bg-page px-2 py-0.5 text-[11px] font-medium text-muted">
      <span aria-hidden="true">●</span>
      <span>{label}</span>
    </span>
  );
}

interface ResumenModuloFila {
  id: string;
  modulo: string;
  href: string;
  principal: string;
  detalle: string;
  estadoTone: "ok" | "warn" | "danger" | "neutral";
  estadoLabel: string;
}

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
  const [turnosHoyTotal, setTurnosHoyTotal] = useState<number | null>(null);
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
  const canTurnos = hasPermission("turnos", "ver");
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
        rTurn,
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
          ? api.obtenerProgramacionCartelera({ fecha: hoyIso, cineId: sedeActivaId, limit: 50 }).catch(() => null)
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
        canTurnos
          ? api
              .getTurnos({
                cineId: sedeActivaId ?? undefined,
                fechaDesde: `${hoyIso}T00:00:00`,
                fechaHasta: `${hoyIso}T23:59:59`,
              })
              .then((res) => res.total)
              .catch(() => null)
          : Promise.resolve(null),
        canAuditoria
          ? api.listarAuditoria({ cineId: sedeActivaId, limit: 10 }).catch(() => null)
          : Promise.resolve(null),
      ]);

      setSalas(rSalas.items);
      setIncidencias(rInc.items);
      setBajoStock(rProd.items);
      setTaquilla(rTaq);
      setCarameleria(rCar);
      setCartelera(rCart);
      setParrillaHoy(rParr);
      setChecklists(rChk);
      setEventos(rEvt);
      setMermas(rMer);
      setCompras(rComp);
      setBitacora(rBit);
      setTurnosHoyTotal(rTurn);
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
    canTurnos,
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

  const totalTaquillaUsd = Number(taquilla?.insights.total_con_iva_usd ?? 0);
  const totalBarraUsd = Number(carameleria?.insights.total_con_iva_usd ?? 0);
  const facturacionTotalUsd = totalTaquillaUsd + totalBarraUsd;
  const boletosPeriodo = Number(
    taquilla?.insights.volumen_total ?? cartelera?.kpis.total_boletos ?? 0,
  );
  const ocupacionPct = Number(
    cartelera?.kpis.ocupacion_promedio_pct ?? taquilla?.insights.ocupacion_pct ?? 0,
  );
  const revpasUsd = Number(cartelera?.kpis.revpas_promedio_usd ?? 0);
  const peliculaLider = cartelera?.decisiones_peliculas?.[0]?.pelicula_titulo ?? null;
  const formatoLider = cartelera?.kpis.formato_mas_rentable ?? null;

  // Banda superior de 4 KPIs ejecutivos del negocio
  const kpiCells: MetricBandCell[] = useMemo(() => {
    const cells: MetricBandCell[] = [];

    if (canFact) {
      cells.push({
        label: `Facturación (${periodoLabel})`,
        href: "/facturacion",
        value: cargando && !taquilla ? "—" : fmtUsd(facturacionTotalUsd, 0),
        subLeft: `Taquilla ${fmtUsd(totalTaquillaUsd, 0)} · Barra ${fmtUsd(totalBarraUsd, 0)}`,
        subRight: `${fmtInt(boletosPeriodo)} bol.`,
        tone: "primary",
      });
    }

    if (canCartelera) {
      cells.push({
        label: "Ocupación y RevPAS",
        href: "/cartelera",
        value: cargando && !cartelera ? "—" : fmtPct(ocupacionPct),
        subLeft: formatoLider ? `Líder: ${formatoLider}` : `${fmtInt(parrillaHoy?.total ?? 0)} func. hoy`,
        subRight: `RevPAS ${fmtUsd(revpasUsd, 2)}`,
        tone: ocupacionPct >= 55 ? "success" : ocupacionPct >= 30 ? "default" : "warning",
      });
    }

    cells.push({
      label: "Salas operativas",
      href: "/incidencias",
      value: cargando && salas.length === 0 ? "—" : `${salasOperativas}/${salas.length || 39}`,
      subLeft:
        incidencias.length > 0
          ? `${incidencias.length} incidencias abiertas`
          : checklists
            ? `Checklist ${fmtPct(checklists.score_global_pct)}`
            : "Sin incidencias abiertas",
      subRight: `${pctSalasOperativas}%`,
      tone: incidencias.length > 0 ? "warning" : "success",
    });

    if (canMermas || canProductos || canCompras) {
      cells.push({
        label: "Inventario y Food Cost",
        href: canMermas ? "/mermas" : "/productos",
        value:
          mermas && mermas.food_cost_real_pct > 0
            ? fmtPct(mermas.food_cost_real_pct)
            : `${fmtInt(bajoStock.length)} alertas`,
        subLeft: `${bajoStock.length} bajo stock · ${compras?.ocs_activas_count ?? 0} OCs activas`,
        subRight: mermas ? `Var. ${mermas.variacion_total_pct >= 0 ? "+" : ""}${mermas.variacion_total_pct.toFixed(1)}%` : undefined,
        tone:
          bajoStock.length > 10 || (mermas?.sedes_criticas ?? 0) > 3
            ? "danger"
            : bajoStock.length > 0
              ? "warning"
              : "success",
      });
    }

    return cells.slice(0, 4);
  }, [
    canFact,
    canCartelera,
    canMermas,
    canProductos,
    canCompras,
    periodoLabel,
    cargando,
    taquilla,
    cartelera,
    facturacionTotalUsd,
    totalTaquillaUsd,
    totalBarraUsd,
    boletosPeriodo,
    ocupacionPct,
    formatoLider,
    parrillaHoy,
    revpasUsd,
    salas.length,
    salasOperativas,
    incidencias.length,
    checklists,
    pctSalasOperativas,
    mermas,
    bajoStock.length,
    compras,
  ]);

  // Tabla consolidada de pulso por área del sistema
  const filasModulos: ResumenModuloFila[] = useMemo(() => {
    const rows: ResumenModuloFila[] = [];

    if (canFact) {
      rows.push({
        id: "facturacion",
        modulo: "Facturación (Taquilla + Barra)",
        href: "/facturacion",
        principal: taquilla ? fmtUsd(facturacionTotalUsd, 0) : "—",
        detalle: taquilla
          ? `${fmtInt(boletosPeriodo)} boletos · Ticket ${fmtUsd(taquilla.insights.ticket_promedio_usd, 2)}${
              taquilla.insights.hora_pico_label ? ` · Pico ${taquilla.insights.hora_pico_label}` : ""
            }`
          : "Sin datos en el período",
        estadoTone: facturacionTotalUsd > 0 ? "ok" : "neutral",
        estadoLabel: facturacionTotalUsd > 0 ? "Activo" : "Sin ventas",
      });
    }

    if (canCartelera) {
      const baja = cartelera?.kpis.peliculas_baja_ocupacion ?? 0;
      rows.push({
        id: "cartelera",
        modulo: "Cartelera y Formatos VE",
        href: "/cartelera",
        principal: cartelera ? `RevPAS ${fmtUsd(revpasUsd, 2)}` : "—",
        detalle: `${fmtInt(parrillaHoy?.total ?? 0)} funciones hoy${
          peliculaLider ? ` · #1 ${peliculaLider}` : ""
        }`,
        estadoTone: baja > 0 ? "warn" : "ok",
        estadoLabel: baja > 0 ? `${baja} baja ocup.` : "En meta",
      });
    }

    if (canEventos) {
      const conf = eventos?.eventos_confirmados ?? 0;
      const saldo = Number(eventos?.saldo_por_cobrar_usd ?? 0);
      rows.push({
        id: "eventos",
        modulo: "Eventos y Salas B2B",
        href: "/eventos",
        principal: eventos ? fmtUsd(eventos.pipeline_total_con_iva_usd, 0) : "—",
        detalle: eventos
          ? `${eventos.total_eventos} eventos (${conf} confirmados) · Saldo ${fmtUsd(saldo, 0)}`
          : "Sin eventos en agenda",
        estadoTone: conf > 0 ? "ok" : "neutral",
        estadoLabel: conf > 0 ? `${conf} confirm.` : "Pipeline",
      });
    }

    if (canMermas || canProductos) {
      const varPct = mermas?.variacion_total_pct ?? 0;
      rows.push({
        id: "mermas",
        modulo: "Caramelería y Mermas",
        href: canMermas ? "/mermas" : "/productos",
        principal: mermas ? `Food Cost ${fmtPct(mermas.food_cost_real_pct)}` : `${bajoStock.length} SKUs`,
        detalle: mermas
          ? `Variación ${fmtUsd(mermas.variacion_total_usd, 0)} (${varPct >= 0 ? "+" : ""}${varPct.toFixed(1)}%) · ${bajoStock.length} bajo stock`
          : `${bajoStock.length} productos por debajo del mínimo`,
        estadoTone:
          (mermas?.sedes_criticas ?? 0) > 2
            ? "danger"
            : bajoStock.length > 0 || varPct > 3
              ? "warn"
              : "ok",
        estadoLabel:
          (mermas?.sedes_criticas ?? 0) > 0
            ? `${mermas?.sedes_criticas} sedes críticas`
            : bajoStock.length > 0
              ? `${bajoStock.length} reponer`
              : "Óptimo",
      });
    }

    if (canCompras) {
      const ocsAct = compras?.ocs_activas_count ?? 0;
      rows.push({
        id: "compras",
        modulo: "Compras y OCs",
        href: "/compras",
        principal: compras ? fmtUsd(compras.monto_comprometido_usd, 0) : "—",
        detalle: compras
          ? `${ocsAct} OCs activas · OTIF ${fmtPct(compras.otif_pct)} · ${compras.quiebres_stock_activos} quiebres`
          : "Sin órdenes activas",
        estadoTone: (compras?.quiebres_stock_activos ?? 0) > 0 ? "warn" : "ok",
        estadoLabel: ocsAct > 0 ? `${ocsAct} en curso` : "Al día",
      });
    }

    if (canChecklists || canBitacora) {
      const score = Number(checklists?.score_global_pct ?? 0);
      const fallasElec = bitacora?.fallas_electricas_count ?? 0;
      rows.push({
        id: "operacion",
        modulo: "Checklists y Bitácora",
        href: canChecklists ? "/checklists" : "/bitacora",
        principal: checklists ? `Cumplimiento ${fmtPct(score)}` : `${fallasElec} fallas`,
        detalle: `${checklists?.auditorias_completadas ?? 0} auditorías · ${fallasElec} fallas eléctricas · ${bitacora?.total_circulares ?? 0} circulares`,
        estadoTone:
          (checklists?.hallazgos_criticos_totales ?? 0) > 0 || fallasElec > 0
            ? "warn"
            : "ok",
        estadoLabel:
          (checklists?.hallazgos_criticos_totales ?? 0) > 0
            ? `${checklists?.hallazgos_criticos_totales} críticos`
            : "Normal",
      });
    }

    if (canTurnos || canAuditoria) {
      const denegados = auditoria?.resumen.accesos_denegados_403 ?? 0;
      rows.push({
        id: "personal",
        modulo: "Personal y Seguridad",
        href: canTurnos ? "/turnos" : "/auditoria",
        principal:
          turnosHoyTotal !== null
            ? `${fmtInt(turnosHoyTotal)} turnos hoy`
            : `${fmtInt(auditoria?.resumen.total_eventos ?? 0)} eventos`,
        detalle: auditoria
          ? `${auditoria.resumen.total_eventos} eventos auditados · ${denegados} accesos bloqueados (403)`
          : "Cuadrante diario programado por complejo",
        estadoTone: denegados > 0 ? "danger" : "ok",
        estadoLabel: denegados > 0 ? `${denegados} bloqueos` : "Seguro",
      });
    }

    return rows;
  }, [
    canFact,
    canCartelera,
    canEventos,
    canMermas,
    canProductos,
    canCompras,
    canChecklists,
    canBitacora,
    canTurnos,
    canAuditoria,
    taquilla,
    facturacionTotalUsd,
    boletosPeriodo,
    cartelera,
    revpasUsd,
    parrillaHoy,
    peliculaLider,
    eventos,
    mermas,
    bajoStock.length,
    compras,
    checklists,
    bitacora,
    turnosHoyTotal,
    auditoria,
  ]);

  // Indicadores de salud del circuito para el medidor horizontal
  const saludRows: HorizontalMeterRow[] = useMemo(() => {
    const rows: HorizontalMeterRow[] = [
      {
        id: "salas",
        label: "Salas sin incidencias",
        value: salasOperativas,
        max: Math.max(salas.length, 1),
        valueText: `${salasOperativas} / ${salas.length || 39}`,
        deltaText: salasAfectadas > 0 ? `-${salasAfectadas} afectadas` : "100%",
        deltaTone: salasAfectadas > 0 ? "danger" : "success",
        tone: salasAfectadas > 0 ? "warning" : "success",
      },
    ];
    if (checklists) {
      const score = Number(checklists.score_global_pct ?? 0);
      rows.push({
        id: "checklists",
        label: "Cumplimiento Checklists",
        value: score,
        max: 100,
        valueText: fmtPct(score),
        deltaText: `${checklists.sedes_evaluadas}/${checklists.sedes_totales} sedes`,
        deltaTone: score >= 85 ? "success" : "warning",
        tone: score >= 85 ? "success" : "primary",
      });
    }
    if (mermas && mermas.sedes_totales > 0) {
      rows.push({
        id: "mermas",
        label: "Sedes en tolerancia de merma",
        value: mermas.sedes_optimas,
        max: mermas.sedes_totales,
        valueText: `${mermas.sedes_optimas} / ${mermas.sedes_totales}`,
        deltaText:
          mermas.sedes_criticas > 0 ? `${mermas.sedes_criticas} críticas` : "En rango",
        deltaTone: mermas.sedes_criticas > 0 ? "danger" : "success",
        tone: mermas.sedes_criticas > 0 ? "warning" : "heading",
      });
    }
    if (bitacora && bitacora.total_circulares > 0) {
      rows.push({
        id: "circulares",
        label: "Lectura de circulares",
        value: bitacora.porcentaje_lectura_global,
        max: 100,
        valueText: fmtPct(bitacora.porcentaje_lectura_global),
        deltaText: `${bitacora.total_circulares} vigentes`,
        deltaTone: bitacora.porcentaje_lectura_global >= 80 ? "success" : "muted",
        tone: "heading",
      });
    }
    return rows;
  }, [salasOperativas, salas.length, salasAfectadas, checklists, mermas, bitacora]);

  // Ranking compacto de complejos combinando facturación taquilla + caramelería
  const topComplejos = useMemo(() => {
    const barraMap = new Map<number, number>();
    for (const t of carameleria?.por_tienda ?? []) {
      barraMap.set(t.cine_id, Number(t.total_con_iva_usd ?? 0));
    }
    if ((taquilla?.por_tienda ?? []).length > 0) {
      return (taquilla?.por_tienda ?? [])
        .map((t) => {
          const taq = Number(t.total_con_iva_usd ?? 0);
          const bar = barraMap.get(t.cine_id) ?? 0;
          return {
            cine_id: t.cine_id,
            nombre: t.sede_nombre,
            ciudad: t.ciudad,
            totalUsd: taq + bar,
            boletos: t.volumen,
            ocupacionPct: Number(t.ocupacion_pct ?? 0),
          };
        })
        .sort((a, b) => b.totalUsd - a.totalUsd)
        .slice(0, 8);
    }
    return sedes.slice(0, 8).map((s) => ({
      cine_id: s.id,
      nombre: s.nombre,
      ciudad: s.ciudad,
      totalUsd: 0,
      boletos: 0,
      ocupacionPct: 0,
    }));
  }, [taquilla, carameleria, sedes]);

  const maxFormatoUsd = useMemo(
    () => Math.max(...(cartelera?.por_formato ?? []).map((f) => Number(f.recaudacion_usd) || 0), 1),
    [cartelera],
  );

  const totalAlertas =
    incidencias.length +
    bajoStock.length +
    (auditoria?.resumen.accesos_denegados_403 ?? 0);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Resumen hoy"
        subtitle={
          sedeActiva
            ? `Tablero consolidado de ${sedeActiva.nombre} (${sedeActiva.ciudad}) · ${sedeActiva.total_salas} salas · ${periodoLabel}.`
            : `Tablero ejecutivo consolidado de ${sedesActivasCount || 20} complejos activos · ${periodoLabel} (${fechaDesde} → ${fechaHasta}).`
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
              labelPdf="Informe PDF"
              labelExcel="Excel Gerencial"
              onError={(msg) => setError(msg)}
            />
            {puedeReportar && (
              <Link
                href="/incidencias?nuevo=1"
                className="press-tactile inline-flex h-10 items-center rounded-sm bg-primary px-4 text-control font-semibold text-inverse transition-all duration-150 hover:bg-primary-hover active:scale-[0.98]"
              >
                + Incidencia
              </Link>
            )}
          </>
        }
      />

      {error && <InlineAlertBanner message={error} />}

      {/* Banda KPI Consolidada (4 grandes cifras del circuito) */}
      <MetricSummaryBand
        variant="compact"
        ariaLabel="Indicadores consolidados de Cines Unidos"
        items={kpiCells}
      />

      {/* Zona Central: Pulso por módulo (7 cols) + Salud & Alertas (5 cols) */}
      <div className="grid items-start gap-5 lg:grid-cols-12">
        <section
          aria-label="Pulso consolidado por módulo"
          className="overflow-hidden rounded-lg border border-subtle bg-surface lg:col-span-7"
        >
          <div className="flex items-baseline justify-between gap-3 border-b border-subtle px-5 py-4">
            <div>
              <h2 className="text-section font-semibold text-heading">
                Pulso del sistema por área
              </h2>
              <p className="mt-0.5 text-small text-muted">
                Principales métricas activas en un solo vistazo con acceso directo a cada módulo.
              </p>
            </div>
            <span className="font-mono text-small text-muted">{periodoLabel}</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-control">
              <thead className="bg-secondary text-small font-semibold text-inverse">
                <tr>
                  <th className="px-4 py-2.5">Área / Módulo</th>
                  <th className="px-3 py-2.5">Indicador clave</th>
                  <th className="px-3 py-2.5">Estado</th>
                  <th className="px-4 py-2.5 text-right">Acceso</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle">
                {filasModulos.map((row) => (
                  <tr key={row.id} className="transition-colors hover:bg-page/60">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-heading">{row.modulo}</p>
                      <p className="mt-0.5 text-small text-muted">{row.detalle}</p>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 font-mono font-semibold tabular-nums text-heading">
                      {row.principal}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <StatusPill tone={row.estadoTone} label={row.estadoLabel} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <Link
                        href={row.href}
                        className="inline-flex items-center gap-1 rounded-sm border border-subtle bg-page px-2.5 py-1 text-small font-semibold text-heading transition-colors hover:border-primary hover:text-primary-ink"
                      >
                        <span>Abrir</span>
                        <span aria-hidden="true">→</span>
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <div className="space-y-5 lg:col-span-5">
          <HorizontalMeterPanel
            title="Salud operativa del circuito"
            subtitle="Cumplimiento en salas, checklists, mermas y circulares"
            percentage={pctSalasOperativas}
            detail="salas sin fallas"
            tone={salasAfectadas > 3 ? "warning" : "primary"}
            rows={saludRows}
          />

          <section
            aria-label="Alertas que requieren atención"
            className="overflow-hidden rounded-lg border border-subtle bg-surface"
          >
            <div className="flex items-center justify-between gap-2 border-b border-subtle px-5 py-3.5">
              <div>
                <h2 className="text-section font-semibold text-heading">Atención inmediata</h2>
                <p className="mt-0.5 text-small text-muted">
                  {totalAlertas === 0
                    ? "Sin alertas críticas abiertas"
                    : `${totalAlertas} alertas activas priorizadas`}
                </p>
              </div>
              {incidencias.length > 0 && (
                <Link
                  href="/incidencias"
                  className="text-small font-semibold text-primary-ink hover:underline"
                >
                  Ver todas
                </Link>
              )}
            </div>

            {totalAlertas === 0 ? (
              <div className="px-5 py-6 text-small text-success">
                ✓ Operación estable: sin incidencias abiertas, sin quiebres urgentes ni accesos bloqueados.
              </div>
            ) : (
              <ul className="divide-y divide-subtle">
                {incidencias.slice(0, 3).map((inc) => (
                  <li
                    key={`inc-${inc.id}`}
                    className="flex items-center justify-between gap-3 px-5 py-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <StatusPill tone="danger" label={`Incidencia #${inc.id}`} />
                        <span className="truncate text-small font-semibold text-heading">
                          {salaEtiquetaPorId.get(inc.sala_id) ?? `Sala #${inc.sala_id}`}
                        </span>
                      </div>
                      <p className="mt-1 truncate text-small text-muted" title={inc.descripcion}>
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

                {bajoStock.slice(0, 3).map((prod) => (
                  <li
                    key={`stk-${prod.id}`}
                    className="flex items-center justify-between gap-3 px-5 py-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <StatusPill tone="warn" label="Bajo stock" />
                        <span className="truncate text-small font-semibold text-heading">
                          {prod.nombre}
                        </span>
                      </div>
                      <p className="mt-1 font-mono text-small tabular-nums text-muted">
                        {prod.cine_id ? `${sedePorId.get(prod.cine_id) ?? "Sede"} · ` : ""}
                        Actual {prod.stock_actual} / Mín. {prod.stock_minimo}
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

                {canAuditoria && (auditoria?.resumen.accesos_denegados_403 ?? 0) > 0 && (
                  <li className="flex items-center justify-between gap-3 px-5 py-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <StatusPill tone="danger" label="Seguridad 403" />
                        <span className="truncate text-small font-semibold text-heading">
                          {auditoria?.resumen.accesos_denegados_403} intentos bloqueados
                        </span>
                      </div>
                      <p className="mt-1 text-small text-muted">
                        Revisar registro inmutable en Auditoría del Sistema.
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

      {/* Zona Inferior: Top Complejos (7 cols) + Rentabilidad por Formato VE (5 cols) */}
      <div className="grid items-start gap-5 lg:grid-cols-12">
        <section
          aria-label="Ranking rápido de complejos"
          className="overflow-hidden rounded-lg border border-subtle bg-surface lg:col-span-7"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-subtle px-5 py-4">
            <div>
              <h2 className="text-section font-semibold text-heading">
                {sedeActiva ? `Desempeño de ${sedeActiva.nombre}` : "Top complejos del circuito"}
              </h2>
              <p className="mt-0.5 text-small text-muted">
                Facturación combinada (taquilla + caramelería), ocupación y acceso rápido a operación.
              </p>
            </div>
            <div className="flex items-center gap-3 text-small">
              <Link href="/facturacion" className="font-semibold text-heading hover:text-primary-ink">
                Facturación
              </Link>
              <Link href="/sedes" className="font-semibold text-primary-ink hover:underline">
                Ver 20 sedes
              </Link>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-control">
              <thead className="bg-secondary text-small font-semibold text-inverse">
                <tr>
                  <th className="px-4 py-2.5">Complejo</th>
                  <th className="px-3 py-2.5 text-right">Facturado USD</th>
                  <th className="px-3 py-2.5 text-right">Boletos</th>
                  <th className="px-3 py-2.5 text-right">Ocup.</th>
                  <th className="px-4 py-2.5 text-right">Accesos</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle">
                {topComplejos.map((s) => (
                  <tr key={s.cine_id} className="transition-colors hover:bg-page/60">
                    <td className="px-4 py-2.5">
                      <p className="font-semibold text-heading">{s.nombre}</p>
                      <p className="text-small text-muted">{s.ciudad}</p>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-heading">
                      {s.totalUsd > 0 ? fmtUsd(s.totalUsd, 0) : "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono tabular-nums text-body">
                      {s.boletos > 0 ? fmtInt(s.boletos) : "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono tabular-nums text-heading">
                      {s.ocupacionPct > 0 ? fmtPct(s.ocupacionPct) : "—"}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Link
                          href={`/productos?cine_id=${s.cine_id}`}
                          className="rounded-sm border border-subtle bg-page px-2 py-1 text-small font-semibold text-heading hover:border-primary hover:text-primary-ink"
                        >
                          Stock
                        </Link>
                        <Link
                          href={`/turnos?cine_id=${s.cine_id}`}
                          className="rounded-sm border border-subtle bg-page px-2 py-1 text-small font-semibold text-heading hover:border-primary hover:text-primary-ink"
                        >
                          Turnos
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section
          aria-label="Rentabilidad por formato oficial Venezuela"
          className="overflow-hidden rounded-lg border border-subtle bg-surface lg:col-span-5"
        >
          <div className="flex items-baseline justify-between gap-2 border-b border-subtle px-5 py-4">
            <div>
              <h2 className="text-section font-semibold text-heading">
                Rentabilidad por formato VE
              </h2>
              <p className="mt-0.5 text-small text-muted">
                {peliculaLider
                  ? `Película líder: ${peliculaLider}`
                  : "Ingresos y RevPAS por formato oficial Cines Unidos"}
              </p>
            </div>
            {canCartelera && (
              <Link
                href="/cartelera"
                className="shrink-0 text-small font-semibold text-primary-ink hover:underline"
              >
                Ver cartelera
              </Link>
            )}
          </div>

          {(cartelera?.por_formato ?? []).length === 0 ? (
            <p className="px-5 py-8 text-small text-muted">
              Sin funciones contabilizadas en este período.
            </p>
          ) : (
            <ul className="divide-y divide-subtle px-5 py-2">
              {(cartelera?.por_formato ?? []).map((fmt) => {
                const ratio = Math.max(
                  0.04,
                  Math.min(1, (Number(fmt.recaudacion_usd) || 0) / maxFormatoUsd),
                );
                return (
                  <li key={fmt.formato} className="py-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`inline-flex rounded-sm border px-2 py-0.5 text-small ${formatoBadgeClass(fmt.formato)}`}
                        >
                          {fmt.formato}
                        </span>
                        <span className="font-mono text-small tabular-nums text-muted">
                          {fmtPct(fmt.ocupacion_pct)}
                        </span>
                      </div>
                      <div className="text-right font-mono text-small tabular-nums">
                        <span className="font-semibold text-heading">
                          {fmtUsd(fmt.recaudacion_usd, 0)}
                        </span>
                        <span className="ml-2 text-primary-ink">
                          RevPAS {fmtUsd(fmt.revpas_usd, 2)}
                        </span>
                      </div>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-sm bg-page">
                      <div
                        style={{
                          transform: `scaleX(${ratio})`,
                          backgroundColor:
                            fmt.cumple_meta_revpas === false
                              ? "var(--color-warning)"
                              : "var(--color-primary)",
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
      </div>
    </div>
  );
}
