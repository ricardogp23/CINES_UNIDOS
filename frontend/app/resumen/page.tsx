"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";

import { AnimatedNumber } from "@/components/AnimatedNumber";
import { ExportarReporteButtons } from "@/components/ExportarReporteButtons";

import { useAuth } from "@/context/AuthContext";
import { useSedeActiva } from "@/context/SedeContext";
import { api, errorMessage } from "@/lib/api";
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
        api.getOrdenes({ estado: "pendiente" }).catch(() => ({ items: [] as OrdenTrabajo[], total: 0 })),
        api.getOrdenes({ estado: "en_proceso" }).catch(() => ({ items: [] as OrdenTrabajo[], total: 0 })),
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
    incidenciasVisibles.length + ordenesActivas.length + bajoStock.length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-subtle pb-4">
        <div>
          <h1 className="text-h1 text-heading">Hoy en el circuito</h1>
          <p className="mt-1 max-w-prose text-body text-muted">
            {sedeActiva
              ? `Vista enfocada en ${sedeActiva.nombre} (${sedeActiva.ciudad}) · ${sedeActiva.total_salas} salas operativas.`
              : `Estado en vivo de ${sedesActivasCount} sedes activas, incidencias abiertas, mantenimiento y caramelería.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
              href="/incidencias"
              className="rounded-sm bg-primary px-4 py-2 text-small font-semibold text-inverse transition-colors hover:bg-secondary"
            >
              + Reportar incidencia
            </Link>
          )}
          <Link
            href={sedeActivaId ? `/turnos?cine_id=${sedeActivaId}` : "/turnos"}
            className="rounded-sm border border-subtle bg-surface px-4 py-2 text-small font-semibold text-heading transition-colors hover:border-primary hover:text-primary-ink"
          >
            Ver cuadrante
          </Link>
        </div>
      </div>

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

      {/* Métricas operativas diferenciadas con tipografía display Oswald tabular */}
      <section aria-label="Indicadores del circuito" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Link
          href="/incidencias"
          style={{ "--stagger-delay": "0ms" } as CSSProperties}
          className={`panel-stagger press-tactile rounded-sm border bg-surface px-4 py-3.5 transition-colors hover:border-primary ${
            incidenciasVisibles.length > 0 ? "border-primary" : "border-subtle"
          }`}
        >
          <p className="text-small font-semibold text-muted">Incidencias abiertas</p>
          <p className="mt-1 font-display text-3xl font-bold tabular-nums text-heading">
            {cargando ? "—" : <AnimatedNumber value={incidenciasVisibles.length} format="int" duration={480} />}
          </p>
          <p className="mt-1 text-small text-primary-ink">
            {incidenciasVisibles.length > 0 ? "Requieren seguimiento" : "Sin reportes abiertos"}
          </p>
        </Link>

        <Link
          href="/ordenes"
          style={{ "--stagger-delay": "45ms" } as CSSProperties}
          className="panel-stagger press-tactile rounded-sm border border-subtle bg-surface px-4 py-3.5 transition-colors hover:border-primary"
        >
          <p className="text-small font-semibold text-muted">Órdenes activas</p>
          <p className="mt-1 font-display text-3xl font-bold tabular-nums text-heading">
            {cargando ? "—" : <AnimatedNumber value={ordenesActivas.length} format="int" duration={480} />}
          </p>
          <p className="mt-1 text-small tabular-nums text-muted">
            <AnimatedNumber value={ordenesPendientes.length} format="int" duration={440} /> pendientes ·{" "}
            <AnimatedNumber value={ordenesProceso.length} format="int" duration={440} /> en proceso
          </p>
        </Link>

        <Link
          href="/productos"
          style={{ "--stagger-delay": "90ms" } as CSSProperties}
          className="panel-stagger press-tactile rounded-sm border border-subtle bg-surface px-4 py-3.5 transition-colors hover:border-primary"
        >
          <p className="text-small font-semibold text-muted">Caramelería bajo stock</p>
          <p className="mt-1 font-display text-3xl font-bold tabular-nums text-heading">
            {cargando ? "—" : <AnimatedNumber value={bajoStock.length} format="int" duration={480} />}
          </p>
          <p className="mt-1 text-small text-warning">
            {bajoStock.length > 0 ? "Revisar reposición" : "Stock dentro de mínimos"}
          </p>
        </Link>

        <Link
          href="/sedes"
          style={{ "--stagger-delay": "135ms" } as CSSProperties}
          className="panel-stagger press-tactile rounded-sm border border-subtle bg-surface px-4 py-3.5 transition-colors hover:border-primary"
        >
          <p className="text-small font-semibold text-muted">Complejos activos</p>
          <p className="mt-1 font-display text-3xl font-bold tabular-nums text-heading">
            <AnimatedNumber value={sedesActivasCount} format="int" duration={480} />
          </p>
          <p className="mt-1 text-small tabular-nums text-muted">
            de {sedes.length} sedes registradas
          </p>
        </Link>
      </section>

      {/* Composición asimétrica: cola de excepciones activas (60%) + estado de complejos (40%) */}
      <div className="grid gap-6 lg:grid-cols-[1.45fr_1fr]">
        <section
          aria-label="Excepciones operativas activas"
          className="rounded-md border border-subtle bg-surface"
        >
          <div className="flex items-center justify-between gap-3 border-b border-subtle px-5 py-3.5">
            <div>
              <h2 className="text-h2 text-heading">Excepciones activas</h2>
              <p className="text-small text-muted">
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
              className="rounded-sm border border-subtle bg-page px-3 py-1.5 text-small font-semibold text-heading transition-colors hover:border-primary"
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
                <div key={`inc-${inc.id}`} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3.5">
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
                    className="shrink-0 rounded-sm border border-subtle bg-page px-3 py-1.5 text-small font-semibold text-heading transition-colors hover:border-primary hover:text-primary-ink"
                  >
                    Ver bitácora
                  </Link>
                </div>
              ))}

              {ordenesActivas.slice(0, 4).map((ord) => (
                <div key={`ord-${ord.id}`} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded-sm border border-warning bg-page px-2 py-0.5 text-small font-semibold text-warning">
                        ● Orden #{ord.id} · {ESTADO_ORDEN_LABEL[ord.estado]}
                      </span>
                      <span className="text-small tabular-nums text-muted">
                        {formatFecha(ord.fecha_programada)}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-1 text-body">{ord.descripcion}</p>
                  </div>
                  <Link
                    href="/ordenes"
                    className="shrink-0 rounded-sm border border-subtle bg-page px-3 py-1.5 text-small font-semibold text-heading transition-colors hover:border-primary hover:text-primary-ink"
                  >
                    Gestionar
                  </Link>
                </div>
              ))}

              {bajoStock.slice(0, 4).map((prod) => (
                <div key={`prod-${prod.id}`} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded-sm border border-warning bg-page px-2 py-0.5 text-small font-semibold text-warning">
                        ◆ Bajo stock
                      </span>
                      <span className="font-semibold text-heading">{prod.nombre}</span>
                    </div>
                    <p className="mt-0.5 text-small tabular-nums text-muted">
                      {prod.cine_id ? `${sedePorId.get(prod.cine_id) ?? "Sede"} · ` : ""}
                      Actual: {prod.stock_actual} / Mínimo: {prod.stock_minimo}
                    </p>
                  </div>
                  <Link
                    href={prod.cine_id ? `/productos?cine_id=${prod.cine_id}` : "/productos"}
                    className="shrink-0 rounded-sm border border-subtle bg-page px-3 py-1.5 text-small font-semibold text-heading transition-colors hover:border-primary hover:text-primary-ink"
                  >
                    Reponer
                  </Link>
                </div>
              ))}
            </div>
          )}
        </section>

        <section
          aria-label="Directorio rápido de sedes"
          className="rounded-md border border-subtle bg-surface"
        >
          <div className="flex items-center justify-between gap-3 border-b border-subtle px-5 py-3.5">
            <h2 className="text-h2 text-heading">Complejos del circuito</h2>
            <Link
              href="/sedes"
              className="text-small font-semibold text-primary-ink hover:underline"
            >
              Ver todos
            </Link>
          </div>

          <div className="divide-y divide-subtle">
            {sedesListado.map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-heading">{s.nombre}</p>
                  <p className="text-small tabular-nums text-muted">
                    {s.ciudad} · {s.total_salas} salas · {s.total_productos} prod.
                  </p>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <Link
                    href={`/productos?cine_id=${s.id}`}
                    className="rounded-sm border border-subtle bg-page px-2.5 py-1 text-small font-semibold text-heading transition-colors hover:border-primary hover:text-primary-ink"
                  >
                    Stock
                  </Link>
                  <Link
                    href={`/turnos?cine_id=${s.id}`}
                    className="rounded-sm border border-subtle bg-page px-2.5 py-1 text-small font-semibold text-heading transition-colors hover:border-primary hover:text-primary-ink"
                  >
                    Turnos
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
