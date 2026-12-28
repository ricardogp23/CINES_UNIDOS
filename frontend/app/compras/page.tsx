"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type CSSProperties, type FormEvent } from "react";

import { AnimatedNumber } from "@/components/AnimatedNumber";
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
  ComprasResumen,
  EstadoOC,
  OrdenCompra,
  SugerenciaReposicion,
} from "@/types";

type TabCompras = "ordenes" | "reposicion" | "proveedores";

interface ItemBorradorOC {
  sku: string;
  descripcion: string;
  unidad: string;
  cantidad_solicitada: string;
  costo_unitario_usd: string;
}

const ESTADO_OC_LABEL: Record<EstadoOC, string> = {
  borrador: "Borrador",
  aprobada: "Aprobada",
  enviada: "Enviada",
  recibida: "Recibida",
  cancelada: "Cancelada",
};

const ESTADO_OC_COLOR: Record<EstadoOC, string> = {
  borrador: "var(--text-muted)",
  aprobada: "var(--color-primary)",
  enviada: "var(--color-warning)",
  recibida: "var(--color-success)",
  cancelada: "var(--color-danger)",
};

const ESTADO_OC_GLYPH: Record<EstadoOC, string> = {
  borrador: "◆",
  aprobada: "●",
  enviada: "▲",
  recibida: "✓",
  cancelada: "✕",
};

const CATEGORIAS_PROVEEDOR = [
  { value: "maiz_insumos", label: "Maíz y Caramelería" },
  { value: "bebidas_jarabes", label: "Bebidas y Jarabes" },
  { value: "empaques", label: "Empaques y Vasos" },
  { value: "golosinas", label: "Golosinas y Snacks" },
  { value: "mantenimiento_proyeccion", label: "Proyección y Repuestos" },
  { value: "limpieza_seguridad", label: "Limpieza y Seguridad" },
];

