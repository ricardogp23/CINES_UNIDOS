"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { CinesLoaderOverlay } from "@/components/CinesLoaderOverlay";
import { Modal } from "@/components/Modal";
import {
  InlineAlertBanner,
  MetricSummaryBand,
  PageHeader,
  type MetricBandCell,
} from "@/components/ModuloUI";
import { useAuth } from "@/context/AuthContext";
import { useSedeActiva } from "@/context/SedeContext";
import { api, errorMessage } from "@/lib/api";
import { MODULO_LABEL, PERFILES_PRECONFIGURADOS } from "@/lib/permisos";
import type { AuditLogItem, AuditLogListResponse } from "@/types";

const PAGE_SIZE = 50;

function fmtFechaVet(iso: string): { fecha: string; hora: string } {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return { fecha: iso, hora: "" };
  const fecha = new Intl.DateTimeFormat("es-VE", {
    timeZone: "America/Caracas",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(dt);
  const hora = new Intl.DateTimeFormat("es-VE", {
    timeZone: "America/Caracas",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(dt);
  return { fecha, hora };
}

const ROL_NOMBRE: Record<string, string> = Object.fromEntries(
  PERFILES_PRECONFIGURADOS.map((p) => [p.rol, p.nombre]),
);

function fmtModulo(mod: string): string {
  return MODULO_LABEL[mod] ?? mod.replace(/_/g, " ");
}

function fmtRol(rol: string): string {
  return ROL_NOMBRE[rol] ?? rol;
}

function SeveridadBadge({ severidad }: { severidad: string }) {
  if (severidad === "critica") {
    return (
      <span className="inline-flex items-center gap-1 rounded-sm border border-danger/45 bg-danger/15 px-2 py-0.5 text-small font-semibold text-danger">
        <span aria-hidden="true">✕</span>
        <span>Crítica</span>
      </span>
    );
  }
  if (severidad === "alta") {
    return (
      <span className="inline-flex items-center gap-1 rounded-sm border border-primary/40 bg-primary/10 px-2 py-0.5 text-small font-semibold text-primary-ink">
        <span aria-hidden="true">▲</span>
        <span>Alta</span>
      </span>
    );
  }
  if (severidad === "media") {
    return (
      <span className="inline-flex items-center gap-1 rounded-sm border border-warning/45 bg-warning/10 px-2 py-0.5 text-small font-semibold text-warning">
        <span aria-hidden="true">◆</span>
        <span>Media</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-sm border border-subtle bg-page px-2 py-0.5 text-small font-medium text-muted">
      <span aria-hidden="true">●</span>
      <span>Info</span>
    </span>
  );
}

function HttpStatusBadge({ metodo, status }: { metodo: string; status: number }) {
  const isError = status >= 400;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
        isError
          ? "border-danger/40 bg-danger/10 text-danger"
          : "border-subtle bg-page text-heading"
      }`}
    >
      <span>{metodo}</span>
      <span>{status}</span>
    </span>
  );
}

export default function AuditoriaPage() {
  const { hasPermission } = useAuth();
  const { sedeActivaId, sedeActiva } = useSedeActiva();

  const puedeVer = hasPermission("auditoria", "ver");
  const puedeExportar = hasPermission("auditoria", "exportar");

  const [data, setData] = useState<AuditLogListResponse | null>(null);
  const [cargando, setCargando] = useState<boolean>(true);
  const [exportando, setExportando] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Filtros
  const [modulo, setModulo] = useState<string>("");
  const [severidad, setSeveridad] = useState<string>("");
  const [fechaDesde, setFechaDesde] = useState<string>("");
  const [fechaHasta, setFechaHasta] = useState<string>("");
  const [busqueda, setBusqueda] = useState<string>("");
  const [busquedaAplicada, setBusquedaAplicada] = useState<string>("");
  const [offset, setOffset] = useState<number>(0);

  // Detalle seleccionado
  const [seleccionado, setSeleccionado] = useState<AuditLogItem | null>(null);
  const [copiado, setCopiado] = useState<boolean>(false);

  const cargar = useCallback(async () => {
    if (!puedeVer) return;
    setCargando(true);
    setError(null);
    try {
      const res = await api.listarAuditoria({
        modulo: modulo || undefined,
        severidad: severidad || undefined,
        cineId: sedeActivaId,
        fechaDesde: fechaDesde || undefined,
        fechaHasta: fechaHasta || undefined,
        q: busquedaAplicada || undefined,
        limit: PAGE_SIZE,
        offset,
      });
      setData(res);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCargando(false);
    }
  }, [puedeVer, modulo, severidad, sedeActivaId, fechaDesde, fechaHasta, busquedaAplicada, offset]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  // Reiniciar paginación al cambiar filtros o sede
  useEffect(() => {
    setOffset(0);
  }, [modulo, severidad, sedeActivaId, fechaDesde, fechaHasta, busquedaAplicada]);

  async function handleExportExcel() {
    setExportando(true);
    setError(null);
    try {
      await api.descargarExcelAuditoria({
        modulo: modulo || undefined,
        severidad: severidad || undefined,
        cineId: sedeActivaId,
        fechaDesde: fechaDesde || undefined,
        fechaHasta: fechaHasta || undefined,
        q: busquedaAplicada || undefined,
      });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setExportando(false);
    }
  }

  function handleBuscarSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusquedaAplicada(busqueda.trim());
  }

  function limpiarFiltros() {
    setModulo("");
    setSeveridad("");
    setFechaDesde("");
    setFechaHasta("");
    setBusqueda("");
    setBusquedaAplicada("");
    setOffset(0);
  }

  async function copiarDetalleJson() {
    if (!seleccionado) return;
    try {
      await navigator.clipboard.writeText(
        JSON.stringify(
          {
            id: seleccionado.id,
            created_at: seleccionado.created_at,
            usuario: `${seleccionado.usuario_nombre} <${seleccionado.usuario_email}>`,
            rol: seleccionado.usuario_rol,
            modulo: seleccionado.modulo,
            accion: seleccionado.accion,
            metodo_http: seleccionado.metodo_http,
            ruta: seleccionado.ruta,
            status_code: seleccionado.status_code,
            ip_origen: seleccionado.ip_origen,
            detalle: seleccionado.detalle_json ?? null,
          },
          null,
          2,
        ),
      );
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 1800);
    } catch {
      // portapapeles bloqueado
    }
  }

  const kpiCells: MetricBandCell[] = useMemo(() => {
    const r = data?.resumen;
    const criticosAltos = (r?.eventos_criticos ?? 0) + (r?.eventos_altos ?? 0);
    return [
      {
        label: "Eventos auditados",
        value: new Intl.NumberFormat("es-VE").format(r?.total_eventos ?? 0),
        subLeft: "Registro inmutable del período",
        subRight: `${data?.items.length ?? 0} en vista`,
      },
      {
        label: "Severidad crítica / alta",
        value: new Intl.NumberFormat("es-VE").format(criticosAltos),
        subLeft: `${r?.eventos_criticos ?? 0} críticos · ${r?.eventos_altos ?? 0} altos`,
        subRight: "Permisos y borrados",
        tone: criticosAltos > 0 ? "primary" : "success",
      },
      {
        label: "Accesos denegados (403)",
        value: new Intl.NumberFormat("es-VE").format(r?.accesos_denegados_403 ?? 0),
        subLeft: "Intentos bloqueados por RBAC",
        subRight: "Seguridad",
        tone: (r?.accesos_denegados_403 ?? 0) > 0 ? "danger" : "success",
      },
      {
        label: "Usuarios con actividad",
        value: new Intl.NumberFormat("es-VE").format(r?.usuarios_distintos ?? 0),
        subLeft: "Operadores trazados con JWT",
        subRight: `${r?.por_modulo.length ?? 0} módulos`,
      },
    ];
  }, [data]);

  const total = data?.total ?? 0;
  const hayAnterior = offset > 0;
  const haySiguiente = offset + PAGE_SIZE < total;
  const tieneFiltrosActivos = Boolean(
    modulo || severidad || fechaDesde || fechaHasta || busquedaAplicada,
  );

  if (!puedeVer) {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Auditoría del Sistema"
          subtitle="Bitácora inmutable de cambios críticos, permisos RBAC y accesos bloqueados."
        />
        <InlineAlertBanner message="Tu perfil no tiene permisos para consultar la Auditoría del Sistema." />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <CinesLoaderOverlay
        visible={cargando && !data}
        label="Consultando bitácora inmutable de operaciones y eventos de seguridad…"
      />

      <PageHeader
        title="Auditoría del Sistema"
        subtitle={
          sedeActiva
            ? `Trazabilidad de operaciones y seguridad filtrada a ${sedeActiva.nombre} (${sedeActiva.ciudad}).`
            : "Bitácora inmutable de cambios, gestión de permisos, ajustes financieros e intentos bloqueados (403)."
        }
        actions={
          <>
            <button
              type="button"
              disabled={cargando}
              onClick={() => void cargar()}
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
              >
                <polyline points="23 4 23 10 17 10" />
                <polyline points="1 20 1 14 7 14" />
                <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
              </svg>
              <span>Actualizar</span>
            </button>
            {puedeExportar && (
              <button
                type="button"
                disabled={exportando}
                onClick={handleExportExcel}
                className="press-tactile inline-flex h-10 items-center gap-2 rounded-sm bg-primary px-4 text-control font-semibold text-inverse transition-colors duration-150 hover:bg-primary-hover disabled:opacity-60"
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
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="7 10 12 15 17 10" />
                  <line x1="12" y1="15" x2="12" y2="3" />
                </svg>
                <span>{exportando ? "Exportando…" : "Exportar Excel"}</span>
              </button>
            )}
          </>
        }
      />

      {error && <InlineAlertBanner message={error} />}

      <MetricSummaryBand
        items={kpiCells}
        variant="compact"
        ariaLabel="Resumen de auditoría del sistema"
      />

      {/* Filtros + chips rápidos por módulo */}
      <section className="space-y-3 rounded-lg border border-subtle bg-surface p-4">
        <form
          onSubmit={handleBuscarSubmit}
          className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-12"
        >
          <div className="flex gap-2 sm:col-span-2 lg:col-span-4">
            <input
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por usuario, ruta, acción o resumen…"
              aria-label="Buscar en bitácora de auditoría"
              className="h-9 min-w-0 flex-1 rounded-sm border border-subtle bg-page px-3 text-control text-heading placeholder:text-muted focus:border-primary focus:outline-none"
            />
            <button
              type="submit"
              className="h-9 shrink-0 rounded-sm border border-subtle bg-surface px-3 text-control font-semibold text-heading hover:border-primary hover:text-primary-ink"
            >
              Buscar
            </button>
          </div>

          <select
            aria-label="Filtrar por módulo"
            value={modulo}
            onChange={(e) => setModulo(e.target.value)}
            className="h-9 rounded-sm border border-subtle bg-page px-2.5 text-control font-medium text-heading focus:border-primary focus:outline-none lg:col-span-2"
          >
            <option value="">Todos los módulos</option>
            {Object.entries(MODULO_LABEL).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por severidad"
            value={severidad}
            onChange={(e) => setSeveridad(e.target.value)}
            className="h-9 rounded-sm border border-subtle bg-page px-2.5 text-control font-medium text-heading focus:border-primary focus:outline-none lg:col-span-2"
          >
            <option value="">Todas las severidades</option>
            <option value="critica">Crítica (403 / borrados)</option>
            <option value="alta">Alta (usuarios / RBAC)</option>
            <option value="media">Media (cambios operativos)</option>
            <option value="info">Informativa</option>
          </select>

          <input
            type="date"
            aria-label="Fecha desde"
            value={fechaDesde}
            onChange={(e) => setFechaDesde(e.target.value)}
            className="h-9 rounded-sm border border-subtle bg-page px-2.5 text-control text-heading focus:border-primary focus:outline-none lg:col-span-2"
          />

          <div className="flex items-center gap-2 lg:col-span-2">
            <input
              type="date"
              aria-label="Fecha hasta"
              value={fechaHasta}
              onChange={(e) => setFechaHasta(e.target.value)}
              className="h-9 min-w-0 flex-1 rounded-sm border border-subtle bg-page px-2.5 text-control text-heading focus:border-primary focus:outline-none"
            />
            {tieneFiltrosActivos && (
              <button
                type="button"
                onClick={limpiarFiltros}
                title="Limpiar filtros"
                className="h-9 shrink-0 rounded-sm border border-subtle bg-surface px-2.5 text-small font-semibold text-muted hover:text-heading"
              >
                Limpiar
              </button>
            )}
          </div>
        </form>

        {(data?.resumen.por_modulo ?? []).length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-subtle pt-3">
            <span className="mr-1 text-small font-medium text-muted">Módulos activos:</span>
            {(data?.resumen.por_modulo ?? []).slice(0, 8).map((m) => {
              const active = modulo === m.modulo;
              return (
                <button
                  key={m.modulo}
                  type="button"
                  onClick={() => setModulo(active ? "" : m.modulo)}
                  className={`inline-flex items-center gap-1.5 rounded-sm border px-2 py-1 text-small transition-colors ${
                    active
                      ? "border-primary bg-primary/10 font-semibold text-primary-ink"
                      : "border-subtle bg-page text-heading hover:border-primary/50"
                  }`}
                >
                  <span>{fmtModulo(m.modulo)}</span>
                  <span className="font-mono text-[11px] tabular-nums text-muted">
                    {m.total}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Tabla de Bitácora Inmutable */}
      <section className="overflow-hidden rounded-lg border border-subtle bg-surface">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-control">
            <thead className="sticky top-0 z-10 bg-secondary text-small font-semibold text-inverse">
              <tr>
                <th className="px-4 py-3">Fecha / Hora VET</th>
                <th className="px-3 py-3">Usuario</th>
                <th className="px-3 py-3">Módulo / Acción</th>
                <th className="px-3 py-3">Resumen</th>
                <th className="px-3 py-3">HTTP</th>
                <th className="px-3 py-3">Severidad</th>
                <th className="px-4 py-3 text-right">Detalle</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-subtle">
              {(data?.items ?? []).length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-body text-muted">
                    No existen eventos de auditoría que coincidan con los filtros actuales.
                  </td>
                </tr>
              ) : (
                (data?.items ?? []).map((item) => {
                  const ts = fmtFechaVet(item.created_at);
                  return (
                    <tr
                      key={item.id}
                      className="transition-colors hover:bg-page/60"
                    >
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-small tabular-nums">
                        <p className="font-semibold text-heading">{ts.fecha}</p>
                        <p className="text-muted">{ts.hora}</p>
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-medium text-heading">{item.usuario_nombre}</p>
                        <p className="text-small text-muted">
                          {fmtRol(item.usuario_rol)}
                          {item.sede_nombre ? ` · ${item.sede_nombre}` : ""}
                        </p>
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-semibold text-heading">{fmtModulo(item.modulo)}</p>
                        <p className="font-mono text-[11px] text-muted">{item.accion}</p>
                      </td>
                      <td className="max-w-md px-3 py-3">
                        <p className="truncate text-heading" title={item.resumen}>
                          {item.resumen}
                        </p>
                        <p className="truncate font-mono text-[11px] text-muted" title={item.ruta}>
                          {item.ruta}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <HttpStatusBadge metodo={item.metodo_http} status={item.status_code} />
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <SeveridadBadge severidad={item.severidad} />
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setCopiado(false);
                            setSeleccionado(item);
                          }}
                          className="rounded-sm border border-subtle bg-surface px-2.5 py-1 text-small font-semibold text-heading transition-colors hover:border-primary hover:text-primary-ink"
                        >
                          Inspeccionar
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pie de paginación */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-subtle px-4 py-3 text-small text-muted">
          <span className="font-mono tabular-nums">
            {total === 0
              ? "0 resultados"
              : `Mostrando ${offset + 1}–${Math.min(offset + PAGE_SIZE, total)} de ${total}`}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!hayAnterior}
              onClick={() => setOffset((prev) => Math.max(0, prev - PAGE_SIZE))}
              className="rounded-sm border border-subtle bg-surface px-3 py-1.5 font-semibold text-heading hover:border-primary disabled:opacity-45"
            >
              Anterior
            </button>
            <button
              type="button"
              disabled={!haySiguiente}
              onClick={() => setOffset((prev) => prev + PAGE_SIZE)}
              className="rounded-sm border border-subtle bg-surface px-3 py-1.5 font-semibold text-heading hover:border-primary disabled:opacity-45"
            >
              Siguiente
            </button>
          </div>
        </div>
      </section>

      {/* Modal de inspección de evento */}
      <Modal
        open={Boolean(seleccionado)}
        onClose={() => setSeleccionado(null)}
        title={seleccionado ? `Evento de Auditoría #${seleccionado.id}` : "Detalle de evento"}
        description={seleccionado?.resumen}
        maxWidthClass="max-w-2xl"
      >
        {seleccionado && (
          <div className="space-y-4">
            <div className="grid gap-3 rounded-md border border-subtle bg-page p-4 text-small sm:grid-cols-2">
              <div>
                <p className="font-medium text-muted">Fecha y hora (VET)</p>
                <p className="mt-0.5 font-mono font-semibold text-heading">
                  {fmtFechaVet(seleccionado.created_at).fecha}{" "}
                  {fmtFechaVet(seleccionado.created_at).hora}
                </p>
              </div>
              <div>
                <p className="font-medium text-muted">Severidad / HTTP</p>
                <div className="mt-1 flex items-center gap-2">
                  <SeveridadBadge severidad={seleccionado.severidad} />
                  <HttpStatusBadge
                    metodo={seleccionado.metodo_http}
                    status={seleccionado.status_code}
                  />
                </div>
              </div>
              <div>
                <p className="font-medium text-muted">Usuario ejecutor</p>
                <p className="mt-0.5 font-semibold text-heading">{seleccionado.usuario_nombre}</p>
                <p className="font-mono text-[11px] text-muted">
                  {seleccionado.usuario_email} · {fmtRol(seleccionado.usuario_rol)}
                </p>
              </div>
              <div>
                <p className="font-medium text-muted">Alcance e IP de origen</p>
                <p className="mt-0.5 font-semibold text-heading">
                  {seleccionado.sede_nombre ?? "Corporativo (todas las sedes)"}
                </p>
                <p className="font-mono text-[11px] text-muted">
                  IP: {seleccionado.ip_origen ?? "no disponible"}
                </p>
              </div>
              <div className="sm:col-span-2">
                <p className="font-medium text-muted">Endpoint y acción</p>
                <p className="mt-0.5 break-all font-mono text-control font-medium text-heading">
                  {seleccionado.metodo_http} {seleccionado.ruta}
                </p>
                <p className="mt-0.5 font-mono text-[11px] text-muted">
                  Módulo: {fmtModulo(seleccionado.modulo)} · Acción: {seleccionado.accion}
                  {seleccionado.entidad ? ` · Entidad: ${seleccionado.entidad}` : ""}
                  {seleccionado.entidad_id ? ` #${seleccionado.entidad_id}` : ""}
                </p>
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <h3 className="text-small font-semibold text-heading">
                  Payload capturado (credenciales sanitizadas)
                </h3>
                <button
                  type="button"
                  onClick={() => void copiarDetalleJson()}
                  className="rounded-sm border border-subtle bg-surface px-2.5 py-1 text-small font-semibold text-heading hover:border-primary hover:text-primary-ink"
                >
                  {copiado ? "Copiado ✓" : "Copiar JSON"}
                </button>
              </div>
              <pre className="max-h-72 overflow-auto rounded-md border border-subtle bg-page p-3 font-mono text-[12px] leading-relaxed text-heading">
                {(() => {
                  const det = seleccionado.detalle_json;
                  if (!det || Object.keys(det).length === 0) {
                    return "// Sin cuerpo JSON en la solicitud";
                  }
                  const entries = Object.entries(det).filter(([, v]) => v !== null && v !== undefined);
                  if (entries.length === 0) {
                    return "// Sin payload registrado para este evento";
                  }
                  return JSON.stringify(Object.fromEntries(entries), null, 2);
                })()}
              </pre>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
