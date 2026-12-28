"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";

import { AnimatedNumber } from "@/components/AnimatedNumber";
import {
  CalendarioVenezuelaRange,
  getHoyVenezuelaIso,
} from "@/components/CalendarioVenezuelaRange";
import { CinesLoaderOverlay } from "@/components/CinesLoaderOverlay";
import { CinesSuccessOverlay } from "@/components/CinesSuccessOverlay";
import { ConfirmModal } from "@/components/ConfirmModal";
import { Modal } from "@/components/Modal";
import {
  ExportPairButtons,
  HorizontalMeterPanel,
  MetricSummaryBand,
  PageHeader,
  SegmentedTabs,
} from "@/components/ModuloUI";
import { useSedeActiva } from "@/context/SedeContext";
import { api, errorMessage } from "@/lib/api";
import type {
  CausaMerma,
  CierreTeoricoReal,
  EstadoSemaforoMerma,
  InsumoControl,
  MermaOperativa,
  MermasDashboardResumen,
  RecetaEstandar,
  TurnoMerma,
} from "@/types";

type TabMermas = "analisis" | "bitacora" | "cierres" | "recetas";

const CATEGORIA_LABELS: Record<string, string> = {
  cotufas: "Cotufas y Maíz",
  bebidas: "Bebidas y Sirope",
  comida_caliente: "Comida Caliente",
  empaques: "Vasos y Empaques",
  golosinas: "Golosinas y Snacks",
};

const CAUSA_LABELS: Record<CausaMerma, string> = {
  quemado_produccion: "Quemado / Olla Producción",
  derrame_barra: "Derrame en Barra",
  vencimiento: "Vencimiento / Caducidad",
  empaque_danado: "Empaque / Vaso Dañado",
  corte_electrico: "Falla Eléctrica / Cadena Frío",
  diferencia_conteo: "Diferencia de Conteo Físico",
  cortesia_operativa: "Cortesía / Reposición Invitado",
};

const TURNO_LABELS: Record<TurnoMerma, string> = {
  apertura: "Apertura",
  tarde: "Tarde",
  estelar: "Estelar",
  cierre: "Cierre",
};

const SEMAFORO_META: Record<EstadoSemaforoMerma, { label: string; symbol: string; colorVar: string }> = {
  optimo: { label: "Óptimo", symbol: "✓", colorVar: "var(--color-success)" },
  alerta: { label: "Alerta", symbol: "▲", colorVar: "var(--color-warning)" },
  critico: { label: "Crítico", symbol: "✕", colorVar: "var(--color-danger)" },
};

