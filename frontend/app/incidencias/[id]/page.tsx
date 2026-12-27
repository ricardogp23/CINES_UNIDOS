"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { ConfirmModal } from "@/components/ConfirmModal";
import { ExportarReporteButtons } from "@/components/ExportarReporteButtons";
import { SeguimientoIncidencia } from "@/components/SeguimientoIncidencia";
import { useAuth } from "@/context/AuthContext";
import { api, errorMessage } from "@/lib/api";
import { formatFecha, ROLES_CAMBIAR_ESTADO } from "@/lib/format";
import {
  getEstadoBadgeClass,
  getEstadoDotClass,
  resolverEstadoMeta,
} from "@/lib/incidenciaStatus";
import type {
  Empleado,
  IncidenciaBitacoraEvento,
  IncidenciaDetalle,
  IncidenciaEstadoConfig,
  PrioridadIncidencia,
  TipoSeguimientoIncidencia,
} from "@/types";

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

export default function IncidenciaDetallePage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { user, hasPermission, hasRole } = useAuth();

  const incidenciaId = Number(params?.id);

  const [incidencia, setIncidencia] = useState<IncidenciaDetalle | null>(null);
  const [estadosConfig, setEstadosConfig] = useState<IncidenciaEstadoConfig[]>([]);
  const [empleados, setEmpleados] = useState<Empleado[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const [enviandoNota, setEnviandoNota] = useState(false);
  const [actualizando, setActualizando] = useState(false);
  const [confirmEliminar, setConfirmEliminar] = useState(false);
  const [eliminando, setEliminando] = useState(false);

  const puedeGestionar =
    hasPermission("incidencias", "cambiar_estado") || hasRole(ROLES_CAMBIAR_ESTADO);
  const esGerente = user?.rol === "gerente";

  const cargarDetalle = useCallback(async () => {
    if (!Number.isFinite(incidenciaId) || incidenciaId <= 0) {
      setError("Identificador de incidencia inválido.");
      setCargando(false);
      return;
    }
    setCargando(true);
    setError(null);
    try {
      const [det, ests, emps] = await Promise.all([
        api.obtenerIncidencia(incidenciaId),
        api.getEstadosIncidencia(false).catch(() => [] as IncidenciaEstadoConfig[]),
        api
          .getEmpleados({ activo: true })
          .catch(() => ({ items: [] as Empleado[], total: 0, limit: 200, offset: 0 })),
      ]);
      setIncidencia(det);
      setEstadosConfig(ests);
      setEmpleados(emps.items);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCargando(false);
    }
  }, [incidenciaId]);

  useEffect(() => {
    void cargarDetalle();
  }, [cargarDetalle]);

  async function handleActualizarCampo(patch: {
    estado?: string;
    prioridad?: PrioridadIncidencia;
    responsable_id?: number | null;
    quitar_responsable?: boolean;
    nota?: string;
  }) {
    if (!incidencia || !puedeGestionar) return;
    setActualizando(true);
    setError(null);
    setAviso(null);
    try {
      const actualizada = await api.actualizarIncidencia(incidencia.id, patch);
      setIncidencia(actualizada);
      setAviso("Cambio guardado y registrado automáticamente en la bitácora.");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setActualizando(false);
    }
  }

  async function handleCerrarCaso() {
    const estadoCierre = estadosConfig.find((e) => e.es_cierre)?.codigo ?? "cerrada";
    await handleActualizarCampo({ estado: estadoCierre });
  }

  async function handleAgregarSeguimiento(
    mensaje: string,
    tipoEvento: TipoSeguimientoIncidencia,
  ): Promise<boolean> {
    if (!incidencia) return false;

    setEnviandoNota(true);
    setError(null);
    setAviso(null);
    try {
      const nuevaEntrada: IncidenciaBitacoraEvento = await api.agregarNotaBitacora(
        incidencia.id,
        mensaje,
        tipoEvento,
      );
      setIncidencia((prev) =>
        prev
          ? {
              ...prev,
              total_eventos: (prev.total_eventos ?? prev.bitacora.length) + 1,
              bitacora: [...prev.bitacora, nuevaEntrada],
            }
          : prev,
      );
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    } finally {
      setEnviandoNota(false);
    }
  }

  async function handleEliminar() {
    if (!incidencia || !esGerente) return;
    setEliminando(true);
    setError(null);
    try {
      await api.eliminarIncidencia(incidencia.id);
      router.push("/incidencias");
    } catch (err) {
      setError(errorMessage(err));
      setEliminando(false);
    }
  }

  const codigo = incidencia ? `#${String(incidencia.id).padStart(4, "0")}` : `#${params?.id ?? ""}`;
  const estMeta = incidencia
    ? resolverEstadoMeta(
        incidencia.estado,
        estadosConfig,
        incidencia.estado_nombre,
        incidencia.estado_color,
        incidencia.estado_es_cierre,
      )
    : null;
  const isClosed = Boolean(estMeta?.esCierre);
  const prioKey = (incidencia?.prioridad ?? "media") as PrioridadIncidencia;
  const prioMeta = PRIORIDAD_META[prioKey] ?? PRIORIDAD_META.media;
  const equipos = incidencia?.equipos_afectados ?? [];

  return (
    <>
      {/* Barra superior estilo Venelectronics TicketDetailView */}
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4 rounded-md border border-subtle bg-surface p-4 sm:p-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/incidencias"
              className="inline-flex h-8 items-center gap-1 rounded-sm border border-subtle bg-page px-2.5 text-small font-semibold text-heading transition-colors hover:bg-surface"
            >
              ← Volver
            </Link>
            <span className="rounded-sm bg-secondary px-2 py-0.5 font-mono text-small font-semibold text-inverse">
              Incidencia {codigo}
            </span>
            {incidencia && estMeta && (
              <span
                className={`inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 text-small font-semibold ${getEstadoBadgeClass(estMeta.color, incidencia.estado)}`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${getEstadoDotClass(estMeta.color, incidencia.estado)}`}
                  aria-hidden="true"
                />
                {estMeta.nombre}
              </span>
            )}
            {incidencia && (
              <span
                className={`inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-small font-semibold ${prioMeta.className}`}
              >
                <span aria-hidden="true">{prioMeta.symbol}</span>
                Prioridad {prioMeta.label}
              </span>
            )}
          </div>
          <h1 className="mt-2 text-h1 text-heading">
            {incidencia ? incidencia.asunto : `Incidencia ${codigo}`}
          </h1>
          <p className="mt-1 text-small text-muted">
            {incidencia
              ? `${incidencia.sede_nombre ?? "Sin sede"} · ${incidencia.sala_nombre ?? `Sala #${incidencia.sala_id}`} · Ingreso: ${formatFecha(incidencia.created_at)}`
              : "Expediente y bitácora completa de seguimiento."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {incidencia && (
            <ExportarReporteButtons
              path={`/reportes/incidencias/${incidencia.id}`}
              fallbackName={`ficha_INC-${String(incidencia.id).padStart(5, "0")}`}
              labelPdf="Ficha PDF"
              labelExcel="Excel"
              onError={(msg) => setError(msg)}
            />
          )}
          {incidencia && puedeGestionar && (
            <select
              value={incidencia.estado}
              disabled={actualizando || estadosConfig.length === 0}
              onChange={(e) => void handleActualizarCampo({ estado: e.target.value })}
              aria-label="Cambiar estatus de la incidencia"
              className="h-9 rounded-sm border border-subtle bg-page px-3 text-small font-semibold text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60 disabled:opacity-50"
            >
              {estadosConfig.map((est) => (
                <option key={est.id} value={est.codigo}>
                  Estatus: {est.nombre}
                </option>
              ))}
            </select>
          )}

          {incidencia && puedeGestionar && !isClosed && (
            <button
              type="button"
              disabled={actualizando}
              onClick={() => void handleCerrarCaso()}
              className="inline-flex h-9 items-center gap-1.5 rounded-sm bg-primary px-3.5 text-small font-semibold text-inverse transition-colors hover:bg-secondary disabled:opacity-50"
            >
              ✓ Cerrar caso
            </button>
          )}

          {incidencia && isClosed && (
            <span className="inline-flex h-9 items-center gap-1.5 rounded-sm border border-success/40 bg-success/10 px-3 text-small font-semibold text-success">
              ✓ Caso cerrado
            </span>
          )}

          {incidencia && esGerente && (
            <button
              type="button"
              onClick={() => setConfirmEliminar(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-sm border border-danger/40 bg-surface px-3 text-small font-semibold text-danger transition-colors hover:bg-danger/10"
            >
              Eliminar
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

      {cargando ? (
        <div className="space-y-4">
          <div className="h-32 rounded-md border border-subtle bg-surface" />
          <div className="h-72 rounded-md border border-subtle bg-surface" />
        </div>
      ) : !incidencia ? (
        <div className="rounded-md border border-subtle bg-surface p-8 text-center">
          <p className="text-body font-semibold text-heading">No se encontró esta incidencia.</p>
          <Link
            href="/incidencias"
            className="mt-4 inline-flex rounded-sm bg-primary px-4 py-2 text-small font-semibold text-inverse hover:bg-secondary"
          >
            Volver al listado de incidencias
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* COLUMNA IZQUIERDA (8 cols) */}
          <div className="space-y-5 lg:col-span-8">
            {/* 1. Comentario de recepción y controles rápidos */}
            <section className="rounded-md border border-subtle bg-surface p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle pb-3">
                <h2 className="text-body font-semibold text-heading">
                  Comentario de recepción y falla reportada
                </h2>
                <span className="text-small tabular-nums text-muted">
                  Reportado por{" "}
                  <strong className="text-heading">
                    {incidencia.empleado_reporta_nombre ?? `Usuario #${incidencia.empleado_reporta_id}`}
                  </strong>
                </span>
              </div>

              <p className="mt-3 max-w-[68ch] whitespace-pre-line rounded-sm border border-subtle bg-page p-3.5 text-body text-body">
                {incidencia.descripcion}
              </p>

              <div className="mt-4 grid gap-3 border-t border-subtle pt-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="det-responsable" className="mb-1 block text-small font-semibold text-muted">
                    Responsable asignado
                  </label>
                  {puedeGestionar ? (
                    <select
                      id="det-responsable"
                      disabled={actualizando}
                      value={incidencia.responsable_id ? String(incidencia.responsable_id) : ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (!val) {
                          void handleActualizarCampo({ quitar_responsable: true });
                        } else {
                          void handleActualizarCampo({ responsable_id: Number(val) });
                        }
                      }}
                      className="h-9 w-full rounded-sm border border-subtle bg-page px-3 text-small font-medium text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60 disabled:opacity-50"
                    >
                      <option value="">Sin asignar</option>
                      {empleados.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.nombre} ({emp.rol})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <p className="text-body font-semibold text-heading">
                      {incidencia.responsable_nombre ?? "Sin asignar"}
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="det-prioridad" className="mb-1 block text-small font-semibold text-muted">
                    Prioridad del caso
                  </label>
                  {puedeGestionar ? (
                    <select
                      id="det-prioridad"
                      disabled={actualizando}
                      value={prioKey}
                      onChange={(e) =>
                        void handleActualizarCampo({
                          prioridad: e.target.value as PrioridadIncidencia,
                        })
                      }
                      className="h-9 w-full rounded-sm border border-subtle bg-page px-3 text-small font-medium text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60 disabled:opacity-50"
                    >
                      <option value="alta">▲ Prioridad Alta</option>
                      <option value="media">● Prioridad Media</option>
                      <option value="baja">▼ Prioridad Baja</option>
                    </select>
                  ) : (
                    <p className="text-body font-semibold text-heading">Prioridad {prioMeta.label}</p>
                  )}
                </div>
              </div>
            </section>

            {/* 2. Seguimiento Operativo (estilo Venelectronics) */}
            <SeguimientoIncidencia
              eventos={incidencia.bitacora}
              estadosConfig={estadosConfig}
              enviando={enviandoNota}
              onAgregar={handleAgregarSeguimiento}
            />
          </div>

          {/* COLUMNA DERECHA (4 cols) */}
          <aside className="space-y-5 lg:col-span-4">
            {/* Ficha Oficial */}
            <section className="rounded-md border border-subtle bg-surface p-5">
              <h2 className="border-b border-subtle pb-2.5 text-body font-semibold text-heading">
                Ficha oficial del caso
              </h2>
              <dl className="mt-3 space-y-2.5 text-small">
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-muted">Número de caso</dt>
                  <dd className="font-mono font-semibold text-heading">{codigo}</dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-muted">Sede</dt>
                  <dd className="text-right font-semibold text-heading">
                    {incidencia.sede_nombre ?? "Sin sede"}
                  </dd>
                </div>
                {incidencia.sede_ciudad && (
                  <div className="flex items-start justify-between gap-3">
                    <dt className="text-muted">Ciudad</dt>
                    <dd className="text-right text-body">{incidencia.sede_ciudad}</dd>
                  </div>
                )}
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-muted">Sala afectada</dt>
                  <dd className="text-right font-semibold text-heading">
                    {incidencia.sala_nombre ?? `Sala #${incidencia.sala_id}`}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-muted">Responsable</dt>
                  <dd className="text-right font-semibold text-heading">
                    {incidencia.responsable_nombre ?? "Sin asignar"}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-muted">Fecha de ingreso</dt>
                  <dd className="text-right tabular-nums text-body">
                    {formatFecha(incidencia.created_at)}
                  </dd>
                </div>
              </dl>

              <div className="mt-4 border-t border-subtle pt-4">
                <p className="text-small font-semibold text-heading">Orden de mantenimiento</p>
                {incidencia.orden_de_trabajo_id ? (
                  <div className="mt-2 rounded-sm border border-subtle bg-page p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-small font-semibold text-heading">
                        OT #{incidencia.orden_de_trabajo_id}
                      </span>
                      <span className="rounded-sm border border-warning/40 bg-warning/10 px-2 py-0.5 text-small font-semibold capitalize text-warning">
                        {incidencia.orden_de_trabajo_estado ?? "pendiente"}
                      </span>
                    </div>
                    {(incidencia.activo_tipo || incidencia.activo_modelo) && (
                      <p className="mt-1 text-small text-muted">
                        Equipo: {incidencia.activo_tipo ?? "Activo"}{" "}
                        {incidencia.activo_modelo ? `(${incidencia.activo_modelo})` : ""}
                      </p>
                    )}
                    <Link
                      href="/ordenes"
                      className="mt-2 inline-block text-small font-semibold text-primary-ink hover:underline"
                    >
                      Abrir módulo de órdenes →
                    </Link>
                  </div>
                ) : (
                  <p className="mt-1.5 text-small text-muted">
                    Caso operativo sin orden técnica asociada.
                  </p>
                )}
              </div>
            </section>

            {/* Equipos de sala afectados (paridad con Productos en Garantía de Venelectronics) */}
            <section className="rounded-md border border-subtle bg-surface p-5">
              <div className="flex items-center justify-between border-b border-subtle pb-2.5">
                <h2 className="text-body font-semibold text-heading">Equipos afectados</h2>
                <span className="text-small tabular-nums text-muted">{equipos.length}</span>
              </div>
              {equipos.length === 0 ? (
                <p className="mt-3 text-small text-muted">
                  Sin equipos específicos vinculados a este caso.
                </p>
              ) : (
                <ul className="mt-3 space-y-2.5">
                  {equipos.map((eq, idx) => (
                    <li
                      key={`${eq.activo_id ?? idx}-${eq.modelo}`}
                      className="rounded-sm border border-subtle bg-page p-3 text-small"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-heading">{eq.modelo}</span>
                        <span className="rounded-sm border border-subtle bg-surface px-1.5 py-0.5 text-[11px] font-medium text-muted">
                          {eq.tipo}
                        </span>
                      </div>
                      {eq.serial_nota && (
                        <p className="mt-1 font-mono text-[12px] text-primary-ink">
                          Ref / Serial: {eq.serial_nota}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Flujo de estatus configurado (clickable para avanzar igual a Venelectronics) */}
            <section className="rounded-md border border-subtle bg-surface p-5">
              <h2 className="border-b border-subtle pb-2.5 text-body font-semibold text-heading">
                Estatus del flujo operativo
              </h2>
              <ol className="mt-3 space-y-2 text-small">
                {estadosConfig.map((est, index) => {
                  const actual = incidencia.estado === est.codigo;
                  return (
                    <li key={est.id}>
                      <button
                        type="button"
                        disabled={!puedeGestionar || actual || actualizando}
                        onClick={() => void handleActualizarCampo({ estado: est.codigo })}
                        className={`flex w-full items-center justify-between gap-2 rounded-sm border px-3 py-2 text-left transition-colors ${
                          actual
                            ? "border-primary bg-primary/10 font-semibold text-heading"
                            : "border-subtle bg-page/60 text-body hover:border-primary hover:bg-page disabled:hover:border-subtle"
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <span
                            className={`h-2 w-2 rounded-full ${getEstadoDotClass(est.color, est.codigo)}`}
                            aria-hidden="true"
                          />
                          <span>
                            {index + 1}. {est.nombre}
                          </span>
                        </span>
                        {actual && (
                          <span className="text-[11px] font-semibold text-primary-ink">
                            Actual
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ol>
            </section>
          </aside>
        </div>
      )}

      <ConfirmModal
        open={confirmEliminar}
        title="Eliminar incidencia"
        description={`¿Confirma eliminar definitivamente el caso ${codigo} y toda su bitácora?`}
        confirmLabel="Eliminar incidencia"
        variant="danger"
        loading={eliminando}
        onCancel={() => !eliminando && setConfirmEliminar(false)}
        onConfirm={() => void handleEliminar()}
      />
    </>
  );
}
