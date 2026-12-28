"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { AnimatedNumber } from "@/components/AnimatedNumber";
import {
  CalendarioVenezuelaRange,
  getHoyVenezuelaIso,
} from "@/components/CalendarioVenezuelaRange";
import { CinesLoaderOverlay } from "@/components/CinesLoaderOverlay";
import {
  FilmRankingBars,
  HourlyBillingChart,
  WeekdaySalesStrip,
} from "@/components/FacturacionCharts";
import { PageHeader, SegmentedTabs } from "@/components/ModuloUI";
import { OdometerNumber } from "@/components/MotionCharts";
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
  return getHoyVenezuelaIso();
}

function isoHaceDias(dias: number): string {
  const [y, m, d] = getHoyVenezuelaIso().split("-").map(Number);
  const dt = new Date(y ?? 2026, (m ?? 1) - 1, d ?? 1);
  dt.setDate(dt.getDate() - dias);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

function isoInicioMes(): string {
  const [y, m] = getHoyVenezuelaIso().split("-");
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

/* ============================================================================
 * Banda de Métricas Ejecutivas (Unslop + Impeccable)
 * - Una sola superficie estructurada con divisores hairline (sin 4 cards
 *   idénticas ni bordes superiores arcoíris).
 * - Cifras dominantes USD / Bs. con desglose inmediato Sin IVA + IVA 16%.
 * ============================================================================ */
function formatBadgeStyle(formato: string): string {
  const norm = formato.toLowerCase();
  if (norm.includes("infinity") || norm.includes("atmos")) {
    return "border-primary/35 bg-primary/10 text-primary-ink font-semibold";
  }
  if (norm.includes("premium") || norm.includes("vip")) {
    return "border-warning/40 bg-warning/10 text-warning font-semibold";
  }
  if (norm.includes("3d")) {
    return "border-subtle bg-page text-heading font-medium";
  }
  return "border-subtle bg-surface text-muted font-medium";
}

function FiscalSummaryBand({
  insights,
  volumenLabel,
  operacionLabel,
  subVista,
  peliculaLider,
  peliculaLiderPct,
}: {
  insights: FacturacionInsights;
  volumenLabel: string;
  operacionLabel: string;
  subVista: SubMenuFacturacion;
  peliculaLider?: string | null;
  peliculaLiderPct?: string | number;
}) {
  return (
    <section
      aria-label="Resumen fiscal de facturación"
      className="grid overflow-hidden rounded-lg border border-subtle bg-surface lg:grid-cols-12"
    >
      {/* Bloque 1: USD Principal (4 cols) */}
      <div className="flex flex-col justify-between border-b border-subtle p-5 lg:col-span-4 lg:border-b-0 lg:border-r">
        <div>
          <p className="text-small font-medium text-muted">Facturado USD · Con IVA 16%</p>
          <p className="mt-2 text-[28px] font-semibold leading-none tabular-nums text-heading">
            <OdometerNumber value={insights.total_con_iva_usd} prefix="$" decimals={2} />
          </p>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 border-t border-subtle pt-3 text-small tabular-nums">
          <div>
            <span className="block text-small text-muted">Base sin IVA</span>
            <span className="font-semibold text-heading">
              <AnimatedNumber value={insights.base_sin_iva_usd} format="usd" duration={540} />
            </span>
          </div>
          <div className="text-right">
            <span className="block text-small text-muted">IVA 16%</span>
            <span className="font-semibold text-primary-ink">
              <AnimatedNumber value={insights.iva_usd} format="usd" duration={540} />
            </span>
          </div>
        </div>
      </div>

      {/* Bloque 2: Bolívares BCV (4 cols) */}
      <div className="flex flex-col justify-between border-b border-subtle p-5 lg:col-span-4 lg:border-b-0 lg:border-r">
        <div>
          <p className="text-small font-medium text-muted">Facturado Bs. BCV · Con IVA 16%</p>
          <p className="mt-2 text-[24px] font-semibold leading-none tabular-nums text-heading">
            <AnimatedNumber value={insights.total_con_iva_bs} format="bs" duration={580} />
          </p>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 border-t border-subtle pt-3 text-small tabular-nums">
          <div>
            <span className="block text-small text-muted">Base sin IVA</span>
            <span className="font-semibold text-heading">
              <AnimatedNumber value={insights.base_sin_iva_bs} format="bs" duration={560} />
            </span>
          </div>
          <div className="text-right">
            <span className="block text-small text-muted">IVA 16%</span>
            <span className="font-semibold text-heading">
              <AnimatedNumber value={insights.iva_bs} format="bs" duration={560} />
            </span>
          </div>
        </div>
      </div>

      {/* Bloque 3: Operación y Demanda Pico (4 cols) */}
      <div className="grid grid-cols-2 divide-x divide-subtle lg:col-span-4">
        <div className="flex flex-col justify-between p-5">
          <div>
            <p className="text-small font-medium text-muted">{volumenLabel}</p>
            <p className="mt-2 text-[24px] font-semibold leading-none tabular-nums text-heading">
              <AnimatedNumber value={insights.volumen_total} format="int" duration={540} />
            </p>
          </div>
          <div className="mt-4 border-t border-subtle pt-3 text-small tabular-nums">
            <span className="block text-small text-muted">Ticket promedio</span>
            <span className="font-semibold text-heading">
              <AnimatedNumber value={insights.ticket_promedio_usd} format="usd" duration={500} />
            </span>
            <span className="ml-2 text-small text-muted">
              · <AnimatedNumber value={insights.operaciones_totales} format="int" duration={500} /> {operacionLabel}
            </span>
          </div>
        </div>

        <div className="flex flex-col justify-between p-5">
          <div>
            <p className="text-small font-medium text-muted">
              {subVista === "peliculas" ? "Película líder" : "Día pico"}
            </p>
            <p className="mt-2 truncate text-section font-semibold leading-snug text-heading" title={peliculaLider ?? insights.dia_pico_nombre ?? undefined}>
              {subVista === "peliculas" ? (
                peliculaLider ?? "Sin datos"
              ) : insights.dia_pico_nombre ? (
                <>
                  {insights.dia_pico_nombre} ·{" "}
                  <AnimatedNumber value={insights.dia_pico_pct} format="percent0" duration={500} />
                </>
              ) : (
                "Sin datos"
              )}
            </p>
          </div>
          <div className="mt-4 border-t border-subtle pt-3 text-small tabular-nums">
            <span className="block text-small text-muted">
              {subVista === "peliculas" ? "Participación y ocupación" : "Franja pico · Sedes"}
            </span>
            <span className="font-semibold text-heading">
              {subVista === "peliculas" ? (
                <>
                  <AnimatedNumber value={peliculaLiderPct ?? 0} format="percent1" duration={500} /> ·{" "}
                  <AnimatedNumber value={insights.ocupacion_pct} format="percent0" duration={500} /> ocup.
                </>
              ) : insights.hora_pico_label ? (
                <>
                  {insights.hora_pico_label.slice(0, 5)} ·{" "}
                  <AnimatedNumber value={insights.tiendas_con_venta} format="int" duration={450} />/{insights.tiendas_totales}
                </>
              ) : (
                <>
                  <AnimatedNumber value={insights.tiendas_con_venta} format="int" duration={450} />/{insights.tiendas_totales} sedes
                </>
              )}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ============================================================================
 * Tabla de Facturación por Tienda (20 sedes)
 * ============================================================================ */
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
  const [busqueda, setBusqueda] = useState("");
  const [mostrarIvaCols, setMostrarIvaCols] = useState(false);
  const filtradas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return tiendas;
    return tiendas.filter(
      (t) =>
        t.sede_nombre.toLowerCase().includes(q) ||
        t.ciudad.toLowerCase().includes(q) ||
        (t.codigo_externo ?? "").toLowerCase().includes(q),
    );
  }, [tiendas, busqueda]);

  const maxPart = useMemo(
    () => Math.max(...tiendas.map((t) => Number(t.porcentaje_participacion)), 1),
    [tiendas],
  );

  return (
    <section className="overflow-hidden rounded-lg border border-subtle bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle px-5 py-4">
        <div>
          <h3 className="text-section font-semibold text-heading">
            Facturación por tienda
          </h3>
          <p className="mt-1 text-small text-muted">
            {insights.tiendas_con_venta} de {tiendas.length} sedes con facturación en el periodo · Desglose Con IVA 16% y Sin IVA
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={mostrarIvaCols}
            onClick={() => setMostrarIvaCols((v) => !v)}
            className={`h-9 rounded-sm border px-3 text-small font-medium transition-colors ${
              mostrarIvaCols
                ? "border-primary bg-page text-primary-ink"
                : "border-subtle bg-surface text-muted hover:border-primary hover:text-heading"
            }`}
          >
            {mostrarIvaCols ? "Ocultar columnas IVA" : "Desglose IVA"}
          </button>
          <input
            type="search"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Filtrar sede o ciudad"
            aria-label="Filtrar sede o ciudad"
            className="h-9 w-full rounded-sm border border-subtle bg-page px-3 text-control text-heading placeholder:text-muted focus:border-primary-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60 sm:w-52"
          />
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-control">
          <thead className="sticky top-0 z-10">
            <tr className="border-b border-subtle bg-thead text-small font-medium text-thead-text">
              <th className="whitespace-nowrap px-4 py-3">Tienda</th>
              <th className="whitespace-nowrap px-3 py-3 text-right">{volumenCol}</th>
              {mostrarOcupacion && <th className="whitespace-nowrap px-3 py-3 text-right">Ocup.</th>}
              {mostrarIvaCols && <th className="whitespace-nowrap px-3 py-3 text-right">Sin IVA ($)</th>}
              {mostrarIvaCols && <th className="whitespace-nowrap px-3 py-3 text-right">IVA 16% ($)</th>}
              <th className="whitespace-nowrap px-3 py-3 text-right">Con IVA ($)</th>
              <th className="whitespace-nowrap px-3 py-3 text-right">Con IVA (Bs.)</th>
              <th className="whitespace-nowrap px-4 py-3 text-right">Participación</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-subtle">
            {filtradas.map((t, idx) => {
              const part = Number(t.porcentaje_participacion);
              const barRatio = Math.max(0.02, part / maxPart);
              return (
                <tr key={t.cine_id} className="transition-colors duration-150 hover:bg-page/70">
                  <td className="min-w-[156px] px-4 py-3">
                    <div className="font-medium text-heading">{t.sede_nombre}</div>
                    <div className="text-small text-muted">
                      {t.ciudad}
                      {t.codigo_externo ? ` (${t.codigo_externo})` : ""}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-right font-medium tabular-nums text-heading">
                    {t.volumen.toLocaleString("es-VE")}
                  </td>
                  {mostrarOcupacion && (
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-muted">
                      {Number(t.ocupacion_pct ?? 0).toFixed(1)}%
                    </td>
                  )}
                  {mostrarIvaCols && (
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-body">
                      {fmtUsd(t.base_sin_iva_usd)}
                    </td>
                  )}
                  {mostrarIvaCols && (
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-muted">
                      {fmtUsd(t.iva_usd)}
                    </td>
                  )}
                  <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                    <div className="font-semibold text-heading">{fmtUsd(t.total_con_iva_usd)}</div>
                    {!mostrarIvaCols && (
                      <div className="text-small text-muted">Base {fmtUsd(t.base_sin_iva_usd)}</div>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                    <div className="font-medium text-heading">{fmtBs(t.total_con_iva_bs)}</div>
                    {mostrarIvaCols && (
                      <div className="text-small text-muted">Sin IVA: {fmtBs(t.base_sin_iva_bs)}</div>
                    )}
                  </td>
                  <td className="min-w-[120px] whitespace-nowrap px-4 py-3 text-right tabular-nums">
                    <div className="flex items-center justify-end gap-2">
                      <div className="hidden h-1.5 w-12 overflow-hidden rounded-sm bg-page sm:block">
                        <div
                          style={{
                            width: "100%",
                            backgroundColor: idx === 0 ? "var(--color-primary)" : "var(--text-heading)",
                            opacity: idx === 0 ? 1 : 0.45,
                            transformOrigin: "left center",
                            transform: `scaleX(${barRatio})`,
                            transition: `transform 460ms cubic-bezier(0.22, 1, 0.36, 1) ${Math.min(idx * 24, 240)}ms`,
                          }}
                          className="h-full"
                        />
                      </div>
                      <span className={`w-12 text-right font-semibold ${idx === 0 ? "text-primary-ink" : "text-heading"}`}>
                        {part.toFixed(1)}%
                      </span>
                    </div>
                  </td>
                </tr>
              );
            })}

            <tr className="border-t-2 border-subtle bg-page font-semibold text-heading">
              <td className="whitespace-nowrap px-4 py-3">Total circuito ({tiendas.length} sedes)</td>
              <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                {insights.volumen_total.toLocaleString("es-VE")}
              </td>
              {mostrarOcupacion && (
                <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                  {Number(insights.ocupacion_pct).toFixed(1)}%
                </td>
              )}
              {mostrarIvaCols && (
                <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{fmtUsd(insights.base_sin_iva_usd)}</td>
              )}
              {mostrarIvaCols && (
                <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{fmtUsd(insights.iva_usd)}</td>
              )}
              <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-primary-ink">
                {fmtUsd(insights.total_con_iva_usd)}
              </td>
              <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                <div>{fmtBs(insights.total_con_iva_bs)}</div>
                {mostrarIvaCols && (
                  <div className="text-small font-normal text-muted">Sin IVA: {fmtBs(insights.base_sin_iva_bs)}</div>
                )}
              </td>
              <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">100.0%</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

/* ============================================================================
 * Página Principal: /facturacion
 * ============================================================================ */
export default function FacturacionPage() {
  const { sedeActivaId: cineGlobal, sedes } = useSedeActiva();

  const [subMenu, setSubMenu] = useState<SubMenuFacturacion>("taquilla");
  const [fechaDesde, setFechaDesde] = useState<string>(() => isoInicioMes());
  const [fechaHasta, setFechaHasta] = useState<string>(() => isoHoy());

  const [taquilla, setTaquilla] = useState<FacturacionTaquillaResponse | null>(null);
  const [carameleria, setCarameleria] = useState<FacturacionCarameleriaResponse | null>(null);
  const [peliculas, setPeliculas] = useState<FacturacionPeliculasResponse | null>(null);

  const [cargando, setCargando] = useState<boolean>(true);
  const [exportandoPdf, setExportandoPdf] = useState<boolean>(false);
  const [pdfMenuOpen, setPdfMenuOpen] = useState<boolean>(false);
  const [mostrarIvaPeliculas, setMostrarIvaPeliculas] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const pdfMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function handleOutside(ev: MouseEvent) {
      if (pdfMenuRef.current && !pdfMenuRef.current.contains(ev.target as Node)) {
        setPdfMenuOpen(false);
      }
    }
    function handleKeyDown(ev: KeyboardEvent) {
      if (ev.key === "Escape") setPdfMenuOpen(false);
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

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
    setPdfMenuOpen(false);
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

  const sedeLabel = useMemo(() => {
    if (!cineGlobal) return "Todas las tiendas (20 sedes)";
    return sedes.find((s) => s.id === cineGlobal)?.nombre ?? `Sede #${cineGlobal}`;
  }, [cineGlobal, sedes]);

  const presets = useMemo(
    () => [
      { label: "Hoy", desde: isoHoy(), hasta: isoHoy() },
      { label: "7 días", desde: isoHaceDias(6), hasta: isoHoy() },
      { label: "30 días", desde: isoHaceDias(29), hasta: isoHoy() },
      { label: "Mes", desde: isoInicioMes(), hasta: isoHoy() },
      { label: "2026", desde: "2026-01-01", hasta: isoHoy() },
    ],
    [],
  );

  const subMenuLabel =
    subMenu === "taquilla" ? "Taquilla" : subMenu === "carameleria" ? "Caramelería" : "Películas";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Facturación"
        subtitle={`${sedeLabel} · IVA 16% Venezuela · Conversión oficial BCV`}
        actions={
          <>
            <button
              type="button"
              disabled={exportandoPdf}
              onClick={() => handleDescargarPdf("resumen_ejecutivo")}
              className="press-tactile inline-flex h-10 items-center gap-2 rounded-sm border border-subtle bg-surface px-3 text-control font-semibold text-heading transition-colors duration-150 hover:border-primary-ink hover:bg-page disabled:opacity-60"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 3v18h18" />
                <path d="M7 16v-4" />
                <path d="M12 16V8" />
                <path d="M17 16v-6" />
              </svg>
              Resumen Ejecutivo
            </button>

            <div ref={pdfMenuRef} className="relative flex shrink-0 items-center">
              <button
                type="button"
                disabled={exportandoPdf}
                onClick={() => handleDescargarPdf(subMenu)}
                className="press-tactile inline-flex h-10 items-center gap-2 rounded-l-sm bg-primary px-4 text-control font-semibold text-inverse transition-colors duration-150 hover:bg-secondary disabled:opacity-60"
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="7 10 12 15 17 10" />
                  <line x1="12" y1="15" x2="12" y2="3" />
                </svg>
                {exportandoPdf ? "Generando PDF…" : `Descargar PDF (${subMenuLabel})`}
              </button>
              <button
                type="button"
                disabled={exportandoPdf}
                aria-label="Más opciones de exportación PDF"
                aria-expanded={pdfMenuOpen}
                onClick={() => setPdfMenuOpen((prev) => !prev)}
                className="press-tactile inline-flex h-10 items-center rounded-r-sm border-l border-white/20 bg-primary px-3 text-inverse transition-colors duration-150 hover:bg-secondary disabled:opacity-60"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </button>

              <div
                data-open={pdfMenuOpen ? "true" : "false"}
                className="popover-layer absolute right-0 top-11 z-30 w-64"
              >
                <div className="popover-layer-inner">
                  <div
                    role="menu"
                    aria-hidden={!pdfMenuOpen}
                    className="rounded-md border border-subtle bg-surface p-2 shadow-float"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      tabIndex={pdfMenuOpen ? 0 : -1}
                      onClick={() => handleDescargarPdf("resumen_ejecutivo")}
                      className="flex w-full items-center justify-between rounded-sm px-3 py-2 text-left text-control font-medium text-heading transition-colors duration-150 hover:bg-page"
                    >
                      <span>Resumen Ejecutivo (gráficos)</span>
                      <span className="font-mono text-small font-semibold text-primary-ink">2 págs</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      tabIndex={pdfMenuOpen ? 0 : -1}
                      onClick={() => handleDescargarPdf(subMenu)}
                      className="flex w-full items-center justify-between rounded-sm px-3 py-2 text-left text-control font-medium text-heading transition-colors duration-150 hover:bg-page"
                    >
                      <span>Reporte detallado ({subMenuLabel})</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      tabIndex={pdfMenuOpen ? 0 : -1}
                      onClick={() => handleDescargarPdf("consolidado")}
                      className="flex w-full items-center justify-between rounded-sm px-3 py-2 text-left text-control font-medium text-heading transition-colors duration-150 hover:bg-page"
                    >
                      <span>Reporte completo (3 vistas)</span>
                      <span className="font-mono text-small text-muted">20 sedes</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </>
        }
      />

      {/* Navegación por pestañas + barra de periodo en una estructura limpia sin wrapping torpe */}
      <div className="flex flex-col gap-3 border-b border-subtle pb-3 xl:flex-row xl:items-center xl:justify-between">
        <SegmentedTabs
          ariaLabel="Submódulos de Facturación"
          value={subMenu}
          onChange={setSubMenu}
          items={[
            { id: "taquilla", label: "Taquilla" },
            { id: "carameleria", label: "Caramelería" },
            { id: "peliculas", label: "Por película" },
          ]}
        />

        {/* Controles de fecha alineados a una sola altura (36px), adaptables a móvil y tablet */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex h-9 max-w-full items-center overflow-x-auto rounded-sm border border-subtle bg-page p-0.5">
            {presets.map((preset) => {
              const isSelected = fechaDesde === preset.desde && fechaHasta === preset.hasta;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setFechaDesde(preset.desde);
                    setFechaHasta(preset.hasta);
                  }}
                  className={`h-full rounded-sm px-3 text-small font-medium transition-colors duration-150 ${
                    isSelected
                      ? "bg-surface font-semibold text-heading ring-1 ring-inset ring-subtle"
                      : "text-muted hover:text-heading"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <CalendarioVenezuelaRange
            fechaDesde={fechaDesde}
            fechaHasta={fechaHasta}
            onChange={(d, h) => {
              setFechaDesde(d);
              setFechaHasta(h);
            }}
          />
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-danger/40 bg-surface px-4 py-3 text-control font-medium text-danger"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void cargarDatos()}
            className="rounded-sm border border-subtle bg-page px-3 py-1 text-small font-semibold text-heading hover:border-primary"
          >
            Reintentar
          </button>
        </div>
      )}

      <CinesLoaderOverlay
        visible={(cargando && !taquilla && !carameleria && !peliculas) || exportandoPdf}
        label={exportandoPdf ? "Generando reporte PDF…" : "Cargando facturación…"}
      />

      {/* Mantener siempre los datos visibles detrás mientras recarga (cero pantalla en blanco) */}
      <div
        className={`min-h-[420px] transition-opacity duration-200 ${
          cargando ? "opacity-55 pointer-events-none" : "opacity-100"
        }`}
      >
        {/* VISTA 1: TAQUILLA */}
          {subMenu === "taquilla" && taquilla && (
            <div key="vista-taquilla" className="space-y-6">
              <FiscalSummaryBand
                insights={taquilla.insights}
                volumenLabel="Boletos facturados"
                operacionLabel="funciones"
                subVista="taquilla"
              />

              <div className="grid items-stretch gap-6 xl:grid-cols-12">
                <div className="xl:col-span-5">
                  <WeekdaySalesStrip
                    dias={taquilla.por_dia_semana}
                    unidadLabel="boletos"
                    titulo="Venta en taquilla por día"
                  />
                </div>
                <div className="xl:col-span-7">
                  <HourlyBillingChart
                    horarios={taquilla.por_horario}
                    unidadLabel="boletos"
                    titulo="Horario de facturación · Taquilla"
                    desgloseTitulo="Top 4 sedes en esta hora"
                    desgloseItems={taquilla.por_tienda.slice(0, 4).map((t) => ({
                      label: t.sede_nombre,
                      sharePct: Number(t.porcentaje_participacion),
                    }))}
                  />
                </div>
              </div>

              <div>
                <TablaTiendasFacturacion
                  tiendas={taquilla.por_tienda}
                  insights={taquilla.insights}
                  volumenCol="Boletos"
                  mostrarOcupacion={true}
                />
              </div>
            </div>
          )}

          {/* VISTA 2: CARAMELERÍA */}
          {subMenu === "carameleria" && carameleria && (
            <div key="vista-carameleria" className="space-y-6">
              <FiscalSummaryBand
                insights={carameleria.insights}
                volumenLabel="Unidades facturadas"
                operacionLabel="tickets"
                subVista="carameleria"
              />

              <div className="grid items-stretch gap-6 xl:grid-cols-12">
                <div className="xl:col-span-5">
                  <WeekdaySalesStrip
                    dias={carameleria.por_dia_semana}
                    unidadLabel="unidades"
                    titulo="Venta en caramelería por día"
                  />
                </div>
                <div className="xl:col-span-7">
                  <HourlyBillingChart
                    horarios={carameleria.por_horario}
                    unidadLabel="unidades"
                    titulo="Horario de facturación · Caramelería"
                    desgloseTitulo="Top 4 SKUs en esta hora"
                    desgloseItems={carameleria.top_productos.slice(0, 4).map((p) => ({
                      label: p.nombre,
                      sharePct: Number(p.porcentaje_participacion),
                    }))}
                  />
                </div>
              </div>

              <div>
                <TablaTiendasFacturacion
                  tiendas={carameleria.por_tienda}
                  insights={carameleria.insights}
                  volumenCol="Unidades"
                  mostrarOcupacion={false}
                />
              </div>

              {carameleria.top_productos.length > 0 && (
                <section className="overflow-hidden rounded-lg border border-subtle bg-surface">
                  <div className="border-b border-subtle px-5 py-4">
                    <h3 className="text-section font-semibold text-heading">
                      Productos más facturados en caramelería
                    </h3>
                    <p className="mt-1 text-small text-muted">
                      Top SKUs VISTA ordenados por facturación Con IVA 16%
                    </p>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-control">
                      <thead className="sticky top-0 z-10">
                        <tr className="border-b border-subtle bg-thead text-small font-medium text-thead-text">
                          <th className="whitespace-nowrap px-4 py-3">Producto / SKU</th>
                          <th className="whitespace-nowrap px-3 py-3 text-right">Tickets</th>
                          <th className="whitespace-nowrap px-3 py-3 text-right">Unidades</th>
                          <th className="whitespace-nowrap px-3 py-3 text-right">Sin IVA ($)</th>
                          <th className="whitespace-nowrap px-3 py-3 text-right">IVA 16% ($)</th>
                          <th className="whitespace-nowrap px-3 py-3 text-right">Con IVA ($)</th>
                          <th className="whitespace-nowrap px-3 py-3 text-right">Total (Bs.)</th>
                          <th className="whitespace-nowrap px-4 py-3 text-right">Participación</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-subtle">
                        {carameleria.top_productos.map((p, idx) => (
                          <tr key={p.sku} className="transition-colors duration-150 hover:bg-page/70">
                            <td className="px-4 py-3">
                              <div className="font-medium text-heading">{p.nombre}</div>
                              <div className="font-mono text-small text-muted">{p.sku}</div>
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-muted">{p.transacciones}</td>
                            <td className="whitespace-nowrap px-3 py-3 text-right font-medium tabular-nums text-heading">
                              {p.unidades.toLocaleString("es-VE")}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-body">
                              {fmtUsd(p.base_sin_iva_usd)}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-muted">
                              {fmtUsd(p.iva_usd)}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums text-heading">
                              {fmtUsd(p.total_con_iva_usd)}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-heading">
                              {fmtBs(p.total_con_iva_bs)}
                            </td>
                            <td className={`whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums ${idx === 0 ? "text-primary-ink" : "text-heading"}`}>
                              {Number(p.porcentaje_participacion).toFixed(1)}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </div>
          )}

          {/* VISTA 3: TAQUILLA POR PELÍCULA */}
          {subMenu === "peliculas" && peliculas && (
            <div key="vista-peliculas" className="space-y-6">
              <FiscalSummaryBand
                insights={peliculas.insights}
                volumenLabel="Boletos vendidos"
                operacionLabel="funciones"
                subVista="peliculas"
                peliculaLider={peliculas.pelicula_lider}
                peliculaLiderPct={peliculas.pelicula_lider_pct}
              />

              <div>
                <FilmRankingBars peliculas={peliculas.peliculas} />
              </div>

              <section className="overflow-hidden rounded-lg border border-subtle bg-surface">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle px-5 py-4">
                  <div>
                    <h3 className="text-section font-semibold text-heading">
                      Detalle fiscal por película
                    </h3>
                    <p className="mt-1 text-small text-muted">
                      {peliculas.total_peliculas} títulos proyectados en el periodo seleccionado
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-pressed={mostrarIvaPeliculas}
                    onClick={() => setMostrarIvaPeliculas((v) => !v)}
                    className={`h-9 rounded-sm border px-3 text-small font-medium transition-colors ${
                      mostrarIvaPeliculas
                        ? "border-primary bg-page text-primary-ink"
                        : "border-subtle bg-surface text-muted hover:border-primary hover:text-heading"
                    }`}
                  >
                    {mostrarIvaPeliculas ? "Ocultar columnas IVA" : "Desglose IVA"}
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-control">
                    <thead className="sticky top-0 z-10">
                      <tr className="border-b border-subtle bg-thead text-small font-medium text-thead-text">
                        <th className="whitespace-nowrap px-4 py-3">Película</th>
                        <th className="whitespace-nowrap px-3 py-3">Formatos</th>
                        <th className="whitespace-nowrap px-3 py-3 text-right">Funciones</th>
                        <th className="whitespace-nowrap px-3 py-3 text-right">Boletos</th>
                        <th className="whitespace-nowrap px-3 py-3 text-right">Ocup.</th>
                        {mostrarIvaPeliculas && <th className="whitespace-nowrap px-3 py-3 text-right">Sin IVA ($)</th>}
                        {mostrarIvaPeliculas && <th className="whitespace-nowrap px-3 py-3 text-right">IVA 16% ($)</th>}
                        <th className="whitespace-nowrap px-3 py-3 text-right">Con IVA ($)</th>
                        <th className="whitespace-nowrap px-3 py-3 text-right">Con IVA (Bs.)</th>
                        <th className="whitespace-nowrap px-4 py-3 text-right">Participación</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-subtle">
                      {peliculas.peliculas.length === 0 ? (
                        <tr>
                          <td colSpan={mostrarIvaPeliculas ? 10 : 8} className="px-4 py-10 text-center text-muted">
                            Sin funciones facturadas para este rango de fechas.
                          </td>
                        </tr>
                      ) : (
                        <>
                          {peliculas.peliculas.map((p, idx) => (
                            <tr key={`${p.pelicula_titulo}-${idx}`} className="transition-colors duration-150 hover:bg-page/70">
                              <td className="min-w-[160px] px-4 py-3">
                                <div className="font-medium text-heading">{p.pelicula_titulo}</div>
                                <div className="text-small text-muted">
                                  {p.sedes_count} sedes
                                  {p.vista_film_code ? (
                                    <span className="ml-2 font-mono">{p.vista_film_code}</span>
                                  ) : null}
                                </div>
                              </td>
                              <td className="px-3 py-3">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {(p.formatos.length > 0 ? p.formatos : ["2D"]).map((fmt) => (
                                    <span
                                      key={fmt}
                                      className={`inline-flex items-center rounded-sm border px-2 py-0.5 text-small whitespace-nowrap ${formatBadgeStyle(fmt)}`}
                                    >
                                      {fmt}
                                    </span>
                                  ))}
                                  {(p.idiomas ?? []).map((lang) => (
                                    <span
                                      key={lang}
                                      className="inline-flex items-center rounded-sm border border-subtle bg-page px-1.5 py-0.5 font-mono text-small text-muted"
                                    >
                                      {lang}
                                    </span>
                                  ))}
                                </div>
                              </td>
                              <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-muted">{p.funciones}</td>
                              <td className="whitespace-nowrap px-3 py-3 text-right font-medium tabular-nums text-heading">
                                {p.boletos_vendidos.toLocaleString("es-VE")}
                              </td>
                              <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-muted">
                                {Number(p.ocupacion_pct).toFixed(1)}%
                              </td>
                              {mostrarIvaPeliculas && (
                                <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-body">
                                  {fmtUsd(p.base_sin_iva_usd)}
                                </td>
                              )}
                              {mostrarIvaPeliculas && (
                                <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-muted">
                                  {fmtUsd(p.iva_usd)}
                                </td>
                              )}
                              <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                                <div className="font-semibold text-heading">{fmtUsd(p.total_con_iva_usd)}</div>
                                {!mostrarIvaPeliculas && (
                                  <div className="text-small text-muted">Base {fmtUsd(p.base_sin_iva_usd)}</div>
                                )}
                              </td>
                              <td className="whitespace-nowrap px-3 py-3 text-right font-medium tabular-nums text-heading">
                                {fmtBs(p.total_con_iva_bs)}
                              </td>
                              <td className={`whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums ${idx === 0 ? "text-primary-ink" : "text-heading"}`}>
                                {Number(p.porcentaje_participacion).toFixed(1)}%
                              </td>
                            </tr>
                          ))}

                          <tr className="border-t-2 border-subtle bg-page font-semibold text-heading">
                            <td className="whitespace-nowrap px-4 py-3" colSpan={2}>
                              Total cartelera ({peliculas.total_peliculas} títulos)
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                              {peliculas.insights.operaciones_totales.toLocaleString("es-VE")}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                              {peliculas.insights.volumen_total.toLocaleString("es-VE")}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                              {Number(peliculas.insights.ocupacion_pct).toFixed(1)}%
                            </td>
                            {mostrarIvaPeliculas && (
                              <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                                {fmtUsd(peliculas.insights.base_sin_iva_usd)}
                              </td>
                            )}
                            {mostrarIvaPeliculas && (
                              <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                                {fmtUsd(peliculas.insights.iva_usd)}
                              </td>
                            )}
                            <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-primary-ink">
                              {fmtUsd(peliculas.insights.total_con_iva_usd)}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                              {fmtBs(peliculas.insights.total_con_iva_bs)}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">100.0%</td>
                          </tr>
                        </>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}
      </div>
    </div>
  );
}
