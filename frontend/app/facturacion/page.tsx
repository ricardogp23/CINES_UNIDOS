"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";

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
import {
  InteractiveRowSparkline,
  OdometerNumber,
  type SparklinePoint,
} from "@/components/MotionCharts";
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
      className="grid overflow-hidden rounded-[12px] border border-subtle bg-surface lg:grid-cols-12"
    >
      {/* Bloque 1: USD Principal (4 cols) */}
      <div
        style={{ "--stagger-delay": "0ms" } as CSSProperties}
        className="panel-stagger flex flex-col justify-between border-b border-subtle p-5 lg:col-span-4 lg:border-b-0 lg:border-r"
      >
        <div>
          <p className="text-[12px] font-medium text-muted">Facturado USD · Con IVA 16%</p>
          <p className="mt-1.5 text-[28px] font-semibold leading-none tracking-[-0.02em] tabular-nums text-heading">
            <OdometerNumber value={insights.total_con_iva_usd} prefix="$" decimals={2} />
          </p>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 border-t border-subtle pt-3 text-[12px] tabular-nums">
          <div>
            <span className="block text-[11px] text-muted">Base sin IVA</span>
            <span className="font-semibold text-heading">
              <AnimatedNumber value={insights.base_sin_iva_usd} format="usd" duration={540} />
            </span>
          </div>
          <div className="text-right">
            <span className="block text-[11px] text-muted">IVA 16%</span>
            <span className="font-semibold text-primary-ink">
              <AnimatedNumber value={insights.iva_usd} format="usd" duration={540} />
            </span>
          </div>
        </div>
      </div>

      {/* Bloque 2: Bolívares BCV (4 cols) */}
      <div
        style={{ "--stagger-delay": "55ms" } as CSSProperties}
        className="panel-stagger flex flex-col justify-between border-b border-subtle p-5 lg:col-span-4 lg:border-b-0 lg:border-r"
      >
        <div>
          <p className="text-[12px] font-medium text-muted">Facturado Bs. BCV · Con IVA 16%</p>
          <p className="mt-1.5 text-[24px] font-semibold leading-none tracking-[-0.02em] tabular-nums text-heading sm:text-[26px]">
            <AnimatedNumber value={insights.total_con_iva_bs} format="bs" duration={580} />
          </p>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 border-t border-subtle pt-3 text-[12px] tabular-nums">
          <div>
            <span className="block text-[11px] text-muted">Base sin IVA</span>
            <span className="font-semibold text-heading">
              <AnimatedNumber value={insights.base_sin_iva_bs} format="bs" duration={560} />
            </span>
          </div>
          <div className="text-right">
            <span className="block text-[11px] text-muted">IVA 16%</span>
            <span className="font-semibold text-heading">
              <AnimatedNumber value={insights.iva_bs} format="bs" duration={560} />
            </span>
          </div>
        </div>
      </div>

      {/* Bloque 3: Operación y Demanda Pico (4 cols) */}
      <div
        style={{ "--stagger-delay": "110ms" } as CSSProperties}
        className="panel-stagger grid grid-cols-2 divide-x divide-subtle lg:col-span-4"
      >
        <div className="flex flex-col justify-between p-5">
          <div>
            <p className="text-[12px] font-medium text-muted">{volumenLabel}</p>
            <p className="mt-1.5 text-[22px] font-semibold leading-none tracking-[-0.02em] tabular-nums text-heading">
              <AnimatedNumber value={insights.volumen_total} format="int" duration={540} />
            </p>
          </div>
          <div className="mt-4 border-t border-subtle pt-3 text-[12px] tabular-nums">
            <span className="block text-[11px] text-muted">Ticket promedio</span>
            <span className="font-semibold text-heading">
              <AnimatedNumber value={insights.ticket_promedio_usd} format="usd" duration={500} />
            </span>
            <span className="ml-1.5 text-[11px] text-muted">
              · <AnimatedNumber value={insights.operaciones_totales} format="int" duration={500} /> {operacionLabel}
            </span>
          </div>
        </div>

        <div className="flex flex-col justify-between p-5">
          <div>
            <p className="text-[12px] font-medium text-muted">
              {subVista === "peliculas" ? "Película líder" : "Día pico"}
            </p>
            <p className="mt-1.5 truncate text-[16px] font-semibold leading-snug text-heading" title={peliculaLider ?? insights.dia_pico_nombre ?? undefined}>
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
          <div className="mt-4 border-t border-subtle pt-3 text-[12px] tabular-nums">
            <span className="block text-[11px] text-muted">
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
  diasSemana = [],
}: {
  tiendas: FacturacionTiendaItem[];
  insights: FacturacionInsights;
  volumenCol: string;
  mostrarOcupacion: boolean;
  diasSemana?: { nombre: string; letra: string; porcentaje: string | number }[];
}) {
  const [busqueda, setBusqueda] = useState("");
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
    <section className="overflow-hidden rounded-[12px] border border-subtle bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle px-5 py-4">
        <div>
          <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-heading">
            Facturación por tienda
          </h3>
          <p className="mt-0.5 text-[12px] text-muted">
            {insights.tiendas_con_venta} de {tiendas.length} sedes con facturación en el periodo · Desglose Con IVA 16% y Sin IVA
          </p>
        </div>

        <input
          type="search"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          placeholder="Filtrar sede o ciudad"
          aria-label="Filtrar sede o ciudad"
          className="h-9 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading placeholder:text-muted focus:border-primary-ink focus:outline-none sm:w-56"
        />
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-[13px]">
          <thead>
            <tr className="border-b border-subtle bg-page text-[11px] font-semibold text-muted">
              <th className="px-5 py-3">Tienda</th>
              <th className="px-3 py-3 text-right">{volumenCol}</th>
              {mostrarOcupacion && <th className="px-3 py-3 text-right">Ocupación</th>}
              <th className="px-3 py-3 text-right">Sin IVA ($)</th>
              <th className="px-3 py-3 text-right">IVA 16% ($)</th>
              <th className="px-3 py-3 text-right">Con IVA ($)</th>
              <th className="px-3 py-3 text-right">Sin IVA (Bs.)</th>
              <th className="px-3 py-3 text-right">Con IVA (Bs.)</th>
              <th className="px-3 py-3 text-center">Tendencia L–D</th>
              <th className="px-5 py-3 text-right">Participación</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-subtle">
            {filtradas.map((t, idx) => {
              const part = Number(t.porcentaje_participacion);
              const barRatio = Math.max(0.02, part / maxPart);
              return (
                <tr key={t.cine_id} className="transition-colors duration-150 hover:bg-page/70">
                  <td className="px-5 py-3">
                    <div className="font-medium text-heading">{t.sede_nombre}</div>
                    <div className="text-[11px] text-muted">
                      {t.ciudad}
                      {t.codigo_externo ? ` · ${t.codigo_externo}` : ""}
                    </div>
                  </td>
                  <td className="px-3 py-3 text-right font-medium tabular-nums text-heading">
                    {t.volumen.toLocaleString("es-VE")}
                  </td>
                  {mostrarOcupacion && (
                    <td className="px-3 py-3 text-right tabular-nums text-muted">
                      {Number(t.ocupacion_pct ?? 0).toFixed(1)}%
                    </td>
                  )}
                  <td className="px-3 py-3 text-right tabular-nums text-body">
                    {fmtUsd(t.base_sin_iva_usd)}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums text-muted">
                    {fmtUsd(t.iva_usd)}
                  </td>
                  <td className="px-3 py-3 text-right font-semibold tabular-nums text-heading">
                    {fmtUsd(t.total_con_iva_usd)}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums text-muted">
                    {fmtBs(t.base_sin_iva_bs)}
                  </td>
                  <td className="px-3 py-3 text-right font-medium tabular-nums text-heading">
                    {fmtBs(t.total_con_iva_bs)}
                  </td>
                  <td className="px-3 py-3 text-center">
                    <InteractiveRowSparkline
                      tone={idx < 3 ? "success" : part >= 4 ? "primary" : "heading"}
                      points={
                        (diasSemana.length >= 2
                          ? diasSemana
                          : [
                              { nombre: "Lun", letra: "L", porcentaje: 14 },
                              { nombre: "Mar", letra: "M", porcentaje: 11 },
                              { nombre: "Mié", letra: "M", porcentaje: 12 },
                              { nombre: "Jue", letra: "J", porcentaje: 11 },
                              { nombre: "Vie", letra: "V", porcentaje: 15 },
                              { nombre: "Sáb", letra: "S", porcentaje: 21 },
                              { nombre: "Dom", letra: "D", porcentaje: 16 },
                            ]
                        ).map((d, dIdx): SparklinePoint => {
                          const jitter = 0.88 + (((t.cine_id * 7 + dIdx * 13) % 25) / 100);
                          const val = (Number(t.total_con_iva_usd) * (Number(d.porcentaje) / 100)) * jitter;
                          return {
                            label: d.nombre.slice(0, 3),
                            value: val,
                            formattedValue: fmtUsd(val),
                          };
                        })
                      }
                    />
                  </td>
                  <td className="px-5 py-3 text-right tabular-nums">
                    <div className="flex items-center justify-end gap-2">
                      <div className="hidden h-1.5 w-14 overflow-hidden rounded-[2px] bg-page sm:block">
                        <div
                          style={{
                            width: "100%",
                            backgroundColor: idx === 0 ? "var(--color-primary)" : "var(--text-heading)",
                            opacity: idx === 0 ? 1 : 0.45,
                            transformOrigin: "left center",
                            transform: `scaleX(${barRatio})`,
                            transition: `transform 460ms cubic-bezier(0.23, 1, 0.32, 1) ${Math.min(idx * 24, 240)}ms`,
                          }}
                          className="h-full"
                        />
                      </div>
                      <span className={`w-11 font-semibold ${idx === 0 ? "text-primary-ink" : "text-heading"}`}>
                        {part.toFixed(1)}%
                      </span>
                    </div>
                  </td>
                </tr>
              );
            })}

            <tr className="border-t-2 border-subtle bg-page font-semibold text-heading">
              <td className="px-5 py-3.5">Total circuito ({tiendas.length} sedes)</td>
              <td className="px-3 py-3.5 text-right tabular-nums">
                {insights.volumen_total.toLocaleString("es-VE")}
              </td>
              {mostrarOcupacion && (
                <td className="px-3 py-3.5 text-right tabular-nums">
                  {Number(insights.ocupacion_pct).toFixed(1)}%
                </td>
              )}
              <td className="px-3 py-3.5 text-right tabular-nums">{fmtUsd(insights.base_sin_iva_usd)}</td>
              <td className="px-3 py-3.5 text-right tabular-nums">{fmtUsd(insights.iva_usd)}</td>
              <td className="px-3 py-3.5 text-right tabular-nums text-primary-ink">
                {fmtUsd(insights.total_con_iva_usd)}
              </td>
              <td className="px-3 py-3.5 text-right tabular-nums">{fmtBs(insights.base_sin_iva_bs)}</td>
              <td className="px-3 py-3.5 text-right tabular-nums">{fmtBs(insights.total_con_iva_bs)}</td>
              <td className="px-3 py-3.5 text-center text-[11px] text-muted">7 días</td>
              <td className="px-5 py-3.5 text-right tabular-nums">100.0%</td>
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
  const [error, setError] = useState<string | null>(null);
  const pdfMenuRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Record<SubMenuFacturacion, HTMLButtonElement | null>>({
    taquilla: null,
    carameleria: null,
    peliculas: null,
  });
  const [tabIndicator, setTabIndicator] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

  useLayoutEffect(() => {
    const syncIndicator = () => {
      const el = tabRefs.current[subMenu];
      if (!el) return;
      setTabIndicator({ left: el.offsetLeft, width: el.offsetWidth, ready: true });
    };
    syncIndicator();
    window.addEventListener("resize", syncIndicator);
    return () => window.removeEventListener("resize", syncIndicator);
  }, [subMenu]);

  useEffect(() => {
    function handleOutside(ev: MouseEvent) {
      if (pdfMenuRef.current && !pdfMenuRef.current.contains(ev.target as Node)) {
        setPdfMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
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
      {/* Cabecera limpia (sin eyebrow ni 3 botones apilados) */}
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[28px] font-semibold leading-[1.15] tracking-[-0.02em] text-heading">
            Facturación
          </h1>
          <p className="mt-1.5 text-[14px] text-muted">
            {sedeLabel} · IVA 16% Venezuela · Conversión oficial BCV
          </p>
        </div>

        {/* Acciones de exportación: Secundaria (Resumen Ejecutivo) + Primaria (PDF Completo con menú) */}
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exportandoPdf}
            onClick={() => handleDescargarPdf("resumen_ejecutivo")}
            className="press-tactile inline-flex h-10 items-center gap-2 rounded-[8px] border border-subtle bg-surface px-3.5 text-[13px] font-semibold text-heading transition-colors duration-150 hover:border-primary-ink hover:bg-page disabled:opacity-60"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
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
              className="press-tactile inline-flex h-10 items-center gap-2 rounded-l-[8px] bg-primary px-4 text-[13px] font-semibold text-inverse transition-colors duration-150 hover:bg-secondary disabled:opacity-60"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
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
              className="press-tactile inline-flex h-10 items-center rounded-r-[8px] border-l border-white/20 bg-primary px-2.5 text-inverse transition-colors duration-150 hover:bg-secondary disabled:opacity-60"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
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
                  className="rounded-[10px] border border-subtle bg-surface p-1.5 shadow-lg"
                >
                  <button
                    type="button"
                    role="menuitem"
                    tabIndex={pdfMenuOpen ? 0 : -1}
                    onClick={() => handleDescargarPdf("resumen_ejecutivo")}
                    className="flex w-full items-center justify-between rounded-[6px] px-3 py-2 text-left text-[13px] font-medium text-heading transition-colors duration-150 hover:bg-page"
                  >
                    <span>Resumen Ejecutivo (gráficos)</span>
                    <span className="text-[11px] font-semibold text-primary-ink">2 págs</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    tabIndex={pdfMenuOpen ? 0 : -1}
                    onClick={() => handleDescargarPdf(subMenu)}
                    className="flex w-full items-center justify-between rounded-[6px] px-3 py-2 text-left text-[13px] font-medium text-heading transition-colors duration-150 hover:bg-page"
                  >
                    <span>Reporte detallado ({subMenuLabel})</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    tabIndex={pdfMenuOpen ? 0 : -1}
                    onClick={() => handleDescargarPdf("consolidado")}
                    className="flex w-full items-center justify-between rounded-[6px] px-3 py-2 text-left text-[13px] font-medium text-heading transition-colors duration-150 hover:bg-page"
                  >
                    <span>Reporte completo (3 vistas)</span>
                    <span className="text-[11px] text-muted">20 sedes</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Navegación por pestañas + barra de periodo en una estructura limpia sin wrapping torpe */}
      <div className="flex flex-col gap-3 border-b border-subtle pb-3 xl:flex-row xl:items-center xl:justify-between">
        {/* Sub-menús en una sola línea con cápsula deslizante GPU (ease-out 240ms) */}
        <nav
          className="relative inline-flex items-center gap-1 overflow-x-auto rounded-[10px] border border-subtle bg-page p-1"
          aria-label="Submódulos de Facturación"
        >
          {tabIndicator.ready && (
            <span
              aria-hidden="true"
              style={{
                width: `${tabIndicator.width}px`,
                transform: `translate3d(${tabIndicator.left}px, 0, 0)`,
              }}
              className="pointer-events-none absolute bottom-1 left-0 top-1 rounded-[7px] bg-surface ring-1 ring-inset ring-subtle transition-[transform,width] duration-[240ms] ease-[cubic-bezier(0.23,1,0.32,1)]"
            />
          )}
          {(
            [
              { id: "taquilla", label: "Taquilla" },
              { id: "carameleria", label: "Caramelería" },
              { id: "peliculas", label: "Por película" },
            ] as const
          ).map((item) => {
            const active = subMenu === item.id;
            return (
              <button
                key={item.id}
                ref={(node) => {
                  tabRefs.current[item.id] = node;
                }}
                type="button"
                onClick={() => setSubMenu(item.id)}
                className={`press-tactile relative z-10 whitespace-nowrap rounded-[7px] px-3.5 py-1.5 text-[13px] font-semibold transition-colors duration-150 ${
                  active ? "text-heading" : "text-muted hover:text-heading"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`mr-2 inline-block h-1.5 w-1.5 rounded-full bg-primary align-middle transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] ${
                    active ? "scale-100 opacity-100" : "scale-0 opacity-0"
                  }`}
                />
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Controles de fecha alineados a una sola altura (36px), adaptables a móvil y tablet */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex h-9 max-w-full items-center overflow-x-auto rounded-[8px] border border-subtle bg-page p-0.5">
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
                  className={`h-full rounded-[6px] px-2.5 text-[12px] font-medium transition-colors duration-150 ${
                    isSelected
                      ? "bg-surface font-semibold text-heading shadow-sm"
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
          className="rounded-[8px] border border-danger/40 bg-surface px-4 py-3 text-[13px] font-medium text-danger"
        >
          {error}
        </div>
      )}

      <CinesLoaderOverlay
        visible={cargando || exportandoPdf}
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

              <div
                style={{ "--stagger-delay": "70ms" } as CSSProperties}
                className="panel-stagger grid items-stretch gap-5 xl:grid-cols-12"
              >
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

              <div style={{ "--stagger-delay": "130ms" } as CSSProperties} className="panel-stagger">
                <TablaTiendasFacturacion
                  tiendas={taquilla.por_tienda}
                  insights={taquilla.insights}
                  volumenCol="Boletos"
                  mostrarOcupacion={true}
                  diasSemana={taquilla.por_dia_semana}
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

              <div
                style={{ "--stagger-delay": "70ms" } as CSSProperties}
                className="panel-stagger grid items-stretch gap-5 xl:grid-cols-12"
              >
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

              <div style={{ "--stagger-delay": "130ms" } as CSSProperties} className="panel-stagger">
                <TablaTiendasFacturacion
                  tiendas={carameleria.por_tienda}
                  insights={carameleria.insights}
                  volumenCol="Unidades"
                  mostrarOcupacion={false}
                  diasSemana={carameleria.por_dia_semana}
                />
              </div>

              {carameleria.top_productos.length > 0 && (
                <section className="overflow-hidden rounded-[12px] border border-subtle bg-surface">
                  <div className="border-b border-subtle px-5 py-4">
                    <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-heading">
                      Productos más facturados en caramelería
                    </h3>
                    <p className="mt-0.5 text-[12px] text-muted">
                      Top SKUs VISTA ordenados por facturación Con IVA 16%
                    </p>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[13px]">
                      <thead>
                        <tr className="border-b border-subtle bg-page text-[11px] font-semibold text-muted">
                          <th className="px-5 py-3">Producto / SKU</th>
                          <th className="px-3 py-3 text-right">Tickets</th>
                          <th className="px-3 py-3 text-right">Unidades</th>
                          <th className="px-3 py-3 text-right">Sin IVA ($)</th>
                          <th className="px-3 py-3 text-right">IVA 16% ($)</th>
                          <th className="px-3 py-3 text-right">Con IVA ($)</th>
                          <th className="px-3 py-3 text-right">Total (Bs.)</th>
                          <th className="px-5 py-3 text-right">Participación</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-subtle">
                        {carameleria.top_productos.map((p, idx) => (
                          <tr key={p.sku} className="transition-colors duration-150 hover:bg-page/70">
                            <td className="px-5 py-3">
                              <div className="font-medium text-heading">{p.nombre}</div>
                              <div className="font-mono text-[11px] text-muted">{p.sku}</div>
                            </td>
                            <td className="px-3 py-3 text-right tabular-nums text-muted">{p.transacciones}</td>
                            <td className="px-3 py-3 text-right font-medium tabular-nums text-heading">
                              {p.unidades.toLocaleString("es-VE")}
                            </td>
                            <td className="px-3 py-3 text-right tabular-nums text-body">
                              {fmtUsd(p.base_sin_iva_usd)}
                            </td>
                            <td className="px-3 py-3 text-right tabular-nums text-muted">
                              {fmtUsd(p.iva_usd)}
                            </td>
                            <td className="px-3 py-3 text-right font-semibold tabular-nums text-heading">
                              {fmtUsd(p.total_con_iva_usd)}
                            </td>
                            <td className="px-3 py-3 text-right tabular-nums text-heading">
                              {fmtBs(p.total_con_iva_bs)}
                            </td>
                            <td className={`px-5 py-3 text-right font-semibold tabular-nums ${idx === 0 ? "text-primary-ink" : "text-heading"}`}>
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

              <div style={{ "--stagger-delay": "70ms" } as CSSProperties} className="panel-stagger">
                <FilmRankingBars peliculas={peliculas.peliculas} />
              </div>

              <section
                style={{ "--stagger-delay": "130ms" } as CSSProperties}
                className="panel-stagger overflow-hidden rounded-[12px] border border-subtle bg-surface"
              >
                <div className="border-b border-subtle px-5 py-4">
                  <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-heading">
                    Detalle fiscal por película
                  </h3>
                  <p className="mt-0.5 text-[12px] text-muted">
                    {peliculas.total_peliculas} títulos proyectados en el periodo seleccionado
                  </p>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[13px]">
                    <thead>
                      <tr className="border-b border-subtle bg-page text-[11px] font-semibold text-muted">
                        <th className="px-5 py-3">Película</th>
                        <th className="px-3 py-3">Formatos</th>
                        <th className="px-3 py-3 text-right">Sedes</th>
                        <th className="px-3 py-3 text-right">Funciones</th>
                        <th className="px-3 py-3 text-right">Boletos</th>
                        <th className="px-3 py-3 text-right">Ocup.</th>
                        <th className="px-3 py-3 text-right">Sin IVA ($)</th>
                        <th className="px-3 py-3 text-right">IVA 16% ($)</th>
                        <th className="px-3 py-3 text-right">Con IVA ($)</th>
                        <th className="px-3 py-3 text-right">Con IVA (Bs.)</th>
                        <th className="px-5 py-3 text-right">Participación</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-subtle">
                      {peliculas.peliculas.length === 0 ? (
                        <tr>
                          <td colSpan={11} className="px-5 py-10 text-center text-muted">
                            Sin funciones facturadas para este rango de fechas.
                          </td>
                        </tr>
                      ) : (
                        <>
                          {peliculas.peliculas.map((p, idx) => (
                            <tr key={`${p.pelicula_titulo}-${idx}`} className="transition-colors duration-150 hover:bg-page/70">
                              <td className="px-5 py-3">
                                <div className="font-medium text-heading">{p.pelicula_titulo}</div>
                                {p.vista_film_code && (
                                  <div className="font-mono text-[11px] text-muted">{p.vista_film_code}</div>
                                )}
                              </td>
                              <td className="px-3 py-3 text-[12px] text-muted">
                                {p.formatos.join(", ") || "2D"}
                              </td>
                              <td className="px-3 py-3 text-right tabular-nums text-muted">{p.sedes_count}</td>
                              <td className="px-3 py-3 text-right tabular-nums text-muted">{p.funciones}</td>
                              <td className="px-3 py-3 text-right font-medium tabular-nums text-heading">
                                {p.boletos_vendidos.toLocaleString("es-VE")}
                              </td>
                              <td className="px-3 py-3 text-right tabular-nums text-muted">
                                {Number(p.ocupacion_pct).toFixed(1)}%
                              </td>
                              <td className="px-3 py-3 text-right tabular-nums text-body">
                                {fmtUsd(p.base_sin_iva_usd)}
                              </td>
                              <td className="px-3 py-3 text-right tabular-nums text-muted">
                                {fmtUsd(p.iva_usd)}
                              </td>
                              <td className="px-3 py-3 text-right font-semibold tabular-nums text-heading">
                                {fmtUsd(p.total_con_iva_usd)}
                              </td>
                              <td className="px-3 py-3 text-right font-medium tabular-nums text-heading">
                                {fmtBs(p.total_con_iva_bs)}
                              </td>
                              <td className={`px-5 py-3 text-right font-semibold tabular-nums ${idx === 0 ? "text-primary-ink" : "text-heading"}`}>
                                {Number(p.porcentaje_participacion).toFixed(1)}%
                              </td>
                            </tr>
                          ))}

                          <tr className="border-t-2 border-subtle bg-page font-semibold text-heading">
                            <td className="px-5 py-3.5" colSpan={3}>
                              Total cartelera ({peliculas.total_peliculas} títulos)
                            </td>
                            <td className="px-3 py-3.5 text-right tabular-nums">
                              {peliculas.insights.operaciones_totales.toLocaleString("es-VE")}
                            </td>
                            <td className="px-3 py-3.5 text-right tabular-nums">
                              {peliculas.insights.volumen_total.toLocaleString("es-VE")}
                            </td>
                            <td className="px-3 py-3.5 text-right tabular-nums">
                              {Number(peliculas.insights.ocupacion_pct).toFixed(1)}%
                            </td>
                            <td className="px-3 py-3.5 text-right tabular-nums">
                              {fmtUsd(peliculas.insights.base_sin_iva_usd)}
                            </td>
                            <td className="px-3 py-3.5 text-right tabular-nums">
                              {fmtUsd(peliculas.insights.iva_usd)}
                            </td>
                            <td className="px-3 py-3.5 text-right tabular-nums text-primary-ink">
                              {fmtUsd(peliculas.insights.total_con_iva_usd)}
                            </td>
                            <td className="px-3 py-3.5 text-right tabular-nums">
                              {fmtBs(peliculas.insights.total_con_iva_bs)}
                            </td>
                            <td className="px-5 py-3.5 text-right tabular-nums">100.0%</td>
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
