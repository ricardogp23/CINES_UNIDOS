"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from "react";

import { AnimatedNumber } from "@/components/AnimatedNumber";
import {
  CalendarioVenezuelaRange,
  getHoyVenezuelaIso,
} from "@/components/CalendarioVenezuelaRange";
import { CinesLoaderOverlay } from "@/components/CinesLoaderOverlay";
import { CinesSuccessOverlay } from "@/components/CinesSuccessOverlay";
import { Modal } from "@/components/Modal";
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
  diferencia_conteo: "Diferencia Conteo Físico (702)",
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
      className="inline-flex items-center gap-1 rounded-[5px] border px-2 py-0.5 text-[11px] font-bold"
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

  // Cápsula deslizante de pestañas
  const tabRefs = useRef<Record<TabMermas, HTMLButtonElement | null>>({
    analisis: null,
    bitacora: null,
    cierres: null,
    recetas: null,
  });
  const [tabIndicator, setTabIndicator] = useState({ left: 0, width: 0, ready: false });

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
    setError(null);
    try {
      await api.eliminarRecetaEstandar(recetaId);
      setAviso("Ingrediente eliminado de la receta estándar.");
      void cargarTodo();
    } catch (err) {
      setError(errorMessage(err));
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
    <div className="space-y-5">
      <CinesLoaderOverlay visible={cargando && !resumen} label="Calculando costo teórico vs. real…" />

      <CinesSuccessOverlay
        visible={exitoOverlay !== null}
        title={exitoOverlay?.title ?? ""}
        detail={exitoOverlay?.detail}
        subtitle={exitoOverlay?.subtitle}
        onComplete={() => setExitoOverlay(null)}
      />

      {/* Cabecera ejecutiva */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-[24px] font-semibold leading-[1.15] tracking-[-0.02em] text-heading sm:text-[28px]">
            Control de Mermas y Costo Teórico vs. Real
          </h1>
          <p className="mt-1 text-[13px] text-muted sm:text-[14px]">
            Rentabilidad de Caramelería · {sedeLabel} · Recetas estándar vs. mermas 551 y conteos físicos 701/702
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <button
            type="button"
            disabled={exportando !== null}
            onClick={() => void handleExportar("excel")}
            className="press-tactile inline-flex h-10 items-center justify-center gap-1.5 rounded-[8px] border border-subtle bg-surface px-3 text-[13px] font-semibold text-heading hover:border-primary disabled:opacity-60"
          >
            {exportando === "excel" ? "Generando…" : "Excel"}
          </button>
          <button
            type="button"
            disabled={exportando !== null}
            onClick={() => void handleExportar("pdf")}
            className="press-tactile inline-flex h-10 items-center justify-center gap-1.5 rounded-[8px] border border-subtle bg-surface px-3.5 text-[13px] font-semibold text-heading hover:border-primary disabled:opacity-60"
          >
            {exportando === "pdf" ? "Generando…" : "Reporte PDF"}
          </button>
          <button
            type="button"
            onClick={() => {
              setErrorModalCierre(null);
              setModalCierre(true);
            }}
            className="press-tactile inline-flex h-10 items-center justify-center gap-1.5 rounded-[8px] border border-subtle bg-surface px-3.5 text-[13px] font-semibold text-heading hover:border-primary"
          >
            + Cierre Físico
          </button>
          <button
            type="button"
            onClick={() => {
              setErrorModalMerma(null);
              setModalMerma(true);
            }}
            className="press-tactile inline-flex h-10 items-center justify-center gap-1.5 rounded-[8px] bg-primary px-4 text-[13px] font-semibold text-inverse hover:bg-secondary"
          >
            + Registrar Merma
          </button>
        </div>
      </header>

      {/* Alertas */}
      {error && (
        <div
          role="alert"
          className="reveal-panel rounded-r-[6px] border-l-4 border-danger bg-surface px-4 py-3 text-[13px] font-medium text-danger"
        >
          ⚠ {error}
        </div>
      )}
      {aviso && (
        <div
          role="status"
          className="reveal-panel flex items-center justify-between gap-3 rounded-r-[6px] border-l-4 border-success bg-surface px-4 py-3 text-[13px] font-medium text-success"
        >
          <span>✓ {aviso}</span>
          <button
            type="button"
            onClick={() => setAviso(null)}
            className="text-[12px] font-semibold text-muted hover:text-heading"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* 4 KPIs ejecutivos */}
      {resumen && (
        <section aria-label="Indicadores de mermas y food cost" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div
            style={{ "--stagger-delay": "0ms" } as CSSProperties}
            className="panel-stagger rounded-[10px] border border-subtle bg-surface p-4"
          >
            <p className="text-[11.5px] font-semibold text-muted">Variación Total (Fuga USD)</p>
            <p className="mt-1 text-[22px] font-bold leading-none tabular-nums text-primary-ink sm:text-[26px]">
              <AnimatedNumber value={Number(resumen.variacion_total_usd)} format="usd" duration={540} />
            </p>
            <p className="mt-1.5 text-[11.5px] tabular-nums text-muted">
              {Number(resumen.variacion_total_pct) >= 0 ? "+" : ""}
              {Number(resumen.variacion_total_pct).toFixed(2)}% sobre teórico · {fmtBs(resumen.variacion_total_bs)}
            </p>
          </div>

          <div
            style={{ "--stagger-delay": "45ms" } as CSSProperties}
            className="panel-stagger rounded-[10px] border border-subtle bg-surface p-4"
          >
            <p className="text-[11.5px] font-semibold text-muted">Food Cost Real vs. Teórico</p>
            <p className="mt-1 text-[22px] font-bold leading-none tabular-nums text-heading sm:text-[26px]">
              <AnimatedNumber value={Number(resumen.food_cost_real_pct)} format="percent1" duration={540} />
            </p>
            <p className="mt-1.5 text-[11.5px] tabular-nums text-muted">
              Teórico {Number(resumen.food_cost_teorico_pct).toFixed(1)}% · Brecha{" "}
              {(Number(resumen.food_cost_real_pct) - Number(resumen.food_cost_teorico_pct)) >= 0 ? "+" : ""}
              {(Number(resumen.food_cost_real_pct) - Number(resumen.food_cost_teorico_pct)).toFixed(1)} pts
            </p>
          </div>

          <div
            style={{ "--stagger-delay": "90ms" } as CSSProperties}
            className="panel-stagger rounded-[10px] border border-subtle bg-surface p-4"
          >
            <p className="text-[11.5px] font-semibold text-muted">Merma Declarada vs. Fuga</p>
            <p className="mt-1 text-[22px] font-bold leading-none tabular-nums text-heading sm:text-[26px]">
              <AnimatedNumber value={Number(resumen.merma_declarada_usd)} format="usd" duration={540} />
            </p>
            <p className="mt-1.5 text-[11.5px] tabular-nums text-muted">
              Fuga sin declarar: <strong className="text-danger">{fmtUsd(resumen.fuga_no_explicada_usd)}</strong> ·{" "}
              {resumen.registros_merma_totales} reg.
            </p>
          </div>

          <div
            style={{ "--stagger-delay": "135ms" } as CSSProperties}
            className="panel-stagger rounded-[10px] border border-subtle bg-surface p-4"
          >
            <p className="text-[11.5px] font-semibold text-muted">Semáforo de Sedes</p>
            <p className="mt-1 text-[22px] font-bold leading-none tabular-nums text-success sm:text-[26px]">
              {resumen.sedes_optimas}/{resumen.sedes_totales} óptimas
            </p>
            <p className="mt-1.5 text-[11.5px] tabular-nums text-muted">
              {resumen.sedes_alerta} en alerta ·{" "}
              <strong className={resumen.sedes_criticas > 0 ? "text-danger" : "text-muted"}>
                {resumen.sedes_criticas} críticas
              </strong>
            </p>
          </div>
        </section>
      )}

      {/* Barra de pestañas deslizante + filtros globales */}
      <div className="flex flex-col gap-3 rounded-[10px] border border-subtle bg-surface p-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative flex w-full overflow-x-auto rounded-[8px] border border-subtle bg-page p-1 lg:w-auto">
          {tabIndicator.ready && (
            <span
              aria-hidden="true"
              style={{
                transform: `translateX(${tabIndicator.left - 4}px)`,
                width: `${tabIndicator.width}px`,
              }}
              className="pointer-events-none absolute bottom-1 top-1 rounded-[6px] bg-surface shadow-sm transition-all duration-200 ease-out"
            />
          )}
          {(
            [
              { id: "analisis", label: "Teórico vs. Real" },
              { id: "bitacora", label: `Bitácora (${mermas.length})` },
              { id: "cierres", label: `Cierres 701/702 (${cierres.length})` },
              { id: "recetas", label: `Recetas (${recetasAgrupadas.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              ref={(el) => {
                tabRefs.current[t.id] = el;
              }}
              type="button"
              onClick={() => setTab(t.id)}
              className={`relative z-10 whitespace-nowrap rounded-[6px] px-3.5 py-1.5 text-[13px] font-semibold transition-colors ${
                tab === t.id ? "text-heading" : "text-muted hover:text-heading"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filtrar categoría de insumo"
            value={filtroCategoria}
            onChange={(e) => setFiltroCategoria(e.target.value)}
            className="h-9 rounded-[8px] border border-subtle bg-page px-2.5 text-[12.5px] font-medium text-heading"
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
        <div className="space-y-5">
          {/* Composición visual asimétrica: Insumos (56%) + Pareto de Causas (44%) */}
          <div className="grid gap-4 lg:grid-cols-[1.28fr_1fr]">
            <section className="rounded-[10px] border border-subtle bg-surface p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle pb-3">
                <div>
                  <h2 className="text-[16px] font-semibold text-heading">
                    Desvío Teórico vs. Real por Insumo Crítico
                  </h2>
                  <p className="text-[12px] text-muted">
                    Barra superior: consumo teórico por receta · Barra inferior: consumo real físico
                  </p>
                </div>
                <span className="text-[11.5px] font-semibold tabular-nums text-muted">
                  ERP vinculados: {resumen.movimientos_erp_551_count} mermas 551 · {resumen.movimientos_erp_701_702_count} conteos 701/702
                </span>
              </div>

              <div className="mt-4 space-y-3.5">
                {resumen.por_insumo.slice(0, 8).map((ins) => {
                  const teoW = Math.max(4, (Number(ins.consumo_teorico_usd) / maxInsumoUsd) * 100);
                  const realW = Math.max(4, (Number(ins.consumo_real_usd) / maxInsumoUsd) * 100);
                  const barColor = SEMAFORO_META[ins.estado_semaforo]?.colorVar ?? "var(--color-primary)";
                  return (
                    <div key={ins.insumo_id} className="space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-heading">{ins.nombre}</span>
                          <span className="font-mono text-[11px] text-muted">{ins.codigo}</span>
                        </div>
                        <div className="flex items-center gap-2 tabular-nums">
                          <span className="text-[12px] text-muted">
                            {fmtUsd(ins.consumo_teorico_usd)} → <strong className="text-heading">{fmtUsd(ins.consumo_real_usd)}</strong>
                          </span>
                          <span style={{ color: barColor }} className="text-[12px] font-bold">
                            +{fmtUsd(ins.variacion_usd)} ({Number(ins.variacion_pct) >= 0 ? "+" : ""}
                            {Number(ins.variacion_pct).toFixed(1)}%)
                          </span>
                        </div>
                      </div>
                      <div className="space-y-1">
                        <div className="h-1.5 w-full overflow-hidden rounded-sm bg-page">
                          <div
                            style={{ width: `${teoW}%`, backgroundColor: "var(--text-muted)" }}
                            className="h-full opacity-60 transition-all duration-300"
                          />
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-sm bg-page">
                          <div
                            style={{ width: `${realW}%`, backgroundColor: barColor }}
                            className="h-full transition-all duration-300"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="rounded-[10px] border border-subtle bg-surface p-4 sm:p-5">
              <div className="border-b border-subtle pb-3">
                <h2 className="text-[16px] font-semibold text-heading">
                  Pareto de Causas de Merma Declarada
                </h2>
                <p className="text-[12px] text-muted">
                  Concentración en USD por causa raíz ({resumen.registros_merma_totales} registros)
                </p>
              </div>

              {resumen.pareto_causas.length === 0 ? (
                <p className="py-8 text-center text-[13px] text-muted">
                  Sin mermas declaradas en el periodo seleccionado.
                </p>
              ) : (
                <div className="mt-4 space-y-3.5">
                  {resumen.pareto_causas.map((c, idx) => {
                    const pctW = Math.max(4, (Number(c.valor_usd) / maxCausaUsd) * 100);
                    return (
                      <div key={c.causa} className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-[12.5px]">
                          <span className="truncate font-semibold text-heading">
                            {idx + 1}. {c.causa_label}
                          </span>
                          <span className="shrink-0 tabular-nums font-bold text-heading">
                            {fmtUsd(c.valor_usd)}{" "}
                            <span className="font-normal text-muted">({Number(c.porcentaje).toFixed(1)}%)</span>
                          </span>
                        </div>
                        <div className="h-2.5 w-full overflow-hidden rounded-sm bg-page">
                          <div
                            style={{
                              width: `${pctW}%`,
                              backgroundColor:
                                idx === 0
                                  ? "var(--color-primary)"
                                  : idx === 1
                                    ? "var(--color-secondary)"
                                    : "var(--text-muted)",
                            }}
                            className="h-full transition-all duration-300"
                          />
                        </div>
                        <p className="text-[11px] tabular-nums text-muted">
                          {c.registros} evento(s) · {fmtBs(c.valor_bs)}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Ranking de Sedes por % de Merma y Variación USD */}
          <section className="rounded-[10px] border border-subtle bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle px-4 py-3.5 sm:px-5">
              <div>
                <h2 className="text-[16px] font-semibold text-heading">
                  Ranking de Sedes por Variación y Merma ({resumen.ranking_sedes.length} complejos)
                </h2>
                <p className="text-[12px] text-muted">
                  Ordenado de mayor a menor desvío % para priorizar auditoría en barra y porcionamiento
                </p>
              </div>
              <span className="text-[11.5px] font-semibold tabular-nums text-muted">
                Tasa BCV: Bs. {Number(resumen.tasa_bcv_vigente).toFixed(4)}/USD
              </span>
            </div>

            {/* Vista móvil en tarjetas */}
            <div className="divide-y divide-subtle md:hidden">
              {resumen.ranking_sedes.map((s) => (
                <div key={s.cine_id} className="space-y-2 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-heading">{s.sede_nombre}</p>
                      <p className="text-[11.5px] text-muted">{s.ciudad}</p>
                    </div>
                    <SemaforoBadge estado={s.estado_semaforo} />
                  </div>
                  <div className="grid grid-cols-3 gap-2 rounded-[6px] bg-page p-2.5 text-[11.5px] tabular-nums">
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
                  <div className="flex items-center justify-between text-[11.5px] tabular-nums text-muted">
                    <span>Merma decl.: {fmtUsd(s.merma_declarada_usd)}</span>
                    <span>
                      Fuga: <strong className="text-danger">{fmtUsd(s.fuga_no_explicada_usd)}</strong>
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* Vista escritorio tabla densa */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-[12.5px]">
                <thead>
                  <tr className="border-b border-subtle bg-secondary text-[11px] font-semibold uppercase tracking-wide text-inverse">
                    <th className="px-4 py-2.5">Sede</th>
                    <th className="px-3 py-2.5 text-right">Venta POS</th>
                    <th className="px-3 py-2.5 text-right">Teórico ($)</th>
                    <th className="px-3 py-2.5 text-right">Real ($)</th>
                    <th className="px-3 py-2.5 text-right">Merma Decl.</th>
                    <th className="px-3 py-2.5 text-right">Fuga Sin Decl.</th>
                    <th className="px-3 py-2.5 text-right">Variación ($)</th>
                    <th className="px-3 py-2.5 text-right">Var. %</th>
                    <th className="px-3 py-2.5 text-right">Food Cost</th>
                    <th className="px-4 py-2.5 text-center">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-subtle tabular-nums">
                  {resumen.ranking_sedes.map((s) => (
                    <tr key={s.cine_id} className="transition-colors hover:bg-page">
                      <td className="px-4 py-2.5">
                        <span className="font-semibold text-heading">{s.sede_nombre}</span>
                        <span className="ml-1.5 text-[11px] text-muted">{s.ciudad}</span>
                      </td>
                      <td className="px-3 py-2.5 text-right text-muted">{fmtUsd(s.ventas_pos_usd)}</td>
                      <td className="px-3 py-2.5 text-right text-body">{fmtUsd(s.costo_teorico_usd)}</td>
                      <td className="px-3 py-2.5 text-right font-semibold text-heading">{fmtUsd(s.costo_real_usd)}</td>
                      <td className="px-3 py-2.5 text-right text-body">{fmtUsd(s.merma_declarada_usd)}</td>
                      <td className="px-3 py-2.5 text-right font-semibold text-danger">
                        {fmtUsd(s.fuga_no_explicada_usd)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-bold text-primary-ink">
                        {fmtUsd(s.variacion_usd)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-bold text-heading">
                        {Number(s.variacion_pct) >= 0 ? "+" : ""}
                        {Number(s.variacion_pct).toFixed(2)}%
                      </td>
                      <td className="px-3 py-2.5 text-right text-muted">
                        {Number(s.food_cost_real_pct).toFixed(1)}%
                      </td>
                      <td className="px-4 py-2.5 text-center">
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
        <section className="rounded-[10px] border border-subtle bg-surface">
          <div className="flex flex-col gap-3 border-b border-subtle p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-[16px] font-semibold text-heading">
                Bitácora de Mermas Operativas ({mermas.length})
              </h2>
              <p className="text-[12px] text-muted">
                Registro trazable de merma por barra, turno y causa raíz valorizado en USD y Bs. BCV
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filtrar por causa"
                value={filtroCausa}
                onChange={(e) => setFiltroCausa(e.target.value)}
                className="h-9 rounded-[8px] border border-subtle bg-page px-2.5 text-[12.5px] text-heading"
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
                className="h-9 rounded-[8px] border border-subtle bg-page px-2.5 text-[12.5px] text-heading"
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
            <p className="px-5 py-10 text-center text-[13px] text-muted">
              No hay mermas registradas para los filtros seleccionados.
            </p>
          ) : (
            <>
              <div className="divide-y divide-subtle md:hidden">
                {mermas.slice(0, 40).map((m) => (
                  <div key={m.id} className="space-y-1.5 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[12px] font-bold text-primary-ink">{m.codigo}</span>
                      <span className="text-[11.5px] tabular-nums text-muted">
                        {fmtFecha(m.fecha_operativa)} · {TURNO_LABELS[m.turno] ?? m.turno}
                      </span>
                    </div>
                    <p className="font-semibold text-heading">
                      {m.insumo_nombre} · {Number(m.cantidad).toFixed(2)} {m.unidad}
                    </p>
                    <p className="text-[12px] text-muted">
                      {m.sede_nombre} · {m.causa_label}
                    </p>
                    <div className="flex items-center justify-between text-[12px] tabular-nums">
                      <strong className="text-heading">{fmtUsd(m.valor_merma_usd)}</strong>
                      <span className="text-muted">{fmtBs(m.valor_merma_bs)}</span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-[12.5px]">
                  <thead>
                    <tr className="border-b border-subtle bg-secondary text-[11px] font-semibold uppercase tracking-wide text-inverse">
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
                        <td className="px-4 py-2.5 font-mono text-[12px] font-bold text-primary-ink">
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
                        <td className="px-3 py-2.5 text-right font-bold text-primary-ink">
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
        <section className="rounded-[10px] border border-subtle bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle px-4 py-3.5 sm:px-5">
            <div>
              <h2 className="text-[16px] font-semibold text-heading">
                Cierres Físicos Teórico vs. Real ({cierres.length})
              </h2>
              <p className="text-[12px] text-muted">
                Conciliación periódica de consumo por receta POS frente a conteos físicos 701/702
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setErrorModalCierre(null);
                setModalCierre(true);
              }}
              className="press-tactile h-9 rounded-[8px] bg-primary px-3.5 text-[12.5px] font-semibold text-inverse hover:bg-secondary"
            >
              + Nuevo Cierre Físico
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-subtle bg-secondary text-[11px] font-semibold uppercase tracking-wide text-inverse">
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
                      <span className="font-mono text-[11px] text-muted">({c.unidad})</span>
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
                    <td className="px-3 py-2.5 text-right font-bold text-primary-ink">
                      {fmtUsd(c.variacion_usd)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-bold text-heading">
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
          <section className="rounded-[10px] border border-subtle bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle px-4 py-3.5 sm:px-5">
              <div>
                <h2 className="text-[16px] font-semibold text-heading">
                  Recetas Estándar de Caramelería ({recetasAgrupadas.length} productos)
                </h2>
                <p className="text-[12px] text-muted">
                  Porcionamiento base para calcular consumo teórico desde ventas POS
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalReceta(true)}
                className="press-tactile h-9 rounded-[8px] bg-primary px-3.5 text-[12.5px] font-semibold text-inverse hover:bg-secondary"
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
                      <span className="ml-2 rounded-[4px] border border-subtle bg-page px-1.5 py-0.5 text-[10.5px] font-semibold uppercase text-muted">
                        {grp.categoria}
                      </span>
                    </div>
                    <span className="text-[12.5px] font-bold tabular-nums text-primary-ink">
                      Costo teórico: {fmtUsd(grp.costoTotal)} / und
                    </span>
                  </div>
                  <div className="mt-2.5 space-y-1.5">
                    {grp.items.map((it) => (
                      <div
                        key={it.id}
                        className="flex items-center justify-between gap-2 rounded-[6px] bg-page px-3 py-1.5 text-[12px]"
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
                            onClick={() => void handleEliminarReceta(it.id)}
                            className="text-[11px] font-semibold text-danger hover:underline"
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
          <section className="rounded-[10px] border border-subtle bg-surface">
            <div className="border-b border-subtle px-4 py-3.5 sm:px-5">
              <h2 className="text-[16px] font-semibold text-heading">
                Insumos Críticos y Tolerancias ({insumos.length})
              </h2>
              <p className="text-[12px] text-muted">
                Costo estándar USD y umbral máximo de variación permitido por insumo
              </p>
            </div>
            <div className="divide-y divide-subtle">
              {insumos.map((ins) => (
                <div key={ins.id} className="flex items-center justify-between gap-3 px-4 py-3 text-[12.5px]">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-heading">{ins.nombre}</p>
                    <p className="text-[11.5px] text-muted">
                      <span className="font-mono">{ins.codigo}</span> · {CATEGORIA_LABELS[ins.categoria] ?? ins.categoria} · Und:{" "}
                      {ins.unidad}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3 tabular-nums">
                    <div className="text-right">
                      <p className="font-bold text-heading">${Number(ins.costo_unitario_usd).toFixed(4)}</p>
                      <p className="text-[11px] text-muted">Tol. {Number(ins.tolerancia_merma_pct).toFixed(1)}%</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditInsumo(ins);
                        setEditCosto(String(Number(ins.costo_unitario_usd)));
                        setEditTol(String(Number(ins.tolerancia_merma_pct)));
                      }}
                      className="press-tactile rounded-[6px] border border-subtle bg-page px-2.5 py-1 text-[11.5px] font-semibold text-heading hover:border-primary"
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
        onClose={() => setModalMerma(false)}
        title="Registrar Merma Operativa (Barra / Depósito)"
        description="Asiento trazable por sede, turno y causa raíz con valoración automática USD y Bs. BCV."
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={(e) => void handleRegistrarMerma(e)} className="space-y-4">
          {errorModalMerma && (
            <div role="alert" className="rounded-r-[6px] border-l-4 border-danger bg-page px-3.5 py-2.5 text-[12.5px] font-medium text-danger">
              ⚠ {errorModalMerma}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[12px] font-semibold text-heading">Sede *</label>
              <select
                required
                value={mCineId}
                onChange={(e) => setMCineId(Number(e.target.value))}
                className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading"
              >
                {sedes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre} ({s.ciudad})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-semibold text-heading">Insumo afectado *</label>
              <select
                required
                value={mInsumoId}
                onChange={(e) => setMInsumoId(Number(e.target.value))}
                className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading"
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
              <label className="mb-1 block text-[12px] font-semibold text-heading">Fecha</label>
              <input
                type="date"
                required
                value={mFecha}
                onChange={(e) => setMFecha(e.target.value)}
                className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-semibold text-heading">Turno</label>
              <select
                value={mTurno}
                onChange={(e) => setMTurno(e.target.value as TurnoMerma)}
                className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading"
              >
                {Object.entries(TURNO_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-semibold text-heading">
                Cantidad ({insumoSelMerma?.unidad ?? "und"}) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={mCantidad}
                onChange={(e) => setMCantidad(e.target.value)}
                className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] font-semibold tabular-nums text-heading"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[12px] font-semibold text-heading">Causa raíz *</label>
            <select
              value={mCausa}
              onChange={(e) => setMCausa(e.target.value as CausaMerma)}
              className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading"
            >
              {Object.entries(CAUSA_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[12px] font-semibold text-heading">Observación operativa</label>
            <textarea
              rows={2}
              value={mObs}
              onChange={(e) => setMObs(e.target.value)}
              placeholder="Ej. Lote quemado en cotufera #2 durante función estelar de 19:00…"
              className="w-full rounded-[8px] border border-subtle bg-page p-3 text-[13px] text-heading"
            />
          </div>

          <div className="flex items-center justify-between rounded-[8px] border border-subtle bg-page px-4 py-3 tabular-nums">
            <span className="text-[12.5px] font-semibold text-muted">Impacto estimado de merma</span>
            <div className="text-right">
              <p className="text-[18px] font-bold text-primary-ink">{fmtUsd(previewMerma.usd)}</p>
              <p className="text-[11.5px] text-muted">{fmtBs(previewMerma.bs)}</p>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setModalMerma(false)}
              className="h-10 rounded-[8px] border border-subtle bg-surface px-4 text-[13px] font-semibold text-heading hover:bg-page"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardandoMerma}
              className="press-tactile h-10 rounded-[8px] bg-primary px-5 text-[13px] font-semibold text-inverse hover:bg-secondary disabled:opacity-60"
            >
              {guardandoMerma ? "Registrando…" : "✓ Confirmar Merma"}
            </button>
          </div>
        </form>
      </Modal>

      {/* ===================== MODAL: CIERRE FÍSICO TEÓRICO VS REAL ===================== */}
      <Modal
        open={modalCierre}
        onClose={() => setModalCierre(false)}
        title="Registrar Cierre Físico (Teórico vs. Real 701/702)"
        description="Contrasta el consumo teórico por ventas POS contra el consumo real físico del periodo."
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={(e) => void handleRegistrarCierre(e)} className="space-y-4">
          {errorModalCierre && (
            <div role="alert" className="rounded-r-[6px] border-l-4 border-danger bg-page px-3.5 py-2.5 text-[12.5px] font-medium text-danger">
              ⚠ {errorModalCierre}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[12px] font-semibold text-heading">Sede *</label>
              <select
                required
                value={cCineId}
                onChange={(e) => setCCineId(Number(e.target.value))}
                className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading"
              >
                {sedes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre} ({s.ciudad})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-semibold text-heading">Insumo auditado *</label>
              <select
                required
                value={cInsumoId}
                onChange={(e) => setCInsumoId(Number(e.target.value))}
                className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading"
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
              <label className="mb-1 block text-[12px] font-semibold text-heading">Fecha de corte</label>
              <input
                type="date"
                required
                value={cFecha}
                onChange={(e) => setCFecha(e.target.value)}
                className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-semibold text-heading">Periodo (días)</label>
              <input
                type="number"
                min={1}
                max={60}
                value={cPeriodo}
                onChange={(e) => setCPeriodo(Number(e.target.value) || 7)}
                className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] tabular-nums text-heading"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[12px] font-semibold text-heading">
                Teórico ({insumoSelCierre?.unidad ?? "und"})
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={cTeorico}
                onChange={(e) => setCTeorico(e.target.value)}
                className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] tabular-nums text-heading"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-semibold text-heading">
                Real Físico ({insumoSelCierre?.unidad ?? "und"}) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={cReal}
                onChange={(e) => setCReal(e.target.value)}
                className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] font-semibold tabular-nums text-heading"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-semibold text-heading">
                Merma Decl. ({insumoSelCierre?.unidad ?? "und"})
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={cMermaDecl}
                onChange={(e) => setCMermaDecl(e.target.value)}
                className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] tabular-nums text-heading"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[12px] font-semibold text-heading">Hallazgo / Plan de acción</label>
            <input
              value={cObs}
              onChange={(e) => setCObs(e.target.value)}
              placeholder="Ej. Calibrar dosificador de aceite y revisar gramaje de cotufa grande…"
              className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-subtle bg-page px-4 py-3 tabular-nums">
            <div>
              <p className="text-[11.5px] font-semibold text-muted">
                Desvío proyectado (Tolerancia: {previewCierre.tol.toFixed(1)}%)
              </p>
              <p className="text-[16px] font-bold text-heading">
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
              className="h-10 rounded-[8px] border border-subtle bg-surface px-4 text-[13px] font-semibold text-heading hover:bg-page"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardandoCierre}
              className="press-tactile h-10 rounded-[8px] bg-primary px-5 text-[13px] font-semibold text-inverse hover:bg-secondary disabled:opacity-60"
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
            <label className="mb-1 block text-[12px] font-semibold text-heading">Producto / Combo POS *</label>
            <input
              required
              value={rPatron}
              onChange={(e) => setRPatron(e.target.value)}
              placeholder="Ej. Mega combo / Cotufa Extra Grande"
              className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[12px] font-semibold text-heading">Categoría</label>
              <select
                value={rCat}
                onChange={(e) => setRCat(e.target.value)}
                className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading"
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
              <label className="mb-1 block text-[12px] font-semibold text-heading">Cantidad por unidad *</label>
              <input
                type="number"
                step="0.0001"
                min="0.0001"
                required
                value={rQty}
                onChange={(e) => setRQty(e.target.value)}
                className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] tabular-nums text-heading"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold text-heading">Insumo *</label>
            <select
              required
              value={rInsumoId}
              onChange={(e) => setRInsumoId(Number(e.target.value))}
              className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading"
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
              className="h-9 rounded-[8px] border border-subtle bg-surface px-4 text-[13px] font-semibold text-heading"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardandoReceta}
              className="press-tactile h-9 rounded-[8px] bg-primary px-4 text-[13px] font-semibold text-inverse hover:bg-secondary disabled:opacity-60"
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
            <label className="mb-1 block text-[12px] font-semibold text-heading">Costo Unitario Estándar (USD)</label>
            <input
              type="number"
              step="0.0001"
              min="0"
              required
              value={editCosto}
              onChange={(e) => setEditCosto(e.target.value)}
              className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] font-semibold tabular-nums text-heading"
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold text-heading">Tolerancia máxima de merma (%)</label>
            <input
              type="number"
              step="0.1"
              min="0"
              max="50"
              required
              value={editTol}
              onChange={(e) => setEditTol(e.target.value)}
              className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] font-semibold tabular-nums text-heading"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditInsumo(null)}
              className="h-9 rounded-[8px] border border-subtle bg-surface px-4 text-[13px] font-semibold text-heading"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardandoInsumo}
              className="press-tactile h-9 rounded-[8px] bg-primary px-4 text-[13px] font-semibold text-inverse hover:bg-secondary disabled:opacity-60"
            >
              {guardandoInsumo ? "Guardando…" : "Actualizar"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
