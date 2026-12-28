"use client";

import { useCallback, useEffect, useState, type CSSProperties, type FormEvent } from "react";

import { AnimatedNumber } from "@/components/AnimatedNumber";
import { CalendarioVenezuelaRange, getHoyVenezuelaIso } from "@/components/CalendarioVenezuelaRange";
import { CinesLoaderOverlay } from "@/components/CinesLoaderOverlay";
import { CinesSuccessOverlay } from "@/components/CinesSuccessOverlay";
import { Modal } from "@/components/Modal";
import {
  ExportPairButtons,
  InlineAlertBanner,
  MetricSummaryBand,
  PageHeader,
  SegmentedTabs,
} from "@/components/ModuloUI";
import { useSedeActiva } from "@/context/SedeContext";
import { api, errorMessage } from "@/lib/api";
import type {
  BitacoraResumen,
  CategoriaBitacora,
  CategoriaCircular,
  CircularOperativa,
  PrioridadCircular,
  SeveridadBitacora,
} from "@/types";

type TabBitacora = "circulares" | "eventos";

const CAT_BITACORA_LABEL: Record<CategoriaBitacora, string> = {
  falla_electrica: "Falla Eléctrica CORPOELEC",
  operacion_planta: "Operación Planta Eléctrica",
  recarga_combustible: "Recarga de Gasoil",
  seguridad_fisica: "Seguridad Física",
  emergencia_evacuacion: "Emergencia / Evacuación",
};

const SEV_COLOR: Record<SeveridadBitacora, string> = {
  informativa: "var(--text-muted)",
  media: "var(--color-warning)",
  alta: "var(--color-primary)",
  critica: "var(--color-danger)",
};

const SEV_LABEL: Record<SeveridadBitacora, string> = {
  informativa: "● Informativa",
  media: "◆ Media",
  alta: "▲ Alta",
  critica: "✕ Crítica",
};

const PRIO_COLOR: Record<PrioridadCircular, string> = {
  normal: "var(--text-muted)",
  alta: "var(--color-warning)",
  urgente: "var(--color-danger)",
};

const PRIO_LABEL: Record<PrioridadCircular, string> = {
  normal: "● Normal",
  alta: "▲ Alta",
  urgente: "✕ Urgente",
};

const CAT_CIRCULAR_LABEL: Record<CategoriaCircular, string> = {
  operaciones: "Operaciones",
  seguridad: "Seguridad",
  comercial: "Comercial",
  mantenimiento: "Mantenimiento",
  rrhh: "Talento Humano",
};

