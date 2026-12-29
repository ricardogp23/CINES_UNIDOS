"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import {
  CalendarioVenezuelaRange,
  getHoyVenezuelaIso,
} from "@/components/CalendarioVenezuelaRange";
import { CinesLoaderOverlay } from "@/components/CinesLoaderOverlay";
import { Modal } from "@/components/Modal";
import {
  HorizontalMeterPanel,
  InlineAlertBanner,
  MetricSummaryBand,
  PageHeader,
  SegmentedTabs,
  type MetricBandCell,
} from "@/components/ModuloUI";
import { useAuth } from "@/context/AuthContext";
import { useSedeActiva } from "@/context/SedeContext";
import { api, errorMessage } from "@/lib/api";
import {
  FORMATOS_OFICIALES_VE,
  IDIOMAS_OFICIALES,
  type CarteleraRentabilidadResponse,
  type FormatoOficialVE,
  type FuncionProgramadaRead,
  type IdiomaOficial,
  type ProgramacionCarteleraResponse,
  type RecomendacionCartelera,
  type Sala,
} from "@/types";

type TabCartelera = "formatos" | "decisiones" | "parrilla";
type FiltroRecomendacion = "todas" | RecomendacionCartelera;

function isoHaceDias(dias: number): string {
  const [y, m, d] = getHoyVenezuelaIso().split("-").map(Number);
  const dt = new Date(y ?? 2026, (m ?? 1) - 1, d ?? 1);
  dt.setDate(dt.getDate() - dias);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

function fmtUsd(val: string | number | null | undefined, digits = 2): string {
  const n = Number(val ?? 0);
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(Number.isFinite(n) ? n : 0);
}

function fmtInt(val: number | string | null | undefined): string {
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
  if (norm.includes("3d")) {
    return "border-subtle bg-page text-heading font-medium";
  }
  return "border-subtle bg-surface text-muted font-medium";
}

function RecomendacionBadge({ value }: { value: RecomendacionCartelera }) {
  if (value === "mantener_ampliar") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-sm border border-success/35 bg-success/10 px-2 py-0.5 text-small font-semibold text-success">
        <span aria-hidden="true">▲</span>
        <span>Mantener / ampliar</span>
      </span>
    );
  }
  if (value === "evaluar_horario") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-sm border border-warning/40 bg-warning/10 px-2 py-0.5 text-small font-semibold text-warning">
        <span aria-hidden="true">◆</span>
        <span>Evaluar horario</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-sm border border-danger/35 bg-danger/10 px-2 py-0.5 text-small font-semibold text-danger">
      <span aria-hidden="true">▼</span>
      <span>Reducir / retirar</span>
    </span>
  );
}

