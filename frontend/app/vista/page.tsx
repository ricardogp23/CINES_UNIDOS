"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";

import { useAuth } from "@/context/AuthContext";
import { useSedeActiva } from "@/context/SedeContext";
import { api, errorMessage } from "@/lib/api";
import type {
  FuncionVista,
  PendientesPOSResponse,
  Producto,
  RecetaBOM,
  TaquillaKpiCircuito,
  VistaEstadoConexion,
} from "@/types";

type TabVista = "conciliacion" | "cartelera" | "taquilla" | "bom";

function fmtUsd(val: string | number | null | undefined): string {
  const n = Number(val ?? 0);
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(n) ? n : 0);
}

function fmtBs(val: string | number | null | undefined): string {
  const n = Number(val ?? 0);
  return `Bs. ${new Intl.NumberFormat("es-VE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(n) ? n : 0)}`;
}

function fmtFechaHora(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("es-VE", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

export default function IntegracionVistaPage() {
  const { hasPermission } = useAuth();
  const { sedeActivaId: cineGlobal, sedes } = useSedeActiva();
  const puedeSincronizar = hasPermission("ingesta_pos", "sync");
  const puedeEditarBom = hasPermission("productos", "editar");

  const [tab, setTab] = useState<TabVista>("conciliacion");
  const [estado, setEstado] = useState<VistaEstadoConexion | null>(null);
  const [pendientes, setPendientes] = useState<PendientesPOSResponse | null>(null);
  const [filtroEstadoPos, setFiltroEstadoPos] = useState<string>("");
  const [funciones, setFunciones] = useState<FuncionVista[]>([]);
  const [soloConIncidencia, setSoloConIncidencia] = useState<boolean>(false);
  const [taquilla, setTaquilla] = useState<TaquillaKpiCircuito | null>(null);
  const [recetas, setRecetas] = useState<RecetaBOM[]>([]);
  const [productosSede, setProductosSede] = useState<Producto[]>([]);

  // Formulario BOM
  const [padreId, setPadreId] = useState<string>("");
  const [insumoId, setInsumoId] = useState<string>("");
  const [cantidadInsumo, setCantidadInsumo] = useState<string>("1");
  const [almacenTipo, setAlmacenTipo] = useState<"carameleria" | "cuarto_frio" | "deposito">("carameleria");

  const [cargando, setCargando] = useState<boolean>(true);
  const [procesando, setProcesando] = useState<boolean>(false);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cargarTodo = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const [est, pend, funcs, taq, boms, prods] = await Promise.all([
        api.estadoConexionVista(),
        api.listarPendientesPos({
          cineId: cineGlobal,
          estadoErp: filtroEstadoPos || null,
          limit: 120,
        }),
        api.listarFuncionesVista({
          cineId: cineGlobal,
          soloConIncidencia,
          limit: 150,
        }),
        api.obtenerTaquillaKpi({ cineId: cineGlobal }),
        api.listarRecetasBom({ cineId: cineGlobal }),
        api.getProductos({ cineId: cineGlobal ?? undefined }),
      ]);
      setEstado(est);
      setPendientes(pend);
      setFunciones(funcs);
      setTaquilla(taq);
      setRecetas(boms);
      setProductosSede(prods.items);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCargando(false);
    }
  }, [cineGlobal, filtroEstadoPos, soloConIncidencia]);

  useEffect(() => {
    void cargarTodo();
  }, [cargarTodo]);

  async function handleAutoHomologar() {
    setProcesando(true);
    setError(null);
    setMensaje(null);
    try {
      const res = await api.autoHomologarVista();
      setMensaje(
        `Homologación plantilla completada: ${res.sedes_homologadas} sedes, ${res.salas_homologadas} salas y ${res.productos_homologados} productos con código VISTA.`,
      );
      await cargarTodo();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setProcesando(false);
    }
  }

  async function handleDemoVista() {
    setProcesando(true);
    setError(null);
    setMensaje(null);
    try {
      const res = await api.ejecutarDemoVista();
      const erpTxt = res.erp
        ? ` · ERP: ${res.erp.aplicados} aplicadas (${res.erp.documentos_generados} doc. 261), ${res.erp.discrepancias} discrepancias.`
        : "";
      setMensaje(
        `Simulación VISTA ejecutada: ${res.ventas.insertados} ventas POS, ${res.funciones.insertadas + res.funciones.actualizadas} funciones y ${res.taquilla_actualizadas} sedes en taquilla${erpTxt}`,
      );
      await cargarTodo();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setProcesando(false);
    }
  }

  async function handleProcesarErp(reprocesarDiscrepancias: boolean) {
    setProcesando(true);
    setError(null);
    setMensaje(null);
    try {
      const res = await api.procesarPosAErp({
        cine_id: cineGlobal,
        reprocesar_discrepancias: reprocesarDiscrepancias,
        limite: 500,
      });
      const docs = res.correlativos.length > 0 ? ` (${res.correlativos.join(", ")})` : "";
      setMensaje(
        `Conciliación ERP finalizada: ${res.evaluados} evaluadas · ${res.aplicados} aplicadas en ${res.documentos_generados} documentos${docs} · ${res.discrepancias} discrepancias.`,
      );
      await cargarTodo();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setProcesando(false);
    }
  }

  async function handleCrearReceta(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const pId = Number(padreId);
    const iId = Number(insumoId);
    const qty = Number(cantidadInsumo);
    if (!pId || !iId || pId === iId || !Number.isFinite(qty) || qty <= 0) {
      setError("Seleccione un combo/producto padre, un insumo diferente y una cantidad mayor a 0.");
      return;
    }
    setProcesando(true);
    setError(null);
    setMensaje(null);
    try {
      await api.crearRecetaBom({
        producto_padre_id: pId,
        producto_insumo_id: iId,
        cantidad_insumo: qty,
        almacen_origen_tipo: almacenTipo,
      });
      setMensaje("Componente de receta BOM guardado correctamente.");
      setInsumoId("");
      setCantidadInsumo("1");
      await cargarTodo();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setProcesando(false);
    }
  }

  async function handleEliminarReceta(id: number) {
    setProcesando(true);
    setError(null);
    try {
      await api.eliminarRecetaBom(id);
      setMensaje("Componente de receta eliminado.");
      await cargarTodo();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setProcesando(false);
    }
  }

  const sedeActualLabel = useMemo(() => {
    if (!cineGlobal) return "Todo el circuito";
    return sedes.find((s) => s.id === cineGlobal)?.nombre ?? `Sede #${cineGlobal}`;
  }, [cineGlobal, sedes]);

  const funcionesConAlerta = useMemo(
    () => funciones.filter((f) => f.tiene_incidencia_activa).length,
    [funciones],
  );

  return (
    <div className="space-y-6">
      {/* Cabecera ejecutiva */}
      <header className="flex flex-col gap-4 border-b border-subtle pb-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-primary">
            Conector Solo Lectura · Vista Cinema / Head Office
          </p>
          <h1 className="mt-1 text-h1 font-extrabold tracking-tight text-heading">
            Integración VISTA
          </h1>
          <p className="mt-1 max-w-2xl text-body text-body/80">
            Consumo unificado de facturación Caramelería (rebaje automático ERP 261 + BOM), cartelera de funciones con cruce CMMS y KPIs de taquilla para <strong className="text-heading">{sedeActualLabel}</strong>.
          </p>
        </div>

        {puedeSincronizar && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={procesando}
              onClick={handleAutoHomologar}
              className="press-tactile rounded-sm border border-subtle bg-surface px-3.5 py-2 text-small font-semibold text-heading hover:bg-page disabled:opacity-60"
            >
              Homologar códigos plantilla
            </button>
            <button
              type="button"
              disabled={procesando}
              onClick={handleDemoVista}
              className="press-tactile rounded-sm border border-primary/40 bg-surface px-3.5 py-2 text-small font-semibold text-primary hover:bg-page disabled:opacity-60"
            >
              Simular paquete VISTA
            </button>
            <button
              type="button"
              disabled={procesando}
              onClick={() => handleProcesarErp(true)}
              className="press-tactile rounded-sm bg-primary px-4 py-2 text-small font-semibold text-inverse hover:bg-secondary disabled:opacity-60"
            >
              {procesando ? "Procesando…" : "Conciliar POS → ERP (261)"}
            </button>
          </div>
        )}
      </header>

      {mensaje && (
        <div
          role="status"
          className="rounded-sm border-l-4 border-success bg-surface px-4 py-3 text-small font-medium text-heading"
        >
          ✓ {mensaje}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-sm border-l-4 border-danger bg-surface px-4 py-3 text-small font-medium text-danger"
        >
          ✕ {error}
        </div>
      )}

      {/* KPIs de estado VISTA */}
      {estado && (
        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <div className="rounded-sm border border-subtle bg-surface p-4">
            <p className="text-[11px] font-bold uppercase tracking-wide text-body">Conector activo</p>
            <p className="mt-1 text-lg font-extrabold text-heading uppercase">
              {estado.vista_source === "no_configurado" ? "Listo p/ TI" : estado.vista_source}
            </p>
            <p className="mt-1 text-small text-body">
              {estado.push_agent_habilitado ? "✓ Push Agent HTTPS listo" : "Configure CRON_SECRET"}
            </p>
          </div>

          <div className="rounded-sm border border-subtle bg-surface p-4">
            <p className="text-[11px] font-bold uppercase tracking-wide text-body">Homologación VISTA</p>
            <p className="mt-1 text-lg font-extrabold tabular-nums text-heading">
              {estado.sedes_homologadas}/{estado.sedes_totales} sedes · {estado.salas_homologadas}/{estado.salas_totales} salas
            </p>
            <p className="mt-1 text-small tabular-nums text-body">
              SKUs Caramelería: {estado.productos_homologados}/{estado.productos_totales}
            </p>
          </div>

          <div className="rounded-sm border border-subtle bg-surface p-4">
            <p className="text-[11px] font-bold uppercase tracking-wide text-body">Conciliación POS → ERP</p>
            <p className="mt-1 text-lg font-extrabold tabular-nums text-success">
              ✓ {estado.ventas_pos_aplicadas} aplicadas
            </p>
            <p className="mt-1 text-small tabular-nums text-body">
              {estado.ventas_pos_pendientes} pendientes ·{" "}
              <span className={estado.ventas_pos_discrepancias > 0 ? "font-bold text-warning" : ""}>
                {estado.ventas_pos_discrepancias} discrepancias
              </span>
            </p>
          </div>

          <div className="rounded-sm border border-subtle bg-surface p-4">
            <p className="text-[11px] font-bold uppercase tracking-wide text-body">Cartelera y CMMS</p>
            <p className="mt-1 text-lg font-extrabold tabular-nums text-heading">
              {estado.funciones_registradas} funciones
            </p>
            <p className={`mt-1 text-small tabular-nums ${estado.salas_con_incidencia_y_funcion > 0 ? "font-bold text-danger" : "text-body"}`}>
              {estado.salas_con_incidencia_y_funcion > 0
                ? `⚠ ${estado.salas_con_incidencia_y_funcion} salas con incidencia activa`
                : "Sin cruces críticos en sala"}
            </p>
          </div>

          <div className="rounded-sm border border-subtle bg-surface p-4">
            <p className="text-[11px] font-bold uppercase tracking-wide text-body">Combos y Recetas BOM</p>
            <p className="mt-1 text-lg font-extrabold tabular-nums text-heading">
              {estado.recetas_bom_activas} reglas
            </p>
            <p className="mt-1 text-small tabular-nums text-body">
              {estado.combos_configurados} productos marcados combo
            </p>
          </div>
        </section>
      )}

      {/* Pestañas del módulo */}
      <div className="flex flex-wrap gap-2 border-b border-subtle">
        {(
          [
            { id: "conciliacion", label: `Conciliación POS → ERP (${pendientes?.total ?? 0})` },
            {
              id: "cartelera",
              label: `Cartelera y Cruce CMMS (${funciones.length}${funcionesConAlerta > 0 ? ` · ⚠ ${funcionesConAlerta}` : ""})`,
            },
            { id: "taquilla", label: "Taquilla y SPH" },
            { id: "bom", label: `Recetas / Combos BOM (${recetas.length})` },
          ] as const
        ).map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`border-b-2 px-4 py-2.5 text-small font-semibold transition-colors ${
                active
                  ? "border-primary text-primary"
                  : "border-transparent text-body hover:text-heading"
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {cargando ? (
        <div className="rounded-sm border border-subtle bg-surface p-8 text-small text-body">
          Cargando telemetría e integración VISTA…
        </div>
      ) : (
        <>
          {/* TAB 1: CONCILIACIÓN POS -> ERP */}
          {tab === "conciliacion" && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor="filtro-estado-pos" className="text-small font-semibold text-heading">
                    Estado ERP:
                  </label>
                  <select
                    id="filtro-estado-pos"
                    value={filtroEstadoPos}
                    onChange={(e) => setFiltroEstadoPos(e.target.value)}
                    className="rounded-sm border border-subtle bg-surface px-3 py-1.5 text-small text-heading"
                  >
                    <option value="">Todos ({pendientes?.total ?? 0})</option>
                    <option value="pendiente">Pendientes ({pendientes?.pendientes ?? 0})</option>
                    <option value="aplicado">Aplicados ERP ({pendientes?.aplicados ?? 0})</option>
                    <option value="discrepancia">Discrepancias ({pendientes?.discrepancias ?? 0})</option>
                  </select>
                </div>

                <div className="rounded-sm border border-subtle bg-page px-3 py-1.5 text-[12px] text-body">
                  Endpoint PUSH TI: <code className="font-semibold text-heading">POST /v1/integracion/pos/push</code> · Modos: <code className="font-semibold text-heading">connect | db (MSSQL) | api | csv</code>
                </div>
              </div>

              <div className="overflow-x-auto rounded-sm border border-subtle bg-surface">
                <table className="w-full text-left text-small">
                  <thead className="bg-secondary text-inverse">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold">Fecha / ID VISTA</th>
                      <th className="px-3 py-2.5 font-semibold">Sede</th>
                      <th className="px-3 py-2.5 font-semibold">SKU VISTA</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Cant.</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Monto</th>
                      <th className="px-3 py-2.5 font-semibold">Tipo</th>
                      <th className="px-3 py-2.5 font-semibold">Estado ERP</th>
                      <th className="px-3 py-2.5 font-semibold">Documento / Observación</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-subtle">
                    {(pendientes?.items ?? []).length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-4 py-8 text-center text-body">
                          No hay transacciones POS registradas con este filtro. Use <strong>Simular paquete VISTA</strong> para probar el flujo completo o conecte el agente de TI.
                        </td>
                      </tr>
                    ) : (
                      (pendientes?.items ?? []).map((item) => (
                        <tr key={item.id} className="hover:bg-page/60">
                          <td className="px-3 py-2.5">
                            <div className="font-semibold text-heading">{item.external_id}</div>
                            <div className="text-[11px] tabular-nums text-body">{fmtFechaHora(item.fecha)}</div>
                          </td>
                          <td className="px-3 py-2.5 text-heading">{item.sede_nombre ?? `Sede #${item.cine_id}`}</td>
                          <td className="px-3 py-2.5">
                            <code className="rounded bg-page px-1.5 py-0.5 text-[12px] font-semibold text-heading">
                              {item.producto_sku}
                            </code>
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-heading">
                            {item.cantidad}
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-heading">
                            {fmtUsd(item.monto)}
                          </td>
                          <td className="px-3 py-2.5">
                            <span
                              className={`inline-block rounded px-2 py-0.5 text-[11px] font-bold ${
                                item.tipo_transaccion === "anulacion"
                                  ? "bg-warning/15 text-warning"
                                  : "bg-page text-heading"
                              }`}
                            >
                              {item.tipo_transaccion === "anulacion" ? "↩ Anulación" : "Venta"}
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            {item.estado_erp === "aplicado" ? (
                              <span className="inline-block rounded bg-success/15 px-2 py-0.5 text-[11px] font-bold text-success">
                                ✓ Aplicado
                              </span>
                            ) : item.estado_erp === "discrepancia" ? (
                              <span className="inline-block rounded bg-danger/15 px-2 py-0.5 text-[11px] font-bold text-danger">
                                ⚠ Discrepancia
                              </span>
                            ) : (
                              <span className="inline-block rounded bg-warning/15 px-2 py-0.5 text-[11px] font-bold text-warning">
                                ● Pendiente
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 max-w-md">
                            {item.documento_correlativo ? (
                              <span className="font-mono text-[12px] font-bold text-primary">
                                {item.documento_correlativo}
                              </span>
                            ) : item.error_erp ? (
                              <span className="text-[12px] text-danger">{item.error_erp}</span>
                            ) : (
                              <span className="text-body">En cola para Doc. 261</span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* TAB 2: CARTELERA Y CRUCE CMMS */}
          {tab === "cartelera" && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex cursor-pointer items-center gap-2 text-small font-semibold text-heading">
                  <input
                    type="checkbox"
                    checked={soloConIncidencia}
                    onChange={(e) => setSoloConIncidencia(e.target.checked)}
                    className="h-4 w-4 accent-[var(--color-primary)]"
                  />
                  Mostrar únicamente funciones en salas con incidencia CMMS activa ({funcionesConAlerta})
                </label>
                <span className="text-[12px] text-body">
                  Cruce automático: <code className="font-semibold text-heading">funciones_vista.sala_id ↔ incidencias</code>
                </span>
              </div>

              <div className="overflow-x-auto rounded-sm border border-subtle bg-surface">
                <table className="w-full text-left text-small">
                  <thead className="bg-secondary text-inverse">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold">Horario</th>
                      <th className="px-3 py-2.5 font-semibold">Sede / Sala</th>
                      <th className="px-3 py-2.5 font-semibold">Película y Formato</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Boletos / Cap.</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Ocupación</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Taquilla USD</th>
                      <th className="px-3 py-2.5 font-semibold">Estado CMMS Sala</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-subtle">
                    {funciones.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-8 text-center text-body">
                          Sin funciones cargadas para este filtro. Use <strong>Simular paquete VISTA</strong> o sincronice sesiones desde Vista Connect / Agent.
                        </td>
                      </tr>
                    ) : (
                      funciones.map((f) => (
                        <tr
                          key={f.id}
                          className={f.tiene_incidencia_activa ? "bg-danger/5 hover:bg-danger/10" : "hover:bg-page/60"}
                        >
                          <td className="px-3 py-2.5 font-semibold tabular-nums text-heading">
                            {fmtFechaHora(f.inicio_utc)}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="font-semibold text-heading">{f.sede_nombre ?? `Sede #${f.cine_id}`}</div>
                            <div className="text-[11px] text-body">
                              {f.sala_nombre ?? `Screen ${f.vista_screen_number ?? "—"}`}
                            </div>
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="font-semibold text-heading">{f.pelicula_titulo}</div>
                            <div className="text-[11px] text-body">
                              {[f.formato, f.idioma, f.vista_film_code].filter(Boolean).join(" · ")}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-heading">
                            <strong>{f.boletos_vendidos}</strong> / {f.capacidad_sala}
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-heading">
                            {Number(f.ocupacion_pct).toFixed(1)}%
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-heading">
                            {fmtUsd(f.recaudacion_usd)}
                          </td>
                          <td className="px-3 py-2.5">
                            {f.tiene_incidencia_activa ? (
                              <div className="text-[12px] font-bold text-danger">
                                ⚠ En riesgo ({f.incidencias_activas_count}) · {f.incidencia_alerta}
                              </div>
                            ) : (
                              <span className="inline-block rounded bg-success/15 px-2 py-0.5 text-[11px] font-bold text-success">
                                ✓ Sala operativa
                              </span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* TAB 3: TAQUILLA Y SPH */}
          {tab === "taquilla" && (
            <section className="space-y-4">
              {taquilla && (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-sm border border-subtle bg-surface p-4">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-body">Asistencia / Ocupación</p>
                    <p className="mt-1 text-xl font-extrabold tabular-nums text-heading">
                      {taquilla.total_boletos.toLocaleString("es-VE")} boletos
                    </p>
                    <p className="mt-1 text-small tabular-nums text-body">
                      {Number(taquilla.ocupacion_promedio_pct).toFixed(1)}% ocupación ({taquilla.total_funciones} funciones)
                    </p>
                  </div>

                  <div className="rounded-sm border border-subtle bg-surface p-4">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-body">Recaudación Taquilla</p>
                    <p className="mt-1 text-xl font-extrabold tabular-nums text-heading">
                      {fmtUsd(taquilla.recaudacion_taquilla_usd)}
                    </p>
                    <p className="mt-1 text-small tabular-nums text-body">
                      {fmtBs(taquilla.recaudacion_taquilla_bs)}
                    </p>
                  </div>

                  <div className="rounded-sm border border-subtle bg-surface p-4">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-body">SPH (Gasto / Espectador)</p>
                    <p className="mt-1 text-xl font-extrabold tabular-nums text-primary">
                      {fmtUsd(taquilla.sph_circuito_usd)}
                    </p>
                    <p className="mt-1 text-small tabular-nums text-body">
                      Caramelería: {fmtUsd(taquilla.ventas_carameleria_usd)}
                    </p>
                  </div>

                  <div className="rounded-sm border border-subtle bg-surface p-4">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-body">Strike Rate Caramelería</p>
                    <p className="mt-1 text-xl font-extrabold tabular-nums text-heading">
                      {Number(taquilla.strike_rate_circuito_pct).toFixed(1)}%
                    </p>
                    <p className="mt-1 text-small tabular-nums text-body">
                      {taquilla.transacciones_carameleria.toLocaleString("es-VE")} tickets POS
                    </p>
                  </div>
                </div>
              )}

              <div className="overflow-x-auto rounded-sm border border-subtle bg-surface">
                <table className="w-full text-left text-small">
                  <thead className="bg-secondary text-inverse">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold">Fecha</th>
                      <th className="px-3 py-2.5 font-semibold">Sede</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Funciones</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Boletos</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Ocupación</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Taquilla USD</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Caramelería USD</th>
                      <th className="px-3 py-2.5 text-right font-semibold">SPH USD</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Strike Rate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-subtle">
                    {(taquilla?.por_sede ?? []).length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-4 py-8 text-center text-body">
                          Sin resúmenes de taquilla registrados aún.
                        </td>
                      </tr>
                    ) : (
                      (taquilla?.por_sede ?? []).map((r) => (
                        <tr key={r.id} className="hover:bg-page/60">
                          <td className="px-3 py-2.5 tabular-nums text-body">{r.fecha}</td>
                          <td className="px-3 py-2.5 font-semibold text-heading">
                            {r.sede_nombre ?? `Sede #${r.cine_id}`}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-heading">{r.funciones_programadas}</td>
                          <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-heading">
                            {r.boletos_vendidos.toLocaleString("es-VE")}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-heading">
                            {Number(r.ocupacion_pct).toFixed(1)}%
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-heading">
                            {fmtUsd(r.recaudacion_taquilla_usd)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-heading">
                            {fmtUsd(r.ventas_carameleria_usd)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-bold tabular-nums text-primary">
                            {fmtUsd(r.sph_usd)}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-heading">
                            {Number(r.strike_rate_pct).toFixed(1)}%
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* TAB 4: RECETAS Y COMBOS BOM */}
          {tab === "bom" && (
            <section className="grid gap-6 lg:grid-cols-12">
              {puedeEditarBom && (
                <form
                  onSubmit={handleCrearReceta}
                  className="space-y-4 rounded-sm border border-subtle bg-surface p-4 lg:col-span-4"
                >
                  <div>
                    <h2 className="text-h2 font-bold text-heading">Asociar insumo a combo (BOM)</h2>
                    <p className="mt-1 text-small text-body">
                      Cuando VISTA facture el producto combo, el motor ERP descontará automáticamente cada insumo desde el almacén indicado.
                    </p>
                  </div>

                  <div>
                    <label htmlFor="bom-padre" className="block text-small font-semibold text-heading">
                      Producto vendido en VISTA (Combo / Receta)
                    </label>
                    <select
                      id="bom-padre"
                      required
                      value={padreId}
                      onChange={(e) => setPadreId(e.target.value)}
                      className="mt-1 w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-small text-heading"
                    >
                      <option value="">Seleccione producto…</option>
                      {productosSede.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.nombre} {p.vista_item_code ? `[${p.vista_item_code}]` : ""}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="bom-insumo" className="block text-small font-semibold text-heading">
                      Insumo físico a rebajar en inventario
                    </label>
                    <select
                      id="bom-insumo"
                      required
                      value={insumoId}
                      onChange={(e) => setInsumoId(e.target.value)}
                      className="mt-1 w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-small text-heading"
                    >
                      <option value="">Seleccione insumo…</option>
                      {productosSede.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.nombre} (Stock: {p.stock_actual})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="bom-qty" className="block text-small font-semibold text-heading">
                        Cantidad por combo
                      </label>
                      <input
                        id="bom-qty"
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        value={cantidadInsumo}
                        onChange={(e) => setCantidadInsumo(e.target.value)}
                        className="mt-1 w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-small tabular-nums text-heading"
                      />
                    </div>
                    <div>
                      <label htmlFor="bom-alm" className="block text-small font-semibold text-heading">
                        Almacén origen
                      </label>
                      <select
                        id="bom-alm"
                        value={almacenTipo}
                        onChange={(e) =>
                          setAlmacenTipo(e.target.value as "carameleria" | "cuarto_frio" | "deposito")
                        }
                        className="mt-1 w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-small text-heading"
                      >
                        <option value="carameleria">Barra Caramelería</option>
                        <option value="cuarto_frio">Cuarto Frío</option>
                      </select>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={procesando}
                    className="press-tactile w-full rounded-sm bg-primary px-4 py-2 text-small font-semibold text-inverse hover:bg-secondary disabled:opacity-60"
                  >
                    {procesando ? "Guardando…" : "Guardar regla BOM"}
                  </button>
                </form>
              )}

              <div className={`overflow-x-auto rounded-sm border border-subtle bg-surface ${puedeEditarBom ? "lg:col-span-8" : "lg:col-span-12"}`}>
                <table className="w-full text-left text-small">
                  <thead className="bg-secondary text-inverse">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold">Combo / Producto VISTA</th>
                      <th className="px-3 py-2.5 font-semibold">Insumo físico</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Cant.</th>
                      <th className="px-3 py-2.5 font-semibold">Almacén descuento</th>
                      {puedeEditarBom && <th className="px-3 py-2.5 text-right font-semibold">Acción</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-subtle">
                    {recetas.length === 0 ? (
                      <tr>
                        <td colSpan={puedeEditarBom ? 5 : 4} className="px-4 py-8 text-center text-body">
                          Aún no hay recetas BOM configuradas. Los productos simples sin receta se rebajan 1:1 desde Barra Caramelería o Cuarto Frío.
                        </td>
                      </tr>
                    ) : (
                      recetas.map((r) => (
                        <tr key={r.id} className="hover:bg-page/60">
                          <td className="px-3 py-2.5">
                            <div className="font-semibold text-heading">{r.producto_padre_nombre}</div>
                            <div className="text-[11px] text-body">
                              {r.producto_padre_sku ? `SKU ${r.producto_padre_sku}` : "Sin SKU VISTA"}
                              {r.sede_nombre ? ` · ${r.sede_nombre}` : ""}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 font-medium text-heading">{r.producto_insumo_nombre}</td>
                          <td className="px-3 py-2.5 text-right font-bold tabular-nums text-heading">
                            {Number(r.cantidad_insumo)}
                          </td>
                          <td className="px-3 py-2.5">
                            <span className="rounded bg-page px-2 py-0.5 text-[11px] font-semibold text-heading">
                              {r.almacen_origen_tipo === "cuarto_frio" ? "Cuarto Frío (FRI)" : "Barra Caramelería (CAR)"}
                            </span>
                          </td>
                          {puedeEditarBom && (
                            <td className="px-3 py-2.5 text-right">
                              <button
                                type="button"
                                disabled={procesando}
                                onClick={() => handleEliminarReceta(r.id)}
                                className="rounded-sm border border-danger/30 px-2.5 py-1 text-[11px] font-semibold text-danger hover:bg-danger/10"
                              >
                                Quitar
                              </button>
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
        </>
      )}
    </div>
  );
}