function isoHaceDias(dias: number): string {
  const [y, m, d] = getHoyVenezuelaIso().split("-").map(Number);
  const dt = new Date(y ?? 2026, (m ?? 1) - 1, d ?? 1);
  dt.setDate(dt.getDate() - dias);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

function fmtFecha(iso: string | null | undefined): string {
  if (!iso) return "—";
  const p = iso.slice(0, 10).split("-");
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : iso;
}

function badgeStyle(colorToken: string): CSSProperties {
  return {
    color: colorToken,
    backgroundColor: `color-mix(in srgb, ${colorToken} 12%, transparent)`,
    borderColor: `color-mix(in srgb, ${colorToken} 32%, transparent)`,
  };
}

export default function BitacoraPage() {
  const { sedes, sedeActivaId, sedeActiva } = useSedeActiva();
  const [tab, setTab] = useState<TabBitacora>("circulares");
  const [fechaDesde, setFechaDesde] = useState(() => isoHaceDias(13));
  const [fechaHasta, setFechaHasta] = useState(() => getHoyVenezuelaIso());
  const [filtroCategoria, setFiltroCategoria] = useState("");

  const [resumen, setResumen] = useState<BitacoraResumen | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportando, setExportando] = useState<"pdf" | "excel" | null>(null);
  const [exito, setExito] = useState<{ title: string; detail?: string } | null>(null);

  // Modal Nuevo Evento Bitácora
  const [modalEvento, setModalEvento] = useState(false);
  const [evCineId, setEvCineId] = useState(0);
  const [evFecha, setEvFecha] = useState(() => getHoyVenezuelaIso());
  const [evHoraInicio, setEvHoraInicio] = useState("18:30");
  const [evHoraFin, setEvHoraFin] = useState("20:15");
  const [evCategoria, setEvCategoria] = useState<CategoriaBitacora>("operacion_planta");
  const [evSeveridad, setEvSeveridad] = useState<SeveridadBitacora>("alta");
  const [evHorasPlanta, setEvHorasPlanta] = useState("1.75");
  const [evNivelComb, setEvNivelComb] = useState("78");
  const [evLitros, setEvLitros] = useState("");
  const [evFunciones, setEvFunciones] = useState("0");
  const [evDesc, setEvDesc] = useState("");
  const [evAccion, setEvAccion] = useState("");
  const [guardandoEv, setGuardandoEv] = useState(false);

  // Modal Publicar Circular
  const [modalCircular, setModalCircular] = useState(false);
  const [cirTitulo, setCirTitulo] = useState("");
  const [cirCat, setCirCat] = useState<CategoriaCircular>("operaciones");
  const [cirPrio, setCirPrio] = useState<PrioridadCircular>("alta");
  const [cirVigente, setCirVigente] = useState("");
  const [cirRequiereAcuse, setCirRequiereAcuse] = useState(true);
  const [cirContenido, setCirContenido] = useState("");
  const [guardandoCir, setGuardandoCir] = useState(false);

  // Modal Confirmar Acuse Circular
  const [circularAcuse, setCircularAcuse] = useState<CircularOperativa | null>(null);
  const [acuseCineId, setAcuseCineId] = useState(0);
  const [acuseComentario, setAcuseComentario] = useState("");
  const [guardandoAcuse, setGuardandoAcuse] = useState(false);
  const [acusesExpandidos, setAcusesExpandidos] = useState<Record<number, boolean>>({});

  useEffect(() => {
    const def = sedeActivaId ?? sedes[0]?.id ?? 0;
    if (def > 0) {
      if (evCineId === 0 || sedeActivaId) setEvCineId(def);
      if (acuseCineId === 0 || sedeActivaId) setAcuseCineId(def);
    }
  }, [sedeActivaId, sedes, evCineId, acuseCineId]);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const data = await api.obtenerResumenBitacora({
        fechaDesde,
        fechaHasta,
        cineId: sedeActivaId,
        categoria: filtroCategoria || undefined,
      });
      setResumen(data);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCargando(false);
    }
  }, [fechaDesde, fechaHasta, sedeActivaId, filtroCategoria]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  function abrirModalAcuse(c: CircularOperativa) {
    setCircularAcuse(c);
    setAcuseComentario("");
    if (sedeActivaId) {
      setAcuseCineId(sedeActivaId);
    } else {
      const confirmadas = new Set(c.acuses.map((a) => a.cine_id));
      const pendiente = sedes.find((s) => !confirmadas.has(s.id));
      setAcuseCineId(pendiente?.id ?? sedes[0]?.id ?? 0);
    }
  }

  async function handleRegistrarEvento(e: FormEvent) {
    e.preventDefault();
    if (!evCineId || evDesc.trim().length < 4) return;
    setGuardandoEv(true);
    setError(null);
    try {
      const created = await api.registrarEventoBitacora({
        cine_id: evCineId,
        fecha_evento: evFecha || null,
        hora_inicio: evHoraInicio,
        hora_fin: evHoraFin.trim() || null,
        categoria: evCategoria,
        severidad: evSeveridad,
        horas_planta: Math.max(0, Number(evHorasPlanta) || 0),
        nivel_combustible_pct: evNivelComb.trim() ? Number(evNivelComb) : null,
        litros_recargados: evLitros.trim() ? Number(evLitros) : null,
        funciones_afectadas: Math.max(0, Number(evFunciones) || 0),
        descripcion: evDesc.trim(),
        accion_tomada: evAccion.trim() || null,
      });
      setModalEvento(false);
      setEvDesc("");
      setEvAccion("");
      setEvLitros("");
      setTab("eventos");
      setExito({
        title: "Novedad registrada en bitácora",
        detail: `${created.codigo} · ${created.sede_nombre} · ${created.categoria_label}`,
      });
      await cargar();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setGuardandoEv(false);
    }
  }

  async function handlePublicarCircular(e: FormEvent) {
    e.preventDefault();
    if (cirTitulo.trim().length < 4 || cirContenido.trim().length < 8) return;
    setGuardandoCir(true);
    setError(null);
    try {
      const created = await api.publicarCircularOperativa({
        titulo: cirTitulo.trim(),
        categoria: cirCat,
        prioridad: cirPrio,
        contenido: cirContenido.trim(),
        vigente_hasta: cirVigente || null,
        requiere_acuse: cirRequiereAcuse,
      });
      setModalCircular(false);
      setCirTitulo("");
      setCirContenido("");
      setCirVigente("");
      setTab("circulares");
      setExito({
        title: "Circular operativa publicada",
        detail: `${created.codigo} · Distribuida a ${created.sedes_totales} complejos del circuito`,
      });
      await cargar();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setGuardandoCir(false);
    }
  }

  async function handleConfirmarAcuse(e: FormEvent) {
    e.preventDefault();
    if (!circularAcuse || !acuseCineId) return;
    setGuardandoAcuse(true);
    setError(null);
    try {
      const updated = await api.confirmarAcuseCircular(circularAcuse.id, {
        cine_id: acuseCineId,
        comentario: acuseComentario.trim() || null,
      });
      const sedeNombre = sedes.find((s) => s.id === acuseCineId)?.nombre ?? "Sede";
      setCircularAcuse(null);
      setExito({
        title: "Acuse de lectura registrado",
        detail: `${updated.codigo} confirmada por ${sedeNombre} (${updated.sedes_confirmadas}/${updated.sedes_totales} sedes)`,
      });
      await cargar();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setGuardandoAcuse(false);
    }
  }

  async function handleExport(formato: "pdf" | "excel") {
    setExportando(formato);
    setError(null);
    try {
      await api.descargarArchivoModulo(
        `/bitacora/reportes/${formato}`,
        {
          fecha_desde: fechaDesde,
          fecha_hasta: fechaHasta,
          cine_id: sedeActivaId,
          categoria: filtroCategoria || undefined,
        },
        formato === "pdf"
          ? "Bitacora_Electrica_Circulares_Cines_Unidos.pdf"
          : "Bitacora_Electrica_Circulares_Cines_Unidos.xlsx",
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setExportando(null);
    }
  }

  const lecturaPct = Number(resumen?.porcentaje_lectura_global ?? 0);
  const combPct = Number(resumen?.nivel_combustible_promedio_pct ?? 0);

  return (
    <div className="space-y-6">
      <CinesLoaderOverlay visible={cargando && !resumen} label="Cargando bitácora eléctrica y circulares…" />
      <CinesSuccessOverlay
        visible={exito !== null}
        title={exito?.title ?? ""}
        detail={exito?.detail}
        subtitle="Gerencia General y Sedes · Cines Unidos"
        onComplete={() => setExito(null)}
      />

      <PageHeader
        title="Bitácora Eléctrica, Seguridad y Circulares"
        subtitle={`Control de plantas eléctricas, combustible, novedades de seguridad y lectura obligatoria de circulares · ${
          sedeActiva ? sedeActiva.nombre : `Circuito (${sedes.length || 20} sedes)`
        }`}
        actions={
          <>
            <ExportPairButtons exportando={exportando} onExport={(f) => void handleExport(f)} />
            <button
              type="button"
              onClick={() => setModalCircular(true)}
              className="press-tactile h-10 rounded-sm border border-subtle bg-surface px-4 text-control font-semibold text-heading transition-colors duration-150 hover:border-primary-ink hover:bg-page"
            >
              + Circular
            </button>
            <button
              type="button"
              onClick={() => setModalEvento(true)}
              className="press-tactile h-10 rounded-sm bg-primary px-4 text-control font-semibold text-inverse transition-colors duration-150 hover:bg-secondary"
            >
              + Registrar Novedad
            </button>
          </>
        }
      />

      {error && <InlineAlertBanner message={error} />}

      {/* Banda Ejecutiva Unificada */}
      <MetricSummaryBand
        ariaLabel="Indicadores de bitácora eléctrica y circulares"
        items={[
          {
            label: "Horas Planta Eléctrica",
            value: `${Number(resumen?.horas_planta_totales ?? 0).toFixed(1)} h`,
            subLeft: `${resumen?.fallas_electricas_count ?? 0} fallas de red en período`,
          },
          {
            label: "Nivel Combustible Promedio",
            value: <AnimatedNumber value={combPct} format="percent1" duration={520} />,
            subLeft: `${Number(resumen?.litros_combustible_totales ?? 0).toLocaleString("es-VE", { maximumFractionDigits: 0 })} L gasoil recargados`,
            tone: combPct >= 65 ? "success" : combPct >= 40 ? "warning" : "danger",
          },
          {
            label: "Lectura de Circulares",
            value: <AnimatedNumber value={lecturaPct} format="percent1" duration={520} />,
            subLeft: `${resumen?.total_circulares ?? 0} circulares emitidas con acuse`,
            tone: lecturaPct >= 85 ? "success" : "warning",
          },
          {
            label: "Funciones Afectadas",
            value: <AnimatedNumber value={resumen?.funciones_afectadas_totales ?? 0} format="int" duration={500} />,
            subLeft: `Sobre ${resumen?.total_eventos ?? 0} novedades en bitácora`,
            tone: (resumen?.funciones_afectadas_totales ?? 0) > 0 ? "primary" : "success",
          },
        ]}
      />

      {/* Segmented Tabs + Calendario VE + Filtro */}
      <div className="flex flex-col gap-3 border-b border-subtle pb-3 xl:flex-row xl:items-center xl:justify-between">
        <SegmentedTabs
          ariaLabel="Submódulos de Bitácora y Circulares"
          value={tab}
          onChange={setTab}
          items={[
            { id: "circulares", label: "Circulares Operativas", count: resumen?.circulares.length ?? 0 },
            { id: "eventos", label: "Bitácora Eléctrica y Seguridad", count: resumen?.eventos.length ?? 0 },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2">
          {tab === "eventos" && (
            <select
              aria-label="Filtrar categoría"
              value={filtroCategoria}
              onChange={(e) => setFiltroCategoria(e.target.value)}
              className="h-9 rounded-sm border border-subtle bg-surface px-3 text-control font-medium text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
            >
              <option value="">Todas las categorías</option>
              {(Object.keys(CAT_BITACORA_LABEL) as CategoriaBitacora[]).map((k) => (
                <option key={k} value={k}>
                  {CAT_BITACORA_LABEL[k]}
                </option>
              ))}
            </select>
          )}
          <CalendarioVenezuelaRange
            fechaDesde={fechaDesde}
            fechaHasta={fechaHasta}
            onChange={(desde, hasta) => {
              setFechaDesde(desde);
              setFechaHasta(hasta);
            }}
          />
        </div>
      </div>

      {/* TAB 1: CIRCULARES OPERATIVAS (Layout Editorial Asimétrico 8/4) */}
      {tab === "circulares" && (
        <section className="space-y-3.5">
          {!resumen || resumen.circulares.length === 0 ? (
            <div className="rounded-lg border border-subtle bg-surface p-10 text-center text-control text-muted">
              No existen circulares operativas emitidas todavía.
            </div>
          ) : (
            resumen.circulares.map((c) => {
              const pct = Math.min(100, Math.max(0, Number(c.porcentaje_lectura)));
              const barColor =
                pct >= 90
                  ? "var(--color-success)"
                  : pct >= 60
                    ? "var(--color-warning)"
                    : "var(--color-danger)";
              const prioKey = (c.prioridad as PrioridadCircular) in PRIO_COLOR
                ? (c.prioridad as PrioridadCircular)
                : "normal";
              const catKey = (c.categoria as CategoriaCircular) in CAT_CIRCULAR_LABEL
                ? (c.categoria as CategoriaCircular)
                : "operaciones";
              const abierto = Boolean(acusesExpandidos[c.id]);

              return (
                <article
                  key={c.id}
                  className="grid overflow-hidden rounded-lg border border-subtle bg-surface lg:grid-cols-12"
                >
                  {/* Contenido de la Circular (8 cols) */}
                  <div className="border-b border-subtle p-5 lg:col-span-8 lg:border-b-0 lg:border-r">
                    <div className="flex flex-wrap items-center gap-2 text-small">
                      <span className="whitespace-nowrap rounded-sm bg-secondary px-2 py-0.5 font-mono font-semibold text-inverse">
                        {c.codigo}
                      </span>
                      <span
                        className="rounded-sm border px-2 py-0.5 font-semibold"
                        style={badgeStyle(PRIO_COLOR[prioKey])}
                      >
                        {PRIO_LABEL[prioKey]}
                      </span>
                      <span className="rounded-sm border border-subtle bg-page px-2 py-0.5 font-medium text-muted">
                        {CAT_CIRCULAR_LABEL[catKey]}
                      </span>
                      <span className="text-muted tabular-nums">
                        Publicado {fmtFecha(c.fecha_publicacion)}
                        {c.vigente_hasta ? ` · Vigente hasta ${fmtFecha(c.vigente_hasta)}` : ""}
                      </span>
                    </div>

                    <h2 className="mt-2.5 text-[16.5px] font-semibold leading-snug text-heading">
                      {c.titulo}
                    </h2>

                    <p className="mt-2 max-w-[74ch] whitespace-pre-line text-[13.5px] leading-relaxed text-body">
                      {c.contenido}
                    </p>
                  </div>

                  {/* Panel Lateral de Control de Lectura y Acuse (4 cols) */}
                  <div className="flex flex-col justify-between bg-page p-5 lg:col-span-4">
                    <div>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-small font-medium text-muted">Acuse de sedes</span>
                        <span className="text-body font-semibold tabular-nums" style={{ color: barColor }}>
                          {pct.toFixed(1)}%
                        </span>
                      </div>
                      <p className="mt-0.5 text-control font-semibold tabular-nums text-heading">
                        {c.sedes_confirmadas} de {c.sedes_totales} complejos confirmados
                      </p>
                      <div className="mt-2.5 h-2 w-full overflow-hidden rounded-sm bg-subtle">
                        <div
                          className="h-full w-full origin-left transition-transform duration-300 ease-out"
                          style={{
                            transform: `scaleX(${Math.max(0.02, pct / 100)})`,
                            backgroundColor: barColor,
                          }}
                        />
                      </div>

                      {c.acuses.length > 0 && (
                        <div className="mt-3">
                          <button
                            type="button"
                            onClick={() =>
                              setAcusesExpandidos((prev) => ({ ...prev, [c.id]: !prev[c.id] }))
                            }
                            className="text-small font-semibold text-primary-ink hover:underline"
                          >
                            {abierto
                              ? "Ocultar listado de sedes confirmadas"
                              : `Ver ${c.acuses.length} sedes confirmadas`}
                          </button>
                          {abierto && (
                            <ul className="mt-2 max-h-36 space-y-1 overflow-y-auto rounded-sm border border-subtle bg-surface p-2.5 text-small text-body">
                              {c.acuses.map((a) => (
                                <li key={a.id} className="flex items-center justify-between gap-2">
                                  <span className="truncate font-medium text-heading">
                                    ✓ {a.sede_nombre}
                                  </span>
                                  <span className="shrink-0 text-small text-muted">
                                    {a.confirmado_por_nombre}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </div>

                    {c.requiere_acuse && (
                      <div className="mt-4 border-t border-subtle pt-3">
                        <button
                          type="button"
                          onClick={() => abrirModalAcuse(c)}
                          className="press-tactile h-9 w-full rounded-sm border border-subtle bg-surface px-3 text-control font-semibold text-heading transition-colors duration-150 hover:border-primary hover:bg-primary hover:text-inverse"
                        >
                          Confirmar lectura / acuse
                        </button>
                      </div>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </section>
      )}

      {/* TAB 2: BITÁCORA ELÉCTRICA Y SEGURIDAD */}
      {tab === "eventos" && (
        <section className="overflow-hidden rounded-lg border border-subtle bg-surface">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] border-collapse text-left text-control">
              <thead className="sticky top-0 z-10 border-b border-subtle bg-thead text-small font-medium text-thead-text">
                <tr>
                  <th className="px-4 py-2.5">Código / Fecha</th>
                  <th className="px-3.5 py-2.5">Sede</th>
                  <th className="px-3.5 py-2.5">Categoría &amp; Severidad</th>
                  <th className="px-3.5 py-2.5 text-right">Planta / Gasoil</th>
                  <th className="px-3.5 py-2.5 text-center">Func. Afect.</th>
                  <th className="px-4 py-2.5">Descripción y Acción Tomada</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle tabular-nums">
                {!resumen || resumen.eventos.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-muted">
                      No hay eventos registrados en la bitácora para el rango de fechas seleccionado.
                    </td>
                  </tr>
                ) : (
                  resumen.eventos.map((ev) => {
                    const sevKey = (ev.severidad as SeveridadBitacora) in SEV_COLOR
                      ? (ev.severidad as SeveridadBitacora)
                      : "informativa";
                    return (
                      <tr key={ev.id} className="align-top transition-colors hover:bg-page">
                        <td className="whitespace-nowrap px-4 py-2.5">
                          <div className="font-mono text-small font-semibold text-primary-ink">
                            {ev.codigo}
                          </div>
                          <div className="text-small text-muted">
                            {fmtFecha(ev.fecha_evento)} · {ev.hora_inicio}
                            {ev.hora_fin ? `–${ev.hora_fin}` : ""}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-2.5">
                          <div className="font-semibold text-heading">{ev.sede_nombre}</div>
                          <div className="text-small text-muted">{ev.ciudad}</div>
                        </td>
                        <td className="px-3.5 py-2.5">
                          <div className="font-medium text-heading">{ev.categoria_label}</div>
                          <span
                            className="mt-1 inline-flex rounded-sm border px-2 py-0.5 text-small font-semibold"
                            style={badgeStyle(SEV_COLOR[sevKey])}
                          >
                            {SEV_LABEL[sevKey]}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-2.5 text-right">
                          <div className="font-semibold text-heading">
                            {Number(ev.horas_planta).toFixed(2)} h
                          </div>
                          <div className="text-small text-muted">
                            {ev.nivel_combustible_pct !== null
                              ? `Tanque: ${Number(ev.nivel_combustible_pct).toFixed(0)}%`
                              : "—"}
                            {ev.litros_recargados
                              ? ` · +${Number(ev.litros_recargados).toFixed(0)}L`
                              : ""}
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 text-center">
                          <span
                            className="inline-flex rounded-sm border px-2 py-0.5 text-small font-semibold"
                            style={badgeStyle(
                              ev.funciones_afectadas > 0
                                ? "var(--color-danger)"
                                : "var(--color-success)",
                            )}
                          >
                            {ev.funciones_afectadas}
                          </span>
                        </td>
                        <td className="max-w-[420px] px-4 py-2.5">
                          <p className="text-body">{ev.descripcion}</p>
                          {ev.accion_tomada && (
                            <p className="mt-1 text-small text-muted">
                              <strong className="text-heading">Acción:</strong> {ev.accion_tomada}
                            </p>
                          )}
                          {ev.registrado_por_nombre && (
                            <p className="mt-1 text-small text-muted">
                              Reporta: {ev.registrado_por_nombre}
                            </p>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* MODAL REGISTRAR NOVEDAD EN BITÁCORA */}
      <Modal
        open={modalEvento}
        onClose={() => setModalEvento(false)}
        title="Registrar Novedad Eléctrica o de Seguridad"
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={(e) => void handleRegistrarEvento(e)} className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">Sede *</label>
              <select
                required
                value={evCineId}
                onChange={(e) => setEvCineId(Number(e.target.value))}
                className="h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-control text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              >
                {sedes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre} ({s.ciudad})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">Fecha</label>
              <input
                type="date"
                value={evFecha}
                onChange={(e) => setEvFecha(e.target.value)}
                className="h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-control text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-small font-semibold text-heading">Inicio *</label>
                <input
                  type="time"
                  required
                  value={evHoraInicio}
                  onChange={(e) => setEvHoraInicio(e.target.value)}
                  className="h-10 w-full rounded-sm border border-subtle bg-surface px-2 text-control text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
                />
              </div>
              <div>
                <label className="mb-1 block text-small font-semibold text-heading">Fin</label>
                <input
                  type="time"
                  value={evHoraFin}
                  onChange={(e) => setEvHoraFin(e.target.value)}
                  className="h-10 w-full rounded-sm border border-subtle bg-surface px-2 text-control text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">Categoría</label>
              <select
                value={evCategoria}
                onChange={(e) => setEvCategoria(e.target.value as CategoriaBitacora)}
                className="h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-control text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              >
                {(Object.keys(CAT_BITACORA_LABEL) as CategoriaBitacora[]).map((k) => (
                  <option key={k} value={k}>
                    {CAT_BITACORA_LABEL[k]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">Severidad</label>
              <select
                value={evSeveridad}
                onChange={(e) => setEvSeveridad(e.target.value as SeveridadBitacora)}
                className="h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-control text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              >
                <option value="informativa">Informativa</option>
                <option value="media">Media</option>
                <option value="alta">Alta</option>
                <option value="critica">Crítica</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">
                Horas Planta
              </label>
              <input
                type="number"
                step="0.25"
                min="0"
                value={evHorasPlanta}
                onChange={(e) => setEvHorasPlanta(e.target.value)}
                className="h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-right text-control text-heading tabular-nums focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              />
            </div>
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">
                Nivel Gasoil (%)
              </label>
              <input
                type="number"
                min="0"
                max="100"
                value={evNivelComb}
                onChange={(e) => setEvNivelComb(e.target.value)}
                placeholder="0-100"
                className="h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-right text-control text-heading tabular-nums focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              />
            </div>
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">
                Recarga (Litros)
              </label>
              <input
                type="number"
                min="0"
                step="1"
                value={evLitros}
                onChange={(e) => setEvLitros(e.target.value)}
                placeholder="Opcional"
                className="h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-right text-control text-heading tabular-nums focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              />
            </div>
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">
                Func. Afectadas
              </label>
              <input
                type="number"
                min="0"
                max="200"
                value={evFunciones}
                onChange={(e) => setEvFunciones(e.target.value)}
                className="h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-right text-control text-heading tabular-nums focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-small font-semibold text-heading">
              Descripción del evento *
            </label>
            <textarea
              required
              minLength={4}
              rows={3}
              value={evDesc}
              onChange={(e) => setEvDesc(e.target.value)}
              placeholder="Detalle de la falla eléctrica, arranque de transferencia ATS, recarga de cisterna o incidente de seguridad…"
              className="w-full rounded-sm border border-subtle bg-surface p-3 text-control text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
            />
          </div>

          <div>
            <label className="mb-1 block text-small font-semibold text-heading">
              Acción correctiva / protocolo aplicado
            </label>
            <input
              type="text"
              value={evAccion}
              onChange={(e) => setEvAccion(e.target.value)}
              placeholder="Ej. Transferencia automática en 12 segundos sin pérdida de proyección"
              className="h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-control text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalEvento(false)}
              className="press-tactile h-10 rounded-sm border border-subtle bg-surface px-4 text-control font-semibold text-heading"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardandoEv}
              className="press-tactile h-10 rounded-sm bg-primary px-5 text-control font-semibold text-inverse hover:bg-accent disabled:opacity-60"
            >
              {guardandoEv ? "Registrando…" : "Guardar en Bitácora"}
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL PUBLICAR CIRCULAR */}
      <Modal
        open={modalCircular}
        onClose={() => setModalCircular(false)}
        title="Publicar Circular Operativa de Gerencia General"
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={(e) => void handlePublicarCircular(e)} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-small font-semibold text-heading">
              Título de la Circular *
            </label>
            <input
              type="text"
              required
              minLength={4}
              value={cirTitulo}
              onChange={(e) => setCirTitulo(e.target.value)}
              placeholder="Ej. Protocolo obligatorio de apertura preventiva para estreno fin de semana"
              className="h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-control text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">Categoría</label>
              <select
                value={cirCat}
                onChange={(e) => setCirCat(e.target.value as CategoriaCircular)}
                className="h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-control text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              >
                {(Object.keys(CAT_CIRCULAR_LABEL) as CategoriaCircular[]).map((k) => (
                  <option key={k} value={k}>
                    {CAT_CIRCULAR_LABEL[k]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">Prioridad</label>
              <select
                value={cirPrio}
                onChange={(e) => setCirPrio(e.target.value as PrioridadCircular)}
                className="h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-control text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              >
                <option value="normal">Normal</option>
                <option value="alta">Alta</option>
                <option value="urgente">Urgente</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">
                Vigente hasta
              </label>
              <input
                type="date"
                value={cirVigente}
                onChange={(e) => setCirVigente(e.target.value)}
                className="h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-control text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-small font-semibold text-heading">
              Instrucción / Contenido oficial *
            </label>
            <textarea
              required
              minLength={8}
              rows={5}
              value={cirContenido}
              onChange={(e) => setCirContenido(e.target.value)}
              placeholder="Redacte las directrices operativas que deberán confirmar las gerencias de cada sede…"
              className="w-full rounded-sm border border-subtle bg-surface p-3 text-control text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
            />
          </div>

          <label className="flex items-center gap-2 text-control text-heading">
            <input
              type="checkbox"
              checked={cirRequiereAcuse}
              onChange={(e) => setCirRequiereAcuse(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            Exigir acuse de recibo obligatorio por cada gerente de sede
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalCircular(false)}
              className="press-tactile h-10 rounded-sm border border-subtle bg-surface px-4 text-control font-semibold text-heading"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardandoCir}
              className="press-tactile h-10 rounded-sm bg-primary px-5 text-control font-semibold text-inverse hover:bg-accent disabled:opacity-60"
            >
              {guardandoCir ? "Publicando…" : "Publicar Circular"}
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL CONFIRMAR ACUSE DE LECTURA */}
      <Modal
        open={circularAcuse !== null}
        onClose={() => setCircularAcuse(null)}
        title={circularAcuse ? `Confirmar Acuse — ${circularAcuse.codigo}` : ""}
        maxWidthClass="max-w-lg"
      >
        {circularAcuse && (
          <form onSubmit={(e) => void handleConfirmarAcuse(e)} className="space-y-4">
            <div className="rounded-sm border border-subtle bg-page p-3 text-control">
              <p className="font-semibold text-heading">{circularAcuse.titulo}</p>
              <p className="mt-1 text-small text-muted">
                Sedes confirmadas hasta ahora: {circularAcuse.sedes_confirmadas} de{" "}
                {circularAcuse.sedes_totales}
              </p>
            </div>

            <div>
              <label className="mb-1 block text-small font-semibold text-heading">
                Sede que confirma lectura *
              </label>
              <select
                required
                value={acuseCineId}
                onChange={(e) => setAcuseCineId(Number(e.target.value))}
                className="h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-control text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              >
                {sedes.map((s) => {
                  const yaConfirmada = circularAcuse.acuses.some((a) => a.cine_id === s.id);
                  return (
                    <option key={s.id} value={s.id}>
                      {s.nombre} ({s.ciudad}) {yaConfirmada ? "— ✓ Ya confirmada" : ""}
                    </option>
                  );
                })}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-small font-semibold text-heading">
                Observación de cumplimiento (opcional)
              </label>
              <input
                type="text"
                value={acuseComentario}
                onChange={(e) => setAcuseComentario(e.target.value)}
                placeholder="Ej. Socializado con supervisores de turno apertura y cierre"
                className="h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-control text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setCircularAcuse(null)}
                className="press-tactile h-10 rounded-sm border border-subtle bg-surface px-4 text-control font-semibold text-heading"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={guardandoAcuse}
                className="press-tactile h-10 rounded-sm bg-primary px-5 text-control font-semibold text-inverse hover:bg-accent disabled:opacity-60"
              >
                {guardandoAcuse ? "Registrando…" : "Confirmar lectura"}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
