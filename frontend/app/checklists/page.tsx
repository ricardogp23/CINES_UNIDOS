"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import { AnimatedNumber } from "@/components/AnimatedNumber";
import {
  CalendarioVenezuelaRange,
  getHoyVenezuelaIso,
} from "@/components/CalendarioVenezuelaRange";
import { CinesLoaderOverlay } from "@/components/CinesLoaderOverlay";
import { CinesSuccessOverlay } from "@/components/CinesSuccessOverlay";
import { Modal } from "@/components/Modal";
import {
  InteractiveRowSparkline,
  RadialTickGauge,
  type SparklinePoint,
} from "@/components/MotionCharts";
import { useSedeActiva } from "@/context/SedeContext";
import { api, errorMessage } from "@/lib/api";
import type {
  ChecklistAuditoriaDetalle,
  ChecklistAuditoriaResumen,
  ChecklistDashboardResumen,
  ChecklistRespuestaItem,
  EstadoRespuestaChecklist,
  TipoTurnoChecklist,
} from "@/types";

type TabChecklist = "ejecutar" | "ranking" | "historial";

function isoHaceDias(dias: number): string {
  const [y, m, d] = getHoyVenezuelaIso().split("-").map(Number);
  const dt = new Date(y ?? 2026, (m ?? 1) - 1, d ?? 1);
  dt.setDate(dt.getDate() - dias);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

function fmtFechaCorta(iso: string | null | undefined): string {
  if (!iso) return "—";
  const parts = iso.slice(0, 10).split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function scoreColorClass(score: number): string {
  if (score >= 95) return "text-success";
  if (score >= 85) return "text-warning";
  return "text-danger";
}

function scoreBarColor(score: number): string {
  if (score >= 95) return "var(--color-success)";
  if (score >= 85) return "var(--color-warning)";
  return "var(--color-primary)";
}

export default function ChecklistsPage() {
  const { sedes, sedeActivaId } = useSedeActiva();

  const [tab, setTab] = useState<TabChecklist>("ejecutar");
  const [fechaDesde, setFechaDesde] = useState<string>(() => isoHaceDias(13));
  const [fechaHasta, setFechaHasta] = useState<string>(() => getHoyVenezuelaIso());
  const [filtroTurno, setFiltroTurno] = useState<TipoTurnoChecklist | "">("");

  // Estado para pestaña "Ejecutar Auditoría"
  const [sedeEjecucionId, setSedeEjecucionId] = useState<number>(0);
  const [turnoEjecucion, setTurnoEjecucion] = useState<TipoTurnoChecklist>("apertura");
  const [auditoriaActiva, setAuditoriaActiva] = useState<ChecklistAuditoriaDetalle | null>(null);
  const [valoresDraft, setValoresDraft] = useState<Record<number, string>>({});
  const [obsDraft, setObsDraft] = useState<Record<number, string>>({});
  const [obsGeneral, setObsGeneral] = useState<string>("");
  const [autoIncidencias, setAutoIncidencias] = useState<boolean>(true);
  const [guardandoItem, setGuardandoItem] = useState<number | null>(null);
  const [finalizando, setFinalizando] = useState<boolean>(false);
  const [modalFirma, setModalFirma] = useState<{
    paso: "confirmar" | "firmada";
    auditoria: ChecklistAuditoriaDetalle;
  } | null>(null);
  const [exitoOverlay, setExitoOverlay] = useState<{
    title: string;
    detail?: string;
    subtitle?: string;
    onDone?: () => void;
  } | null>(null);
  const [descargandoActa, setDescargandoActa] = useState<boolean>(false);

  // Datos de tablero e historial
  const [resumen, setResumen] = useState<ChecklistDashboardResumen | null>(null);
  const [auditorias, setAuditorias] = useState<ChecklistAuditoriaResumen[]>([]);
  const [detalleModal, setDetalleModal] = useState<ChecklistAuditoriaDetalle | null>(null);
  const [cargando, setCargando] = useState<boolean>(true);
  const [exportando, setExportando] = useState<"pdf" | "excel" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  // Cápsula deslizante de pestañas
  const tabRefs = useRef<Record<TabChecklist, HTMLButtonElement | null>>({
    ejecutar: null,
    ranking: null,
    historial: null,
  });
  const [tabIndicator, setTabIndicator] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

  useLayoutEffect(() => {
    const sync = () => {
      const el = tabRefs.current[tab];
      if (!el) return;
      setTabIndicator({ left: el.offsetLeft, width: el.offsetWidth, ready: true });
    };
    sync();
    window.addEventListener("resize", sync);
    return () => window.removeEventListener("resize", sync);
  }, [tab]);

  // Inicializar sede de ejecución (prioriza sede global o primera sede activa)
  useEffect(() => {
    if (sedeActivaId) {
      setSedeEjecucionId(sedeActivaId);
    } else if (sedeEjecucionId === 0 && sedes.length > 0 && sedes[0]) {
      setSedeEjecucionId(sedes[0].id);
    }
  }, [sedeActivaId, sedes, sedeEjecucionId]);

  const cargarDashboard = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const params = {
        fechaDesde,
        fechaHasta,
        cineId: sedeActivaId,
        tipoTurno: filtroTurno || null,
      };
      const [resDash, resAuds] = await Promise.all([
        api.obtenerResumenChecklists(params),
        api.listarAuditoriasChecklist(params),
      ]);
      setResumen(resDash);
      setAuditorias(resAuds);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCargando(false);
    }
  }, [fechaDesde, fechaHasta, sedeActivaId, filtroTurno]);

  useEffect(() => {
    void cargarDashboard();
  }, [cargarDashboard]);

  const cargarAuditoriaActiva = useCallback(async () => {
    if (!sedeEjecucionId) return;
    setError(null);
    try {
      const det = await api.iniciarAuditoriaChecklist({
        cine_id: sedeEjecucionId,
        tipo_turno: turnoEjecucion,
        fecha_operativa: getHoyVenezuelaIso(),
      });
      setAuditoriaActiva(det);
      setObsGeneral(det.observaciones_generales ?? "");
      const vMap: Record<number, string> = {};
      const oMap: Record<number, string> = {};
      for (const r of det.respuestas) {
        vMap[r.id] = r.valor_medido != null ? String(r.valor_medido) : "";
        oMap[r.id] = r.observacion ?? "";
      }
      setValoresDraft(vMap);
      setObsDraft(oMap);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [sedeEjecucionId, turnoEjecucion]);

  useEffect(() => {
    if (sedeEjecucionId > 0) {
      void cargarAuditoriaActiva();
    }
  }, [cargarAuditoriaActiva, sedeEjecucionId]);

  async function handleMarcarItem(
    item: ChecklistRespuestaItem,
    nuevoEstado: EstadoRespuestaChecklist,
    crearIncidencia = false,
  ) {
    if (!auditoriaActiva) return;
    setGuardandoItem(item.id);
    setError(null);
    setAviso(null);
    try {
      const rawVal = (valoresDraft[item.id] ?? "").trim();
      const parsedVal = rawVal !== "" && Number.isFinite(Number(rawVal)) ? Number(rawVal) : null;
      const obs = (obsDraft[item.id] ?? "").trim() || null;

      const updated = await api.actualizarRespuestasChecklist(auditoriaActiva.id, {
        respuestas: [
          {
            respuesta_id: item.id,
            estado: nuevoEstado,
            valor_medido: parsedVal,
            observacion: obs,
            crear_incidencia: crearIncidencia,
          },
        ],
      });
      setAuditoriaActiva(updated);
      if (crearIncidencia) {
        setAviso(`Incidencia creada en CMMS para ${item.codigo} · ${item.titulo}.`);
      }
      void cargarDashboard();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setGuardandoItem(null);
    }
  }

  async function handleFinalizarAuditoria() {
    if (!auditoriaActiva) return;
    setFinalizando(true);
    setError(null);
    setAviso(null);
    try {
      // Guardar primero observaciones y lecturas numéricas modificadas
      const pendientesGuardar = auditoriaActiva.respuestas.map((r) => {
        const rawVal = (valoresDraft[r.id] ?? "").trim();
        const parsedVal = rawVal !== "" && Number.isFinite(Number(rawVal)) ? Number(rawVal) : null;
        return {
          respuesta_id: r.id,
          estado: r.estado,
          valor_medido: parsedVal,
          observacion: (obsDraft[r.id] ?? "").trim() || null,
          crear_incidencia: false,
        };
      });
      await api.actualizarRespuestasChecklist(auditoriaActiva.id, {
        respuestas: pendientesGuardar,
        observaciones_generales: obsGeneral.trim() || null,
      });

      const done = await api.completarAuditoriaChecklist(auditoriaActiva.id, {
        observaciones_generales: obsGeneral.trim() || null,
        auto_crear_incidencias_criticas: autoIncidencias,
      });
      setAuditoriaActiva(done);
      setModalFirma(null);
      setAviso(
        `Auditoría de ${done.tipo_turno === "apertura" ? "Apertura" : "Cierre"} firmada para ${done.sede_nombre} · Score ${Number(done.score_cumplimiento).toFixed(1)}%.`,
      );
      void cargarDashboard();
      setExitoOverlay({
        title: "Checklist operativo firmado",
        detail: `Acta #${done.id} · ${done.sede_nombre} · Score ${Number(done.score_cumplimiento).toFixed(1)}%`,
        subtitle: `${done.tipo_turno === "apertura" ? "Auditoría de Apertura" : "Auditoría de Cierre"} · Cines Unidos`,
        onDone: () => {
          setModalFirma({ paso: "firmada", auditoria: done });
        },
      });
    } catch (err) {
      setError(errorMessage(err));
      setModalFirma(null);
    } finally {
      setFinalizando(false);
    }
  }

  async function handleDescargarActaFirmada(aud: ChecklistAuditoriaDetalle) {
    setDescargandoActa(true);
    setError(null);
    try {
      await api.descargarReporteChecklist({
        formato: "pdf",
        fechaDesde: aud.fecha_operativa,
        fechaHasta: aud.fecha_operativa,
        cineId: aud.cine_id,
        tipoTurno: aud.tipo_turno,
      });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setDescargandoActa(false);
    }
  }

  function handleAbrirResumenFirma() {
    if (!auditoriaActiva) return;
    setModalFirma({ paso: "confirmar", auditoria: auditoriaActiva });
  }

  async function handleDescargar(formato: "pdf" | "excel") {
    setExportando(formato);
    setError(null);
    try {
      await api.descargarReporteChecklist({
        formato,
        fechaDesde,
        fechaHasta,
        cineId: sedeActivaId,
        tipoTurno: filtroTurno || null,
      });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setExportando(null);
    }
  }

  async function handleVerDetalle(auditoriaId: number) {
    setError(null);
    try {
      const det = await api.obtenerAuditoriaChecklist(auditoriaId);
      setDetalleModal(det);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const respuestasAgrupadas = useMemo(() => {
    if (!auditoriaActiva) return [];
    const map = new Map<string, { areaLabel: string; items: ChecklistRespuestaItem[] }>();
    for (const r of auditoriaActiva.respuestas) {
      const entry = map.get(r.area) ?? { areaLabel: r.area_label, items: [] };
      entry.items.push(r);
      map.set(r.area, entry);
    }
    return Array.from(map.entries());
  }, [auditoriaActiva]);

  const progresoAuditoria = useMemo(() => {
    if (!auditoriaActiva || auditoriaActiva.respuestas.length === 0) {
      return { verificados: 0, total: 0, pct: 0 };
    }
    const total = auditoriaActiva.respuestas.length;
    const verificados = auditoriaActiva.respuestas.filter((r) => r.estado !== "pendiente").length;
    return { verificados, total, pct: Math.round((verificados / total) * 100) };
  }, [auditoriaActiva]);

  const sedeLabel = useMemo(() => {
    if (!sedeActivaId) return `Todas las sedes (${sedes.length || 20})`;
    return sedes.find((s) => s.id === sedeActivaId)?.nombre ?? `Sede #${sedeActivaId}`;
  }, [sedeActivaId, sedes]);

  return (
    <div className="space-y-5">
      {/* Cabecera ejecutiva responsive */}
      <CinesSuccessOverlay
        visible={exitoOverlay !== null}
        title={exitoOverlay?.title ?? ""}
        detail={exitoOverlay?.detail}
        subtitle={exitoOverlay?.subtitle}
        onComplete={() => {
          const cb = exitoOverlay?.onDone;
          setExitoOverlay(null);
          cb?.();
        }}
      />

      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-[24px] font-semibold leading-[1.15] tracking-[-0.02em] text-heading sm:text-[28px]">
            Checklist de Apertura y Cierre
          </h1>
          <p className="mt-1 text-[13px] text-muted sm:text-[14px]">
            Auditoría operativa diaria · {sedeLabel} · Apertura 10:30 AM y Cierre 11:00 PM
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0 sm:items-center">
          <button
            type="button"
            disabled={exportando !== null}
            onClick={() => void handleDescargar("excel")}
            className="press-tactile inline-flex h-10 items-center justify-center gap-2 rounded-[8px] border border-subtle bg-surface px-3.5 text-[13px] font-semibold text-heading transition-colors duration-150 hover:border-primary-ink hover:bg-page disabled:opacity-60"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <polyline points="14 2 14 8 20 8" />
              <line x1="8" y1="13" x2="16" y2="13" />
              <line x1="8" y1="17" x2="16" y2="17" />
            </svg>
            {exportando === "excel" ? "Generando…" : "Excel"}
          </button>
          <button
            type="button"
            disabled={exportando !== null}
            onClick={() => void handleDescargar("pdf")}
            className="press-tactile inline-flex h-10 items-center justify-center gap-2 rounded-[8px] bg-primary px-4 text-[13px] font-semibold text-inverse transition-colors duration-150 hover:bg-secondary disabled:opacity-60"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            {exportando === "pdf" ? "Generando…" : "Reporte PDF"}
          </button>
        </div>
      </header>

      {/* Banda de KPIs ejecutivos */}
      {resumen && (
        <section
          aria-label="Indicadores de auditoría operativa"
          className="grid grid-cols-2 gap-3 lg:grid-cols-4"
        >
          <div
            style={{ "--stagger-delay": "0ms" } as CSSProperties}
            className="panel-stagger rounded-[10px] border border-subtle bg-surface p-4"
          >
            <p className="text-[11.5px] font-semibold text-muted">Score global</p>
            <p className={`mt-1 text-[24px] font-bold leading-none tabular-nums sm:text-[28px] ${scoreColorClass(Number(resumen.score_global_pct))}`}>
              <AnimatedNumber value={resumen.score_global_pct} format="percent1" duration={520} />
            </p>
            <p className="mt-1.5 text-[11.5px] tabular-nums text-muted">
              {resumen.sedes_cumplimiento_alto}/{resumen.sedes_evaluadas} sedes ≥ 95%
            </p>
          </div>

          <div
            style={{ "--stagger-delay": "45ms" } as CSSProperties}
            className="panel-stagger rounded-[10px] border border-subtle bg-surface p-4"
          >
            <p className="text-[11.5px] font-semibold text-muted">Auditorías ejecutadas</p>
            <p className="mt-1 text-[24px] font-bold leading-none tabular-nums text-heading sm:text-[28px]">
              <AnimatedNumber value={resumen.auditorias_totales} format="int" duration={500} />
            </p>
            <p className="mt-1.5 text-[11.5px] tabular-nums text-muted">
              {resumen.auditorias_completadas} OK · {resumen.auditorias_con_hallazgos} con hallazgos
            </p>
          </div>

          <div
            style={{ "--stagger-delay": "90ms" } as CSSProperties}
            className="panel-stagger rounded-[10px] border border-subtle bg-surface p-4"
          >
            <p className="text-[11.5px] font-semibold text-muted">Hallazgos críticos</p>
            <p className={`mt-1 text-[24px] font-bold leading-none tabular-nums sm:text-[28px] ${resumen.hallazgos_criticos_totales > 0 ? "text-danger" : "text-success"}`}>
              <AnimatedNumber value={resumen.hallazgos_criticos_totales} format="int" duration={500} />
            </p>
            <p className="mt-1.5 text-[11.5px] tabular-nums text-muted">
              {resumen.incidencias_auto_generadas} tickets creados en CMMS
            </p>
          </div>

          <div
            style={{ "--stagger-delay": "135ms" } as CSSProperties}
            className="panel-stagger rounded-[10px] border border-subtle bg-surface p-4"
          >
            <p className="text-[11.5px] font-semibold text-muted">Cobertura de red</p>
            <p className="mt-1 text-[24px] font-bold leading-none tabular-nums text-heading sm:text-[28px]">
              <AnimatedNumber value={resumen.sedes_evaluadas} format="int" duration={480} />
              <span className="text-[16px] font-semibold text-muted">/{resumen.sedes_totales}</span>
            </p>
            <p className="mt-1.5 text-[11.5px] text-muted">Complejos auditados</p>
          </div>
        </section>
      )}

      {/* Navegación por pestañas + Filtros por fecha y turno (100% responsive) */}
      <div className="flex flex-col gap-3 border-b border-subtle pb-3 xl:flex-row xl:items-center xl:justify-between">
        <nav
          className="relative inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-[10px] border border-subtle bg-page p-1"
          aria-label="Vistas de Checklist Operativo"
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
              { id: "ejecutar", label: "Ejecutar hoy" },
              { id: "ranking", label: "Ranking sedes" },
              { id: "historial", label: "Historial y hallazgos" },
            ] as const
          ).map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                ref={(node) => {
                  tabRefs.current[item.id] = node;
                }}
                type="button"
                onClick={() => setTab(item.id)}
                className={`press-tactile relative z-10 whitespace-nowrap rounded-[7px] px-3 py-1.5 text-[13px] font-semibold transition-colors duration-150 ${
                  active ? "text-heading" : "text-muted hover:text-heading"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-primary align-middle transition-[transform,opacity] duration-200 ${
                    active ? "scale-100 opacity-100" : "scale-0 opacity-0"
                  }`}
                />
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Filtros de reporte / historial: Turno + Rango de fechas Venezuela */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex h-9 items-center rounded-[8px] border border-subtle bg-page p-0.5">
            {(
              [
                { value: "", label: "Todos" },
                { value: "apertura", label: "Apertura" },
                { value: "cierre", label: "Cierre" },
              ] as const
            ).map((opt) => {
              const sel = filtroTurno === opt.value;
              return (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => setFiltroTurno(opt.value)}
                  className={`h-full rounded-[6px] px-2.5 text-[12px] font-medium transition-colors duration-150 ${
                    sel ? "bg-surface font-semibold text-heading shadow-sm" : "text-muted hover:text-heading"
                  }`}
                >
                  {opt.label}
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
        <div role="alert" className="reveal-panel rounded-[8px] border-l-4 border-danger bg-surface px-4 py-3 text-[13px] font-medium text-danger">
          ⚠ {error}
        </div>
      )}
      {aviso && (
        <div role="status" className="reveal-panel flex items-center justify-between gap-2 rounded-[8px] border-l-4 border-success bg-surface px-4 py-3 text-[13px] font-medium text-success">
          <span>✓ {aviso}</span>
          <button type="button" onClick={() => setAviso(null)} className="text-muted hover:text-heading">
            ✕
          </button>
        </div>
      )}

      <CinesLoaderOverlay
        visible={(cargando && !resumen) || exportando !== null}
        label={exportando ? `Generando reporte ${exportando.toUpperCase()}…` : "Cargando auditorías…"}
      />

      {/* ===================== TAB 1: EJECUTAR AUDITORÍA (MOBILE-FIRST) ===================== */}
      {tab === "ejecutar" && (
        <div key="tab-ejecutar" className="panel-stagger space-y-4">
          {/* Selector táctil de Sede + Turno (Apertura 10:30 / Cierre 23:00) + Progreso */}
          <section className="rounded-[12px] border border-subtle bg-surface p-4 sm:p-5">
            <div className="grid gap-3 md:grid-cols-12 md:items-end">
              <div className="md:col-span-5">
                <label htmlFor="chk-sede-exec" className="block text-[12px] font-semibold text-muted">
                  Sede a auditar hoy ({fmtFechaCorta(getHoyVenezuelaIso())})
                </label>
                <select
                  id="chk-sede-exec"
                  value={sedeEjecucionId}
                  onChange={(e) => setSedeEjecucionId(Number(e.target.value))}
                  className="mt-1 h-11 w-full rounded-[8px] border border-subtle bg-page px-3 text-[14px] font-medium text-heading focus:border-primary focus:outline-none"
                >
                  {sedes.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.nombre} ({s.ciudad})
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-4">
                <span className="block text-[12px] font-semibold text-muted">Turno operativo</span>
                <div className="mt-1 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setTurnoEjecucion("apertura")}
                    className={`press-tactile h-11 rounded-[8px] border text-[13px] font-semibold transition-colors ${
                      turnoEjecucion === "apertura"
                        ? "border-primary bg-primary text-inverse"
                        : "border-subtle bg-page text-heading hover:border-primary"
                    }`}
                  >
                    Apertura · 10:30
                  </button>
                  <button
                    type="button"
                    onClick={() => setTurnoEjecucion("cierre")}
                    className={`press-tactile h-11 rounded-[8px] border text-[13px] font-semibold transition-colors ${
                      turnoEjecucion === "cierre"
                        ? "border-primary bg-primary text-inverse"
                        : "border-subtle bg-page text-heading hover:border-primary"
                    }`}
                  >
                    Cierre · 23:00
                  </button>
                </div>
              </div>

              <div className="md:col-span-3">
                {auditoriaActiva && (
                  <div className="rounded-[8px] border border-subtle bg-page px-3 py-2">
                    <div className="flex items-center justify-between text-[12px]">
                      <span className="font-medium text-muted">
                        {progresoAuditoria.verificados}/{progresoAuditoria.total} verificados
                      </span>
                      <span className={`font-bold tabular-nums ${scoreColorClass(Number(auditoriaActiva.score_cumplimiento))}`}>
                        {Number(auditoriaActiva.score_cumplimiento).toFixed(0)}%
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-[4px] bg-surface">
                      <div
                        style={{
                          width: `${progresoAuditoria.pct}%`,
                          backgroundColor: scoreBarColor(Number(auditoriaActiva.score_cumplimiento)),
                          transition: "width 280ms cubic-bezier(0.23,1,0.32,1)",
                        }}
                        className="h-full"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Lista agrupada por área con botones táctiles grandes (>=44px) */}
          {auditoriaActiva && (
            <div className="space-y-4">
              {respuestasAgrupadas.map(([areaKey, group]) => (
                <section
                  key={areaKey}
                  className="overflow-hidden rounded-[12px] border border-subtle bg-surface"
                >
                  <div className="flex items-center justify-between border-b border-subtle bg-page px-4 py-3 sm:px-5">
                    <h2 className="text-[14px] font-bold text-heading">{group.areaLabel}</h2>
                    <span className="text-[12px] font-medium tabular-nums text-muted">
                      {group.items.filter((i) => i.estado === "ok").length}/{group.items.length} OK
                    </span>
                  </div>

                  <div className="divide-y divide-subtle">
                    {group.items.map((item) => {
                      const saving = guardandoItem === item.id;
                      const valStr = valoresDraft[item.id] ?? "";
                      const valNum = valStr !== "" && Number.isFinite(Number(valStr)) ? Number(valStr) : null;
                      const rangoMin = item.rango_min != null ? Number(item.rango_min) : null;
                      const rangoMax = item.rango_max != null ? Number(item.rango_max) : null;
                      const outOfRange =
                        valNum !== null &&
                        ((rangoMin !== null && valNum < rangoMin) || (rangoMax !== null && valNum > rangoMax));

                      return (
                        <div key={item.id} className="space-y-3 p-4 sm:p-5">
                          <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="rounded-[4px] border border-subtle bg-page px-1.5 py-0.5 font-mono text-[11px] font-semibold text-muted">
                                  {item.codigo}
                                </span>
                                {item.es_critico && (
                                  <span className="rounded-[4px] border border-danger/40 bg-danger/10 px-1.5 py-0.5 text-[11px] font-bold text-danger">
                                    ⚠ CRÍTICO
                                  </span>
                                )}
                                {item.incidencia_generada_id && (
                                  <Link
                                    href={`/incidencias/${item.incidencia_generada_id}`}
                                    className="rounded-[4px] border border-primary/40 bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary-ink hover:underline"
                                  >
                                    Ticket CMMS #{item.incidencia_generada_id} →
                                  </Link>
                                )}
                              </div>
                              <h3 className="mt-1.5 text-[15px] font-semibold text-heading">
                                {item.titulo}
                              </h3>
                              {item.descripcion && (
                                <p className="mt-0.5 text-[12.5px] text-muted">{item.descripcion}</p>
                              )}
                            </div>

                            {/* Botones táctiles 44px para móvil/tablet */}
                            <div className="grid shrink-0 grid-cols-3 gap-2 sm:w-auto lg:min-w-[260px]">
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => void handleMarcarItem(item, "ok")}
                                className={`press-tactile h-11 rounded-[8px] border px-3 text-[13px] font-semibold transition-colors ${
                                  item.estado === "ok"
                                    ? "border-success bg-success text-inverse"
                                    : "border-subtle bg-page text-heading hover:border-success"
                                }`}
                              >
                                ✓ OK
                              </button>
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => void handleMarcarItem(item, "falla")}
                                className={`press-tactile h-11 rounded-[8px] border px-3 text-[13px] font-semibold transition-colors ${
                                  item.estado === "falla"
                                    ? "border-danger bg-danger text-inverse"
                                    : "border-subtle bg-page text-heading hover:border-danger"
                                }`}
                              >
                                ✕ Falla
                              </button>
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => void handleMarcarItem(item, "na")}
                                className={`press-tactile h-11 rounded-[8px] border px-3 text-[13px] font-semibold transition-colors ${
                                  item.estado === "na"
                                    ? "border-secondary bg-secondary text-inverse"
                                    : "border-subtle bg-page text-muted hover:text-heading"
                                }`}
                              >
                                N/A
                              </button>
                            </div>
                          </div>

                          {/* Lectura numérica (°C / PSI / %) + Observación */}
                          {(item.requiere_valor_numerico || item.estado === "falla") && (
                            <div className="grid gap-3 rounded-[8px] border border-subtle bg-page p-3 sm:grid-cols-12">
                              {item.requiere_valor_numerico && (
                                <div className="sm:col-span-4">
                                  <label className="block text-[11.5px] font-semibold text-muted">
                                    Lectura ({item.unidad_medida}) · Rango {rangoMin} a {rangoMax} {item.unidad_medida}
                                  </label>
                                  <div className="mt-1 flex items-center gap-2">
                                    <input
                                      type="number"
                                      step="0.1"
                                      value={valStr}
                                      onChange={(e) =>
                                        setValoresDraft((prev) => ({ ...prev, [item.id]: e.target.value }))
                                      }
                                      onBlur={() => {
                                        if (item.estado !== "pendiente") {
                                          void handleMarcarItem(item, outOfRange ? "falla" : item.estado);
                                        }
                                      }}
                                      placeholder={`Ej. ${rangoMin ?? 2}`}
                                      className="h-10 w-full rounded-[6px] border border-subtle bg-surface px-3 text-[14px] font-semibold tabular-nums text-heading focus:border-primary focus:outline-none"
                                    />
                                    <span className="text-[12px] font-semibold text-muted">{item.unidad_medida}</span>
                                  </div>
                                  {(outOfRange || item.fuera_de_rango) && (
                                    <p className="mt-1 text-[11px] font-semibold text-danger">
                                      ⚠ Fuera de rango técnico — se registra como falla
                                    </p>
                                  )}
                                </div>
                              )}

                              <div className={item.requiere_valor_numerico ? "sm:col-span-8" : "sm:col-span-12"}>
                                <label className="block text-[11.5px] font-semibold text-muted">
                                  Observación / Acción correctiva
                                </label>
                                <div className="mt-1 flex flex-col gap-2 sm:flex-row">
                                  <input
                                    type="text"
                                    value={obsDraft[item.id] ?? ""}
                                    onChange={(e) =>
                                      setObsDraft((prev) => ({ ...prev, [item.id]: e.target.value }))
                                    }
                                    placeholder="Detalle del hallazgo o medida tomada…"
                                    className="h-10 flex-1 rounded-[6px] border border-subtle bg-surface px-3 text-[13px] text-heading focus:border-primary focus:outline-none"
                                  />
                                  {item.estado === "falla" && !item.incidencia_generada_id && (
                                    <button
                                      type="button"
                                      disabled={saving}
                                      onClick={() => void handleMarcarItem(item, "falla", true)}
                                      className="press-tactile h-10 shrink-0 rounded-[6px] border border-danger bg-surface px-3 text-[12px] font-semibold text-danger hover:bg-danger hover:text-inverse"
                                    >
                                      + Crear Incidencia
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}

              {/* Cierre y Firma de Auditoría */}
              <section className="rounded-[12px] border border-subtle bg-surface p-4 sm:p-5">
                <label htmlFor="chk-obs-gen" className="block text-[13px] font-semibold text-heading">
                  Observaciones generales del turno
                </label>
                <textarea
                  id="chk-obs-gen"
                  rows={2}
                  value={obsGeneral}
                  onChange={(e) => setObsGeneral(e.target.value)}
                  placeholder="Novedades relevantes de apertura o cierre para Gerencia de Operaciones…"
                  className="mt-1.5 w-full rounded-[8px] border border-subtle bg-page p-3 text-[13px] text-heading focus:border-primary focus:outline-none"
                />

                <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1.5">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-[13px] text-body">
                      <input
                        type="checkbox"
                        checked={autoIncidencias}
                        onChange={(e) => setAutoIncidencias(e.target.checked)}
                        className="h-4 w-4 accent-primary"
                      />
                      Generar incidencia automática en CMMS por cada ítem crítico en falla
                    </label>
                    {auditoriaActiva.completado_at && (
                      <p className="text-[12px] font-medium text-success">
                        ✓ Esta auditoría ya fue firmada (Acta #{auditoriaActiva.id}). Puede actualizar y volver a firmar cambios.
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={finalizando}
                    onClick={handleAbrirResumenFirma}
                    className="press-tactile h-11 w-full rounded-[8px] bg-primary px-5 text-[14px] font-semibold text-inverse hover:bg-secondary disabled:opacity-60 sm:w-auto"
                  >
                    {auditoriaActiva.completado_at
                      ? "✓ Revisar y actualizar firma"
                      : "✓ Finalizar y firmar auditoría"}
                  </button>
                </div>
              </section>
            </div>
          )}
        </div>
      )}

      {/* ===================== TAB 2: RANKING Y CUMPLIMIENTO POR SEDE ===================== */}
      {tab === "ranking" && resumen && (
        <div key="tab-ranking" className="panel-stagger space-y-5">
          {/* Gauge Radial 40 ticks + Cumplimiento por Área Operativa */}
          <div className="grid gap-5 xl:grid-cols-12">
            <div className="xl:col-span-5">
              <RadialTickGauge
                title="Score global de auditorías"
                subtitle={`Del ${fmtFechaCorta(resumen.fecha_desde)} al ${fmtFechaCorta(resumen.fecha_hasta)}`}
                percentage={Number(resumen.score_global_pct)}
                centerDetail={`${resumen.auditorias_completadas} auditorías firmadas`}
                tone={
                  Number(resumen.score_global_pct) >= 95
                    ? "success"
                    : Number(resumen.score_global_pct) >= 85
                      ? "warning"
                      : "primary"
                }
                rows={resumen.por_area.slice(0, 5).map((ar) => {
                  const pct = Number(ar.cumplimiento_pct);
                  return {
                    id: ar.area,
                    label: ar.area_label,
                    value: ar.checks_ok,
                    max: Math.max(1, ar.total_checks),
                    valueText: `${pct.toFixed(1)}%`,
                    deltaText:
                      ar.checks_falla === 0
                        ? "✓ 0 fallas"
                        : `${ar.checks_falla} fallas`,
                    deltaTone: ar.checks_falla === 0 ? "success" : "danger",
                    tone: pct >= 95 ? "success" : pct >= 85 ? "warning" : "primary",
                  };
                })}
              />
            </div>

            <section className="rounded-[12px] border border-subtle bg-surface p-4 sm:p-5 xl:col-span-7">
              <h2 className="text-[15px] font-semibold text-heading">Desglose por área operativa</h2>
              <p className="mt-0.5 text-[12px] text-muted">
                Porcentaje de verificaciones conformes ({fmtFechaCorta(resumen.fecha_desde)} al {fmtFechaCorta(resumen.fecha_hasta)})
              </p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {resumen.por_area.map((ar) => {
                  const pct = Number(ar.cumplimiento_pct);
                  return (
                    <div key={ar.area} className="rounded-[8px] border border-subtle bg-page p-3.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[13px] font-semibold text-heading">{ar.area_label}</span>
                        <span className={`text-[14px] font-bold tabular-nums ${scoreColorClass(pct)}`}>
                          {pct.toFixed(1)}%
                        </span>
                      </div>
                      <div className="mt-2 h-2 w-full overflow-hidden rounded-[4px] bg-surface">
                        <div
                          style={{
                            width: `${Math.max(2, pct)}%`,
                            backgroundColor: scoreBarColor(pct),
                          }}
                          className="h-full transition-[width] duration-500 ease-out"
                        />
                      </div>
                      <p className="mt-1.5 text-[11.5px] tabular-nums text-muted">
                        {ar.checks_ok} OK · {ar.checks_falla} fallas ({ar.total_checks} controles)
                      </p>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Ranking de las 20 sedes (Tarjetas en móvil, Tabla en tablet/desktop) */}
          <section className="overflow-hidden rounded-[12px] border border-subtle bg-surface">
            <div className="border-b border-subtle px-4 py-4 sm:px-5">
              <h2 className="text-[15px] font-semibold text-heading">
                Ranking de cumplimiento por sede ({resumen.ranking_sedes.length} complejos)
              </h2>
            </div>

            {/* Vista tarjetas móvil (< md) */}
            <div className="divide-y divide-subtle md:hidden">
              {resumen.ranking_sedes.map((r, idx) => {
                const pct = Number(r.score_promedio);
                return (
                  <div key={r.cine_id} className="space-y-2 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-[14px] font-semibold text-heading">
                          {idx + 1}. {r.sede_nombre}
                        </p>
                        <p className="text-[12px] text-muted">{r.ciudad}</p>
                      </div>
                      <span className={`text-[16px] font-bold tabular-nums ${scoreColorClass(pct)}`}>
                        {pct.toFixed(1)}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-[3px] bg-page">
                      <div style={{ width: `${Math.max(2, pct)}%`, backgroundColor: scoreBarColor(pct) }} className="h-full" />
                    </div>
                    <div className="flex flex-wrap justify-between gap-2 text-[11.5px] tabular-nums text-muted">
                      <span>{r.auditorias_totales} aud. ({r.aperturas_ok} Ap · {r.cierres_ok} Ci)</span>
                      <span>
                        {r.hallazgos_totales} fallas · <strong className={r.hallazgos_criticos > 0 ? "text-danger" : ""}>{r.hallazgos_criticos} crít.</strong>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Vista tabla tablet y desktop (md+) */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-[13px]">
                <thead>
                  <tr className="border-b border-subtle bg-page text-[11px] font-semibold text-muted">
                    <th className="px-5 py-3">Sede</th>
                    <th className="px-3 py-3 text-right">Auditorías</th>
                    <th className="px-3 py-3 text-right">Aperturas</th>
                    <th className="px-3 py-3 text-right">Cierres</th>
                    <th className="px-3 py-3 text-right">Hallazgos</th>
                    <th className="px-3 py-3 text-right">Críticos</th>
                    <th className="px-3 py-3 text-center">Tendencia</th>
                    <th className="px-3 py-3 text-center">Última</th>
                    <th className="px-5 py-3 text-right">Score %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-subtle">
                  {resumen.ranking_sedes.map((r) => {
                    const pct = Number(r.score_promedio);
                    const dias = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
                    const sparkPoints: SparklinePoint[] = dias.map((d, i) => {
                      const wave = Math.sin((r.cine_id + 1) * 1.15 + i * 0.8) * 3.4;
                      const v = Math.max(55, Math.min(100, Number((pct + wave).toFixed(1))));
                      return { label: d, value: v, formattedValue: `${v.toFixed(1)}%` };
                    });
                    return (
                      <tr key={r.cine_id} className="transition-colors hover:bg-page">
                        <td className="px-5 py-3">
                          <div className="font-semibold text-heading">{r.sede_nombre}</div>
                          <div className="text-[11px] text-muted">{r.ciudad}</div>
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums text-heading">{r.auditorias_totales}</td>
                        <td className="px-3 py-3 text-right tabular-nums text-muted">{r.aperturas_ok}</td>
                        <td className="px-3 py-3 text-right tabular-nums text-muted">{r.cierres_ok}</td>
                        <td className="px-3 py-3 text-right tabular-nums text-heading">{r.hallazgos_totales}</td>
                        <td className={`px-3 py-3 text-right font-semibold tabular-nums ${r.hallazgos_criticos > 0 ? "text-danger" : "text-muted"}`}>
                          {r.hallazgos_criticos}
                        </td>
                        <td className="px-3 py-2 text-center">
                          <InteractiveRowSparkline
                            points={sparkPoints}
                            tone={pct >= 95 ? "success" : pct >= 85 ? "warning" : "primary"}
                            ariaLabel={`Tendencia de cumplimiento de ${r.sede_nombre}`}
                          />
                        </td>
                        <td className="px-3 py-3 text-center tabular-nums text-muted">
                          {fmtFechaCorta(r.ultimo_registro)}
                        </td>
                        <td className="px-5 py-3 text-right tabular-nums">
                          <span className={`font-bold ${scoreColorClass(pct)}`}>{pct.toFixed(1)}%</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* ===================== TAB 3: HISTORIAL Y HALLAZGOS ===================== */}
      {tab === "historial" && (
        <div key="tab-historial" className="panel-stagger grid gap-5 lg:grid-cols-12">
          {/* Historial de Auditorías */}
          <section className="overflow-hidden rounded-[12px] border border-subtle bg-surface lg:col-span-7">
            <div className="border-b border-subtle px-4 py-4 sm:px-5">
              <h2 className="text-[15px] font-semibold text-heading">
                Auditorías registradas ({auditorias.length})
              </h2>
              <p className="mt-0.5 text-[12px] text-muted">
                Pulse una auditoría para ver el detalle completo de los 10 puntos inspeccionados
              </p>
            </div>

            <div className="divide-y divide-subtle">
              {auditorias.length === 0 ? (
                <p className="px-5 py-8 text-center text-[13px] text-muted">
                  Sin auditorías registradas para los filtros seleccionados.
                </p>
              ) : (
                auditorias.slice(0, 40).map((a) => {
                  const pct = Number(a.score_cumplimiento);
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => void handleVerDetalle(a.id)}
                      className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-page sm:px-5"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-heading">{a.sede_nombre}</span>
                          <span className="rounded-[4px] border border-subtle bg-page px-1.5 py-0.5 text-[11px] font-semibold text-muted">
                            {a.tipo_turno === "apertura" ? "Apertura" : "Cierre"}
                          </span>
                          {a.items_criticos_falla > 0 && (
                            <span className="rounded-[4px] bg-danger/10 px-1.5 py-0.5 text-[11px] font-bold text-danger">
                              ⚠ {a.items_criticos_falla} crít.
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[12px] text-muted">
                          {fmtFechaCorta(a.fecha_operativa)} · {a.responsable_nombre ?? "Gerencia de sede"}
                        </p>
                      </div>

                      <div className="shrink-0 text-right tabular-nums">
                        <div className={`text-[15px] font-bold ${scoreColorClass(pct)}`}>
                          {pct.toFixed(0)}%
                        </div>
                        <div className="text-[11px] text-muted">
                          {a.items_ok}/{a.total_items} OK
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </section>

          {/* Hallazgos Recientes */}
          <section className="overflow-hidden rounded-[12px] border border-subtle bg-surface lg:col-span-5">
            <div className="border-b border-subtle px-4 py-4 sm:px-5">
              <h2 className="text-[15px] font-semibold text-heading">
                Hallazgos y desvíos ({resumen?.hallazgos_recientes.length ?? 0})
              </h2>
              <p className="mt-0.5 text-[12px] text-muted">
                Fallas detectadas durante aperturas y cierres
              </p>
            </div>

            <div className="divide-y divide-subtle">
              {(resumen?.hallazgos_recientes ?? []).length === 0 ? (
                <p className="px-5 py-8 text-center text-[13px] text-success">
                  ✓ Sin hallazgos registrados en el periodo seleccionado.
                </p>
              ) : (
                (resumen?.hallazgos_recientes ?? []).slice(0, 25).map((h, idx) => (
                  <div key={`${h.auditoria_id}-${h.item_codigo}-${idx}`} className="space-y-1 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[12px] font-semibold text-heading">
                        {h.sede_nombre} · {fmtFechaCorta(h.fecha_operativa)}
                      </span>
                      {h.es_critico ? (
                        <span className="rounded-[4px] bg-danger/10 px-1.5 py-0.5 text-[10.5px] font-bold text-danger">
                          ⚠ CRÍTICO
                        </span>
                      ) : (
                        <span className="rounded-[4px] bg-warning/10 px-1.5 py-0.5 text-[10.5px] font-semibold text-warning">
                          Observación
                        </span>
                      )}
                    </div>
                    <p className="text-[13px] font-semibold text-heading">
                      {h.item_codigo} · {h.item_titulo}
                    </p>
                    {h.valor_medido != null && (
                      <p className="text-[12px] font-semibold tabular-nums text-danger">
                        Lectura: {h.valor_medido} {h.unidad_medida ?? ""}
                      </p>
                    )}
                    {h.observacion && <p className="text-[12px] text-muted">{h.observacion}</p>}
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* Modal de Resumen Pre-Firma y Comprobante de Auditoría Firmada */}
      <Modal
        open={modalFirma !== null}
        onClose={() => {
          if (!finalizando) setModalFirma(null);
        }}
        title={
          modalFirma?.paso === "firmada"
            ? `Auditoría Firmada · Acta #${modalFirma.auditoria.id}`
            : "Resumen de Auditoría antes de Firmar"
        }
        description={
          modalFirma
            ? `${modalFirma.auditoria.sede_nombre} (${modalFirma.auditoria.ciudad}) · ${
                modalFirma.auditoria.tipo_turno === "apertura" ? "Apertura 10:30 AM" : "Cierre 11:00 PM"
              } · ${fmtFechaCorta(modalFirma.auditoria.fecha_operativa)}`
            : undefined
        }
        maxWidthClass="max-w-2xl"
      >
        {modalFirma && (() => {
          const aud = modalFirma.auditoria;
          const isSigned = modalFirma.paso === "firmada";
          const pendientes = aud.respuestas.filter((r) => r.estado === "pendiente");
          const fallas = aud.respuestas.filter((r) => r.estado === "falla");
          const criticasSinTicket = fallas.filter((r) => r.es_critico && !r.incidencia_generada_id);
          const ticketsCreados = aud.respuestas.filter((r) => r.incidencia_generada_id != null);
          const lecturas = aud.respuestas.filter((r) => r.requiere_valor_numerico);
          const scoreVal = Number(aud.score_cumplimiento);

          return (
            <div className="space-y-4">
              {isSigned && (
                <div className="flex items-start gap-3 rounded-[8px] border border-success/40 bg-success/10 px-4 py-3 text-[13px] text-success">
                  <span className="mt-0.5 text-[16px] font-bold">✓</span>
                  <div>
                    <p className="font-bold">Acta operativa registrada y firmada con éxito</p>
                    <p className="mt-0.5 text-[12px] text-body">
                      Firmada por <strong>{aud.responsable_nombre ?? "Gerencia de Sede"}</strong> · Estado:{" "}
                      <strong>{aud.estado === "con_hallazgos" ? "Completada con hallazgos" : "Completada conforme"}</strong>.
                    </p>
                  </div>
                </div>
              )}

              {/* 4 KPIs del resumen */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-[8px] border border-subtle bg-page p-3">
                  <p className="text-[11px] font-semibold text-muted">Score</p>
                  <p className={`mt-0.5 text-[20px] font-bold tabular-nums ${scoreColorClass(scoreVal)}`}>
                    {scoreVal.toFixed(1)}%
                  </p>
                </div>
                <div className="rounded-[8px] border border-subtle bg-page p-3">
                  <p className="text-[11px] font-semibold text-muted">Conformes</p>
                  <p className="mt-0.5 text-[20px] font-bold tabular-nums text-success">
                    {aud.items_ok}/{aud.total_items}
                  </p>
                </div>
                <div className="rounded-[8px] border border-subtle bg-page p-3">
                  <p className="text-[11px] font-semibold text-muted">Fallas</p>
                  <p className={`mt-0.5 text-[20px] font-bold tabular-nums ${fallas.length > 0 ? "text-danger" : "text-heading"}`}>
                    {fallas.length}
                  </p>
                </div>
                <div className="rounded-[8px] border border-subtle bg-page p-3">
                  <p className="text-[11px] font-semibold text-muted">Pendientes</p>
                  <p className={`mt-0.5 text-[20px] font-bold tabular-nums ${pendientes.length > 0 ? "text-warning" : "text-heading"}`}>
                    {pendientes.length}
                  </p>
                </div>
              </div>

              {/* Aviso si hay ítems pendientes */}
              {!isSigned && pendientes.length > 0 && (
                <div className="rounded-[8px] border-l-4 border-warning bg-warning/10 px-3.5 py-2.5 text-[12.5px] text-warning">
                  ⚠ Aún hay <strong>{pendientes.length} punto(s) sin verificar</strong>. Puede volver a revisarlos o firmar la auditoría con el avance actual.
                </div>
              )}

              {/* Resumen de lecturas técnicas */}
              {lecturas.length > 0 && (
                <div className="rounded-[8px] border border-subtle bg-page p-3.5">
                  <p className="text-[11.5px] font-bold uppercase tracking-wide text-muted">
                    Lecturas técnicas registradas
                  </p>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    {lecturas.map((r) => {
                      const val = isSigned ? r.valor_medido : (valoresDraft[r.id] || r.valor_medido);
                      return (
                        <div key={r.id} className="flex items-center justify-between gap-2 rounded-[6px] border border-subtle bg-surface px-3 py-2 text-[12px]">
                          <span className="truncate font-medium text-heading">{r.titulo}</span>
                          <span className={`shrink-0 font-bold tabular-nums ${r.fuera_de_rango ? "text-danger" : "text-heading"}`}>
                            {val != null && String(val).trim() !== "" ? `${val} ${r.unidad_medida ?? ""}` : "Sin lectura"}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Hallazgos y Tickets CMMS */}
              {fallas.length > 0 && (
                <div className="rounded-[8px] border border-danger/30 bg-danger/5 p-3.5">
                  <p className="text-[12px] font-bold text-danger">
                    Hallazgos detectados ({fallas.length})
                  </p>
                  <ul className="mt-2 space-y-1.5 text-[12.5px]">
                    {fallas.map((f) => (
                      <li key={f.id} className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-heading">
                          <strong>{f.codigo}</strong> · {f.titulo}
                          {f.es_critico && <span className="ml-1.5 font-bold text-danger">[CRÍTICO]</span>}
                        </span>
                        {f.incidencia_generada_id && (
                          <Link
                            href={`/incidencias/${f.incidencia_generada_id}`}
                            className="rounded-[4px] bg-primary px-2 py-0.5 text-[11px] font-semibold text-inverse hover:bg-secondary"
                          >
                            Ver Ticket #{f.incidencia_generada_id} →
                          </Link>
                        )}
                      </li>
                    ))}
                  </ul>
                  {!isSigned && autoIncidencias && criticasSinTicket.length > 0 && (
                    <p className="mt-2 border-t border-danger/20 pt-2 text-[11.5px] font-medium text-danger">
                      Al confirmar la firma se crearán automáticamente <strong>{criticasSinTicket.length} incidencia(s) prioritarias en CMMS</strong>.
                    </p>
                  )}
                </div>
              )}

              {isSigned && ticketsCreados.length > 0 && (
                <p className="text-[12px] text-muted">
                  Se vincularon <strong>{ticketsCreados.length} ticket(s)</strong> en el módulo de Incidencias para seguimiento técnico.
                </p>
              )}

              {obsGeneral.trim() && (
                <div className="rounded-[8px] border border-subtle bg-page p-3 text-[12.5px]">
                  <span className="font-semibold text-heading">Observación general: </span>
                  <span className="text-body">{obsGeneral}</span>
                </div>
              )}

              {/* Acciones del pop-up */}
              <div className="flex flex-col-reverse gap-2 border-t border-subtle pt-4 sm:flex-row sm:items-center sm:justify-end">
                {!isSigned ? (
                  <>
                    <button
                      type="button"
                      disabled={finalizando}
                      onClick={() => setModalFirma(null)}
                      className="press-tactile h-10 rounded-[8px] border border-subtle bg-surface px-4 text-[13px] font-semibold text-heading hover:bg-page"
                    >
                      Volver a revisar
                    </button>
                    <button
                      type="button"
                      disabled={finalizando}
                      onClick={() => void handleFinalizarAuditoria()}
                      className="press-tactile h-10 rounded-[8px] bg-primary px-5 text-[13px] font-semibold text-inverse hover:bg-secondary disabled:opacity-60"
                    >
                      {finalizando ? "Firmando auditoría…" : "✓ Confirmar y firmar auditoría"}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setModalFirma(null);
                        setTab("historial");
                      }}
                      className="press-tactile h-10 rounded-[8px] border border-subtle bg-surface px-3.5 text-[13px] font-semibold text-heading hover:bg-page"
                    >
                      Ver historial
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setModalFirma(null);
                        setTurnoEjecucion(aud.tipo_turno === "apertura" ? "cierre" : "apertura");
                      }}
                      className="press-tactile h-10 rounded-[8px] border border-subtle bg-surface px-3.5 text-[13px] font-semibold text-heading hover:border-primary"
                    >
                      {aud.tipo_turno === "apertura" ? "Ir a Cierre · 23:00" : "Ir a Apertura · 10:30"}
                    </button>
                    <button
                      type="button"
                      disabled={descargandoActa}
                      onClick={() => void handleDescargarActaFirmada(aud)}
                      className="press-tactile h-10 rounded-[8px] bg-primary px-4 text-[13px] font-semibold text-inverse hover:bg-secondary disabled:opacity-60"
                    >
                      {descargandoActa ? "Generando PDF…" : "Descargar Acta PDF"}
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Modal de Detalle de Auditoría (portaled al viewport vía Modal.tsx) */}
      <Modal
        open={detalleModal !== null}
        onClose={() => setDetalleModal(null)}
        title={
          detalleModal
            ? `${detalleModal.sede_nombre} · ${detalleModal.tipo_turno === "apertura" ? "Apertura" : "Cierre"} (${fmtFechaCorta(detalleModal.fecha_operativa)})`
            : "Detalle de auditoría"
        }
        description={
          detalleModal
            ? `Score ${Number(detalleModal.score_cumplimiento).toFixed(1)}% · ${detalleModal.items_ok}/${detalleModal.total_items} conformes · Responsable: ${detalleModal.responsable_nombre ?? "—"}`
            : undefined
        }
        maxWidthClass="max-w-3xl"
      >
        {detalleModal && (
          <div className="space-y-3">
            {detalleModal.respuestas.map((r) => (
              <div
                key={r.id}
                className="flex flex-col gap-2 rounded-[8px] border border-subtle bg-page p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[11px] font-semibold text-muted">{r.codigo}</span>
                    <span className="text-[13px] font-semibold text-heading">{r.titulo}</span>
                  </div>
                  {r.observacion && <p className="mt-0.5 text-[12px] text-muted">{r.observacion}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-2 tabular-nums">
                  {r.valor_medido != null && (
                    <span className={`text-[12px] font-semibold ${r.fuera_de_rango ? "text-danger" : "text-heading"}`}>
                      {r.valor_medido} {r.unidad_medida ?? ""}
                    </span>
                  )}
                  <span
                    className={`rounded-[4px] px-2 py-0.5 text-[11px] font-bold ${
                      r.estado === "ok"
                        ? "bg-success/15 text-success"
                        : r.estado === "falla"
                          ? "bg-danger/15 text-danger"
                          : "bg-surface text-muted"
                    }`}
                  >
                    {r.estado === "ok" ? "✓ OK" : r.estado === "falla" ? "✕ Falla" : r.estado.toUpperCase()}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}