function EstadoFuncionBadge({ estado }: { estado: string }) {
  if (estado === "cancelada") {
    return (
      <span className="inline-flex items-center gap-1 rounded-sm border border-danger/35 bg-danger/10 px-2 py-0.5 text-small font-semibold text-danger">
        <span aria-hidden="true">✕</span>
        <span>Cancelada</span>
      </span>
    );
  }
  if (estado === "en_curso") {
    return (
      <span className="inline-flex items-center gap-1 rounded-sm border border-primary/35 bg-primary/10 px-2 py-0.5 text-small font-semibold text-primary-ink">
        <span aria-hidden="true">●</span>
        <span>En curso</span>
      </span>
    );
  }
  if (estado === "finalizada") {
    return (
      <span className="inline-flex items-center gap-1 rounded-sm border border-subtle bg-page px-2 py-0.5 text-small font-medium text-muted">
        <span aria-hidden="true">✓</span>
        <span>Finalizada</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-sm border border-success/35 bg-success/10 px-2 py-0.5 text-small font-semibold text-success">
      <span aria-hidden="true">●</span>
      <span>Programada</span>
    </span>
  );
}

export default function CarteleraPage() {
  const { hasPermission } = useAuth();
  const { sedes, sedeActivaId, sedeActiva, sedeBloqueada } = useSedeActiva();

  const puedeVer = hasPermission("cartelera", "ver");
  const puedeProgramar = hasPermission("cartelera", "programar");
  const puedeExportar = hasPermission("cartelera", "exportar");

  const [tab, setTab] = useState<TabCartelera>("formatos");
  const [fechaDesde, setFechaDesde] = useState<string>(() => isoHaceDias(13));
  const [fechaHasta, setFechaHasta] = useState<string>(() => getHoyVenezuelaIso());
  const [fechaParrilla, setFechaParrilla] = useState<string>(() => getHoyVenezuelaIso());
  const [formatoFiltro, setFormatoFiltro] = useState<string>("");
  const [umbralBaja, setUmbralBaja] = useState<number>(25);
  const [filtroRecomendacion, setFiltroRecomendacion] = useState<FiltroRecomendacion>("todas");
  const [busquedaParrilla, setBusquedaParrilla] = useState<string>("");

  const [rentabilidad, setRentabilidad] = useState<CarteleraRentabilidadResponse | null>(null);
  const [programacion, setProgramacion] = useState<ProgramacionCarteleraResponse | null>(null);
  const [cargando, setCargando] = useState<boolean>(true);
  const [exportando, setExportando] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [cambiandoEstadoId, setCambiandoEstadoId] = useState<number | null>(null);

  // Modal de nueva función
  const [modalAbierto, setModalAbierto] = useState<boolean>(false);
  const [salasSede, setSalasSede] = useState<Sala[]>([]);
  const [cargandoSalas, setCargandoSalas] = useState<boolean>(false);
  const [formCineId, setFormCineId] = useState<number | "">("");
  const [formSalaId, setFormSalaId] = useState<number | "">("");
  const [formPelicula, setFormPelicula] = useState<string>("");
  const [formFormato, setFormFormato] = useState<FormatoOficialVE>("Infinity Vision Atmos");
  const [formIdioma, setFormIdioma] = useState<IdiomaOficial>("SUB");
  const [formFecha, setFormFecha] = useState<string>(() => getHoyVenezuelaIso());
  const [formHora, setFormHora] = useState<string>("18:30");
  const [formDuracion, setFormDuracion] = useState<number>(135);
  const [guardandoFuncion, setGuardandoFuncion] = useState<boolean>(false);
  const [errorModal, setErrorModal] = useState<string | null>(null);

  const cargarRentabilidad = useCallback(async () => {
    if (!puedeVer) return;
    setCargando(true);
    setError(null);
    try {
      const data = await api.obtenerRentabilidadCartelera({
        fechaDesde,
        fechaHasta,
        cineId: sedeActivaId,
        formato: formatoFiltro || undefined,
        umbralOcupacionBaja: umbralBaja,
      });
      setRentabilidad(data);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCargando(false);
    }
  }, [puedeVer, fechaDesde, fechaHasta, sedeActivaId, formatoFiltro, umbralBaja]);

  const cargarProgramacion = useCallback(async () => {
    if (!puedeVer) return;
    setCargando(true);
    setError(null);
    try {
      const data = await api.obtenerProgramacionCartelera({
        fecha: fechaParrilla,
        cineId: sedeActivaId,
        formato: formatoFiltro || undefined,
        pelicula: busquedaParrilla.trim() || undefined,
        limit: 250,
      });
      setProgramacion(data);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCargando(false);
    }
  }, [puedeVer, fechaParrilla, sedeActivaId, formatoFiltro, busquedaParrilla]);

  useEffect(() => {
    if (tab === "parrilla") {
      void cargarProgramacion();
    } else {
      void cargarRentabilidad();
    }
  }, [tab, cargarRentabilidad, cargarProgramacion]);

  // Cargar salas cuando se abre modal o cambia la sede seleccionada
  useEffect(() => {
    if (!modalAbierto) return;
    const cineTarget = Number(formCineId);
    if (!Number.isInteger(cineTarget) || cineTarget <= 0) {
      setSalasSede([]);
      setFormSalaId("");
      return;
    }
    let activo = true;
    setCargandoSalas(true);
    api
      .listarSalas({ cineId: cineTarget, activa: true })
      .then((res) => {
        if (!activo) return;
        setSalasSede(res.items);
        setFormSalaId((prev) =>
          res.items.some((s) => s.id === Number(prev)) ? prev : (res.items[0]?.id ?? ""),
        );
      })
      .catch(() => {
        if (activo) setSalasSede([]);
      })
      .finally(() => {
        if (activo) setCargandoSalas(false);
      });
    return () => {
      activo = false;
    };
  }, [modalAbierto, formCineId]);

  function abrirModalProgramar() {
    setErrorModal(null);
    const defaultCine = sedeActivaId ?? sedes[0]?.id ?? "";
    setFormCineId(defaultCine);
    setFormFecha(tab === "parrilla" ? fechaParrilla : getHoyVenezuelaIso());
    setFormPelicula("");
    setFormFormato("Infinity Vision Atmos");
    setFormIdioma("SUB");
    setFormHora("18:30");
    setFormDuracion(135);
    setModalAbierto(true);
  }

  async function handleProgramarFuncion(e: React.FormEvent) {
    e.preventDefault();
    setErrorModal(null);
    if (!formCineId || !formSalaId) {
      setErrorModal("Selecciona una sede y una sala operativa.");
      return;
    }
    if (formPelicula.trim().length < 2) {
      setErrorModal("Indica el título de la película.");
      return;
    }
    setGuardandoFuncion(true);
    try {
      const creada = await api.programarFuncionCartelera({
        cine_id: Number(formCineId),
        sala_id: Number(formSalaId),
        pelicula_titulo: formPelicula.trim(),
        formato: formFormato,
        idioma: formIdioma,
        fecha: formFecha,
        hora_inicio_vet: formHora,
        duracion_minutos: formDuracion,
      });
      setModalAbierto(false);
      setFechaParrilla(formFecha);
      setTab("parrilla");
      setAviso(
        `Función programada: ${creada.pelicula_titulo} (${creada.formato} · ${creada.idioma}) el ${creada.fecha_vet} a las ${creada.hora_vet} VET.`,
      );
      await cargarProgramacion();
    } catch (err) {
      setErrorModal(errorMessage(err));
    } finally {
      setGuardandoFuncion(false);
    }
  }

  async function handleToggleEstado(fn: FuncionProgramadaRead) {
    const siguiente: "programada" | "cancelada" =
      fn.estado === "cancelada" ? "programada" : "cancelada";
    setCambiandoEstadoId(fn.id);
    setError(null);
    try {
      await api.cambiarEstadoFuncionCartelera(fn.id, siguiente);
      setAviso(
        siguiente === "cancelada"
          ? `Función cancelada: ${fn.pelicula_titulo} (${fn.hora_vet} VET).`
          : `Función reactivada: ${fn.pelicula_titulo} (${fn.hora_vet} VET).`,
      );
      await cargarProgramacion();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCambiandoEstadoId(null);
    }
  }

  async function handleExportExcel() {
    setExportando(true);
    setError(null);
    try {
      await api.descargarExcelCartelera({
        fechaDesde,
        fechaHasta,
        cineId: sedeActivaId,
        formato: formatoFiltro || undefined,
      });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setExportando(false);
    }
  }

  const decisionesFiltradas = useMemo(() => {
    const rows = rentabilidad?.decisiones_peliculas ?? [];
    if (filtroRecomendacion === "todas") return rows;
    return rows.filter((d) => d.recomendacion === filtroRecomendacion);
  }, [rentabilidad, filtroRecomendacion]);

  const titulosSugeridos = useMemo(() => {
    const set = new Set<string>();
    for (const d of rentabilidad?.decisiones_peliculas ?? []) set.add(d.pelicula_titulo);
    for (const t of programacion?.peliculas_disponibles ?? []) set.add(t);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [rentabilidad, programacion]);

  const kpiCells: MetricBandCell[] = useMemo(() => {
    const k = rentabilidad?.kpis;
    return [
      {
        label: "RevPAS promedio",
        value: k ? fmtUsd(k.revpas_promedio_usd) : "$0.00",
        subLeft: k?.formato_mas_rentable ? `Líder: ${k.formato_mas_rentable}` : "Por butaca ofrecida",
        subRight: "USD / butaca",
        tone: "primary",
      },
      {
        label: "Ocupación promedio",
        value: k ? fmtPct(k.ocupacion_promedio_pct) : "0.0%",
        subLeft: k ? `${fmtInt(k.total_boletos)} de ${fmtInt(k.capacidad_total)} butacas` : "Sin funciones",
        subRight: k ? `${fmtInt(k.total_funciones)} func.` : "0 func.",
        tone:
          Number(k?.ocupacion_promedio_pct ?? 0) >= 50
            ? "success"
            : Number(k?.ocupacion_promedio_pct ?? 0) >= 25
              ? "default"
              : "warning",
      },
      {
        label: "Recaudación taquilla",
        value: k ? fmtUsd(k.recaudacion_total_usd) : "$0.00",
        subLeft: k ? `Ticket promedio ${fmtUsd(k.ticket_promedio_usd)}` : "Sin datos",
        subRight: rentabilidad ? `BCV ${Number(rentabilidad.tasa_bcv).toFixed(2)}` : undefined,
      },
      {
        label: "Alertas de rotación",
        value: k ? fmtInt(k.peliculas_baja_ocupacion) : "0",
        subLeft: `Títulos bajo ${umbralBaja}% ocupación`,
        subRight: "Evaluar retiro",
        tone: (k?.peliculas_baja_ocupacion ?? 0) > 0 ? "warning" : "success",
      },
    ];
  }, [rentabilidad, umbralBaja]);

  const franjaRows = useMemo(() => {
    const franjas = rentabilidad?.por_franja ?? [];
    const maxRec = Math.max(...franjas.map((f) => Number(f.recaudacion_usd) || 0), 1);
    return franjas.map((f) => ({
      id: f.franja,
      label: `${f.franja} (${f.rango})`,
      value: Number(f.recaudacion_usd) || 0,
      max: maxRec,
      valueText: fmtUsd(f.recaudacion_usd, 0),
      deltaText: `${fmtPct(f.ocupacion_pct)} · RevPAS ${fmtUsd(f.revpas_usd)}`,
      deltaTone:
        Number(f.ocupacion_pct) >= 55
          ? ("success" as const)
          : Number(f.ocupacion_pct) >= 30
            ? ("muted" as const)
            : ("warning" as const),
      tone: Number(f.ocupacion_pct) >= 55 ? ("primary" as const) : ("heading" as const),
    }));
  }, [rentabilidad]);

  if (!puedeVer) {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Cartelera y Formatos"
          subtitle="Rentabilidad por formato oficial Venezuela (RevPAS) y programación de funciones."
        />
        <InlineAlertBanner message="Tu perfil no tiene permisos asignados para consultar Cartelera y Formatos." />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <CinesLoaderOverlay
        visible={cargando && !rentabilidad && !programacion}
        label="Calculando RevPAS, ocupación por formato oficial VE y programación de salas…"
      />

      <PageHeader
        title="Cartelera y Formatos"
        subtitle={
          sedeActiva
            ? `Rentabilidad por formato oficial VE y programación en ${sedeActiva.nombre} (${sedeActiva.ciudad}).`
            : "Rentabilidad consolidada por formato oficial Cines Unidos Venezuela (RevPAS, ocupación y decisiones de rotación)."
        }
        actions={
          <>
            {puedeExportar && (
              <button
                type="button"
                disabled={exportando}
                onClick={handleExportExcel}
                className="press-tactile inline-flex h-10 items-center gap-2 rounded-sm border border-subtle bg-surface px-3 text-control font-semibold text-heading transition-colors duration-150 hover:border-primary hover:text-primary-ink disabled:opacity-60"
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  className="text-success"
                >
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                  <line x1="8" y1="13" x2="16" y2="13" />
                  <line x1="8" y1="17" x2="16" y2="17" />
                </svg>
                <span>{exportando ? "Exportando…" : "Exportar Excel"}</span>
              </button>
            )}
            {puedeProgramar && (
              <button
                type="button"
                onClick={abrirModalProgramar}
                className="press-tactile inline-flex h-10 items-center gap-2 rounded-sm bg-primary px-4 text-control font-semibold text-inverse transition-all duration-150 hover:bg-primary-hover active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
                <span>Programar función</span>
              </button>
            )}
          </>
        }
      />

      {error && <InlineAlertBanner message={error} />}

      {aviso && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-md border border-success/35 bg-success/10 px-4 py-2.5 text-control font-medium text-success"
        >
          <span>{aviso}</span>
          <button
            type="button"
            onClick={() => setAviso(null)}
            className="text-small font-semibold underline underline-offset-2"
          >
            Ocultar
          </button>
        </div>
      )}

      <MetricSummaryBand
        items={kpiCells}
        variant="compact"
        ariaLabel="Indicadores de rentabilidad de cartelera"
      />

      {/* Navegación y filtros */}
      <div className="flex flex-col gap-3 rounded-lg border border-subtle bg-surface p-3.5 lg:flex-row lg:items-center lg:justify-between">
        <SegmentedTabs<TabCartelera>
          ariaLabel="Vistas de Cartelera y Formatos"
          value={tab}
          onChange={setTab}
          items={[
            {
              id: "formatos",
              label: "Rentabilidad por formato",
              count: rentabilidad?.por_formato.length,
            },
            {
              id: "decisiones",
              label: "Decisiones de cartelera",
              count: rentabilidad?.decisiones_peliculas.length,
            },
            {
              id: "parrilla",
              label: "Parrilla de funciones",
              count: programacion?.total,
            },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2">
          {tab === "parrilla" ? (
            <>
              <label className="flex items-center gap-2 text-small font-medium text-muted">
                <span>Fecha</span>
                <input
                  type="date"
                  value={fechaParrilla}
                  onChange={(e) => setFechaParrilla(e.target.value)}
                  className="h-9 rounded-sm border border-subtle bg-page px-2.5 text-control text-heading focus:border-primary focus:outline-none"
                />
              </label>
              <input
                type="search"
                value={busquedaParrilla}
                onChange={(e) => setBusquedaParrilla(e.target.value)}
                placeholder="Buscar película…"
                aria-label="Buscar película en parrilla"
                className="h-9 w-44 rounded-sm border border-subtle bg-page px-3 text-control text-heading placeholder:text-muted focus:border-primary focus:outline-none"
              />
            </>
          ) : (
            <CalendarioVenezuelaRange
              fechaDesde={fechaDesde}
              fechaHasta={fechaHasta}
              onChange={(d: string, h: string) => {
                setFechaDesde(d);
                setFechaHasta(h);
              }}
            />
          )}

          <select
            aria-label="Filtrar por formato oficial VE"
            value={formatoFiltro}
            onChange={(e) => setFormatoFiltro(e.target.value)}
            className="h-9 rounded-sm border border-subtle bg-page px-2.5 text-control font-medium text-heading focus:border-primary focus:outline-none"
          >
            <option value="">Todos los formatos VE</option>
            {FORMATOS_OFICIALES_VE.map((fmt) => (
              <option key={fmt} value={fmt}>
                {fmt}
              </option>
            ))}
          </select>

          {tab === "decisiones" && (
            <select
              aria-label="Umbral de baja ocupación"
              value={umbralBaja}
              onChange={(e) => setUmbralBaja(Number(e.target.value))}
              className="h-9 rounded-sm border border-subtle bg-page px-2.5 text-control font-medium text-heading focus:border-primary focus:outline-none"
            >
              <option value={20}>Alerta &lt; 20% ocup.</option>
              <option value={25}>Alerta &lt; 25% ocup.</option>
              <option value={35}>Alerta &lt; 35% ocup.</option>
            </select>
          )}
        </div>
      </div>

      {/* TAB 1: Rentabilidad por Formato */}
      {tab === "formatos" && (
        <div className="grid gap-5 lg:grid-cols-12">
          <section className="overflow-hidden rounded-lg border border-subtle bg-surface lg:col-span-7">
            <div className="flex items-baseline justify-between gap-3 border-b border-subtle px-5 py-4">
              <div>
                <h2 className="text-section font-semibold text-heading">
                  Desempeño por formato oficial Cines Unidos VE
                </h2>
                <p className="mt-0.5 text-small text-muted">
                  Ordenado por recaudación total. RevPAS mide USD generados por cada butaca ofrecida.
                </p>
              </div>
              <span className="font-mono text-small tabular-nums text-muted">
                {fechaDesde} → {fechaHasta}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-control">
                <thead className="sticky top-0 z-10 bg-secondary text-small font-semibold text-inverse">
                  <tr>
                    <th className="px-4 py-3">Formato VE</th>
                    <th className="px-3 py-3 text-right">Func.</th>
                    <th className="px-3 py-3 text-right">Ocup.</th>
                    <th className="px-3 py-3 text-right">Ticket</th>
                    <th className="px-3 py-3 text-right">RevPAS</th>
                    <th className="px-4 py-3 text-right">Recaudación</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-subtle">
                  {(rentabilidad?.por_formato ?? []).length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-10 text-center text-body text-muted">
                        Sin funciones registradas para el rango y filtro seleccionados.
                      </td>
                    </tr>
                  ) : (
                    (rentabilidad?.por_formato ?? []).map((row) => (
                      <tr
                        key={row.formato}
                        className="transition-colors hover:bg-page/60"
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <span
                              className={`inline-flex rounded-sm border px-2 py-0.5 text-small ${formatoBadgeClass(row.formato)}`}
                            >
                              {row.formato}
                            </span>
                            <span className="font-mono text-small tabular-nums text-muted">
                              {fmtPct(row.participacion_pct)}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-heading">
                          {fmtInt(row.funciones)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-medium tabular-nums text-heading">
                          {fmtPct(row.ocupacion_pct)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-body">
                          {fmtUsd(row.ticket_promedio_usd)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-primary-ink">
                          {fmtUsd(row.revpas_usd)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-heading">
                          {fmtUsd(row.recaudacion_usd)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <div className="space-y-5 lg:col-span-5">
            <HorizontalMeterPanel
              title="Rentabilidad por franja horaria (VET)"
              subtitle="Distribución de recaudación y ocupación según horario de inicio"
              percentage={Number(rentabilidad?.kpis.ocupacion_promedio_pct ?? 0)}
              detail="ocupación global"
              tone="primary"
              rows={franjaRows}
            />

            {(rentabilidad?.ranking_sedes ?? []).length > 1 && (
              <section className="overflow-hidden rounded-lg border border-subtle bg-surface">
                <div className="border-b border-subtle px-5 py-3.5">
                  <h2 className="text-section font-semibold text-heading">
                    Top complejos por RevPAS
                  </h2>
                  <p className="mt-0.5 text-small text-muted">
                    Sedes con mayor rendimiento por butaca en el período
                  </p>
                </div>
                <ul className="divide-y divide-subtle">
                  {(rentabilidad?.ranking_sedes ?? []).slice(0, 6).map((sede, idx) => (
                    <li
                      key={sede.cine_id}
                      className="flex items-center justify-between gap-3 px-5 py-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-small font-semibold text-muted">
                            {String(idx + 1).padStart(2, "0")}
                          </span>
                          <span className="truncate font-medium text-heading">
                            {sede.sede_nombre}
                          </span>
                          <span className="truncate text-small text-muted">{sede.ciudad}</span>
                        </div>
                        <p className="mt-0.5 pl-6 text-small text-muted">
                          {fmtInt(sede.funciones)} func. · {fmtPct(sede.ocupacion_pct)} ocup.
                          {sede.formato_lider ? ` · Líder: ${sede.formato_lider}` : ""}
                        </p>
                      </div>
                      <div className="shrink-0 text-right font-mono tabular-nums">
                        <p className="text-control font-semibold text-primary-ink">
                          {fmtUsd(sede.revpas_usd)}
                        </p>
                        <p className="text-small text-muted">{fmtUsd(sede.recaudacion_usd, 0)}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: Decisiones de Cartelera */}
      {tab === "decisiones" && (
        <section className="overflow-hidden rounded-lg border border-subtle bg-surface">
          <div className="flex flex-col gap-3 border-b border-subtle px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-section font-semibold text-heading">
                Motor de decisiones de cartelera por película
              </h2>
              <p className="mt-0.5 text-small text-muted">
                Clasificación semanal de títulos según ocupación real, boletos y RevPAS frente al umbral ({umbralBaja}%).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "todas", label: "Todas" },
                  { id: "mantener_ampliar", label: "Mantener / ampliar" },
                  { id: "evaluar_horario", label: "Evaluar horario" },
                  { id: "reducir_retirar", label: "Reducir / retirar" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFiltroRecomendacion(opt.id)}
                  className={`rounded-sm border px-2.5 py-1.5 text-small font-medium transition-colors ${
                    filtroRecomendacion === opt.id
                      ? "border-primary bg-primary/10 font-semibold text-primary-ink"
                      : "border-subtle bg-page text-muted hover:text-heading"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-control">
              <thead className="sticky top-0 z-10 bg-secondary text-small font-semibold text-inverse">
                <tr>
                  <th className="px-4 py-3">Película y Formatos VE</th>
                  <th className="px-3 py-3 text-right">Func.</th>
                  <th className="px-3 py-3 text-right">Boletos</th>
                  <th className="px-3 py-3 text-right">Ocupación</th>
                  <th className="px-3 py-3 text-right">RevPAS</th>
                  <th className="px-3 py-3 text-right">Recaudación</th>
                  <th className="px-4 py-3">Recomendación</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle">
                {decisionesFiltradas.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-body text-muted">
                      No hay títulos que coincidan con este criterio en el rango seleccionado.
                    </td>
                  </tr>
                ) : (
                  decisionesFiltradas.map((item) => (
                    <tr
                      key={`${item.pelicula_titulo}-${item.vista_film_code ?? ""}`}
                      className="transition-colors hover:bg-page/60"
                    >
                      <td className="px-4 py-3">
                        <p className="font-semibold text-heading">{item.pelicula_titulo}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          {item.formatos.map((f) => (
                            <span
                              key={f}
                              className={`inline-flex rounded-sm border px-1.5 py-0.5 text-[11px] ${formatoBadgeClass(f)}`}
                            >
                              {f}
                            </span>
                          ))}
                          <span className="font-mono text-[11px] text-muted">
                            {item.idiomas.join(" / ")} · {item.sedes_count}{" "}
                            {item.sedes_count === 1 ? "sede" : "sedes"}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-heading">
                        {fmtInt(item.funciones)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-body">
                        {fmtInt(item.boletos_vendidos)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-heading">
                        {fmtPct(item.ocupacion_pct)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-primary-ink">
                        {fmtUsd(item.revpas_usd)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-heading">
                        {fmtUsd(item.recaudacion_usd)}
                      </td>
                      <td className="px-4 py-3">
                        <RecomendacionBadge value={item.recomendacion} />
                        <p className="mt-1 max-w-xs text-small text-muted">
                          {item.motivo_recomendacion}
                        </p>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 3: Parrilla de Funciones */}
      {tab === "parrilla" && (
        <section className="overflow-hidden rounded-lg border border-subtle bg-surface">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-subtle px-5 py-4">
            <div>
              <h2 className="text-section font-semibold text-heading">
                Parrilla diaria de funciones · {fechaParrilla}
              </h2>
              <p className="mt-0.5 text-small text-muted">
                Horarios en hora oficial de Venezuela (VET, UTC-4). La programación bloquea choques con funciones y eventos B2B.
              </p>
            </div>
            <span className="font-mono text-small font-medium tabular-nums text-muted">
              {fmtInt(programacion?.total ?? 0)} funciones
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-control">
              <thead className="sticky top-0 z-10 bg-secondary text-small font-semibold text-inverse">
                <tr>
                  <th className="px-4 py-3">Hora VET</th>
                  <th className="px-3 py-3">Sede / Sala</th>
                  <th className="px-3 py-3">Película</th>
                  <th className="px-3 py-3">Formato · Idioma</th>
                  <th className="px-3 py-3 text-right">Ocupación</th>
                  <th className="px-3 py-3">Estado</th>
                  {puedeProgramar && <th className="px-4 py-3 text-right">Acción</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle">
                {(programacion?.items ?? []).length === 0 ? (
                  <tr>
                    <td
                      colSpan={puedeProgramar ? 7 : 6}
                      className="px-5 py-10 text-center text-body text-muted"
                    >
                      Sin funciones programadas para el {fechaParrilla}.
                      {puedeProgramar ? " Usa «Programar función» para agregar la primera." : ""}
                    </td>
                  </tr>
                ) : (
                  (programacion?.items ?? []).map((fn) => (
                    <tr
                      key={fn.id}
                      className={`transition-colors hover:bg-page/60 ${
                        fn.estado === "cancelada" ? "opacity-65" : ""
                      }`}
                    >
                      <td className="px-4 py-3 font-mono font-semibold tabular-nums text-heading">
                        {fn.hora_vet}
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-medium text-heading">{fn.sede_nombre}</p>
                        <p className="text-small text-muted">{fn.sala_nombre}</p>
                      </td>
                      <td className="px-3 py-3 font-semibold text-heading">
                        {fn.pelicula_titulo}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`inline-flex rounded-sm border px-2 py-0.5 text-small ${formatoBadgeClass(fn.formato)}`}
                          >
                            {fn.formato}
                          </span>
                          <span className="rounded-sm border border-subtle bg-page px-1.5 py-0.5 font-mono text-[11px] font-medium text-muted">
                            {fn.idioma}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums">
                        <p className="font-semibold text-heading">{fmtPct(fn.ocupacion_pct)}</p>
                        <p className="text-small text-muted">
                          {fmtInt(fn.boletos_vendidos)} / {fmtInt(fn.capacidad_sala)}
                        </p>
                      </td>
                      <td className="px-3 py-3">
                        <EstadoFuncionBadge estado={fn.estado} />
                      </td>
                      {puedeProgramar && (
                        <td className="px-4 py-3 text-right">
                          {fn.estado !== "finalizada" ? (
                            <button
                              type="button"
                              disabled={cambiandoEstadoId === fn.id}
                              onClick={() => handleToggleEstado(fn)}
                              className="rounded-sm border border-subtle bg-surface px-2.5 py-1 text-small font-semibold text-heading transition-colors hover:border-primary hover:text-primary-ink disabled:opacity-50"
                            >
                              {cambiandoEstadoId === fn.id
                                ? "…"
                                : fn.estado === "cancelada"
                                  ? "Reactivar"
                                  : "Cancelar"}
                            </button>
                          ) : (
                            <span className="text-small text-muted">—</span>
                          )}
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Modal: Programar función */}
      <Modal
        open={modalAbierto}
        onClose={() => setModalAbierto(false)}
        title="Programar nueva función"
        description="Valida automáticamente choques con otras funciones y con eventos privados B2B en la misma sala."
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleProgramarFuncion} className="space-y-4">
          {errorModal && <InlineAlertBanner message={errorModal} />}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-small font-semibold text-heading">Sede</label>
              <select
                required
                disabled={sedeBloqueada}
                value={formCineId}
                onChange={(e) => setFormCineId(e.target.value ? Number(e.target.value) : "")}
                className="mt-1 h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control text-heading focus:border-primary focus:outline-none disabled:opacity-70"
              >
                <option value="">Seleccionar sede…</option>
                {sedes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre} ({s.ciudad})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-small font-semibold text-heading">Sala</label>
              <select
                required
                disabled={cargandoSalas || salasSede.length === 0}
                value={formSalaId}
                onChange={(e) => setFormSalaId(e.target.value ? Number(e.target.value) : "")}
                className="mt-1 h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control text-heading focus:border-primary focus:outline-none disabled:opacity-70"
              >
                {cargandoSalas ? (
                  <option value="">Cargando salas…</option>
                ) : salasSede.length === 0 ? (
                  <option value="">Sin salas activas</option>
                ) : (
                  salasSede.map((sala) => (
                    <option key={sala.id} value={sala.id}>
                      {sala.nombre} ({sala.capacidad} butacas)
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-small font-semibold text-heading">
              Película en cartelera
            </label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={200}
              list="cartelera-titulos-sugeridos"
              value={formPelicula}
              onChange={(e) => setFormPelicula(e.target.value)}
              placeholder="Ej. Avatar: Fuego y Cenizas"
              className="mt-1 h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control text-heading focus:border-primary focus:outline-none"
            />
            <datalist id="cartelera-titulos-sugeridos">
              {titulosSugeridos.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-small font-semibold text-heading">
                Formato oficial VE
              </label>
              <select
                value={formFormato}
                onChange={(e) => setFormFormato(e.target.value as FormatoOficialVE)}
                className="mt-1 h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control text-heading focus:border-primary focus:outline-none"
              >
                {FORMATOS_OFICIALES_VE.map((fmt) => (
                  <option key={fmt} value={fmt}>
                    {fmt}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-small font-semibold text-heading">Idioma</label>
              <select
                value={formIdioma}
                onChange={(e) => setFormIdioma(e.target.value as IdiomaOficial)}
                className="mt-1 h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control text-heading focus:border-primary focus:outline-none"
              >
                {IDIOMAS_OFICIALES.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-small font-semibold text-heading">Fecha</label>
              <input
                type="date"
                required
                value={formFecha}
                onChange={(e) => setFormFecha(e.target.value)}
                className="mt-1 h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control text-heading focus:border-primary focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-small font-semibold text-heading">
                Hora inicio (VET)
              </label>
              <input
                type="time"
                required
                value={formHora}
                onChange={(e) => setFormHora(e.target.value)}
                className="mt-1 h-10 w-full rounded-sm border border-subtle bg-page px-3 font-mono text-control text-heading focus:border-primary focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-small font-semibold text-heading">
                Duración (min)
              </label>
              <input
                type="number"
                required
                min={45}
                max={260}
                value={formDuracion}
                onChange={(e) => setFormDuracion(Number(e.target.value))}
                className="mt-1 h-10 w-full rounded-sm border border-subtle bg-page px-3 font-mono text-control text-heading focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-subtle pt-4">
            <button
              type="button"
              onClick={() => setModalAbierto(false)}
              className="h-10 rounded-sm border border-subtle bg-surface px-4 text-control font-semibold text-heading hover:bg-page"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardandoFuncion}
              className="press-tactile h-10 rounded-sm bg-primary px-4 text-control font-semibold text-inverse hover:bg-primary-hover disabled:opacity-60"
            >
              {guardandoFuncion ? "Validando y guardando…" : "Confirmar programación"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
