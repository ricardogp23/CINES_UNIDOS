"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";

import { ExportarReporteButtons } from "@/components/ExportarReporteButtons";
import { MetricSummaryBand, PageHeader } from "@/components/ModuloUI";
import { OdometerNumber, RadialTickGauge } from "@/components/MotionCharts";

import { useAuth } from "@/context/AuthContext";
import { useSedeActiva } from "@/context/SedeContext";
import { api, errorMessage } from "@/lib/api";
import { FEATURE_MANTENIMIENTO } from "@/lib/features";
import { ESTADO_ORDEN_LABEL, formatFecha, ROLES_REPORTAR } from "@/lib/format";
import type { Incidencia, OrdenTrabajo, Producto, Sala } from "@/types";

export default function ResumenPage() {
  const { hasRole } = useAuth();
  const { sedes, sedeActivaId, sedeActiva } = useSedeActiva();
  const puedeReportar = hasRole(ROLES_REPORTAR);

  const [salas, setSalas] = useState<Sala[]>([]);
  const [incidencias, setIncidencias] = useState<Incidencia[]>([]);
  const [ordenesPendientes, setOrdenesPendientes] = useState<OrdenTrabajo[]>([]);
  const [ordenesProceso, setOrdenesProceso] = useState<OrdenTrabajo[]>([]);
  const [bajoStock, setBajoStock] = useState<Producto[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const [resSalas, resInc, resOrdPend, resOrdProc, resProd] = await Promise.all([
        api.listarSalas().catch(() => ({ items: [] as Sala[], total: 0 })),
        api.listarIncidencias({ estado: "abierta" }),
        FEATURE_MANTENIMIENTO
          ? api.getOrdenes({ estado: "pendiente" }).catch(() => ({ items: [] as OrdenTrabajo[], total: 0 }))
          : Promise.resolve({ items: [] as OrdenTrabajo[], total: 0 }),
        FEATURE_MANTENIMIENTO
          ? api.getOrdenes({ estado: "en_proceso" }).catch(() => ({ items: [] as OrdenTrabajo[], total: 0 }))
          : Promise.resolve({ items: [] as OrdenTrabajo[], total: 0 }),
        api
          .getProductos({
            cineId: sedeActivaId ?? undefined,
            bajoStock: true,
          })
          .catch(() => ({ items: [] as Producto[], total: 0 })),
      ]);
      setSalas(resSalas.items);
      setIncidencias(resInc.items);
      setOrdenesPendientes(resOrdPend.items);
      setOrdenesProceso(resOrdProc.items);
      setBajoStock(resProd.items);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCargando(false);
    }
  }, [sedeActivaId]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const sedePorId = useMemo(() => new Map(sedes.map((s) => [s.id, s.nombre])), [sedes]);

  const salaEtiquetaPorId = useMemo(() => {
    const mapa = new Map<number, string>();
    for (const s of salas) {
      const sede = s.sede_nombre ?? sedePorId.get(s.cine_id);
      mapa.set(s.id, sede ? `${sede} · ${s.nombre}` : s.nombre);
    }
    return mapa;
  }, [salas, sedePorId]);

  const salaIdsSedeActiva = useMemo(() => {
    if (!sedeActivaId) return null;
    return new Set(salas.filter((s) => s.cine_id === sedeActivaId).map((s) => s.id));
  }, [salas, sedeActivaId]);

  const incidenciasVisibles = useMemo(() => {
    if (!salaIdsSedeActiva) return incidencias;
    return incidencias.filter((i) => salaIdsSedeActiva.has(i.sala_id));
  }, [incidencias, salaIdsSedeActiva]);

  const ordenesActivas = useMemo(
    () => [...ordenesPendientes, ...ordenesProceso],
    [ordenesPendientes, ordenesProceso],
  );

  const sedesActivasCount = useMemo(() => sedes.filter((s) => s.activo).length, [sedes]);
  const sedesListado = useMemo(
    () => (sedeActiva ? [sedeActiva] : sedes.slice(0, 8)),
    [sedeActiva, sedes],
  );

  const totalExcepciones =
    incidenciasVisibles.length + (FEATURE_MANTENIMIENTO ? ordenesActivas.length : 0) + bajoStock.length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Hoy en el circuito"
        subtitle={
          sedeActiva
            ? `Vista enfocada en ${sedeActiva.nombre} (${sedeActiva.ciudad}) · ${sedeActiva.total_salas} salas operativas.`
            : FEATURE_MANTENIMIENTO
              ? `Estado en vivo de ${sedesActivasCount} sedes activas, incidencias abiertas, mantenimiento y caramelería.`
              : `Estado en vivo de ${sedesActivasCount} sedes activas, incidencias abiertas y caramelería.`
        }
        actions={
          <>
            <ExportarReporteButtons
              path="/reportes/resumen-ejecutivo"
              params={{ cine_id: sedeActivaId }}
              fallbackName="resumen_ejecutivo_circuito"
              labelPdf="Informe PDF"
              labelExcel="Excel Gerencial"
              onError={(msg) => setError(msg)}
            />
            {puedeReportar && (
              <Link
                href="/incidencias?nuevo=1"
                className="press-tactile inline-flex h-10 items-center rounded-sm bg-primary px-4 text-control font-semibold text-inverse transition-colors hover:bg-secondary"
              >
                + Reportar incidencia
              </Link>
            )}
          </>
        }
      />

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-r-sm border-l-4 border-danger bg-surface px-4 py-3 text-small text-danger"
        >
          <span>⚠ {error}</span>
          <button
            type="button"
            onClick={() => void cargar()}
            className="rounded-sm border border-subtle bg-surface px-3 py-1 font-semibold text-heading hover:bg-page"
          >
            Reintentar
          </button>
        </div>
      )}

      <MetricSummaryBand
        variant="compact"
        ariaLabel="Indicadores del circuito"
        items={[
          {
            label: "Incidencias abiertas",
            href: "/incidencias",
            value: cargando ? "—" : <OdometerNumber value={incidenciasVisibles.length} />,
            subLeft: incidenciasVisibles.length > 0 ? "En seguimiento" : "Sin abiertas",
            subRight: incidenciasVisibles.length > 0 ? "Activas" : "OK",
            tone: incidenciasVisibles.length > 0 ? "primary" : "success",
          },
          ...(FEATURE_MANTENIMIENTO
            ? [
                {
                  label: "Órdenes de mantenimiento",
                  href: "/ordenes",
                  value: cargando ? "—" : <OdometerNumber value={ordenesActivas.length} />,
                  subLeft: `${ordenesPendientes.length} pend., ${ordenesProceso.length} en proceso`,
                  subRight: "Mtto",
                },
              ]
            : []),
          {
            label: "Caramelería bajo stock",
            href: "/productos",
            value: cargando ? "—" : <OdometerNumber value={bajoStock.length} />,
            subLeft: bajoStock.length > 0 ? "Requieren reposición" : "En rango óptimo",
            tone: bajoStock.length > 0 ? "warning" : "success",
          },
          {
            label: "Complejos activos",
            href: "/sedes",
            value: <OdometerNumber value={sedesActivasCount} />,
            subLeft: `de ${sedes.length || 20} sedes`,
            subRight: `${salas.length} salas`,
            tone: "success",
          },
        ]}
      />

      {/* Composición equilibrada: excepciones activas (7 cols) + salud operativa (5 cols), alineadas arriba */}
      <div className="grid items-start gap-6 lg:grid-cols-12">
        <section
          aria-label="Excepciones operativas activas"
          className="rounded-lg border border-subtle bg-surface lg:col-span-7"
        >
          <div className="flex items-center justify-between gap-3 border-b border-subtle px-5 py-4">
            <div>
              <h2 className="text-h2 text-heading">Excepciones activas</h2>
              <p className="mt-1 text-small text-muted">
                {cargando
                  ? "Consultando eventos del circuito…"
                  : totalExcepciones === 0
                    ? "Operación estable sin alertas activas."
                    : `${totalExcepciones} eventos prioritarios para atención`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void cargar()}
              className="rounded-sm border border-subtle bg-page px-3 py-2 text-small font-semibold text-heading transition-colors hover:border-primary"
            >
              Actualizar
            </button>
          </div>

          {cargando ? (
            <p className="px-5 py-8 text-body text-muted" role="status">
              Cargando excepciones del circuito…
            </p>
          ) : totalExcepciones === 0 ? (
            <div className="px-5 py-10">
              <p className="font-semibold text-success">✓ Todas las áreas sin incidencias críticas</p>
              <p className="mt-1 text-body text-muted">
                No hay reportes de sala abiertos, órdenes pendientes ni productos en stock crítico.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-subtle">
              {incidenciasVisibles.slice(0, 5).map((inc) => (
                <div key={`inc-${inc.id}`} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded-sm border border-danger bg-page px-2 py-0.5 text-small font-semibold text-danger">
                        ⚠ Incidencia #{inc.id}
                      </span>
                      <span className="font-semibold text-heading">
                        {salaEtiquetaPorId.get(inc.sala_id) ?? `Sala #${inc.sala_id}`}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-body">{inc.descripcion}</p>
                  </div>
                  <Link
                    href={`/incidencias/${inc.id}`}
                    className="shrink-0 rounded-sm border border-subtle bg-page px-3 py-2 text-small font-semibold text-heading transition-colors hover:border-primary hover:text-primary-ink"
                  >
                    Ver bitácora
                  </Link>
                </div>
              ))}

              {FEATURE_MANTENIMIENTO &&
                ordenesActivas.slice(0, 4).map((ord) => (
                  <div key={`ord-${ord.id}`} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 rounded-sm border border-warning bg-page px-2 py-0.5 text-small font-semibold text-warning">
                          ● Orden #{ord.id}
                        </span>
                        <span className="text-small font-medium text-heading">
                          {ESTADO_ORDEN_LABEL[ord.estado]}
                        </span>
                        <span className="font-mono text-small tabular-nums text-muted">
                          {formatFecha(ord.fecha_programada)}
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-1 text-body">{ord.descripcion}</p>
                    </div>
                    <Link
                      href="/ordenes"
                      className="shrink-0 rounded-sm border border-subtle bg-page px-3 py-2 text-small font-semibold text-heading transition-colors hover:border-primary hover:text-primary-ink"
                    >
                      Gestionar
                    </Link>
                  </div>
                ))}

              {bajoStock.slice(0, 4).map((prod) => (
                <div key={`prod-${prod.id}`} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded-sm border border-warning bg-page px-2 py-0.5 text-small font-semibold text-warning">
                        ◆ Bajo stock
                      </span>
                      <span className="font-semibold text-heading">{prod.nombre}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-small tabular-nums text-muted">
                      {prod.cine_id && (
                        <span className="font-medium text-body">
                          {sedePorId.get(prod.cine_id) ?? "Sede"}
                        </span>
                      )}
                      <span>
                        Actual {prod.stock_actual} / Mín. {prod.stock_minimo}
                      </span>
                    </div>
                  </div>
                  <Link
                    href={
                      prod.cine_id
                        ? `/productos?cine_id=${prod.cine_id}&bajo_stock=1&q=${encodeURIComponent(prod.nombre)}`
                        : `/productos?bajo_stock=1&q=${encodeURIComponent(prod.nombre)}`
                    }
                    className="shrink-0 rounded-sm border border-subtle bg-page px-3 py-2 text-small font-semibold text-heading transition-colors hover:border-primary hover:text-primary-ink"
                  >
                    Reponer
                  </Link>
                </div>
              ))}
            </div>
          )}
        </section>

        <div className="lg:col-span-5">
          {(() => {
            const salasAfectadas = new Set(incidenciasVisibles.map((i) => i.sala_id)).size;
            const totalSalasBase = Math.max(salas.length, 1);
            const salasOperativas = Math.max(0, salas.length - salasAfectadas);
            const pctSalasOperativas =
              salas.length > 0 ? Math.round((salasOperativas / totalSalasBase) * 100) : 100;
            return (
              <RadialTickGauge
                title="Disponibilidad de salas"
                subtitle="Salas operativas sin incidencias abiertas hoy"
                percentage={pctSalasOperativas}
                centerDetail={`${salasOperativas} de ${salas.length || 140} salas operativas`}
                tone={salasAfectadas > 5 ? "warning" : "primary"}
                rows={[
                  {
                    id: "sedes",
                    label: "Complejos activos",
                    value: sedesActivasCount,
                    max: Math.max(sedes.length, 20),
                    valueText: `${sedesActivasCount} / ${sedes.length || 20}`,
                    deltaText: "100%",
                    deltaTone: "success",
                    tone: "success",
                  },
                  {
                    id: "salas",
                    label: "Salas sin incidencia",
                    value: salasOperativas,
                    max: totalSalasBase,
                    valueText: `${salasOperativas} / ${salas.length || 140}`,
                    deltaText: salasAfectadas > 0 ? `-${salasAfectadas}` : "OK",
                    deltaTone: salasAfectadas > 0 ? "danger" : "success",
                    tone: "heading",
                  },
                  ...(FEATURE_MANTENIMIENTO
                    ? [
                        {
                          id: "cmms",
                          label: "Mantenimiento al día",
                          value: Math.max(0, 20 - ordenesPendientes.length),
                          max: 20,
                          valueText: `${ordenesActivas.length} OTs`,
                          deltaText: ordenesPendientes.length > 0 ? `${ordenesPendientes.length} pend.` : "Al día",
                          deltaTone: (ordenesPendientes.length > 0 ? "warning" : "success") as "warning" | "success",
                          tone: "primary" as const,
                        },
                      ]
                    : [
                        {
                          id: "stock",
                          label: "Abastecimiento caramelería",
                          value: Math.max(0, 20 - Math.min(20, bajoStock.length)),
                          max: 20,
                          valueText: bajoStock.length === 0 ? "Óptimo" : `${bajoStock.length} alertas`,
                          deltaText: bajoStock.length === 0 ? "OK" : "Reponer",
                          deltaTone: (bajoStock.length > 0 ? "warning" : "success") as "warning" | "success",
                          tone: "primary" as const,
                        },
                      ]),
                ]}
              />
            );
          })()}
        </div>
      </div>

      {/* Directorio rápido de complejos a ancho completo en grilla limpia de 4 columnas */}
      <section
        aria-label="Directorio rápido de sedes"
        className="rounded-lg border border-subtle bg-surface"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle px-5 py-4">
          <div>
            <h2 className="text-h2 text-heading">Complejos del circuito</h2>
            <p className="mt-1 text-small text-muted">
              {sedeActiva
                ? "Sede seleccionada — accesos directos a inventario y turnos"
                : `Mostrando ${sedesListado.length} de ${sedes.length || sedesListado.length} sedes con acceso directo a inventario y turnos`}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-4">
            <Link
              href={sedeActivaId ? `/turnos?cine_id=${sedeActivaId}` : "/turnos"}
              className="text-small font-semibold text-heading hover:text-primary-ink hover:underline"
            >
              Ver cuadrante
            </Link>
            <Link
              href="/sedes"
              className="text-small font-semibold text-primary-ink hover:underline"
            >
              Ver todos
            </Link>
          </div>
        </div>

        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
          {sedesListado.map((s) => (
            <div
              key={s.id}
              className="flex flex-col justify-between gap-3 rounded-sm border border-subtle bg-page p-4"
            >
              <div className="min-w-0">
                <p className="truncate font-semibold text-heading">{s.nombre}</p>
                <div className="mt-1 flex items-center justify-between gap-2 text-small text-muted">
                  <span className="truncate">{s.ciudad}</span>
                  <span className="shrink-0 font-mono tabular-nums">
                    {s.total_salas} salas / {s.total_productos} SKU
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Link
                  href={`/productos?cine_id=${s.id}`}
                  className="flex-1 rounded-sm border border-subtle bg-surface px-3 py-1.5 text-center text-small font-semibold text-heading transition-colors hover:border-primary hover:text-primary-ink"
                >
                  Stock
                </Link>
                <Link
                  href={`/turnos?cine_id=${s.id}`}
                  className="flex-1 rounded-sm border border-subtle bg-surface px-3 py-1.5 text-center text-small font-semibold text-heading transition-colors hover:border-primary hover:text-primary-ink"
                >
                  Turnos
                </Link>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
