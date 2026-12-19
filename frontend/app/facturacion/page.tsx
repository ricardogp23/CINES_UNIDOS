"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import {
  FilmRankingBars,
  HourlyBillingChart,
  WeekdaySalesStrip,
} from "@/components/FacturacionCharts";
import { useAuth } from "@/context/AuthContext";
import { useSedeActiva } from "@/context/SedeContext";
import { api, errorMessage } from "@/lib/api";
import type {
  FacturacionCarameleriaResponse,
  FacturacionInsights,
  FacturacionPeliculasResponse,
  FacturacionTaquillaResponse,
  FacturacionTiendaItem,
  VistaFacturacionPdf,
} from "@/types";

type SubMenuFacturacion = "taquilla" | "carameleria" | "peliculas";

function isoHoy(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function isoHaceDias(dias: number): string {
  const d = new Date();
  d.setDate(d.getDate() - dias);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function isoInicioMes(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}-01`;
}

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

function InsightsFiscalGrid({
  insights,
  volumenLabel,
  operacionLabel,
  extraLabel,
}: {
  insights: FacturacionInsights;
  volumenLabel: string;
  operacionLabel: string;
  extraLabel?: string;
}) {
  return (
    <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {/* Tarjeta 1: Facturado USD (Con IVA y Sin IVA) */}
      <div className="rounded-sm border border-subtle border-t-2 border-t-primary bg-surface p-4">
        <p className="text-[11px] font-bold uppercase tracking-wide text-body">
          Facturación USD (Con IVA 16%)
        </p>
        <p className="mt-1 text-2xl font-extrabold tabular-nums text-heading">
          {fmtUsd(insights.total_con_iva_usd)}
        </p>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-1 border-t border-subtle pt-2 text-[12px] tabular-nums">
          <span className="text-body">
            Sin IVA: <strong className="text-heading">{fmtUsd(insights.base_sin_iva_usd)}</strong>
          </span>
          <span className="text-body">
            IVA 16%: <strong className="text-primary">{fmtUsd(insights.iva_usd)}</strong>
          </span>
        </div>
      </div>

      {/* Tarjeta 2: Facturado Bs. BCV (Con IVA y Sin IVA) */}
      <div className="rounded-sm border border-subtle border-t-2 border-t-secondary bg-surface p-4">
        <p className="text-[11px] font-bold uppercase tracking-wide text-body">
          Facturación Bs. BCV (Con IVA 16%)
        </p>
        <p className="mt-1 text-xl font-extrabold tabular-nums text-heading sm:text-2xl">
          {fmtBs(insights.total_con_iva_bs)}
        </p>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-1 border-t border-subtle pt-2 text-[12px] tabular-nums">
          <span className="text-body">
            Sin IVA: <strong className="text-heading">{fmtBs(insights.base_sin_iva_bs)}</strong>
          </span>
          <span className="text-body">
            IVA: <strong className="text-heading">{fmtBs(insights.iva_bs)}</strong>
          </span>
        </div>
      </div>

      {/* Tarjeta 3: Volumen y Ticket Promedio */}
      <div className="rounded-sm border border-subtle border-t-2 border-t-success bg-surface p-4">
        <p className="text-[11px] font-bold uppercase tracking-wide text-body">
          {volumenLabel} y Ticket Promedio
        </p>
        <p className="mt-1 text-2xl font-extrabold tabular-nums text-heading">
          {insights.volumen_total.toLocaleString("es-VE")}
        </p>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-1 border-t border-subtle pt-2 text-[12px] tabular-nums">
          <span className="text-body">
            {insights.operaciones_totales.toLocaleString("es-VE")} {operacionLabel}
          </span>
          <span className="text-body">
            Prom: <strong className="text-heading">{fmtUsd(insights.ticket_promedio_usd)}</strong>
          </span>
        </div>
      </div>

      {/* Tarjeta 4: Picos y Cobertura */}
      <div className="rounded-sm border border-subtle border-t-2 border-t-warning bg-surface p-4">
        <p className="text-[11px] font-bold uppercase tracking-wide text-body">
          {extraLabel ?? "Día y Horario Pico"}
        </p>
        <p className="mt-1 truncate text-xl font-extrabold text-heading">
          {insights.dia_pico_nombre
            ? `${insights.dia_pico_nombre} · ${Number(insights.dia_pico_pct).toFixed(0)}%`
            : `${insights.tiendas_con_venta}/${insights.tiendas_totales} tiendas`}
        </p>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-1 border-t border-subtle pt-2 text-[12px] tabular-nums">
          <span className="text-body">
            {insights.hora_pico_label
              ? `Pico: ${insights.hora_pico_label}`
              : `Ocupación: ${Number(insights.ocupacion_pct).toFixed(1)}%`}
          </span>
          <span className="text-body">
            <strong className="text-heading">
              {insights.tiendas_con_venta}/{insights.tiendas_totales}
            </strong>{" "}
            tiendas
          </span>
        </div>
      </div>
    </section>
  );
}

function TablaTiendasFacturacion({
  tiendas,
  insights,
  volumenCol,
  mostrarOcupacion,
}: {
  tiendas: FacturacionTiendaItem[];
  insights: FacturacionInsights;
  volumenCol: string;
  mostrarOcupacion: boolean;
}) {
  return (
    <div className="overflow-x-auto rounded-sm border border-subtle bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle px-4 py-3">
        <div>
          <h3 className="text-small font-bold text-heading">
            Cuadro de Facturación por Tienda ({tiendas.length} sedes)
          </h3>
          <p className="text-[11px] text-body">
            Desglose fiscal en USD y Bs. (Base Sin IVA, IVA 16% y Total Con IVA) ordenado por volumen de venta
          </p>
        </div>
      </div>

      <table className="w-full text-left text-small">
        <thead className="bg-secondary text-inverse">
          <tr>
            <th className="px-3 py-2.5 font-semibold">Tienda / Sede</th>
            <th className="px-3 py-2.5 text-right font-semibold">{volumenCol}</th>
            {mostrarOcupacion && <th className="px-3 py-2.5 text-right font-semibold">Ocup.</th>}
            <th className="px-3 py-2.5 text-right font-semibold">Base Sin IVA ($)</th>
            <th className="px-3 py-2.5 text-right font-semibold">IVA 16% ($)</th>
            <th className="px-3 py-2.5 text-right font-semibold">Total Con IVA ($)</th>
            <th className="px-3 py-2.5 text-right font-semibold">Sin IVA (Bs.)</th>
            <th className="px-3 py-2.5 text-right font-semibold">Con IVA (Bs.)</th>
            <th className="px-3 py-2.5 text-right font-semibold">%</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-subtle">
          {tiendas.map((t) => {
            const part = Number(t.porcentaje_participacion);
            return (
              <tr key={t.cine_id} className="hover:bg-page/60">
                <td className="px-3 py-2.5">
                  <div className="font-semibold text-heading">{t.sede_nombre}</div>
                  <div className="text-[11px] text-body">
                    {t.ciudad} {t.codigo_externo ? `· ${t.codigo_externo}` : ""}
                  </div>
                </td>
                <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-heading">
                  {t.volumen.toLocaleString("es-VE")}
                </td>
                {mostrarOcupacion && (
                  <td className="px-3 py-2.5 text-right tabular-nums text-body">
                    {Number(t.ocupacion_pct ?? 0).toFixed(1)}%
                  </td>
                )}
                <td className="px-3 py-2.5 text-right tabular-nums text-body">
                  {fmtUsd(t.base_sin_iva_usd)}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums text-body">
                  {fmtUsd(t.iva_usd)}
                </td>
                <td className="px-3 py-2.5 text-right font-bold tabular-nums text-heading">
                  {fmtUsd(t.total_con_iva_usd)}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums text-body">
                  {fmtBs(t.base_sin_iva_bs)}
                </td>
                <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-heading">
                  {fmtBs(t.total_con_iva_bs)}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">
                  <div className="flex items-center justify-end gap-1.5">
                    <div className="hidden h-1.5 w-12 overflow-hidden rounded bg-page sm:block">
                      <div
                        style={{ width: `${Math.min(100, part * 3.5)}%` }}
                        className="h-full bg-primary"
                      />
                    </div>
                    <span className="font-bold text-primary">{part.toFixed(1)}%</span>
                  </div>
                </td>
              </tr>
            );
          })}

          <tr className="border-t-2 border-secondary bg-page font-bold text-heading">
            <td className="px-3 py-3">TOTAL CIRCUITO ({tiendas.length} tiendas)</td>
            <td className="px-3 py-3 text-right tabular-nums">
              {insights.volumen_total.toLocaleString("es-VE")}
            </td>
            {mostrarOcupacion && (
              <td className="px-3 py-3 text-right tabular-nums">
                {Number(insights.ocupacion_pct).toFixed(1)}%
              </td>
            )}
            <td className="px-3 py-3 text-right tabular-nums">{fmtUsd(insights.base_sin_iva_usd)}</td>
            <td className="px-3 py-3 text-right tabular-nums">{fmtUsd(insights.iva_usd)}</td>
            <td className="px-3 py-3 text-right tabular-nums text-primary">
              {fmtUsd(insights.total_con_iva_usd)}
            </td>
            <td className="px-3 py-3 text-right tabular-nums">{fmtBs(insights.base_sin_iva_bs)}</td>
            <td className="px-3 py-3 text-right tabular-nums">{fmtBs(insights.total_con_iva_bs)}</td>
            <td className="px-3 py-3 text-right tabular-nums">100.0%</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export default function FacturacionPage() {
  const { hasPermission } = useAuth();
  const { sedeActivaId: cineGlobal, sedes } = useSedeActiva();
  const puedePoblarDemo = hasPermission("ingesta_pos", "sync");

  const [subMenu, setSubMenu] = useState<SubMenuFacturacion>("taquilla");
  const [fechaDesde, setFechaDesde] = useState<string>(() => isoHaceDias(6));
  const [fechaHasta, setFechaHasta] = useState<string>(() => isoHoy());

  const [taquilla, setTaquilla] = useState<FacturacionTaquillaResponse | null>(null);
  const [carameleria, setCarameleria] = useState<FacturacionCarameleriaResponse | null>(null);
  const [peliculas, setPeliculas] = useState<FacturacionPeliculasResponse | null>(null);

  const [cargando, setCargando] = useState<boolean>(true);
  const [exportandoPdf, setExportandoPdf] = useState<boolean>(false);
  const [poblando, setPoblando] = useState<boolean>(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cargarDatos = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const params = { fechaDesde, fechaHasta, cineId: cineGlobal };
      const [tRes, cRes, pRes] = await Promise.all([
        api.obtenerFacturacionTaquilla(params),
        api.obtenerFacturacionCarameleria(params),
        api.obtenerFacturacionPeliculas(params),
      ]);
      setTaquilla(tRes);
      setCarameleria(cRes);
      setPeliculas(pRes);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCargando(false);
    }
  }, [fechaDesde, fechaHasta, cineGlobal]);

  useEffect(() => {
    void cargarDatos();
  }, [cargarDatos]);

  async function handleDescargarPdf(vista: VistaFacturacionPdf) {
    setExportandoPdf(true);
    setError(null);
    try {
      await api.descargarFacturacionPdf({
        vista,
        fechaDesde,
        fechaHasta,
        cineId: cineGlobal,
      });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setExportandoPdf(false);
    }
  }

  async function handlePoblarSemanaDemo() {
    setPoblando(true);
    setError(null);
    setAviso(null);
    try {
      const res = await api.poblarSemanaDemoFacturacion();
      setFechaDesde(res.fecha_desde);
      setFechaHasta(res.fecha_hasta);
      setAviso(
        `Semana de muestra VISTA cargada (${res.fecha_desde} al ${res.fecha_hasta}): ${res.funciones_insertadas + res.funciones_actualizadas} funciones y ${res.ventas_carameleria_insertadas} ventas de Caramelería en ${res.sedes_cubiertas} tiendas.`,
      );
      await cargarDatos();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPoblando(false);
    }
  }

  const sedeLabel = useMemo(() => {
    if (!cineGlobal) return "Todas las tiendas (20 sedes)";
    return sedes.find((s) => s.id === cineGlobal)?.nombre ?? `Sede #${cineGlobal}`;
  }, [cineGlobal, sedes]);

  const tasaBcvActiva = taquilla?.tasa_bcv ?? carameleria?.tasa_bcv ?? 0;

  return (
    <div className="space-y-6">
      {/* Cabecera ejecutiva */}
      <header className="flex flex-col gap-4 border-b border-subtle pb-4 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-primary">
            Inteligencia Comercial · IVA 16% Venezuela · Tasa BCV Bs. {Number(tasaBcvActiva).toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}
          </p>
          <h1 className="mt-1 text-h1 font-extrabold tracking-tight text-heading">
            Facturación
          </h1>
          <p className="mt-1 max-w-2xl text-body text-body/80">
            Ingresos de Taquilla, Caramelería y Taquilla por Película con desglose Con IVA y Sin IVA en USD y Bs. para <strong className="text-heading">{sedeLabel}</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {puedePoblarDemo && (
            <button
              type="button"
              disabled={poblando}
              onClick={handlePoblarSemanaDemo}
              className="press-tactile rounded-sm border border-subtle bg-surface px-3 py-2 text-small font-semibold text-heading hover:bg-page disabled:opacity-60"
            >
              {poblando ? "Cargando semana…" : "Cargar semana demo VISTA"}
            </button>
          )}

          <button
            type="button"
            disabled={exportandoPdf}
            onClick={() => handleDescargarPdf(subMenu)}
            className="press-tactile rounded-sm bg-primary px-4 py-2 text-small font-semibold text-inverse hover:bg-secondary disabled:opacity-60"
          >
            {exportandoPdf ? "Generando PDF…" : `Descargar PDF (${subMenu === "taquilla" ? "Taquilla" : subMenu === "carameleria" ? "Caramelería" : "Películas"})`}
          </button>

          <button
            type="button"
            disabled={exportandoPdf}
            onClick={() => handleDescargarPdf("consolidado")}
            className="press-tactile rounded-sm border border-primary/40 bg-surface px-3.5 py-2 text-small font-semibold text-primary hover:bg-page disabled:opacity-60"
          >
            PDF Consolidado
          </button>
        </div>
      </header>

      {/* Barra de filtros de fecha + sub-menú */}
      <div className="flex flex-col gap-3 rounded-sm border border-subtle bg-surface p-3.5 lg:flex-row lg:items-center lg:justify-between">
        {/* Sub-menús de Facturación */}
        <nav className="flex flex-wrap gap-1.5" aria-label="Submódulos de Facturación">
          {(
            [
              { id: "taquilla", label: "Facturación Taquilla" },
              { id: "carameleria", label: "Facturación Caramelería" },
              { id: "peliculas", label: "Taquilla por Película" },
            ] as const
          ).map((item) => {
            const active = subMenu === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSubMenu(item.id)}
                className={`press-tactile rounded-sm px-3.5 py-2 text-small font-bold transition-colors ${
                  active
                    ? "bg-primary text-inverse"
                    : "border border-subtle bg-page text-heading hover:bg-surface"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Filtro por fecha + atajos rápidos */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <label htmlFor="fac-desde" className="text-[12px] font-semibold text-body">
              Desde
            </label>
            <input
              id="fac-desde"
              type="date"
              value={fechaDesde}
              onChange={(e) => setFechaDesde(e.target.value)}
              className="rounded-sm border border-subtle bg-page px-2.5 py-1.5 text-small tabular-nums text-heading"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <label htmlFor="fac-hasta" className="text-[12px] font-semibold text-body">
              Hasta
            </label>
            <input
              id="fac-hasta"
              type="date"
              value={fechaHasta}
              onChange={(e) => setFechaHasta(e.target.value)}
              className="rounded-sm border border-subtle bg-page px-2.5 py-1.5 text-small tabular-nums text-heading"
            />
          </div>

          <div className="flex items-center gap-1">
            {[
              { label: "Hoy", desde: isoHoy(), hasta: isoHoy() },
              { label: "7 días", desde: isoHaceDias(6), hasta: isoHoy() },
              { label: "30 días", desde: isoHaceDias(29), hasta: isoHoy() },
              { label: "Mes", desde: isoInicioMes(), hasta: isoHoy() },
              { label: "Año 2026", desde: "2026-01-01", hasta: isoHoy() },
            ].map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setFechaDesde(preset.desde);
                  setFechaHasta(preset.hasta);
                }}
                className={`rounded-sm border px-2 py-1 text-[11px] font-semibold transition-colors ${
                  fechaDesde === preset.desde && fechaHasta === preset.hasta
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-subtle bg-page text-body hover:text-heading"
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {aviso && (
        <div role="status" className="rounded-sm border-l-4 border-success bg-surface px-4 py-3 text-small font-medium text-heading">
          ✓ {aviso}
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-sm border-l-4 border-danger bg-surface px-4 py-3 text-small font-medium text-danger">
          ✕ {error}
        </div>
      )}

      {cargando ? (
        <div className="rounded-sm border border-subtle bg-surface p-8 text-small text-body">
          Calculando insights de facturación, IVA 16% y conversión BCV…
        </div>
      ) : (
        <>
          {/* SUBMENÚ 1: FACTURACIÓN TAQUILLA */}
          {subMenu === "taquilla" && taquilla && (
            <div className="space-y-6">
              <InsightsFiscalGrid
                insights={taquilla.insights}
                volumenLabel="Boletos Facturados"
                operacionLabel="funciones"
              />

              {/* Visualizaciones modernas: Día de la semana (L-D) + Horario de facturación */}
              <div className="grid gap-4 xl:grid-cols-12">
                <div className="xl:col-span-5">
                  <WeekdaySalesStrip
                    dias={taquilla.por_dia_semana}
                    unidadLabel="boletos"
                    titulo="Venta en Taquilla por Día (L–D)"
                  />
                </div>
                <div className="xl:col-span-7">
                  <HourlyBillingChart
                    horarios={taquilla.por_horario}
                    unidadLabel="boletos"
                    titulo="Horario de Facturación en Taquilla (VET)"
                  />
                </div>
              </div>

              <TablaTiendasFacturacion
                tiendas={taquilla.por_tienda}
                insights={taquilla.insights}
                volumenCol="Boletos"
                mostrarOcupacion={true}
              />
            </div>
          )}

          {/* SUBMENÚ 2: FACTURACIÓN CARAMELERÍA */}
          {subMenu === "carameleria" && carameleria && (
            <div className="space-y-6">
              <InsightsFiscalGrid
                insights={carameleria.insights}
                volumenLabel="Unidades Facturadas"
                operacionLabel="transacciones POS"
              />

              <div className="grid gap-4 xl:grid-cols-12">
                <div className="xl:col-span-5">
                  <WeekdaySalesStrip
                    dias={carameleria.por_dia_semana}
                    unidadLabel="unidades"
                    titulo="Venta en Caramelería por Día (L–D)"
                  />
                </div>
                <div className="xl:col-span-7">
                  <HourlyBillingChart
                    horarios={carameleria.por_horario}
                    unidadLabel="unidades"
                    titulo="Horario de Facturación en Caramelería (VET)"
                  />
                </div>
              </div>

              <TablaTiendasFacturacion
                tiendas={carameleria.por_tienda}
                insights={carameleria.insights}
                volumenCol="Unidades"
                mostrarOcupacion={false}
              />

              {carameleria.top_productos.length > 0 && (
                <div className="overflow-x-auto rounded-sm border border-subtle bg-surface">
                  <div className="border-b border-subtle px-4 py-3">
                    <h3 className="text-small font-bold text-heading">
                      Top Productos / SKUs Facturados en Caramelería
                    </h3>
                  </div>
                  <table className="w-full text-left text-small">
                    <thead className="bg-secondary text-inverse">
                      <tr>
                        <th className="px-3 py-2.5 font-semibold">SKU VISTA</th>
                        <th className="px-3 py-2.5 font-semibold">Producto</th>
                        <th className="px-3 py-2.5 text-right font-semibold">Tickets</th>
                        <th className="px-3 py-2.5 text-right font-semibold">Unidades</th>
                        <th className="px-3 py-2.5 text-right font-semibold">Base Sin IVA ($)</th>
                        <th className="px-3 py-2.5 text-right font-semibold">IVA 16% ($)</th>
                        <th className="px-3 py-2.5 text-right font-semibold">Total Con IVA ($)</th>
                        <th className="px-3 py-2.5 text-right font-semibold">Total (Bs.)</th>
                        <th className="px-3 py-2.5 text-right font-semibold">%</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-subtle">
                      {carameleria.top_productos.map((p) => (
                        <tr key={p.sku} className="hover:bg-page/60">
                          <td className="px-3 py-2.5">
                            <code className="rounded bg-page px-1.5 py-0.5 text-[11px] font-semibold text-heading">
                              {p.sku}
                            </code>
                          </td>
                          <td className="px-3 py-2.5 font-semibold text-heading">{p.nombre}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-body">{p.transacciones}</td>
                          <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-heading">
                            {p.unidades.toLocaleString("es-VE")}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-body">
                            {fmtUsd(p.base_sin_iva_usd)}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-body">
                            {fmtUsd(p.iva_usd)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-bold tabular-nums text-heading">
                            {fmtUsd(p.total_con_iva_usd)}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-heading">
                            {fmtBs(p.total_con_iva_bs)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-bold tabular-nums text-primary">
                            {Number(p.porcentaje_participacion).toFixed(1)}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* SUBMENÚ 3: TAQUILLA POR PELÍCULA */}
          {subMenu === "peliculas" && peliculas && (
            <div className="space-y-6">
              <InsightsFiscalGrid
                insights={peliculas.insights}
                volumenLabel="Boletos Vendidos"
                operacionLabel="funciones"
                extraLabel={
                  peliculas.pelicula_lider
                    ? `Líder: ${peliculas.pelicula_lider}`
                    : "Cartelera activa"
                }
              />

              <FilmRankingBars peliculas={peliculas.peliculas} />

              <div className="overflow-x-auto rounded-sm border border-subtle bg-surface">
                <div className="border-b border-subtle px-4 py-3">
                  <h3 className="text-small font-bold text-heading">
                    Facturación de Taquilla por Película ({peliculas.total_peliculas} títulos)
                  </h3>
                </div>
                <table className="w-full text-left text-small">
                  <thead className="bg-secondary text-inverse">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold">Película</th>
                      <th className="px-3 py-2.5 font-semibold">Formatos</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Sedes</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Funciones</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Boletos</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Ocup.</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Sin IVA ($)</th>
                      <th className="px-3 py-2.5 text-right font-semibold">IVA 16% ($)</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Con IVA ($)</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Con IVA (Bs.)</th>
                      <th className="px-3 py-2.5 text-right font-semibold">%</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-subtle">
                    {peliculas.peliculas.length === 0 ? (
                      <tr>
                        <td colSpan={11} className="px-4 py-8 text-center text-body">
                          Sin funciones facturadas en este rango. Ajuste el filtro de fechas o use <strong>Cargar semana demo VISTA</strong>.
                        </td>
                      </tr>
                    ) : (
                      <>
                        {peliculas.peliculas.map((p, idx) => (
                          <tr key={`${p.pelicula_titulo}-${idx}`} className="hover:bg-page/60">
                            <td className="px-3 py-2.5">
                              <div className="font-bold text-heading">{p.pelicula_titulo}</div>
                              {p.vista_film_code && (
                                <div className="text-[11px] text-body">Código VISTA: {p.vista_film_code}</div>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-[12px] text-body">
                              {p.formatos.join(", ") || "2D"}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums text-body">{p.sedes_count}</td>
                            <td className="px-3 py-2.5 text-right tabular-nums text-body">{p.funciones}</td>
                            <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-heading">
                              {p.boletos_vendidos.toLocaleString("es-VE")}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums text-body">
                              {Number(p.ocupacion_pct).toFixed(1)}%
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums text-body">
                              {fmtUsd(p.base_sin_iva_usd)}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums text-body">
                              {fmtUsd(p.iva_usd)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-bold tabular-nums text-heading">
                              {fmtUsd(p.total_con_iva_usd)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-heading">
                              {fmtBs(p.total_con_iva_bs)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-bold tabular-nums text-primary">
                              {Number(p.porcentaje_participacion).toFixed(1)}%
                            </td>
                          </tr>
                        ))}

                        <tr className="border-t-2 border-secondary bg-page font-bold text-heading">
                          <td className="px-3 py-3" colSpan={3}>
                            TOTAL CARTELERA ({peliculas.total_peliculas} títulos)
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums">
                            {peliculas.insights.operaciones_totales.toLocaleString("es-VE")}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums">
                            {peliculas.insights.volumen_total.toLocaleString("es-VE")}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums">
                            {Number(peliculas.insights.ocupacion_pct).toFixed(1)}%
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums">
                            {fmtUsd(peliculas.insights.base_sin_iva_usd)}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums">
                            {fmtUsd(peliculas.insights.iva_usd)}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums text-primary">
                            {fmtUsd(peliculas.insights.total_con_iva_usd)}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums">
                            {fmtBs(peliculas.insights.total_con_iva_bs)}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums">100.0%</td>
                        </tr>
                      </>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
