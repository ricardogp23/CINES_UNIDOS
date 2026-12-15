"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ConfirmModal } from "@/components/ConfirmModal";
import { GestionarEstadosIncidenciaModal } from "@/components/GestionarEstadosIncidenciaModal";
import { ReportarIncidenciaModal } from "@/components/ReportarIncidenciaModal";
import { useAuth } from "@/context/AuthContext";
import { useSedeActiva } from "@/context/SedeContext";
import { api, errorMessage } from "@/lib/api";
import { formatFecha, ROLES_REPORTAR } from "@/lib/format";
import {
  getEstadoBadgeClass,
  getEstadoDotClass,
  resolverEstadoMeta,
} from "@/lib/incidenciaStatus";
import type {
  Incidencia,
  IncidenciaEstadoConfig,
  PrioridadIncidencia,
  Sala,
  Sede,
} from "@/types";

const PAGE_SIZE = 20;

const PRIORIDAD_META: Record<
  PrioridadIncidencia,
  { label: string; symbol: string; className: string }
> = {
  alta: {
    label: "Alta",
    symbol: "▲",
    className: "border-danger/40 bg-danger/10 text-danger",
  },
  media: {
    label: "Media",
    symbol: "●",
    className: "border-warning/40 bg-warning/10 text-warning",
  },
  baja: {
    label: "Baja",
    symbol: "▼",
    className: "border-subtle bg-page text-muted",
  },
};