function fmtUsd(v: number | string | null | undefined): string {
  return `$${Number(v ?? 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtBs(v: number | string | null | undefined): string {
  return `Bs. ${Number(v ?? 0).toLocaleString("es-VE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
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

export default function ComprasPage() {
  const { sedes, sedeActivaId, sedeActiva } = useSedeActiva();
  const [tab, setTab] = useState<TabCompras>("ordenes");
  const [filtroEstado, setFiltroEstado] = useState<string>("");

  const [resumen, setResumen] = useState<ComprasResumen | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportando, setExportando] = useState<"pdf" | "excel" | null>(null);
  const [procesandoOcId, setProcesandoOcId] = useState<number | null>(null);
  const [trasladandoProdId, setTrasladandoProdId] = useState<number | null>(null);
  const [exito, setExito] = useState<{ title: string; detail?: string } | null>(null);

  // Modal detalle OC
  const [ocDetalle, setOcDetalle] = useState<OrdenCompra | null>(null);

  // Modal Nueva OC
  const [modalOc, setModalOc] = useState(false);
  const [ocProveedorId, setOcProveedorId] = useState<number>(0);
  const [ocCineId, setOcCineId] = useState<string>("");
  const [ocFechaEntrega, setOcFechaEntrega] = useState<string>("");
  const [ocObservacion, setOcObservacion] = useState<string>("");
  const [ocItems, setOcItems] = useState<ItemBorradorOC[]>([
    { sku: "", descripcion: "", unidad: "caja", cantidad_solicitada: "10", costo_unitario_usd: "45.00" },
  ]);
  const [guardandoOc, setGuardandoOc] = useState(false);

  // Modal Nuevo Proveedor
  const [modalProv, setModalProv] = useState(false);
  const [provRazon, setProvRazon] = useState("");
  const [provRif, setProvRif] = useState("J-");
  const [provCat, setProvCat] = useState("maiz_insumos");
  const [provContacto, setProvContacto] = useState("");
  const [provTel, setProvTel] = useState("");
  const [provEmail, setProvEmail] = useState("");
  const [provLeadTime, setProvLeadTime] = useState("4");
  const [provPago, setProvPago] = useState("Crédito 15 días");
  const [guardandoProv, setGuardandoProv] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const data = await api.obtenerResumenCompras({
        cineId: sedeActivaId,
        estado: filtroEstado || undefined,
      });
      setResumen(data);
      if (data.proveedores[0] && ocProveedorId === 0) {
        setOcProveedorId(data.proveedores[0].id);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCargando(false);
    }
  }, [sedeActivaId, filtroEstado, ocProveedorId]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  useEffect(() => {
    if (sedeActivaId) {
      setOcCineId(String(sedeActivaId));
    }
  }, [sedeActivaId]);

  const totalesBorrador = useMemo(() => {
    const subtotal = ocItems.reduce((acc, it) => {
      const qty = Math.max(0, Number(it.cantidad_solicitada) || 0);
      const cost = Math.max(0, Number(it.costo_unitario_usd) || 0);
      return acc + qty * cost;
    }, 0);
    const iva = subtotal * 0.16;
    const total = subtotal + iva;
    const tasa = Number(resumen?.tasa_bcv_vigente ?? 0);
    return { subtotal, iva, total, totalBs: total * tasa };
  }, [ocItems, resumen?.tasa_bcv_vigente]);

  function abrirNuevaOc(sugerencia?: SugerenciaReposicion) {
    const primerProv = resumen?.proveedores[0];
    if (primerProv && !ocProveedorId) {
      setOcProveedorId(primerProv.id);
    }
    if (sugerencia) {
      const sedeMatch = sedes.find((s) => s.nombre === sugerencia.sede_nombre);
      setOcCineId(sedeMatch ? String(sedeMatch.id) : sedeActivaId ? String(sedeActivaId) : "");
      setOcItems([
        {
          sku: sugerencia.sku,
          descripcion: `${sugerencia.producto_nombre} (${sugerencia.categoria})`,
          unidad: "und",
          cantidad_solicitada: String(Math.max(sugerencia.deficit_unidades, 10)),
          costo_unitario_usd: (Number(sugerencia.precio_ref_usd) * 0.45).toFixed(2),
        },
      ]);
      setOcObservacion(
        `Reposición automática por alerta de stock mínimo en ${sugerencia.sede_nombre} (Stock actual: ${sugerencia.stock_actual}, Mín: ${sugerencia.stock_minimo}).`,
      );
    } else {
      setOcCineId(sedeActivaId ? String(sedeActivaId) : "");
      setOcItems([
        { sku: "", descripcion: "", unidad: "caja", cantidad_solicitada: "10", costo_unitario_usd: "45.00" },
      ]);
      setOcObservacion("");
    }
    setOcFechaEntrega("");
    setModalOc(true);
  }

  function actualizarLineaOc(idx: number, campo: keyof ItemBorradorOC, valor: string) {
    setOcItems((prev) => prev.map((it, i) => (i === idx ? { ...it, [campo]: valor } : it)));
  }

  function agregarLineaOc() {
    setOcItems((prev) => [
      ...prev,
      { sku: "", descripcion: "", unidad: "und", cantidad_solicitada: "1", costo_unitario_usd: "10.00" },
    ]);
  }

  function eliminarLineaOc(idx: number) {
    setOcItems((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== idx)));
  }

  async function handleCrearOc(e: FormEvent) {
    e.preventDefault();
    const itemsValidos = ocItems
      .filter((it) => it.descripcion.trim().length >= 2 && Number(it.cantidad_solicitada) > 0)
      .map((it) => ({
        sku: it.sku.trim() || null,
        descripcion: it.descripcion.trim(),
        unidad: it.unidad.trim() || "und",
        cantidad_solicitada: Number(it.cantidad_solicitada),
        costo_unitario_usd: Math.max(0, Number(it.costo_unitario_usd) || 0),
      }));
    if (!ocProveedorId || itemsValidos.length === 0) {
      setError("Seleccione un proveedor y agregue al menos un ítem válido con cantidad mayor a 0.");
      return;
    }
    setGuardandoOc(true);
    setError(null);
    try {
      const created = await api.crearOrdenCompra({
        proveedor_id: ocProveedorId,
        cine_id: ocCineId ? Number(ocCineId) : null,
        fecha_entrega_estimada: ocFechaEntrega || null,
        observacion: ocObservacion.trim() || null,
        items: itemsValidos,
      });
      setModalOc(false);
      setFiltroEstado("");
      setTab("ordenes");
      setExito({
        title: "Orden de Compra en borrador",
        detail: `${created.codigo} · ${created.proveedor_nombre} · ${fmtUsd(created.total_con_iva_usd)} — Lista para aprobación gerencial`,
      });
      await cargar();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setGuardandoOc(false);
    }
  }

  async function handleCambiarEstadoOc(oc: OrdenCompra, nuevoEstado: EstadoOC) {
    setProcesandoOcId(oc.id);
    setError(null);
    try {
      const updated = await api.actualizarEstadoOrdenCompra(oc.id, { estado: nuevoEstado });
      if (ocDetalle && ocDetalle.id === oc.id) {
        setOcDetalle(updated);
      }
      if (nuevoEstado === "recibida") {
        setExito({
          title: "Recepción ERP 101 confirmada",
          detail: `${updated.codigo}${updated.documento_erp_codigo ? ` → ${updated.documento_erp_codigo} (Mov. 101)` : ""} · Lead Time: ${updated.lead_time_real_dias ?? 0}d`,
        });
      } else if (nuevoEstado === "aprobada") {
        setExito({
          title: "Orden de Compra aprobada",
          detail: `${updated.codigo} lista para envío y Recepción ERP 101`,
        });
      }
      await cargar();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setProcesandoOcId(null);
    }
  }

  async function handleDispararTraslado303(sug: SugerenciaReposicion) {
    if (!sug.sede_excedente_id || !sug.producto_excedente_id) return;
    setTrasladandoProdId(sug.producto_id);
    setError(null);
    try {
      const cantidad = Math.min(sug.deficit_unidades, Math.max(1, Math.floor(sug.stock_excedente * 0.5)));
      const res = await api.dispararTraslado303({
        producto_origen_id: sug.producto_excedente_id,
        cine_origen_id: sug.sede_excedente_id,
        cine_destino_id: sug.cine_id,
        cantidad,
        motivo: `Reabastecimiento automático por quiebre de ${sug.producto_nombre} en ${sug.sede_nombre}`,
      });
      setExito({
        title: "Traslado Interno 303 despachado",
        detail: `${res.correlativo} (Mov. ${res.codigo_sap}) · ${res.cantidad} und de ${res.sede_origen} → ${res.sede_destino}`,
      });
      await cargar();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setTrasladandoProdId(null);
    }
  }

  async function handleCrearProveedor(e: FormEvent) {
    e.preventDefault();
    if (!provRazon.trim() || !provRif.trim()) return;
    setGuardandoProv(true);
    setError(null);
    try {
      const created = await api.crearProveedorCRM({
        razon_social: provRazon.trim(),
        rif: provRif.trim().toUpperCase(),
        categoria: provCat,
        contacto_nombre: provContacto.trim() || null,
        telefono: provTel.trim() || null,
        email: provEmail.trim() || null,
        lead_time_prom_dias: Math.max(1, Number(provLeadTime) || 4),
        condicion_pago: provPago.trim() || "Crédito 15 días",
      });
      setModalProv(false);
      setProvRazon("");
      setProvRif("J-");
      setProvContacto("");
      setProvTel("");
      setProvEmail("");
      setOcProveedorId(created.id);
      setExito({
        title: "Proveedor homologado",
        detail: `${created.codigo} · ${created.razon_social} (${created.rif})`,
      });
      await cargar();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setGuardandoProv(false);
    }
  }

  async function handleExport(formato: "pdf" | "excel") {
    setExportando(formato);
    setError(null);
    try {
      await api.descargarArchivoModulo(
        `/compras/reportes/${formato}`,
        { cine_id: sedeActivaId, estado: filtroEstado || undefined },
        formato === "pdf"
          ? "Ordenes_Compra_Reabastecimiento_Cines_Unidos.pdf"
          : "Ordenes_Compra_Reabastecimiento_Cines_Unidos.xlsx",
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setExportando(null);
    }
  }

  const quiebres = resumen?.quiebres_stock_activos ?? 0;

  return (
    <div className="space-y-6">
      <CinesLoaderOverlay visible={cargando && !resumen} label="Cargando compras y alertas de stock…" />
      <CinesSuccessOverlay
        visible={exito !== null}
        title={exito?.title ?? ""}
        detail={exito?.detail}
        subtitle="Compras y Abastecimiento · Cines Unidos"
        onComplete={() => setExito(null)}
      />

      <PageHeader
        title="Órdenes de Compra y Reabastecimiento"
        subtitle={`Abastecimiento de red, quiebres de stock, traslados entre sedes y recepción de mercancía en ${
          sedeActiva ? sedeActiva.nombre : `circuito (${sedes.length || 20} sedes)`
        }`}
        actions={
          <>
            <ExportPairButtons exportando={exportando} onExport={(f) => void handleExport(f)} />
            <button
              type="button"
              onClick={() => setModalProv(true)}
              className="press-tactile h-10 rounded-sm border border-subtle bg-surface px-4 text-control font-semibold text-heading transition-colors duration-150 hover:border-primary-ink hover:bg-page"
            >
              + Proveedor
            </button>
            <button
              type="button"
              onClick={() => abrirNuevaOc()}
              className="press-tactile h-10 rounded-sm bg-primary px-4 text-control font-semibold text-inverse transition-colors duration-150 hover:bg-secondary"
            >
              + Nueva OC
            </button>
          </>
        }
      />

      {error && <InlineAlertBanner message={error} />}

      {/* Banda Ejecutiva Unificada */}
      <MetricSummaryBand
        ariaLabel="Indicadores de compras y reabastecimiento"
        items={[
          {
            label: "Quiebres de Stock Activos",
            value: <AnimatedNumber value={quiebres} format="int" duration={500} />,
            subLeft: quiebres > 0 ? "SKUs bajo stock mínimo en red" : "Sin alertas críticas en bodega",
            tone: quiebres > 0 ? "primary" : "success",
          },
          {
            label: "Comprometido en OCs (Con IVA)",
            value: <AnimatedNumber value={Number(resumen?.monto_comprometido_usd ?? 0)} format="usd" duration={540} />,
            subLeft: fmtBs(resumen?.monto_comprometido_bs ?? 0),
            subRight: `${resumen?.ocs_activas_count ?? 0} activas`,
          },
          {
            label: "Lead Time Prom. & OTIF",
            value: (
              <span className="inline-flex items-baseline gap-2">
                <span>{Number(resumen?.lead_time_promedio_dias ?? 0).toFixed(1)} d</span>
                <span
                  className="rounded-sm border px-1.5 py-0.5 text-small font-semibold tabular-nums"
                  style={badgeStyle(
                    Number(resumen?.otif_pct ?? 0) >= 85
                      ? "var(--color-success)"
                      : "var(--color-warning)",
                  )}
                >
                  OTIF {Number(resumen?.otif_pct ?? 0).toFixed(1)}%
                </span>
              </span>
            ),
            subLeft: `Sobre ${resumen?.ocs_recibidas_count ?? 0} OCs recibidas`,
          },
          {
            label: "Proveedores Homologados",
            value: <AnimatedNumber value={resumen?.proveedores_activos ?? 0} format="int" duration={500} />,
            subLeft: `Tasa BCV ref.: Bs. ${Number(resumen?.tasa_bcv_vigente ?? 0).toFixed(2)}/USD`,
          },
        ]}
      />

      {/* Tabs Segmented Control + Filtros */}
      <div className="flex flex-col gap-3 border-b border-subtle pb-3 xl:flex-row xl:items-center xl:justify-between">
        <SegmentedTabs
          ariaLabel="Submódulos de Compras"
          value={tab}
          onChange={setTab}
          items={[
            { id: "ordenes", label: "Órdenes de Compra", count: resumen?.ordenes.length ?? 0 },
            { id: "reposicion", label: "Alertas de Reposición", count: resumen?.sugerencias_reposicion.length ?? 0 },
            { id: "proveedores", label: "Proveedores", count: resumen?.proveedores.length ?? 0 },
          ]}
        />

        {tab === "ordenes" && (
          <div className="flex items-center gap-2">
            <label htmlFor="filtro-estado-oc" className="text-small font-medium text-muted">
              Estado:
            </label>
            <select
              id="filtro-estado-oc"
              value={filtroEstado}
              onChange={(e) => setFiltroEstado(e.target.value)}
              className="h-9 rounded-sm border border-subtle bg-surface px-3 text-control font-medium text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
            >
              <option value="">Todos los estados</option>
              <option value="borrador">Borrador</option>
              <option value="aprobada">Aprobada</option>
              <option value="enviada">Enviada</option>
              <option value="recibida">Recibida</option>
              <option value="cancelada">Cancelada</option>
            </select>
          </div>
        )}
      </div>

      {/* TAB 1: ÓRDENES DE COMPRA */}
      {tab === "ordenes" && (
        <section className="overflow-hidden rounded-lg border border-subtle bg-surface">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] border-collapse text-left text-control">
              <thead className="sticky top-0 z-10 border-b border-subtle bg-thead text-small font-medium text-thead-text">
                <tr>
                  <th className="px-4 py-2.5">Código OC</th>
                  <th className="px-3.5 py-2.5">Proveedor</th>
                  <th className="px-3.5 py-2.5">Destino</th>
                  <th className="px-3.5 py-2.5">Emisión / Entrega</th>
                  <th className="px-3.5 py-2.5 text-right">Total USD (IVA)</th>
                  <th className="px-3.5 py-2.5 text-center">Estado</th>
                  <th className="px-4 py-2.5 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle tabular-nums">
                {!resumen || resumen.ordenes.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-muted">
                      No hay órdenes de compra registradas con los filtros seleccionados.
                    </td>
                  </tr>
                ) : (
                  resumen.ordenes.map((oc) => {
                    const busy = procesandoOcId === oc.id;
                    return (
                      <tr key={oc.id} className="transition-colors hover:bg-page">
                        <td className="whitespace-nowrap px-4 py-2.5">
                          <button
                            type="button"
                            onClick={() => setOcDetalle(oc)}
                            className="font-mono text-small font-semibold text-primary-ink hover:underline"
                          >
                            {oc.codigo}
                          </button>
                          <div className="text-small text-muted">
                            {oc.items.length} ítem(s)
                            {oc.items[0]?.sku ? (
                              <span className="ml-1 font-mono font-semibold text-heading">
                                · {oc.items.slice(0, 2).map((i) => i.sku).join(", ")}
                                {oc.items.length > 2 ? "…" : ""}
                              </span>
                            ) : null}
                          </div>
                          {oc.documento_erp_codigo && (
                            <Link
                              href="/movimientos"
                              className="mt-0.5 inline-block font-mono text-small font-semibold text-success hover:underline"
                            >
                              ERP 101: {oc.documento_erp_codigo}
                            </Link>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <div className="font-semibold text-heading">{oc.proveedor_nombre}</div>
                          <div className="text-small text-muted">{oc.proveedor_rif}</div>
                        </td>
                        <td className="px-3.5 py-2.5 text-body">{oc.sede_nombre}</td>
                        <td className="whitespace-nowrap px-3.5 py-2.5 text-body">
                          <div>{fmtFecha(oc.fecha_emision)}</div>
                          <div className="text-small text-muted">
                            Est.: {fmtFecha(oc.fecha_entrega_estimada)}
                            {oc.lead_time_real_dias !== null
                              ? ` · Real: ${oc.lead_time_real_dias}d`
                              : ""}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-2.5 text-right">
                          <div className="font-semibold text-heading">
                            {fmtUsd(oc.total_con_iva_usd)}
                          </div>
                          <div className="text-small text-muted">{fmtBs(oc.total_con_iva_bs)}</div>
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-2.5 text-center">
                          <span
                            className="inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-small font-semibold"
                            style={badgeStyle(ESTADO_OC_COLOR[oc.estado])}
                          >
                            <span>{ESTADO_OC_GLYPH[oc.estado]}</span>
                            <span>{ESTADO_OC_LABEL[oc.estado]}</span>
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setOcDetalle(oc)}
                              className="press-tactile rounded-sm border border-subtle bg-page px-2.5 py-1 text-small font-semibold text-heading hover:border-primary"
                            >
                              Ver
                            </button>
                            {oc.estado === "borrador" && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleCambiarEstadoOc(oc, "aprobada")}
                                className="press-tactile rounded-sm bg-primary px-2.5 py-1 text-small font-semibold text-inverse hover:bg-secondary disabled:opacity-50"
                              >
                                Aprobar
                              </button>
                            )}
                            {oc.estado === "aprobada" && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleCambiarEstadoOc(oc, "enviada")}
                                className="press-tactile rounded-sm border px-2.5 py-1 text-small font-semibold disabled:opacity-50"
                                style={badgeStyle("var(--color-warning)")}
                              >
                                Enviar
                              </button>
                            )}
                            {(oc.estado === "enviada" || oc.estado === "aprobada") && (
                              <button
                                type="button"
                                disabled={busy}
                                title="Registrar entrada de proveedor en depósito (movimiento 101)"
                                onClick={() => void handleCambiarEstadoOc(oc, "recibida")}
                                className="press-tactile rounded-sm border px-2.5 py-1 text-small font-semibold disabled:opacity-50"
                                style={badgeStyle("var(--color-success)")}
                              >
                                Confirmar recepción
                              </button>
                            )}
                          </div>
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

      {/* TAB 2: ALERTAS DE REPOSICIÓN */}
      {tab === "reposicion" && (
        <section className="overflow-hidden rounded-lg border border-subtle bg-surface">
          <div className="border-b border-subtle px-4 py-3">
            <h2 className="text-section font-semibold text-heading">
              Sugerencias Automáticas de Reabastecimiento
            </h2>
            <p className="text-small text-muted">
              Lectura en vivo de productos de Caramelería con stock igual o inferior al punto de pedido mínimo.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-left text-control">
              <thead className="sticky top-0 z-10 border-b border-subtle bg-thead text-small font-medium text-thead-text">
                <tr>
                  <th className="px-4 py-2.5">Sede</th>
                  <th className="px-3.5 py-2.5">Producto</th>
                  <th className="px-3.5 py-2.5">Categoría</th>
                  <th className="px-3.5 py-2.5 text-right">Stock / Mín.</th>
                  <th className="px-3.5 py-2.5 text-right">Déficit</th>
                  <th className="px-3.5 py-2.5">Sede con Excedente</th>
                  <th className="px-4 py-2.5 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle">
                {!resumen || resumen.sugerencias_reposicion.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-muted">
                      ✓ Todos los productos se encuentran sobre su nivel mínimo de seguridad.
                    </td>
                  </tr>
                ) : (
                  resumen.sugerencias_reposicion.map((sug) => {
                    const busy303 = trasladandoProdId === sug.producto_id;
                    return (
                      <tr key={`${sug.producto_id}-${sug.sede_nombre}`} className="hover:bg-page">
                        <td className="px-4 py-3 font-medium text-heading">{sug.sede_nombre}</td>
                        <td className="px-4 py-3 text-body">
                          <div className="font-medium text-heading">{sug.producto_nombre}</div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-small font-semibold text-primary-ink">
                              {sug.sku}
                            </span>
                            <span
                              className="inline-block rounded-sm border px-1.5 py-0.2 text-[10.5px] font-semibold"
                              style={badgeStyle("var(--color-danger)")}
                            >
                              {sug.estado_stock === "agotado" ? "✕ Agotado" : "▲ Crítico"}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-muted">{sug.categoria}</td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          <span className="font-semibold" style={{ color: "var(--color-danger)" }}>
                            {sug.stock_actual}
                          </span>
                          <span className="text-muted"> / {sug.stock_minimo}</span>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          <span
                            className="rounded-sm border px-2 py-0.5 text-small font-semibold"
                            style={badgeStyle("var(--color-danger)")}
                          >
                            ▲ -{sug.deficit_unidades} und
                          </span>
                        </td>
                        <td className="px-4 py-3 text-small">
                          {sug.sede_excedente_nombre ? (
                            <div>
                              <div className="font-semibold text-heading">{sug.sede_excedente_nombre}</div>
                              <div className="text-small text-muted tabular-nums">
                                Disponible en Depósito: {sug.stock_excedente} und
                              </div>
                            </div>
                          ) : (
                            <span className="text-muted">Sin excedente en red</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            {sug.sede_excedente_id && sug.producto_excedente_id && (
                              <button
                                type="button"
                                disabled={busy303}
                                title="Generar traslado de excedente entre sedes (movimiento 303)"
                                onClick={() => void handleDispararTraslado303(sug)}
                                className="press-tactile rounded-sm border px-2.5 py-1.5 text-small font-semibold disabled:opacity-50"
                                style={badgeStyle("var(--color-warning)")}
                              >
                                {busy303 ? "Enviando…" : "Traslado entre sedes"}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => abrirNuevaOc(sug)}
                              className="press-tactile rounded-sm bg-primary px-3 py-1.5 text-small font-semibold text-inverse hover:bg-accent"
                            >
                              + Crear OC
                            </button>
                          </div>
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

      {/* TAB 3: PROVEEDORES */}
      {tab === "proveedores" && (
        <section className="overflow-hidden rounded-lg border border-subtle bg-surface">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-left text-control">
              <thead className="sticky top-0 z-10 border-b border-subtle bg-thead text-small font-medium text-thead-text">
                <tr>
                  <th className="px-4 py-2.5">Código</th>
                  <th className="px-3.5 py-2.5">Razón Social / RIF</th>
                  <th className="px-3.5 py-2.5">Categoría</th>
                  <th className="px-3.5 py-2.5">Contacto</th>
                  <th className="px-3.5 py-2.5 text-center">Lead Time</th>
                  <th className="px-3.5 py-2.5">Condición Pago</th>
                  <th className="px-4 py-2.5 text-right">Cumplimiento</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle">
                {!resumen || resumen.proveedores.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-muted">
                      No hay proveedores registrados todavía.
                    </td>
                  </tr>
                ) : (
                  resumen.proveedores.map((p) => (
                    <tr key={p.id} className="hover:bg-page">
                      <td className="px-4 py-3 font-semibold text-heading">{p.codigo}</td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-heading">{p.razon_social}</div>
                        <div className="text-small text-muted">{p.rif}</div>
                      </td>
                      <td className="px-4 py-3 text-body">{p.categoria_label}</td>
                      <td className="px-4 py-3 text-body">
                        <div>{p.contacto_nombre || "—"}</div>
                        <div className="text-small text-muted">
                          {p.telefono || p.email || "Sin contacto registrado"}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-center font-semibold tabular-nums text-heading">
                        {p.lead_time_prom_dias} d
                      </td>
                      <td className="px-4 py-3 text-body">{p.condicion_pago}</td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        <span
                          className="rounded-sm border px-2 py-0.5 text-small font-semibold"
                          style={badgeStyle(
                            Number(p.rating_cumplimiento) >= 90
                              ? "var(--color-success)"
                              : "var(--color-warning)",
                          )}
                        >
                          {Number(p.rating_cumplimiento).toFixed(1)}%
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* MODAL DETALLE OC */}
      <Modal
        open={ocDetalle !== null}
        onClose={() => setOcDetalle(null)}
        title={ocDetalle ? `Orden de Compra ${ocDetalle.codigo}` : ""}
        maxWidthClass="max-w-3xl"
      >
        {ocDetalle && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 rounded-sm border border-subtle bg-page p-3.5 text-control sm:grid-cols-3">
              <div>
                <p className="text-small font-medium text-muted">Proveedor</p>
                <p className="font-semibold text-heading">{ocDetalle.proveedor_nombre}</p>
                <p className="text-small text-muted">{ocDetalle.proveedor_rif}</p>
              </div>
              <div>
                <p className="text-small font-medium text-muted">Destino y Fechas</p>
                <p className="font-semibold text-heading">{ocDetalle.sede_nombre}</p>
                <p className="text-small text-muted tabular-nums">
                  Emisión: {fmtFecha(ocDetalle.fecha_emision)} · Est.:{" "}
                  {fmtFecha(ocDetalle.fecha_entrega_estimada)}
                </p>
              </div>
              <div>
                <p className="text-small font-medium text-muted">Estado &amp; Aprobación</p>
                <span
                  className="mt-0.5 inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-small font-semibold"
                  style={badgeStyle(ESTADO_OC_COLOR[ocDetalle.estado])}
                >
                  {ESTADO_OC_GLYPH[ocDetalle.estado]} {ESTADO_OC_LABEL[ocDetalle.estado]}
                </span>
                <p className="mt-1 text-small text-muted">
                  Aprobado por: {ocDetalle.aprobado_por_nombre || "Pendiente"}
                </p>
              </div>
            </div>

            <div className="overflow-x-auto rounded-sm border border-subtle">
              <table className="w-full border-collapse text-left text-control">
                <thead className="sticky top-0 z-10 bg-thead text-small font-medium text-thead-text">
                  <tr>
                    <th className="px-3 py-2.5">SKU</th>
                    <th className="px-3 py-2.5">Descripción</th>
                    <th className="px-3 py-2.5 text-center">Und</th>
                    <th className="px-3 py-2.5 text-right">Solicitado</th>
                    <th className="px-3 py-2.5 text-right">Recibido</th>
                    <th className="px-3 py-2.5 text-right">Costo Unit.</th>
                    <th className="px-3 py-2.5 text-right">Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-subtle tabular-nums">
                  {ocDetalle.items.map((it) => (
                    <tr key={it.id}>
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-small font-semibold text-primary-ink">
                        {it.sku}
                      </td>
                      <td className="px-3 py-2 text-heading">{it.descripcion}</td>
                      <td className="px-3 py-2 text-center text-muted">{it.unidad}</td>
                      <td className="px-3 py-2 text-right">
                        {Number(it.cantidad_solicitada)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {Number(it.cantidad_recibida)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {fmtUsd(it.costo_unitario_usd)}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold">
                        {fmtUsd(it.subtotal_usd)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-col gap-3 rounded-sm border border-subtle bg-page p-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-small text-muted">
                {ocDetalle.observacion || "Sin observaciones adicionales."}
              </div>
              <div className="space-y-0.5 text-right text-control tabular-nums">
                <div className="text-muted">
                  Base imponible: <strong className="text-heading">{fmtUsd(ocDetalle.subtotal_sin_iva_usd)}</strong>
                </div>
                <div className="text-muted">
                  IVA 16%: <strong className="text-heading">{fmtUsd(ocDetalle.iva_usd)}</strong>
                </div>
                <div className="text-section font-semibold text-primary">
                  Total: {fmtUsd(ocDetalle.total_con_iva_usd)}
                </div>
                <div className="text-small text-muted">
                  {fmtBs(ocDetalle.total_con_iva_bs)} (BCV {Number(ocDetalle.tasa_bcv).toFixed(2)})
                </div>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-1">
              {ocDetalle.estado !== "recibida" && ocDetalle.estado !== "cancelada" && (
                <button
                  type="button"
                  disabled={procesandoOcId === ocDetalle.id}
                  onClick={() => void handleCambiarEstadoOc(ocDetalle, "cancelada")}
                  className="press-tactile rounded-sm border px-3 py-2 text-control font-semibold disabled:opacity-50"
                  style={badgeStyle("var(--color-danger)")}
                >
                  Cancelar OC
                </button>
              )}
              {ocDetalle.estado === "borrador" && (
                <button
                  type="button"
                  disabled={procesandoOcId === ocDetalle.id}
                  onClick={() => void handleCambiarEstadoOc(ocDetalle, "aprobada")}
                  className="press-tactile rounded-sm bg-primary px-4 py-2 text-control font-semibold text-inverse hover:bg-accent"
                >
                  Aprobar OC
                </button>
              )}
              {(ocDetalle.estado === "aprobada" || ocDetalle.estado === "enviada") && (
                <button
                  type="button"
                  disabled={procesandoOcId === ocDetalle.id}
                  title="Registrar entrada de proveedor en depósito principal (código 101)"
                  onClick={() => void handleCambiarEstadoOc(ocDetalle, "recibida")}
                  className="press-tactile rounded-sm px-4 py-2 text-control font-semibold text-inverse"
                  style={{ backgroundColor: "var(--color-success)" }}
                >
                  Confirmar recepción
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* MODAL NUEVA ORDEN DE COMPRA */}
      <Modal
        open={modalOc}
        onClose={() => setModalOc(false)}
        title="Nueva Orden de Compra"
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={(e) => void handleCrearOc(e)} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-small font-semibold text-heading">
                Proveedor homologado *
              </label>
              <select
                required
                value={ocProveedorId}
                onChange={(e) => setOcProveedorId(Number(e.target.value))}
                className="h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-control text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              >
                <option value={0} disabled>
                  Seleccione proveedor…
                </option>
                {(resumen?.proveedores ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.razon_social} ({p.rif}) · {p.lead_time_prom_dias}d
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">
                Entrega estimada
              </label>
              <input
                type="date"
                value={ocFechaEntrega}
                onChange={(e) => setOcFechaEntrega(e.target.value)}
                className="h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-control text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">
                Sede destino
              </label>
              <select
                value={ocCineId}
                onChange={(e) => setOcCineId(e.target.value)}
                className="h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-control text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              >
                <option value="">Centralizado (Almacén Maestro)</option>
                {sedes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre} — {s.ciudad}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">
                Observación / Referencia
              </label>
              <input
                type="text"
                value={ocObservacion}
                onChange={(e) => setOcObservacion(e.target.value)}
                placeholder="Ej. Reposición fin de semana estreno"
                className="h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-control text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              />
            </div>
          </div>

          {/* Líneas de ítems */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-small font-semibold text-heading">
                Ítems de la Orden *
              </label>
              <button
                type="button"
                onClick={agregarLineaOc}
                className="text-small font-semibold text-primary hover:underline"
              >
                + Agregar línea
              </button>
            </div>
            <div className="space-y-2">
              {ocItems.map((it, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 gap-2 rounded-sm border border-subtle bg-page p-2.5 sm:grid-cols-12"
                >
                  <input
                    type="text"
                    placeholder="SKU (auto)"
                    value={it.sku}
                    onChange={(e) => actualizarLineaOc(idx, "sku", e.target.value)}
                    className="h-9 rounded-sm border border-subtle bg-surface px-2.5 font-mono text-small font-semibold text-heading sm:col-span-2 focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Descripción del insumo o producto"
                    value={it.descripcion}
                    onChange={(e) => actualizarLineaOc(idx, "descripcion", e.target.value)}
                    className="h-9 rounded-sm border border-subtle bg-surface px-2.5 text-control text-heading sm:col-span-4 focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
                  />
                  <input
                    type="text"
                    placeholder="Und"
                    value={it.unidad}
                    onChange={(e) => actualizarLineaOc(idx, "unidad", e.target.value)}
                    className="h-9 rounded-sm border border-subtle bg-surface px-2 text-control text-heading sm:col-span-1 focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
                  />
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    placeholder="Cant."
                    value={it.cantidad_solicitada}
                    onChange={(e) => actualizarLineaOc(idx, "cantidad_solicitada", e.target.value)}
                    className="h-9 rounded-sm border border-subtle bg-surface px-2.5 text-right text-control text-heading tabular-nums sm:col-span-2 focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
                  />
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    placeholder="USD Unit."
                    value={it.costo_unitario_usd}
                    onChange={(e) => actualizarLineaOc(idx, "costo_unitario_usd", e.target.value)}
                    className="h-9 rounded-sm border border-subtle bg-surface px-2.5 text-right text-control text-heading tabular-nums sm:col-span-2 focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
                  />
                  <div className="flex items-center justify-end sm:col-span-1">
                    <button
                      type="button"
                      disabled={ocItems.length <= 1}
                      onClick={() => eliminarLineaOc(idx)}
                      className="rounded-sm px-2 py-1 text-small font-semibold text-muted hover:text-danger disabled:opacity-30"
                      title="Quitar línea"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Resumen Fiscal */}
          <div className="flex flex-col gap-1 rounded-sm border border-subtle bg-page p-3 text-right text-control tabular-nums">
            <div className="text-muted">
              Subtotal sin IVA: <strong className="text-heading">{fmtUsd(totalesBorrador.subtotal)}</strong>
            </div>
            <div className="text-muted">
              IVA 16% Venezuela: <strong className="text-heading">{fmtUsd(totalesBorrador.iva)}</strong>
            </div>
            <div className="text-section font-semibold text-primary">
              Total OC: {fmtUsd(totalesBorrador.total)}
            </div>
            <div className="text-small text-muted">
              Equivalente BCV: {fmtBs(totalesBorrador.totalBs)}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOc(false)}
              className="press-tactile h-10 rounded-sm border border-subtle bg-surface px-4 text-control font-semibold text-heading"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardandoOc}
              className="press-tactile h-10 rounded-sm bg-primary px-5 text-control font-semibold text-inverse hover:bg-accent disabled:opacity-60"
            >
              {guardandoOc ? "Emitiendo…" : "Emitir Orden de Compra"}
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL NUEVO PROVEEDOR */}
      <Modal
        open={modalProv}
        onClose={() => setModalProv(false)}
        title="Registrar Proveedor Homologado"
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={(e) => void handleCrearProveedor(e)} className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-small font-semibold text-heading">
                Razón Social *
              </label>
              <input
                type="text"
                required
                minLength={2}
                value={provRazon}
                onChange={(e) => setProvRazon(e.target.value)}
                placeholder="Ej. Distribuidora Nacional de Maíz, C.A."
                className="h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-control text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              />
            </div>
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">RIF *</label>
              <input
                type="text"
                required
                minLength={4}
                value={provRif}
                onChange={(e) => setProvRif(e.target.value)}
                placeholder="J-30123456-7"
                className="h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-control text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">Categoría</label>
              <select
                value={provCat}
                onChange={(e) => setProvCat(e.target.value)}
                className="h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-control text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              >
                {CATEGORIAS_PROVEEDOR.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">
                Condición de pago
              </label>
              <input
                type="text"
                value={provPago}
                onChange={(e) => setProvPago(e.target.value)}
                className="h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-control text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">Contacto</label>
              <input
                type="text"
                value={provContacto}
                onChange={(e) => setProvContacto(e.target.value)}
                placeholder="Nombre ejecutivo"
                className="h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-control text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              />
            </div>
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">Teléfono</label>
              <input
                type="text"
                value={provTel}
                onChange={(e) => setProvTel(e.target.value)}
                placeholder="0414-0000000"
                className="h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-control text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              />
            </div>
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">
                Lead Time (días)
              </label>
              <input
                type="number"
                min={1}
                max={90}
                value={provLeadTime}
                onChange={(e) => setProvLeadTime(e.target.value)}
                className="h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-control text-heading tabular-nums focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-small font-semibold text-heading">Correo electrónico</label>
            <input
              type="email"
              value={provEmail}
              onChange={(e) => setProvEmail(e.target.value)}
              placeholder="ventas@proveedor.com"
              className="h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-control text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalProv(false)}
              className="press-tactile h-10 rounded-sm border border-subtle bg-surface px-4 text-control font-semibold text-heading"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardandoProv}
              className="press-tactile h-10 rounded-sm bg-primary px-5 text-control font-semibold text-inverse hover:bg-accent disabled:opacity-60"
            >
              {guardandoProv ? "Guardando…" : "Guardar Proveedor"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