function isoHaceDias(dias: number): string {
  const [y, m, d] = getHoyVenezuelaIso().split("-").map(Number);
  const dt = new Date(y ?? 2026, (m ?? 1) - 1, d ?? 1);
  dt.setDate(dt.getDate() - dias);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

function fmtUsd(v: number | string | null | undefined): string {
  const n = Number(v ?? 0);
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtBs(v: number | string | null | undefined): string {
  const n = Number(v ?? 0);
  return `Bs. ${n.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtFecha(iso: string | null | undefined): string {
  if (!iso) return "—";
  const p = iso.slice(0, 10).split("-");
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : iso;
}

function SemaforoBadge({ estado }: { estado: EstadoSemaforoMerma }) {
  const meta = SEMAFORO_META[estado] ?? SEMAFORO_META.optimo;
  return (
    <span
      style={{
        color: meta.colorVar,
        borderColor: `color-mix(in srgb, ${meta.colorVar} 35%, transparent)`,
        backgroundColor: `color-mix(in srgb, ${meta.colorVar} 10%, transparent)`,
      }}
      className="inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-small font-semibold"
    >
      <span aria-hidden="true">{meta.symbol}</span>
      {meta.label}
    </span>
  );
}

export default function MermasPage() {
  const { sedes, sedeActivaId, sedeActiva } = useSedeActiva();

  const [tab, setTab] = useState<TabMermas>("analisis");
  const [fechaDesde, setFechaDesde] = useState<string>(() => isoHaceDias(13));
  const [fechaHasta, setFechaHasta] = useState<string>(() => getHoyVenezuelaIso());
  const [filtroCategoria, setFiltroCategoria] = useState<string>("");
  const [filtroCausa, setFiltroCausa] = useState<string>("");
  const [filtroTurno, setFiltroTurno] = useState<string>("");

  const [resumen, setResumen] = useState<MermasDashboardResumen | null>(null);
  const [mermas, setMermas] = useState<MermaOperativa[]>([]);
  const [cierres, setCierres] = useState<CierreTeoricoReal[]>([]);
  const [insumos, setInsumos] = useState<InsumoControl[]>([]);
  const [recetas, setRecetas] = useState<RecetaEstandar[]>([]);

  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [exportando, setExportando] = useState<"pdf" | "excel" | null>(null);

  // Overlay animado central con logo Cines Unidos
  const [exitoOverlay, setExitoOverlay] = useState<{
    title: string;
    detail?: string;
    subtitle?: string;
  } | null>(null);

  // Modal Registrar Merma Operativa
  const [modalMerma, setModalMerma] = useState(false);
  const [mCineId, setMCineId] = useState<number>(0);
  const [mInsumoId, setMInsumoId] = useState<number>(0);
  const [mFecha, setMFecha] = useState<string>(() => getHoyVenezuelaIso());
  const [mTurno, setMTurno] = useState<TurnoMerma>("estelar");
  const [mCausa, setMCausa] = useState<CausaMerma>("quemado_produccion");
  const [mCantidad, setMCantidad] = useState<string>("2.5");
  const [mObs, setMObs] = useState<string>("");
  const [guardandoMerma, setGuardandoMerma] = useState(false);
  const [errorModalMerma, setErrorModalMerma] = useState<string | null>(null);

  // Modal Registrar Cierre Físico (Teórico vs. Real 701/702)
  const [modalCierre, setModalCierre] = useState(false);
  const [cCineId, setCCineId] = useState<number>(0);
  const [cInsumoId, setCInsumoId] = useState<number>(0);
  const [cFecha, setCFecha] = useState<string>(() => getHoyVenezuelaIso());
  const [cPeriodo, setCPeriodo] = useState<number>(7);
  const [cTeorico, setCTeorico] = useState<string>("120");
  const [cReal, setCReal] = useState<string>("125.5");
  const [cMermaDecl, setCMermaDecl] = useState<string>("2.5");
  const [cObs, setCObs] = useState<string>("");
  const [guardandoCierre, setGuardandoCierre] = useState(false);
  const [errorModalCierre, setErrorModalCierre] = useState<string | null>(null);

  // Modal Nueva Receta Estándar
  const [modalReceta, setModalReceta] = useState(false);
  const [rPatron, setRPatron] = useState("");
  const [rCat, setRCat] = useState("combo");
  const [rInsumoId, setRInsumoId] = useState<number>(0);
  const [rQty, setRQty] = useState<string>("0.15");
  const [guardandoReceta, setGuardandoReceta] = useState(false);

  // Edición rápida de costo/tolerancia de insumo
  const [editInsumo, setEditInsumo] = useState<InsumoControl | null>(null);
  const [editCosto, setEditCosto] = useState("");
  const [editTol, setEditTol] = useState("");
  const [guardandoInsumo, setGuardandoInsumo] = useState(false);

  // Confirmación antes de quitar ingrediente BOM
  const [recetaEliminarConfirm, setRecetaEliminarConfirm] = useState<{
    id: number;
    nombre: string;
  } | null>(null);
  const [eliminandoReceta, setEliminandoReceta] = useState(false);
  const [desgloseRanking, setDesgloseRanking] = useState(false);

  useEffect(() => {
    const defSede = sedeActivaId ?? sedes[0]?.id ?? 0;
    if (defSede > 0) {
      if (mCineId === 0 || sedeActivaId) setMCineId(defSede);
      if (cCineId === 0 || sedeActivaId) setCCineId(defSede);
    }
  }, [sedeActivaId, sedes, mCineId, cCineId]);

  useEffect(() => {
    if (insumos.length > 0) {
      if (mInsumoId === 0) setMInsumoId(insumos[0]?.id ?? 0);
      if (cInsumoId === 0) setCInsumoId(insumos[0]?.id ?? 0);
      if (rInsumoId === 0) setRInsumoId(insumos[0]?.id ?? 0);
    }
  }, [insumos, mInsumoId, cInsumoId, rInsumoId]);

  const cargarTodo = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const [resDash, listMermas, listCierres, listInsumos, listRecetas] = await Promise.all([
        api.obtenerResumenMermas({
          fechaDesde,
          fechaHasta,
          cineId: sedeActivaId,
          categoria: filtroCategoria || null,
        }),
        api.listarMermasOperativas({
          fechaDesde,
          fechaHasta,
          cineId: sedeActivaId,
          causa: filtroCausa || null,
          turno: filtroTurno || null,
        }),
        api.listarCierresTeoricoReal({
          fechaDesde,
          fechaHasta,
          cineId: sedeActivaId,
        }),
        api.listarInsumosControl(),
        api.listarRecetasEstandar(),
      ]);
      setResumen(resDash);
      setMermas(listMermas);
      setCierres(listCierres);
      setInsumos(listInsumos);
      setRecetas(listRecetas);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCargando(false);
    }
  }, [fechaDesde, fechaHasta, sedeActivaId, filtroCategoria, filtroCausa, filtroTurno]);

  useEffect(() => {
    void cargarTodo();
  }, [cargarTodo]);

  // Cálculos en vivo para los modales
  const insumoSelMerma = useMemo(
    () => insumos.find((i) => i.id === mInsumoId) ?? null,
    [insumos, mInsumoId],
  );
  const previewMerma = useMemo(() => {
    const qty = Number(mCantidad) || 0;
    const costo = Number(insumoSelMerma?.costo_unitario_usd ?? 0);
    const tasa = Number(resumen?.tasa_bcv_vigente ?? 1) || 1;
    const usd = qty * costo;
    return { usd, bs: usd * tasa };
  }, [mCantidad, insumoSelMerma, resumen?.tasa_bcv_vigente]);

  const insumoSelCierre = useMemo(
    () => insumos.find((i) => i.id === cInsumoId) ?? null,
    [insumos, cInsumoId],
  );
  const previewCierre = useMemo(() => {
    const teo = Number(cTeorico) || 0;
    const real = Number(cReal) || 0;
    const costo = Number(insumoSelCierre?.costo_unitario_usd ?? 0);
    const tol = Number(insumoSelCierre?.tolerancia_merma_pct ?? 2.5);
    const varQty = real - teo;
    const varUsd = varQty * costo;
    const varPct = teo > 0 ? (varQty / teo) * 100 : 0;
    const sem: EstadoSemaforoMerma =
      varPct <= tol ? "optimo" : varPct <= tol * 1.8 ? "alerta" : "critico";
    return { varQty, varUsd, varPct, sem, tol };
  }, [cTeorico, cReal, insumoSelCierre]);

  // Recetas agrupadas por producto/combo
  const recetasAgrupadas = useMemo(() => {
    const map = new Map<string, { categoria: string; items: RecetaEstandar[]; costoTotal: number }>();
    for (const r of recetas) {
      const entry = map.get(r.patron_producto) ?? {
        categoria: r.categoria_producto,
        items: [],
        costoTotal: 0,
      };
      entry.items.push(r);
      entry.costoTotal += Number(r.costo_teorico_por_unidad_usd);
      map.set(r.patron_producto, entry);
    }
    return Array.from(map.entries());
  }, [recetas]);

  async function handleRegistrarMerma(e: FormEvent) {
    e.preventDefault();
    const qty = Number(mCantidad);
    if (!mCineId || !mInsumoId || !Number.isFinite(qty) || qty <= 0) {
      setErrorModalMerma("Seleccione sede, insumo y una cantidad mayor a 0.");
      return;
    }
    setGuardandoMerma(true);
    setErrorModalMerma(null);
    try {
      const created = await api.registrarMermaOperativa({
        cine_id: mCineId,
        insumo_id: mInsumoId,
        fecha_operativa: mFecha,
        turno: mTurno,
        causa: mCausa,
        cantidad: qty,
        observacion: mObs.trim() || null,
      });
      setModalMerma(false);
      setMObs("");
      setAviso(
        `Merma ${created.codigo} registrada (${created.insumo_nombre} · ${fmtUsd(created.valor_merma_usd)}).`,
      );
      setExitoOverlay({
        title: "Merma operativa registrada",
        detail: `${created.codigo} · ${created.sede_nombre} · ${fmtUsd(created.valor_merma_usd)}`,
        subtitle: "Control de Mermas · Cines Unidos",
      });
      void cargarTodo();
    } catch (err) {
      setErrorModalMerma(errorMessage(err));
    } finally {
      setGuardandoMerma(false);
    }
  }

  async function handleRegistrarCierre(e: FormEvent) {
    e.preventDefault();
    const real = Number(cReal);
    const teo = cTeorico.trim() !== "" ? Number(cTeorico) : null;
    const mermaD = cMermaDecl.trim() !== "" ? Number(cMermaDecl) : null;
    if (!cCineId || !cInsumoId || !Number.isFinite(real) || real < 0) {
      setErrorModalCierre("Indique sede, insumo y consumo real físico válido.");
      return;
    }
    setGuardandoCierre(true);
    setErrorModalCierre(null);
    try {
      const created = await api.registrarCierreTeoricoReal({
        cine_id: cCineId,
        insumo_id: cInsumoId,
        fecha_corte: cFecha,
        periodo_dias: cPeriodo,
        consumo_teorico_qty: teo,
        consumo_real_qty: real,
        merma_declarada_qty: mermaD,
        observacion: cObs.trim() || null,
      });
      setModalCierre(false);
      setCObs("");
      setAviso(
        `Cierre registrado para ${created.sede_nombre} (${created.insumo_nombre}) · Variación ${Number(created.variacion_pct).toFixed(2)}%.`,
      );
      setExitoOverlay({
        title: "Cierre teórico vs. real registrado",
        detail: `${created.sede_nombre} · ${created.insumo_codigo} · ${Number(created.variacion_pct) >= 0 ? "+" : ""}${Number(created.variacion_pct).toFixed(2)}%`,
        subtitle: "Auditoría de Costos · Cines Unidos",
      });
      void cargarTodo();
    } catch (err) {
      setErrorModalCierre(errorMessage(err));
    } finally {
      setGuardandoCierre(false);
    }
  }

  async function handleCrearReceta(e: FormEvent) {
    e.preventDefault();
    const qty = Number(rQty);
    if (!rPatron.trim() || !rInsumoId || !Number.isFinite(qty) || qty <= 0) return;
    setGuardandoReceta(true);
    setError(null);
    try {
      await api.crearRecetaEstandar({
        patron_producto: rPatron.trim(),
        categoria_producto: rCat,
        insumo_id: rInsumoId,
        cantidad_por_unidad: qty,
      });
      setModalReceta(false);
      setRPatron("");
      setAviso("Ingrediente agregado a la receta estándar de porcionamiento.");
      void cargarTodo();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setGuardandoReceta(false);
    }
  }

  async function handleEliminarReceta(recetaId: number) {
    setEliminandoReceta(true);
    setError(null);
    try {
      await api.eliminarRecetaEstandar(recetaId);
      setRecetaEliminarConfirm(null);
      setAviso("Ingrediente eliminado de la receta estándar.");
      void cargarTodo();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setEliminandoReceta(false);
    }
  }

  async function handleGuardarInsumo(e: FormEvent) {
    e.preventDefault();
    if (!editInsumo) return;
    setGuardandoInsumo(true);
    setError(null);
    try {
      await api.actualizarInsumoControl(editInsumo.id, {
        costo_unitario_usd: Number(editCosto),
        tolerancia_merma_pct: Number(editTol),
      });
      setEditInsumo(null);
      setAviso(`Costo y tolerancia actualizados para ${editInsumo.nombre}.`);
      void cargarTodo();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setGuardandoInsumo(false);
    }
  }

  async function handleExportar(formato: "pdf" | "excel") {
    setExportando(formato);
    setError(null);
    try {
      await api.descargarReporteMermas({
        formato,
        fechaDesde,
        fechaHasta,
        cineId: sedeActivaId,
        categoria: filtroCategoria || null,
      });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setExportando(null);
    }
  }

  const maxInsumoUsd = useMemo(
    () =>
      Math.max(
        1,
        ...(resumen?.por_insumo.map((i) => Math.max(Number(i.consumo_real_usd), Number(i.consumo_teorico_usd))) ?? [1]),
      ),
    [resumen],
  );

  const maxCausaUsd = useMemo(
    () => Math.max(1, ...(resumen?.pareto_causas.map((c) => Number(c.valor_usd)) ?? [1])),
    [resumen],
  );

  const sedeLabel = sedeActiva
    ? `${sedeActiva.nombre} (${sedeActiva.ciudad})`
    : `Todas las sedes (${sedes.length || 20})`;

  return (
    <div className="space-y-6">
      <CinesLoaderOverlay visible={cargando && !resumen} label="Calculando costo teórico vs. real…" />

      <CinesSuccessOverlay
        visible={exitoOverlay !== null}
        title={exitoOverlay?.title ?? ""}
        detail={exitoOverlay?.detail}
        subtitle={exitoOverlay?.subtitle}
        onComplete={() => setExitoOverlay(null)}
      />

      <PageHeader
        title="Control de Mermas y Costo Teórico vs. Real"
        subtitle={`Rentabilidad de Caramelería en ${sedeLabel} — recetas estándar frente a mermas declaradas y conteos físicos`}
        actions={
          <>
            <ExportPairButtons exportando={exportando} onExport={(f) => void handleExportar(f)} />
            <button
              type="button"
              onClick={() => {
                setErrorModalCierre(null);
                setModalCierre(true);
              }}
              className="press-tactile h-10 rounded-sm border border-subtle bg-surface px-4 text-control font-semibold text-heading transition-colors duration-150 hover:border-primary-ink hover:bg-page"
            >
              + Cierre Físico
            </button>
            <button
              type="button"
              onClick={() => {
                setErrorModalMerma(null);
                setModalMerma(true);
              }}
              className="press-tactile h-10 rounded-sm bg-primary px-4 text-control font-semibold text-inverse transition-colors duration-150 hover:bg-secondary"
            >
              + Registrar Merma
            </button>
          </>
        }
      />

      {/* Alertas limpias (borde 1px semántico) */}
      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-danger/40 bg-surface px-4 py-3 text-control font-medium text-danger">
          <span>⚠ {error}</span>
          <button
            type="button"
            onClick={() => void cargarTodo()}
            className="rounded-sm border border-subtle bg-page px-3 py-1 text-small font-semibold text-heading hover:border-primary"
          >
            Reintentar
          </button>
        </div>
      )}
      {aviso && (
        <div
          role="status"
          style={{
            borderColor: "color-mix(in srgb, var(--color-success) 40%, transparent)",
            backgroundColor: "color-mix(in srgb, var(--color-success) 8%, transparent)",
            color: "var(--color-success)",
          }}
          className="reveal-panel flex items-center justify-between gap-3 rounded-md border px-4 py-3 text-control font-medium"
        >
          <span>✓ {aviso}</span>
          <button
            type="button"
            onClick={() => setAviso(null)}
            className="text-small font-semibold text-muted hover:text-heading"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* Banda Ejecutiva Unificada */}
      {resumen && (
        <MetricSummaryBand
          ariaLabel="Indicadores de mermas y food cost"
          items={[
            {
              label: "Variación Total (Fuga USD)",
              value: <AnimatedNumber value={Number(resumen.variacion_total_usd)} format="usd" duration={540} />,
              subLeft: `${Number(resumen.variacion_total_pct) >= 0 ? "+" : ""}${Number(resumen.variacion_total_pct).toFixed(2)}% sobre teórico`,
              subRight: fmtBs(resumen.variacion_total_bs),
              tone: "primary",
            },
            {
              label: "Costo de insumos (Food Cost)",
              value: <AnimatedNumber value={Number(resumen.food_cost_real_pct)} format="percent1" duration={540} />,
              subLeft: `Teórico ${Number(resumen.food_cost_teorico_pct).toFixed(1)}% · Brecha ${(Number(resumen.food_cost_real_pct) - Number(resumen.food_cost_teorico_pct)) >= 0 ? "+" : ""}${(Number(resumen.food_cost_real_pct) - Number(resumen.food_cost_teorico_pct)).toFixed(1)} pts`,
            },
            {
              label: "Merma Declarada vs. Fuga",
              value: <AnimatedNumber value={Number(resumen.merma_declarada_usd)} format="usd" duration={540} />,
              subLeft: `Fuga sin declarar: ${fmtUsd(resumen.fuga_no_explicada_usd)}`,
              subRight: `${resumen.registros_merma_totales} reg.`,
            },
            {
              label: "Semáforo de Sedes",
              value: `${resumen.sedes_optimas}/${resumen.sedes_totales} óptimas`,
              subLeft: `${resumen.sedes_alerta} en alerta · ${resumen.sedes_criticas} críticas`,
              tone: resumen.sedes_criticas > 0 ? "warning" : "success",
            },
          ]}
        />
      )}

      {/* Segmented Tabs + filtros */}
      <div className="flex flex-col gap-3 border-b border-subtle pb-3 xl:flex-row xl:items-center xl:justify-between">
        <SegmentedTabs
          ariaLabel="Vistas de Control de Mermas"
          value={tab}
          onChange={setTab}
          items={[
            { id: "analisis", label: "Teórico vs. Real" },
            { id: "bitacora", label: "Bitácora", count: mermas.length },
            { id: "cierres", label: "Cierres físicos", count: cierres.length },
            { id: "recetas", label: "Recetas", count: recetasAgrupadas.length },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filtrar categoría de insumo"
            value={filtroCategoria}
            onChange={(e) => setFiltroCategoria(e.target.value)}
            className="h-9 rounded-sm border border-subtle bg-surface px-3 text-control font-medium text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
          >
            <option value="">Todas las categorías</option>
            {Object.entries(CATEGORIA_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>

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

      {/* ===================== TAB 1: ANÁLISIS TEÓRICO VS REAL ===================== */}
      {tab === "analisis" && resumen && (
        <div className="space-y-6">
          {/* Fila 1 equilibrada: Insumos críticos (7 cols) + Gauge de tolerancia (5 cols), alineados arriba */}
          <div className="grid items-start gap-6 xl:grid-cols-12">
            <section className="rounded-lg border border-subtle bg-surface p-5 xl:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle pb-3">
                <div>
                  <h2 className="text-section font-semibold text-heading">
                    Desvío Teórico vs. Real por Insumo Crítico
                  </h2>
                  <p className="mt-1 text-small text-muted">
                    Barra superior: consumo teórico por receta · Barra inferior: consumo real físico
                  </p>
                </div>
                <span
                  title="Registros contables: salidas por merma (551) y ajustes de conteo (701/702)"
                  className="font-mono text-small font-medium tabular-nums text-muted"
                >
                  {resumen.movimientos_erp_551_count} mermas · {resumen.movimientos_erp_701_702_count} conteos
                </span>
              </div>

              <div className="mt-4 space-y-4">
                {resumen.por_insumo.slice(0, 8).map((ins) => {
                  const teoW = Math.max(4, (Number(ins.consumo_teorico_usd) / maxInsumoUsd) * 100);
                  const realW = Math.max(4, (Number(ins.consumo_real_usd) / maxInsumoUsd) * 100);
                  const barColor = SEMAFORO_META[ins.estado_semaforo]?.colorVar ?? "var(--color-primary)";
                  return (
                    <div key={ins.insumo_id} className="space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-control">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-heading">{ins.nombre}</span>
                          <span className="font-mono text-small text-muted">{ins.codigo}</span>
                        </div>
                        <div className="flex items-center gap-2 tabular-nums">
                          <span className="text-small text-muted">
                            {fmtUsd(ins.consumo_teorico_usd)} → <strong className="text-heading">{fmtUsd(ins.consumo_real_usd)}</strong>
                          </span>
                          <span style={{ color: barColor }} className="text-small font-semibold">
                            +{fmtUsd(ins.variacion_usd)} ({Number(ins.variacion_pct) >= 0 ? "+" : ""}
                            {Number(ins.variacion_pct).toFixed(1)}%)
                          </span>
                        </div>
                      </div>
                      <div className="space-y-1">
                        <div className="h-1.5 w-full overflow-hidden rounded-sm bg-page">
                          <div
                            style={{
                              transform: `scaleX(${Math.max(0.02, teoW / 100)})`,
                              backgroundColor: "var(--text-muted)",
                            }}
                            className="h-full w-full origin-left opacity-60 transition-transform duration-300 ease-out"
                          />
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-sm bg-page">
                          <div
                            style={{
                              transform: `scaleX(${Math.max(0.02, realW / 100)})`,
                              backgroundColor: barColor,
                            }}
                            className="h-full w-full origin-left transition-transform duration-300 ease-out"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <div className="xl:col-span-5">
              <HorizontalMeterPanel
                title="Sedes dentro de tolerancia"
                subtitle="Cumplimiento de merma teórica vs. real en red"
                percentage={
                  resumen.sedes_totales > 0
                    ? (resumen.sedes_optimas / resumen.sedes_totales) * 100
                    : 100
                }
                detail={`${resumen.sedes_optimas} de ${resumen.sedes_totales} sedes óptimas`}
                tone={resumen.sedes_criticas > 0 ? "primary" : "success"}
                rows={resumen.por_insumo.slice(0, 4).map((ins) => {
                  const vp = Number(ins.variacion_pct);
                  return {
                    id: ins.insumo_id,
                    label: ins.nombre,
                    value: Math.max(0, Math.min(100, 100 - Math.max(0, vp) * 10)),
                    max: 100,
                    valueText: `${vp >= 0 ? "+" : ""}${vp.toFixed(1)}%`,
                    deltaText: fmtUsd(ins.variacion_usd),
                    deltaTone: vp > 3.5 ? "danger" : vp > 2.2 ? "warning" : "success",
                    tone: vp > 3.5 ? "primary" : "heading",
                  };
                })}
              />
            </div>
          </div>

          {/* Fila 2: Pareto de causas en grilla horizontal limpia */}
          <section className="rounded-lg border border-subtle bg-surface p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-subtle pb-3">
              <div>
                <h2 className="text-section font-semibold text-heading">
                  Pareto de Causas de Merma Declarada
                </h2>
                <p className="mt-1 text-small text-muted">
                  Concentración en USD por causa raíz ({resumen.registros_merma_totales} registros)
                </p>
              </div>
            </div>

            {resumen.pareto_causas.length === 0 ? (
              <p className="py-6 text-center text-control text-muted">
                Sin mermas declaradas en el periodo seleccionado.
              </p>
            ) : (
              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {resumen.pareto_causas.map((c, idx) => {
                  const pctW = Math.max(4, (Number(c.valor_usd) / maxCausaUsd) * 100);
                  return (
                    <div key={c.causa} className="space-y-2 rounded-sm border border-subtle bg-page p-4">
                      <div className="flex items-center justify-between gap-2 text-control">
                        <span className="truncate font-semibold text-heading">
                          {idx + 1}. {c.causa_label}
                        </span>
                        <span className="shrink-0 tabular-nums font-semibold text-heading">
                          {fmtUsd(c.valor_usd)}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-sm bg-surface">
                        <div
                          style={{
                            transform: `scaleX(${Math.max(0.04, pctW / 100)})`,
                            backgroundColor:
                              idx === 0
                                ? "var(--color-primary)"
                                : idx === 1
                                  ? "var(--color-secondary)"
                                  : "var(--text-muted)",
                          }}
                          className="h-full w-full origin-left transition-transform duration-300 ease-out"
                        />
                      </div>
                      <p className="flex items-center justify-between text-small tabular-nums text-muted">
                        <span>{c.registros} evento(s) · {Number(c.porcentaje).toFixed(1)}%</span>
                        <span>{fmtBs(c.valor_bs)}</span>
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Fila 3: Ranking de 20 sedes a ancho completo sin columnas cortadas */}
          <section className="overflow-hidden rounded-lg border border-subtle bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle px-5 py-4">
              <div>
                <h2 className="text-section font-semibold text-heading">
                  Ranking de Sedes por Variación y Merma ({resumen.ranking_sedes.length} complejos)
                </h2>
                <p className="mt-1 text-small text-muted">
                  Ordenado de mayor a menor desvío % para priorizar auditoría en barra y porcionamiento
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-mono text-small font-medium tabular-nums text-muted">
                  BCV Bs. {Number(resumen.tasa_bcv_vigente).toFixed(4)}
                </span>
                <button
                  type="button"
                  aria-pressed={desgloseRanking}
                  onClick={() => setDesgloseRanking((v) => !v)}
                  className={`h-8 rounded-sm border px-3 text-small font-medium transition-colors ${
                    desgloseRanking
                      ? "border-primary bg-page text-primary-ink"
                      : "border-subtle bg-surface text-muted hover:border-primary hover:text-heading"
                  }`}
                >
                  {desgloseRanking ? "Vista compacta" : "Desglose completo"}
                </button>
              </div>
            </div>

            {/* Vista móvil en tarjetas */}
            <div className="divide-y divide-subtle md:hidden">
              {resumen.ranking_sedes.map((s) => (
                <div key={s.cine_id} className="space-y-2 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-heading">{s.sede_nombre}</p>
                      <p className="text-small text-muted">{s.ciudad}</p>
                    </div>
                    <SemaforoBadge estado={s.estado_semaforo} />
                  </div>
                  <div className="grid grid-cols-3 gap-2 rounded-sm bg-page p-3 text-small tabular-nums">
                    <div>
                      <span className="block text-muted">Teórico</span>
                      <strong className="text-heading">{fmtUsd(s.costo_teorico_usd)}</strong>
                    </div>
                    <div>
                      <span className="block text-muted">Real</span>
                      <strong className="text-heading">{fmtUsd(s.costo_real_usd)}</strong>
                    </div>
                    <div>
                      <span className="block text-muted">Var. %</span>
                      <strong className="text-primary-ink">
                        +{Number(s.variacion_pct).toFixed(2)}%
                      </strong>
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-small tabular-nums text-muted">
                    <span>Merma decl.: {fmtUsd(s.merma_declarada_usd)}</span>
                    <span>
                      Fuga: <strong className="text-danger">{fmtUsd(s.fuga_no_explicada_usd)}</strong>
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* Vista escritorio tabla densa a ancho completo (sin desbordamiento en 1280px) */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-control">
                <thead className="sticky top-0 z-10">
                  <tr className="border-b border-subtle bg-thead text-small font-medium text-thead-text">
                    <th className="whitespace-nowrap px-4 py-3">Sede</th>
                    <th className="whitespace-nowrap px-3 py-3 text-right">Venta POS</th>
                    {desgloseRanking ? (
                      <>
                        <th className="whitespace-nowrap px-3 py-3 text-right">Teórico ($)</th>
                        <th className="whitespace-nowrap px-3 py-3 text-right">Real ($)</th>
                        <th className="whitespace-nowrap px-3 py-3 text-right">Merma Decl.</th>
                        <th
                          title="Diferencia entre consumo real y teórico que no fue reportada como merma operativa"
                          className="whitespace-nowrap px-3 py-3 text-right"
                        >
                          Fuga Sin Decl.
                        </th>
                      </>
                    ) : (
                      <th className="whitespace-nowrap px-3 py-3 text-right">Real / Teórico</th>
                    )}
                    <th
                      title="Diferencia total en USD (merma declarada + fuga sin declarar)"
                      className="whitespace-nowrap px-3 py-3 text-right"
                    >
                      Variación ($)
                    </th>
                    <th className="whitespace-nowrap px-3 py-3 text-right">Var. %</th>
                    <th
                      title="Porcentaje de costo real de insumos sobre la venta POS de caramelería"
                      className="whitespace-nowrap px-3 py-3 text-right"
                    >
                      Food Cost
                    </th>
                    <th className="whitespace-nowrap px-4 py-3 text-center">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-subtle tabular-nums">
                  {resumen.ranking_sedes.map((s) => (
                    <tr key={s.cine_id} className="transition-colors hover:bg-page">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-heading">{s.sede_nombre}</div>
                        <div className="text-small text-muted">{s.ciudad}</div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right text-muted">{fmtUsd(s.ventas_pos_usd)}</td>
                      {desgloseRanking ? (
                        <>
                          <td className="whitespace-nowrap px-3 py-3 text-right text-body">{fmtUsd(s.costo_teorico_usd)}</td>
                          <td className="whitespace-nowrap px-3 py-3 text-right font-semibold text-heading">{fmtUsd(s.costo_real_usd)}</td>
                          <td className="whitespace-nowrap px-3 py-3 text-right text-body">{fmtUsd(s.merma_declarada_usd)}</td>
                          <td className="whitespace-nowrap px-3 py-3 text-right font-semibold text-danger">
                            {fmtUsd(s.fuga_no_explicada_usd)}
                          </td>
                        </>
                      ) : (
                        <td className="whitespace-nowrap px-3 py-3 text-right">
                          <div className="font-semibold text-heading">{fmtUsd(s.costo_real_usd)}</div>
                          <div className="text-small text-muted">Teór. {fmtUsd(s.costo_teorico_usd)}</div>
                        </td>
                      )}
                      <td className="whitespace-nowrap px-3 py-3 text-right">
                        <div className="font-semibold text-primary-ink">{fmtUsd(s.variacion_usd)}</div>
                        {!desgloseRanking && (
                          <div className="text-small text-danger">
                            Fuga {fmtUsd(s.fuga_no_explicada_usd)}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-semibold text-heading">
                        {Number(s.variacion_pct) >= 0 ? "+" : ""}
                        {Number(s.variacion_pct).toFixed(2)}%
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right text-muted">
                        {Number(s.food_cost_real_pct).toFixed(1)}%
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-center">
                        <SemaforoBadge estado={s.estado_semaforo} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* ===================== TAB 2: BITÁCORA DE MERMAS OPERATIVAS ===================== */}
      {tab === "bitacora" && (
        <section className="rounded-md border border-subtle bg-surface">
          <div className="flex flex-col gap-3 border-b border-subtle p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-section font-semibold text-heading">
                Bitácora de Mermas Operativas ({mermas.length})
              </h2>
              <p className="text-small text-muted">
                Registro trazable de merma por barra, turno y causa raíz valorizado en USD y Bs. BCV
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filtrar por causa"
                value={filtroCausa}
                onChange={(e) => setFiltroCausa(e.target.value)}
                className="h-9 rounded-sm border border-subtle bg-page px-2.5 text-control text-heading"
              >
                <option value="">Todas las causas</option>
                {Object.entries(CAUSA_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filtrar por turno"
                value={filtroTurno}
                onChange={(e) => setFiltroTurno(e.target.value)}
                className="h-9 rounded-sm border border-subtle bg-page px-2.5 text-control text-heading"
              >
                <option value="">Todos los turnos</option>
                {Object.entries(TURNO_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {mermas.length === 0 ? (
            <p className="px-5 py-10 text-center text-control text-muted">
              No hay mermas registradas para los filtros seleccionados.
            </p>
          ) : (
            <>
              <div className="divide-y divide-subtle md:hidden">
                {mermas.slice(0, 40).map((m) => (
                  <div key={m.id} className="space-y-1.5 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-small font-semibold text-primary-ink">{m.codigo}</span>
                      <span className="text-small tabular-nums text-muted">
                        {fmtFecha(m.fecha_operativa)} · {TURNO_LABELS[m.turno] ?? m.turno}
                      </span>
                    </div>
                    <p className="font-semibold text-heading">
                      {m.insumo_nombre} · {Number(m.cantidad).toFixed(2)} {m.unidad}
                    </p>
                    <p className="text-small text-muted">
                      {m.sede_nombre} · {m.causa_label}
                    </p>
                    <div className="flex items-center justify-between text-small tabular-nums">
                      <strong className="text-heading">{fmtUsd(m.valor_merma_usd)}</strong>
                      <span className="text-muted">{fmtBs(m.valor_merma_bs)}</span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-control">
                  <thead className="sticky top-0 z-10">
                    <tr className="border-b border-subtle bg-thead text-small font-medium text-thead-text">
                      <th className="px-4 py-2.5">Código</th>
                      <th className="px-3 py-2.5">Fecha</th>
                      <th className="px-3 py-2.5">Turno</th>
                      <th className="px-3 py-2.5">Sede</th>
                      <th className="px-3 py-2.5">Insumo</th>
                      <th className="px-3 py-2.5">Causa</th>
                      <th className="px-3 py-2.5 text-right">Cantidad</th>
                      <th className="px-3 py-2.5 text-right">Valor ($)</th>
                      <th className="px-4 py-2.5 text-right">Equiv. Bs.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-subtle tabular-nums">
                    {mermas.slice(0, 80).map((m) => (
                      <tr key={m.id} className="transition-colors hover:bg-page">
                        <td className="px-4 py-2.5 font-mono text-small font-semibold text-primary-ink">
                          {m.codigo}
                        </td>
                        <td className="px-3 py-2.5 text-muted">{fmtFecha(m.fecha_operativa)}</td>
                        <td className="px-3 py-2.5 text-body">{TURNO_LABELS[m.turno] ?? m.turno}</td>
                        <td className="px-3 py-2.5 font-medium text-heading">{m.sede_nombre}</td>
                        <td className="px-3 py-2.5 text-body" title={m.observacion ?? undefined}>
                          {m.insumo_nombre}
                        </td>
                        <td className="px-3 py-2.5 text-body">{m.causa_label}</td>
                        <td className="px-3 py-2.5 text-right font-medium text-heading">
                          {Number(m.cantidad).toFixed(2)} {m.unidad}
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold text-primary-ink">
                          {fmtUsd(m.valor_merma_usd)}
                        </td>
                        <td className="px-4 py-2.5 text-right text-muted">{fmtBs(m.valor_merma_bs)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}

      {/* ===================== TAB 3: CIERRES FÍSICOS (701/702) ===================== */}
      {tab === "cierres" && (
        <section className="rounded-md border border-subtle bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle px-4 py-3.5 sm:px-5">
            <div>
              <h2 className="text-section font-semibold text-heading">
                Cierres Físicos Teórico vs. Real ({cierres.length})
              </h2>
              <p className="text-small text-muted">
                Conciliación periódica de consumo por receta POS frente a conteos físicos en sede
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setErrorModalCierre(null);
                setModalCierre(true);
              }}
              className="press-tactile h-9 rounded-sm bg-primary px-3.5 text-control font-semibold text-inverse hover:bg-secondary"
            >
              + Nuevo Cierre Físico
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-control">
              <thead className="sticky top-0 z-10">
                <tr className="border-b border-subtle bg-thead text-small font-medium text-thead-text">
                  <th className="px-4 py-2.5">Corte</th>
                  <th className="px-3 py-2.5">Sede</th>
                  <th className="px-3 py-2.5">Insumo</th>
                  <th className="px-3 py-2.5 text-right">Teórico</th>
                  <th className="px-3 py-2.5 text-right">Real Físico</th>
                  <th className="px-3 py-2.5 text-right">Merma Decl.</th>
                  <th className="px-3 py-2.5 text-right">Fuga ($)</th>
                  <th className="px-3 py-2.5 text-right">Var. ($)</th>
                  <th className="px-3 py-2.5 text-right">Var. %</th>
                  <th className="px-4 py-2.5 text-center">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle tabular-nums">
                {cierres.slice(0, 80).map((c) => (
                  <tr key={c.id} className="transition-colors hover:bg-page">
                    <td className="px-4 py-2.5 text-muted">{fmtFecha(c.fecha_corte)}</td>
                    <td className="px-3 py-2.5 font-semibold text-heading">{c.sede_nombre}</td>
                    <td className="px-3 py-2.5 text-body">
                      {c.insumo_nombre}{" "}
                      <span className="font-mono text-small text-muted">({c.unidad})</span>
                    </td>
                    <td className="px-3 py-2.5 text-right text-body">
                      {Number(c.consumo_teorico_qty).toFixed(2)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold text-heading">
                      {Number(c.consumo_real_qty).toFixed(2)}
                    </td>
                    <td className="px-3 py-2.5 text-right text-muted">
                      {fmtUsd(c.merma_declarada_usd)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold text-danger">
                      {fmtUsd(c.fuga_no_explicada_usd)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold text-primary-ink">
                      {fmtUsd(c.variacion_usd)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold text-heading">
                      {Number(c.variacion_pct) >= 0 ? "+" : ""}
                      {Number(c.variacion_pct).toFixed(2)}%
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      <SemaforoBadge estado={c.estado_semaforo} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ===================== TAB 4: RECETAS ESTÁNDAR Y COSTOS DE INSUMOS ===================== */}
      {tab === "recetas" && (
        <div className="grid gap-4 lg:grid-cols-[1.15fr_1fr]">
          {/* Recetas estándar de porcionamiento */}
          <section className="rounded-md border border-subtle bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle px-4 py-3.5 sm:px-5">
              <div>
                <h2 className="text-section font-semibold text-heading">
                  Recetas Estándar de Caramelería ({recetasAgrupadas.length} productos)
                </h2>
                <p className="text-small text-muted">
                  Porcionamiento base para calcular consumo teórico desde ventas POS
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalReceta(true)}
                className="press-tactile h-9 rounded-sm bg-primary px-3.5 text-control font-semibold text-inverse hover:bg-secondary"
              >
                + Agregar Ingrediente
              </button>
            </div>

            <div className="divide-y divide-subtle">
              {recetasAgrupadas.map(([patron, grp]) => (
                <div key={patron} className="p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-heading">{patron}</span>
                      <span className="ml-2 rounded-sm border border-subtle bg-page px-1.5 py-0.5 text-[10.5px] font-semibold text-muted">
                        {grp.categoria}
                      </span>
                    </div>
                    <span className="text-control font-semibold tabular-nums text-primary-ink">
                      Costo teórico: {fmtUsd(grp.costoTotal)} / und
                    </span>
                  </div>
                  <div className="mt-2.5 space-y-1.5">
                    {grp.items.map((it) => (
                      <div
                        key={it.id}
                        className="flex items-center justify-between gap-2 rounded-sm bg-page px-3 py-1.5 text-small"
                      >
                        <span className="text-body">
                          <strong>{it.insumo_nombre}</strong> · {Number(it.cantidad_por_unidad).toFixed(3)}{" "}
                          {it.insumo_unidad}
                        </span>
                        <div className="flex items-center gap-3 tabular-nums">
                          <span className="font-semibold text-heading">
                            {fmtUsd(it.costo_teorico_por_unidad_usd)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setRecetaEliminarConfirm({
                                id: it.id,
                                nombre: `${it.insumo_nombre} (${patron})`,
                              })
                            }
                            className="text-small font-semibold text-danger hover:underline"
                          >
                            Quitar
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Catálogo de Insumos y Tolerancias */}
          <section className="rounded-md border border-subtle bg-surface">
            <div className="border-b border-subtle px-4 py-3.5 sm:px-5">
              <h2 className="text-section font-semibold text-heading">
                Insumos Críticos y Tolerancias ({insumos.length})
              </h2>
              <p className="text-small text-muted">
                Costo estándar USD y umbral máximo de variación permitido por insumo
              </p>
            </div>
            <div className="divide-y divide-subtle">
              {insumos.map((ins) => (
                <div key={ins.id} className="flex items-center justify-between gap-3 px-4 py-3 text-control">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-heading">{ins.nombre}</p>
                    <p className="text-small text-muted">
                      <span className="font-mono">{ins.codigo}</span> · {CATEGORIA_LABELS[ins.categoria] ?? ins.categoria} · Und:{" "}
                      {ins.unidad}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3 tabular-nums">
                    <div className="text-right">
                      <p className="font-semibold text-heading">${Number(ins.costo_unitario_usd).toFixed(4)}</p>
                      <p className="text-small text-muted">Tol. {Number(ins.tolerancia_merma_pct).toFixed(1)}%</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditInsumo(ins);
                        setEditCosto(String(Number(ins.costo_unitario_usd)));
                        setEditTol(String(Number(ins.tolerancia_merma_pct)));
                      }}
                      className="press-tactile rounded-sm border border-subtle bg-page px-2.5 py-1 text-small font-semibold text-heading hover:border-primary"
                    >
                      Editar
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* ===================== MODAL: REGISTRAR MERMA OPERATIVA ===================== */}
      <Modal
        open={modalMerma}
        closeOnBackdrop={!mCantidad && !mObs.trim() && !guardandoMerma}
        onClose={() => setModalMerma(false)}
        title="Registrar Merma Operativa (Barra / Depósito)"
        description="Asiento trazable por sede, turno y causa raíz con valoración automática USD y Bs. BCV."
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={(e) => void handleRegistrarMerma(e)} className="space-y-4">
          {errorModalMerma && (
            <div role="alert" className="rounded-r-[6px] border-l-4 border-danger bg-page px-3.5 py-2.5 text-control font-medium text-danger">
              ⚠ {errorModalMerma}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">Sede *</label>
              <select
                required
                value={mCineId}
                onChange={(e) => setMCineId(Number(e.target.value))}
                className="h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control text-heading"
              >
                {sedes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre} ({s.ciudad})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">Insumo afectado *</label>
              <select
                required
                value={mInsumoId}
                onChange={(e) => setMInsumoId(Number(e.target.value))}
                className="h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control text-heading"
              >
                {insumos.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.nombre} ({i.unidad} · ${Number(i.costo_unitario_usd).toFixed(2)})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">Fecha</label>
              <input
                type="date"
                required
                value={mFecha}
                onChange={(e) => setMFecha(e.target.value)}
                className="h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control text-heading"
              />
            </div>
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">Turno</label>
              <select
                value={mTurno}
                onChange={(e) => setMTurno(e.target.value as TurnoMerma)}
                className="h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control text-heading"
              >
                {Object.entries(TURNO_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">
                Cantidad ({insumoSelMerma?.unidad ?? "und"}) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={mCantidad}
                onChange={(e) => setMCantidad(e.target.value)}
                className="h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control font-semibold tabular-nums text-heading"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-small font-semibold text-heading">Causa raíz *</label>
            <select
              value={mCausa}
              onChange={(e) => setMCausa(e.target.value as CausaMerma)}
              className="h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control text-heading"
            >
              {Object.entries(CAUSA_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-small font-semibold text-heading">Observación operativa</label>
            <textarea
              rows={2}
              value={mObs}
              onChange={(e) => setMObs(e.target.value)}
              placeholder="Ej. Lote quemado en cotufera #2 durante función estelar de 19:00…"
              className="w-full rounded-sm border border-subtle bg-page p-3 text-control text-heading"
            />
          </div>

          <div className="flex items-center justify-between rounded-sm border border-subtle bg-page px-4 py-3 tabular-nums">
            <span className="text-control font-semibold text-muted">Impacto estimado de merma</span>
            <div className="text-right">
              <p className="text-[18px] font-semibold text-primary-ink">{fmtUsd(previewMerma.usd)}</p>
              <p className="text-small text-muted">{fmtBs(previewMerma.bs)}</p>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setModalMerma(false)}
              className="h-10 rounded-sm border border-subtle bg-surface px-4 text-control font-semibold text-heading hover:bg-page"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardandoMerma}
              className="press-tactile h-10 rounded-sm bg-primary px-5 text-control font-semibold text-inverse hover:bg-secondary disabled:opacity-60"
            >
              {guardandoMerma ? "Registrando…" : "✓ Confirmar Merma"}
            </button>
          </div>
        </form>
      </Modal>

      {/* ===================== MODAL: CIERRE FÍSICO TEÓRICO VS REAL ===================== */}
      <Modal
        open={modalCierre}
        closeOnBackdrop={!cReal && !cObs.trim() && !guardandoCierre}
        onClose={() => setModalCierre(false)}
        title="Registrar Cierre Físico (Teórico vs. Real)"
        description="Contrasta el consumo teórico por ventas POS contra el consumo real físico del periodo."
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={(e) => void handleRegistrarCierre(e)} className="space-y-4">
          {errorModalCierre && (
            <div role="alert" className="rounded-r-[6px] border-l-4 border-danger bg-page px-3.5 py-2.5 text-control font-medium text-danger">
              ⚠ {errorModalCierre}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">Sede *</label>
              <select
                required
                value={cCineId}
                onChange={(e) => setCCineId(Number(e.target.value))}
                className="h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control text-heading"
              >
                {sedes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre} ({s.ciudad})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">Insumo auditado *</label>
              <select
                required
                value={cInsumoId}
                onChange={(e) => setCInsumoId(Number(e.target.value))}
                className="h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control text-heading"
              >
                {insumos.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.nombre} ({i.unidad})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">Fecha de corte</label>
              <input
                type="date"
                required
                value={cFecha}
                onChange={(e) => setCFecha(e.target.value)}
                className="h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control text-heading"
              />
            </div>
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">Periodo (días)</label>
              <input
                type="number"
                min={1}
                max={60}
                value={cPeriodo}
                onChange={(e) => setCPeriodo(Number(e.target.value) || 7)}
                className="h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control tabular-nums text-heading"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">
                Teórico ({insumoSelCierre?.unidad ?? "und"})
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={cTeorico}
                onChange={(e) => setCTeorico(e.target.value)}
                className="h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control tabular-nums text-heading"
              />
            </div>
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">
                Real Físico ({insumoSelCierre?.unidad ?? "und"}) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={cReal}
                onChange={(e) => setCReal(e.target.value)}
                className="h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control font-semibold tabular-nums text-heading"
              />
            </div>
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">
                Merma Decl. ({insumoSelCierre?.unidad ?? "und"})
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={cMermaDecl}
                onChange={(e) => setCMermaDecl(e.target.value)}
                className="h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control tabular-nums text-heading"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-small font-semibold text-heading">Hallazgo / Plan de acción</label>
            <input
              value={cObs}
              onChange={(e) => setCObs(e.target.value)}
              placeholder="Ej. Calibrar dosificador de aceite y revisar gramaje de cotufa grande…"
              className="h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control text-heading"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-subtle bg-page px-4 py-3 tabular-nums">
            <div>
              <p className="text-small font-semibold text-muted">
                Desvío proyectado (Tolerancia: {previewCierre.tol.toFixed(1)}%)
              </p>
              <p className="text-section font-semibold text-heading">
                {previewCierre.varUsd >= 0 ? "+" : ""}
                {fmtUsd(previewCierre.varUsd)} ({previewCierre.varPct >= 0 ? "+" : ""}
                {previewCierre.varPct.toFixed(2)}%)
              </p>
            </div>
            <SemaforoBadge estado={previewCierre.sem} />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setModalCierre(false)}
              className="h-10 rounded-sm border border-subtle bg-surface px-4 text-control font-semibold text-heading hover:bg-page"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardandoCierre}
              className="press-tactile h-10 rounded-sm bg-primary px-5 text-control font-semibold text-inverse hover:bg-secondary disabled:opacity-60"
            >
              {guardandoCierre ? "Guardando…" : "✓ Registrar Cierre"}
            </button>
          </div>
        </form>
      </Modal>

      {/* ===================== MODAL: AGREGAR INGREDIENTE A RECETA ===================== */}
      <Modal
        open={modalReceta}
        onClose={() => setModalReceta(false)}
        title="Agregar Ingrediente a Receta Estándar"
        description="Define la cantidad exacta de insumo consumida por unidad vendida en POS."
        maxWidthClass="max-w-md"
      >
        <form onSubmit={(e) => void handleCrearReceta(e)} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-small font-semibold text-heading">Producto / Combo POS *</label>
            <input
              required
              value={rPatron}
              onChange={(e) => setRPatron(e.target.value)}
              placeholder="Ej. Mega combo / Cotufa Extra Grande"
              className="h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control text-heading"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">Categoría</label>
              <select
                value={rCat}
                onChange={(e) => setRCat(e.target.value)}
                className="h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control text-heading"
              >
                <option value="combo">Combo</option>
                <option value="cotufas">Cotufas</option>
                <option value="bebida">Bebida</option>
                <option value="comida">Comida</option>
                <option value="salado">Salado</option>
                <option value="golosina">Golosina</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">Cantidad por unidad *</label>
              <input
                type="number"
                step="0.0001"
                min="0.0001"
                required
                value={rQty}
                onChange={(e) => setRQty(e.target.value)}
                className="h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control tabular-nums text-heading"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-small font-semibold text-heading">Insumo *</label>
            <select
              required
              value={rInsumoId}
              onChange={(e) => setRInsumoId(Number(e.target.value))}
              className="h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control text-heading"
            >
              {insumos.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.nombre} ({i.unidad})
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalReceta(false)}
              className="h-9 rounded-sm border border-subtle bg-surface px-4 text-control font-semibold text-heading"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardandoReceta}
              className="press-tactile h-9 rounded-sm bg-primary px-4 text-control font-semibold text-inverse hover:bg-secondary disabled:opacity-60"
            >
              {guardandoReceta ? "Guardando…" : "Guardar Receta"}
            </button>
          </div>
        </form>
      </Modal>

      {/* ===================== MODAL: EDITAR COSTO Y TOLERANCIA DE INSUMO ===================== */}
      <Modal
        open={editInsumo !== null}
        onClose={() => setEditInsumo(null)}
        title={editInsumo ? `Editar Insumo · ${editInsumo.codigo}` : "Editar Insumo"}
        description={editInsumo?.nombre}
        maxWidthClass="max-w-sm"
      >
        <form onSubmit={(e) => void handleGuardarInsumo(e)} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-small font-semibold text-heading">Costo Unitario Estándar (USD)</label>
            <input
              type="number"
              step="0.0001"
              min="0"
              required
              value={editCosto}
              onChange={(e) => setEditCosto(e.target.value)}
              className="h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control font-semibold tabular-nums text-heading"
            />
          </div>
          <div>
            <label className="mb-1 block text-small font-semibold text-heading">Tolerancia máxima de merma (%)</label>
            <input
              type="number"
              step="0.1"
              min="0"
              max="50"
              required
              value={editTol}
              onChange={(e) => setEditTol(e.target.value)}
              className="h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control font-semibold tabular-nums text-heading"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditInsumo(null)}
              className="h-9 rounded-sm border border-subtle bg-surface px-4 text-control font-semibold text-heading"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardandoInsumo}
              className="press-tactile h-9 rounded-sm bg-primary px-4 text-control font-semibold text-inverse hover:bg-secondary disabled:opacity-60"
            >
              {guardandoInsumo ? "Guardando…" : "Actualizar"}
            </button>
          </div>
        </form>
      </Modal>
      <ConfirmModal
        open={recetaEliminarConfirm !== null}
        title="Quitar ingrediente de receta"
        description={`¿Seguro que desea eliminar "${recetaEliminarConfirm?.nombre ?? ""}" de la receta estándar?`}
        impacto="El cálculo teórico de consumo y variación se recalculará sin este ingrediente."
        confirmLabel="Quitar ingrediente"
        loading={eliminandoReceta}
        onCancel={() => setRecetaEliminarConfirm(null)}
        onConfirm={() => {
          if (recetaEliminarConfirm) void handleEliminarReceta(recetaEliminarConfirm.id);
        }}
      />
    </div>
  );
}