function toDateInputValue(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export default function IncidenciasPage() {
  const router = useRouter();
  const { user, hasPermission, hasRole } = useAuth();
  const { sedeActivaId } = useSedeActiva();
  const exportMenuRef = useRef<HTMLDivElement>(null);

  const [incidencias, setIncidencias] = useState<Incidencia[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [estadosConfig, setEstadosConfig] = useState<IncidenciaEstadoConfig[]>([]);
  const [sedes, setSedes] = useState<Sede[]>([]);
  const [salas, setSalas] = useState<Sala[]>([]);

  const [searchTerm, setSearchTerm] = useState("");
  const [estadoFilter, setEstadoFilter] = useState("");
  const [prioridadFilter, setPrioridadFilter] = useState<PrioridadIncidencia | "">("");
  const [sedeFilter, setSedeFilter] = useState("");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [activePreset, setActivePreset] = useState<"semanal" | "mensual" | null>(null);
  const [page, setPage] = useState(1);

  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [estadosModalOpen, setEstadosModalOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<"pdf" | "excel" | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Incidencia | null>(null);
  const [eliminando, setEliminando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  const puedeReportar =
    hasPermission("incidencias", "crear") || hasRole(ROLES_REPORTAR);
  const esGerente = user?.rol === "gerente";

  useEffect(() => {
    setSedeFilter(sedeActivaId ? String(sedeActivaId) : "");
    setPage(1);
  }, [sedeActivaId]);

  // Cerrar menú Exportar al hacer clic fuera
  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const cargarEstados = useCallback(async () => {
    try {
      const lista = await api.getEstadosIncidencia(false);
      setEstadosConfig(lista);
    } catch {
      // Fallback silencioso
    }
  }, []);

  useEffect(() => {
    void cargarEstados();
    Promise.all([api.getSedes(), api.listarSalas()])
      .then(([resSedes, resSalas]) => {
        setSedes(resSedes.items);
        setSalas(resSalas.items);
      })
      .catch(() => {});
  }, [cargarEstados]);

  const filtrosActuales = useMemo(
    () => ({
      cineId: sedeFilter ? Number(sedeFilter) : undefined,
      estado: estadoFilter || undefined,
      prioridad: prioridadFilter || undefined,
      q: searchTerm.trim() || undefined,
      fechaDesde: desde ? `${desde}T00:00:00` : undefined,
      fechaHasta: hasta ? `${hasta}T23:59:59` : undefined,
    }),
    [sedeFilter, estadoFilter, prioridadFilter, searchTerm, desde, hasta],
  );

  const cargarIncidencias = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const res = await api.listarIncidencias({
        ...filtrosActuales,
        limit: PAGE_SIZE,
        offset: (page - 1) * PAGE_SIZE,
      });
      setIncidencias(res.items);
      setTotalCount(res.total);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCargando(false);
    }
  }, [filtrosActuales, page]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void cargarIncidencias();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [cargarIncidencias]);

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  const resumenPagina = useMemo(() => {
    let abiertas = 0;
    let enAtencion = 0;
    let cerradas = 0;
    let altas = 0;
    for (const item of incidencias) {
      const meta = resolverEstadoMeta(
        item.estado,
        estadosConfig,
        item.estado_nombre,
        item.estado_color,
        item.estado_es_cierre,
      );
      if (meta.esCierre) cerradas += 1;
      else if (item.estado === "abierta") abiertas += 1;
      else enAtencion += 1;
      if (item.prioridad === "alta" && !meta.esCierre) altas += 1;
    }
    return { abiertas, enAtencion, cerradas, altas };
  }, [incidencias, estadosConfig]);

  function handleApplyPreset(preset: "semanal" | "mensual") {
    const hoy = new Date();
    const inicio = new Date(hoy);
    if (preset === "semanal") {
      inicio.setDate(hoy.getDate() - 7);
    } else {
      inicio.setDate(1);
    }
    setDesde(toDateInputValue(inicio));
    setHasta(toDateInputValue(hoy));
    setActivePreset(preset);
    setPage(1);
  }

  function limpiarFiltros() {
    setSearchTerm("");
    setEstadoFilter("");
    setPrioridadFilter("");
    setSedeFilter("");
    setDesde("");
    setHasta("");
    setActivePreset(null);
    setPage(1);
  }

  async function handleExportar(formato: "pdf" | "excel") {
    setExportMenuOpen(false);
    setExportingFormat(formato);
    setError(null);
    try {
      await api.exportarIncidencias(formato, filtrosActuales);
      setAviso(
        `Reporte membretado exportado en formato ${formato === "pdf" ? "PDF (.pdf)" : "Excel (.xlsx)"}.`,
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setExportingFormat(null);
    }
  }

  async function confirmarEliminacion() {
    if (!deleteTarget) return;
    setEliminando(true);
    setError(null);
    try {
      await api.eliminarIncidencia(deleteTarget.id);
      const idBorrado = deleteTarget.id;
      setDeleteTarget(null);
      setAviso(`Incidencia #${String(idBorrado).padStart(4, "0")} eliminada del registro.`);
      await cargarIncidencias();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setEliminando(false);
    }
  }

  const hayFiltros = Boolean(
    searchTerm || estadoFilter || prioridadFilter || sedeFilter || desde || hasta,
  );

  return (
    <>
      {/* Cabecera estilo Venelectronics CRM */}
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-h1 text-heading">Seguimiento Interno de Incidencias</h1>
            <span className="inline-flex items-center gap-1.5 rounded-sm border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-small font-semibold text-primary-ink">
              Uso Interno Cines Unidos
            </span>
          </div>
          <p className="mt-1 max-w-prose text-body">
            Control interno de fallas de sala y equipos, estatus configurables, bitácora cronológica y exportación membretada PDF/Excel.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {esGerente && (
            <button
              type="button"
              onClick={() => setEstadosModalOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-sm border border-subtle bg-surface px-3 text-small font-semibold text-heading transition-colors hover:bg-page"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="h-4 w-4" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M10.3 4.3a1.7 1.7 0 013.4 0l.4 1.4a1 1 0 001.3.6l1.3-.7a1.7 1.7 0 012.4 2.4l-.7 1.3a1 1 0 00.6 1.3l1.4.4a1.7 1.7 0 010 3.4l-1.4.4a1 1 0 00-.6 1.3l.7 1.3a1.7 1.7 0 01-2.4 2.4l-1.3-.7a1 1 0 00-1.3.6l-.4 1.4a1.7 1.7 0 01-3.4 0l-.4-1.4a1 1 0 00-1.3-.6l-1.3.7a1.7 1.7 0 01-2.4-2.4l.7-1.3a1 1 0 00-.6-1.3l-1.4-.4a1.7 1.7 0 010-3.4l1.4-.4a1 1 0 00.6-1.3l-.7-1.3a1.7 1.7 0 012.4-2.4l1.3.7a1 1 0 001.3-.6l.4-1.4z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
              Estatus
            </button>
          )}

          {puedeReportar && (
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="inline-flex h-9 items-center gap-2 rounded-sm bg-primary px-4 text-small font-semibold text-inverse transition-colors hover:bg-secondary"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-4 w-4" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14M5 12h14" />
              </svg>
              Nueva incidencia
            </button>
          )}
        </div>
      </div>

      {/* 4 KPI compactos */}
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-md border border-subtle bg-surface px-4 py-3">
          <p className="text-small text-muted">Casos filtrados</p>
          <p className="mt-1 text-h2 font-semibold tabular-nums text-heading">{totalCount}</p>
        </div>
        <div className="rounded-md border border-subtle bg-surface px-4 py-3">
          <p className="text-small text-muted">Abiertas (página)</p>
          <p className="mt-1 text-h2 font-semibold tabular-nums text-danger">{resumenPagina.abiertas}</p>
        </div>
        <div className="rounded-md border border-subtle bg-surface px-4 py-3">
          <p className="text-small text-muted">En atención / taller</p>
          <p className="mt-1 text-h2 font-semibold tabular-nums text-warning">{resumenPagina.enAtencion}</p>
        </div>
        <div className="rounded-md border border-subtle bg-surface px-4 py-3">
          <p className="text-small text-muted">Prioridad alta activa</p>
          <p className="mt-1 text-h2 font-semibold tabular-nums text-primary-ink">{resumenPagina.altas}</p>
        </div>
      </div>

      {/* Barra de Búsqueda, Filtros y Exportación Membretada PDF/Excel (1:1 Venelectronics) */}
      <div className="mb-4 flex flex-col gap-3 rounded-md border border-subtle bg-surface p-3.5">
        <div className="flex flex-col gap-2.5 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            {/* Buscador */}
            <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.8}
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="7" />
                <path strokeLinecap="round" d="M20 20l-3.5-3.5" />
              </svg>
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setPage(1);
                }}
                placeholder="Buscar por #ID, asunto, sala o responsable…"
                aria-label="Buscar incidencias"
                className="h-9 w-full rounded-sm border border-subtle bg-page pl-9 pr-3 text-small text-heading placeholder:text-muted focus:border-primary focus:outline-none"
              />
            </div>

            {/* Estatus dinámico */}
            <select
              value={estadoFilter}
              onChange={(e) => {
                setEstadoFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filtrar por estatus"
              className="h-9 rounded-sm border border-subtle bg-page px-3 text-small font-medium text-heading focus:border-primary focus:outline-none"
            >
              <option value="">Todos los estatus</option>
              {estadosConfig.map((est) => (
                <option key={est.id} value={est.codigo}>
                  {est.nombre}
                </option>
              ))}
            </select>

            {/* Sede */}
            <select
              value={sedeFilter}
              onChange={(e) => {
                setSedeFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filtrar por sede"
              className="h-9 max-w-[210px] rounded-sm border border-subtle bg-page px-3 text-small font-medium text-heading focus:border-primary focus:outline-none"
            >
              <option value="">Todas las sedes</option>
              {sedes.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nombre}
                </option>
              ))}
            </select>

            {/* Prioridad */}
            <select
              value={prioridadFilter}
              onChange={(e) => {
                setPrioridadFilter(e.target.value as PrioridadIncidencia | "");
                setPage(1);
              }}
              aria-label="Filtrar por prioridad"
              className="h-9 rounded-sm border border-subtle bg-page px-3 text-small font-medium text-heading focus:border-primary focus:outline-none"
            >
              <option value="">Todas las prioridades</option>
              <option value="alta">Prioridad Alta</option>
              <option value="media">Prioridad Media</option>
              <option value="baja">Prioridad Baja</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-small font-medium tabular-nums text-muted">
              {totalCount} {totalCount === 1 ? "caso" : "casos"}
            </span>

            {/* Dropdown Exportar Membretado PDF / Excel (1:1 Venelectronics) */}
            <div className="relative" ref={exportMenuRef}>
              <button
                type="button"
                disabled={exportingFormat !== null || cargando}
                onClick={() => setExportMenuOpen((prev) => !prev)}
                className="inline-flex h-9 items-center gap-1.5 rounded-sm border border-subtle bg-surface px-3 text-small font-semibold text-heading transition-colors hover:bg-page disabled:opacity-50"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="h-3.5 w-3.5" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v12m0 0l-4-4m4 4l4-4M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2" />
                </svg>
                <span>
                  {exportingFormat
                    ? `Exportando ${exportingFormat.toUpperCase()}…`
                    : "Exportar"}
                </span>
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  className={`h-3.5 w-3.5 text-muted transition-transform ${exportMenuOpen ? "rotate-180" : ""}`}
                  aria-hidden="true"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 9l6 6 6-6" />
                </svg>
              </button>

              {exportMenuOpen && (
                <div className="absolute right-0 z-30 mt-1.5 w-56 rounded-md border border-subtle bg-surface py-1.5">
                  <div className="flex items-center justify-between border-b border-subtle px-3 py-1.5 text-small text-muted">
                    <span>Formato membretado</span>
                    <span className="font-semibold tabular-nums text-heading">{totalCount} casos</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleExportar("pdf")}
                    className="flex w-full items-center justify-between px-3 py-2 text-left text-small font-medium text-heading transition-colors hover:bg-page"
                  >
                    <span>Descargar PDF</span>
                    <span className="rounded-sm border border-subtle bg-page px-1.5 py-0.5 font-mono text-[11px] font-semibold text-primary-ink">
                      .PDF
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExportar("excel")}
                    className="flex w-full items-center justify-between px-3 py-2 text-left text-small font-medium text-heading transition-colors hover:bg-page"
                  >
                    <span>Descargar Excel</span>
                    <span className="rounded-sm border border-subtle bg-page px-1.5 py-0.5 font-mono text-[11px] font-semibold text-success">
                      .XLSX
                    </span>
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                void cargarEstados();
                void cargarIncidencias();
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-sm border border-subtle bg-page px-3 text-small font-medium text-heading transition-colors hover:bg-surface"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="h-3.5 w-3.5" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h5M20 20v-5h-5M20 9A8 8 0 006.3 5.3L4 9m0 6a8 8 0 0013.7 3.7L20 15" />
              </svg>
              Actualizar
            </button>
          </div>
        </div>

        {/* Segunda línea: Desde / Hasta + presets Semanal / Mensual + Limpiar */}
        <div className="flex flex-wrap items-center gap-2 border-t border-subtle pt-2.5">
          <span className="text-small font-medium text-muted">Desde</span>
          <input
            type="date"
            value={desde}
            onChange={(e) => {
              setDesde(e.target.value);
              setActivePreset(null);
              setPage(1);
            }}
            aria-label="Fecha desde"
            className="h-8 rounded-sm border border-subtle bg-page px-2.5 text-small text-heading focus:border-primary focus:outline-none"
          />
          <span className="text-small font-medium text-muted">Hasta</span>
          <input
            type="date"
            value={hasta}
            onChange={(e) => {
              setHasta(e.target.value);
              setActivePreset(null);
              setPage(1);
            }}
            aria-label="Fecha hasta"
            className="h-8 rounded-sm border border-subtle bg-page px-2.5 text-small text-heading focus:border-primary focus:outline-none"
          />
          <button
            type="button"
            onClick={() => handleApplyPreset("semanal")}
            className={`h-8 rounded-sm border px-2.5 text-small font-medium transition-colors ${
              activePreset === "semanal"
                ? "border-secondary bg-secondary text-inverse"
                : "border-subtle bg-page text-body hover:border-primary hover:text-heading"
            }`}
          >
            Semanal (7d)
          </button>
          <button
            type="button"
            onClick={() => handleApplyPreset("mensual")}
            className={`h-8 rounded-sm border px-2.5 text-small font-medium transition-colors ${
              activePreset === "mensual"
                ? "border-secondary bg-secondary text-inverse"
                : "border-subtle bg-page text-body hover:border-primary hover:text-heading"
            }`}
          >
            Mensual
          </button>
          {hayFiltros && (
            <button
              type="button"
              onClick={limpiarFiltros}
              className="ml-auto inline-flex h-8 items-center gap-1 rounded-sm px-2.5 text-small font-medium text-muted transition-colors hover:bg-page hover:text-heading"
            >
              Limpiar filtros
            </button>
          )}
        </div>
      </div>

      {aviso && (
        <div
          role="status"
          className="mb-4 flex items-center justify-between gap-4 rounded-r-sm border-l-4 border-success bg-surface px-4 py-2.5 text-small text-heading"
        >
          <span>✓ {aviso}</span>
          <button
            type="button"
            onClick={() => setAviso(null)}
            className="font-semibold text-muted hover:text-heading"
          >
            Ocultar
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-r-sm border-l-4 border-danger bg-surface px-4 py-3 text-body text-danger"
        >
          ! {error}
        </div>
      )}

      {/* Tabla estilo Venelectronics */}
      <div className="overflow-hidden rounded-md border border-subtle bg-surface">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left lg:table-fixed">
            <colgroup>
              <col className="lg:w-[76px]" />
              <col className="lg:w-[27%]" />
              <col className="lg:w-[155px]" />
              <col className="lg:w-[140px]" />
              <col className="lg:w-[88px]" />
              <col className="lg:w-[130px]" />
              <col className="lg:w-[68px]" />
              <col className="lg:w-[162px]" />
            </colgroup>
            <thead>
              <tr className="border-b border-subtle bg-secondary text-small font-semibold text-inverse">
                <th className="px-3 py-3">Caso</th>
                <th className="px-3 py-3">Asunto / Equipos</th>
                <th className="px-3 py-3">Sede / Sala</th>
                <th className="px-3 py-3">Estatus</th>
                <th className="px-3 py-3">Prioridad</th>
                <th className="px-3 py-3">Responsable</th>
                <th className="px-2 py-3 text-center">Bit.</th>
                <th className="px-3 py-3 text-right">Ingreso</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-subtle text-small">
              {cargando ? (
                [1, 2, 3, 4, 5].map((n) => (
                  <tr key={n}>
                    <td colSpan={8} className="px-4 py-3.5">
                      <div className="h-5 w-full animate-pulse rounded-sm bg-page" />
                    </td>
                  </tr>
                ))
              ) : incidencias.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-body text-muted">
                    No se encontraron incidencias para los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                incidencias.map((inc) => {
                  const estMeta = resolverEstadoMeta(
                    inc.estado,
                    estadosConfig,
                    inc.estado_nombre,
                    inc.estado_color,
                    inc.estado_es_cierre,
                  );
                  const prioKey = (inc.prioridad ?? "media") as PrioridadIncidencia;
                  const prioMeta = PRIORIDAD_META[prioKey] ?? PRIORIDAD_META.media;
                  const codigo = `#${String(inc.id).padStart(4, "0")}`;
                  const equipos = inc.equipos_afectados ?? [];

                  return (
                    <tr
                      key={inc.id}
                      onClick={() => router.push(`/incidencias/${inc.id}`)}
                      className="group cursor-pointer transition-colors hover:bg-page"
                    >
                      <td className="whitespace-nowrap px-3 py-3.5 font-mono font-semibold tabular-nums text-heading">
                        {codigo}
                      </td>
                      <td className="min-w-0 px-3 py-3.5">
                        <div className="truncate font-semibold text-heading" title={inc.asunto}>
                          {inc.asunto}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 truncate text-small text-muted">
                          {equipos.length > 0 ? (
                            <span className="truncate font-medium text-primary-ink">
                              ◆ {equipos.length} {equipos.length === 1 ? "equipo" : "equipos"}:{" "}
                              {equipos.map((e) => `${e.tipo} (${e.modelo})`).join(", ")}
                            </span>
                          ) : inc.orden_de_trabajo_id ? (
                            <span className="inline-flex items-center gap-1 font-medium text-primary-ink">
                              ◆ OT #{inc.orden_de_trabajo_id}
                              {inc.activo_tipo ? ` · ${inc.activo_tipo}` : ""}
                            </span>
                          ) : (
                            <span className="truncate">{inc.descripcion}</span>
                          )}
                        </div>
                      </td>
                      <td className="min-w-0 px-3 py-3.5">
                        <div className="truncate font-medium text-heading" title={inc.sede_nombre ?? "Sin sede"}>
                          {inc.sede_nombre ?? "Sin sede"}
                        </div>
                        <div className="truncate text-small text-muted">
                          {inc.sala_nombre ?? `Sala #${inc.sala_id}`}
                        </div>
                      </td>
                      <td className="px-3 py-3.5">
                        <span
                          className={`inline-flex max-w-full items-center gap-1.5 truncate rounded-sm border px-2 py-0.5 text-small font-semibold ${getEstadoBadgeClass(estMeta.color, inc.estado)}`}
                          title={estMeta.nombre}
                        >
                          <span
                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${getEstadoDotClass(estMeta.color, inc.estado)}`}
                            aria-hidden="true"
                          />
                          <span className="truncate">{estMeta.nombre}</span>
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-small font-semibold ${prioMeta.className}`}
                        >
                          <span aria-hidden="true">{prioMeta.symbol}</span>
                          {prioMeta.label}
                        </span>
                      </td>
                      <td className="min-w-0 px-3 py-3.5 text-body">
                        {inc.responsable_nombre ? (
                          <span className="block truncate font-medium text-heading" title={inc.responsable_nombre}>
                            {inc.responsable_nombre}
                          </span>
                        ) : (
                          <span className="text-muted">Sin asignar</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2 py-3.5 text-center tabular-nums">
                        <span className="inline-flex items-center gap-1 rounded-sm border border-subtle bg-page px-2 py-0.5 font-medium text-body">
                          {inc.total_eventos ?? 0}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3.5 text-right tabular-nums text-muted">
                        <div className="inline-flex items-center gap-2">
                          <span>{formatFecha(inc.created_at)}</span>
                          {esGerente && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setDeleteTarget(inc);
                              }}
                              title="Eliminar incidencia (solo gerentes)"
                              aria-label={`Eliminar incidencia ${codigo}`}
                              className="flex h-7 w-7 items-center justify-center rounded-sm text-muted transition-colors hover:bg-danger/10 hover:text-danger"
                            >
                              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="h-3.5 w-3.5" aria-hidden="true">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4a1 1 0 011-1h4a1 1 0 011 1v3" />
                              </svg>
                            </button>
                          )}
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth={1.8}
                            className="h-4 w-4 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-heading"
                            aria-hidden="true"
                          >
                            <path strokeLinecap="round" strokeLinejoin="round" d="M9 6l6 6-6 6" />
                          </svg>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Paginación */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-subtle px-4 py-3 text-small text-muted">
            <span className="tabular-nums">
              Página {page} de {totalPages} · {totalCount} casos
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-sm border border-subtle bg-surface px-3 py-1 font-medium text-heading transition-colors hover:bg-page disabled:opacity-40"
              >
                Anterior
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="rounded-sm border border-subtle bg-surface px-3 py-1 font-medium text-heading transition-colors hover:bg-page disabled:opacity-40"
              >
                Siguiente
              </button>
            </div>
          </div>
        )}
      </div>

      {user && (
        <ReportarIncidenciaModal
          open={modalOpen}
          salas={salas}
          estadosConfig={estadosConfig}
          empleadoId={user.id}
          onClose={() => setModalOpen(false)}
          onCreated={(creada) => {
            setModalOpen(false);
            router.push(`/incidencias/${creada.id}`);
          }}
        />
      )}

      {esGerente && (
        <GestionarEstadosIncidenciaModal
          open={estadosModalOpen}
          onClose={() => setEstadosModalOpen(false)}
          onChanged={() => {
            void cargarEstados();
            void cargarIncidencias();
          }}
        />
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Eliminar incidencia"
        description={
          deleteTarget
            ? `¿Confirma eliminar el caso #${String(deleteTarget.id).padStart(4, "0")} («${deleteTarget.asunto}») y toda su bitácora? Esta acción no se puede deshacer.`
            : ""
        }
        confirmLabel="Eliminar incidencia"
        variant="danger"
        loading={eliminando}
        onCancel={() => !eliminando && setDeleteTarget(null)}
        onConfirm={() => void confirmarEliminacion()}
      />
    </>
  );
}
