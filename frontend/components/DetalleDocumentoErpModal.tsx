"use client";

import { useEffect, useId, useState } from "react";

import { ViewportPortal } from "@/components/ViewportPortal";
import { api, errorMessage } from "@/lib/api";
import { formatFecha } from "@/lib/format";
import type {
  DocumentoInventario,
  EstadoDocumentoInventario,
  KardexMovimiento,
  TipoOperacionInventario,
} from "@/types";

interface DetalleDocumentoErpModalProps {
  open: boolean;
  documentoId: number | null;
  kardexFallback: KardexMovimiento | null;
  highlightMovimientoId?: number | null;
  puedeOperar: boolean;
  puedeReversar: boolean;
  onClose: () => void;
  onValidar?: (doc: DocumentoInventario) => void;
  onRecibir?: (doc: DocumentoInventario) => void;
  onReversar?: (doc: DocumentoInventario) => void;
}

const ESTADO_BADGE: Record<EstadoDocumentoInventario, { label: string; cls: string }> = {
  borrador: { label: "Borrador", cls: "border-subtle bg-page text-muted" },
  en_transito: { label: "En Tránsito", cls: "border-warning/40 bg-warning/10 text-warning" },
  validado: { label: "Validado", cls: "border-success/40 bg-success/10 text-success" },
  reversado: { label: "Reversado", cls: "border-danger/40 bg-danger/10 text-danger" },
};

const TIPO_OP_LABEL: Record<TipoOperacionInventario, string> = {
  recepcion: "101 · Recepción de Proveedor",
  traslado_interno: "311 / 313 · Traslado Interno en Sede",
  transferencia_sede: "303 / 305 · Transferencia entre Sedes",
  salida_pos: "261 · Salida / Despacho POS",
  consumo_interno: "201 · Consumo Interno",
  merma: "551 · Merma / Daño / Vencimiento",
  ajuste_fisico: "701 / 702 · Ajuste por Conteo Físico",
  reverso: "102 · Reverso (Contra-asiento)",
};

function fmtUsd(val: string | number | null | undefined): string {
  const n = Number(val ?? 0);
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtBs(val: string | number | null | undefined): string {
  const n = Number(val ?? 0);
  return `Bs. ${n.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function DetalleDocumentoErpModal({
  open,
  documentoId,
  kardexFallback,
  highlightMovimientoId,
  puedeOperar,
  puedeReversar,
  onClose,
  onValidar,
  onRecibir,
  onReversar,
}: DetalleDocumentoErpModalProps) {
  const titleId = useId();
  const [doc, setDoc] = useState<DocumentoInventario | null>(null);
  const [asientos, setAsientos] = useState<KardexMovimiento[]>([]);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [descargandoPdf, setDescargandoPdf] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) {
      setDoc(null);
      setAsientos([]);
      setError(null);
      return;
    }
    if (!documentoId) {
      setDoc(null);
      setAsientos(kardexFallback ? [kardexFallback] : []);
      setCargando(false);
      return;
    }
    let alive = true;
    setCargando(true);
    setError(null);
    Promise.all([
      api.obtenerDocumentoInventario(documentoId),
      api.listarKardexErp({ limit: 200, offset: 0 }).catch(() => ({ items: [] as KardexMovimiento[], total: 0, limit: 200, offset: 0 })),
    ])
      .then(([docData, kRes]) => {
        if (!alive) return;
        setDoc(docData);
        setAsientos(kRes.items.filter((m) => m.documento_id === docData.id));
      })
      .catch((err) => {
        if (alive) setError(errorMessage(err));
      })
      .finally(() => {
        if (alive) setCargando(false);
      });
    return () => {
      alive = false;
    };
  }, [open, documentoId, kardexFallback]);

  if (!open) return null;

  async function handleActaPdf() {
    if (!doc) return;
    setDescargandoPdf(true);
    try {
      await api.descargarReporte(`/reportes/documentos/${doc.id}`, "pdf", {}, `acta_${doc.correlativo}`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setDescargandoPdf(false);
    }
  }

  const estBadge = doc ? ESTADO_BADGE[doc.estado] : null;

  return (
    <ViewportPortal>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="backdrop-enter fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-overlay px-3 pb-6 pt-5 backdrop-blur-[2px] sm:px-5 sm:pt-8"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="reveal-panel flex max-h-[calc(100dvh-3.5rem)] w-full max-w-4xl flex-col overflow-hidden rounded-md border border-subtle bg-surface shadow-2xl">
        {/* Cabecera */}
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-subtle px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id={titleId} className="font-mono text-h2 font-bold text-heading">
                {doc
                  ? doc.correlativo
                  : kardexFallback
                    ? `MOV-${String(kardexFallback.id).padStart(5, "0")}`
                    : "Detalle de movimiento"}
              </h2>
              {doc && (
                <span className="rounded-sm border border-subtle bg-page px-2 py-0.5 font-mono text-[11px] font-semibold text-heading">
                  Cód. {doc.codigo_sap}
                </span>
              )}
              {estBadge && (
                <span className={`rounded-sm border px-2 py-0.5 text-[11px] font-semibold ${estBadge.cls}`}>
                  {estBadge.label}
                </span>
              )}
              {doc?.usar_transito && (
                <span className="rounded-sm border border-warning/40 bg-warning/10 px-2 py-0.5 text-[11px] font-semibold text-warning">
                  2 pasos (Tránsito)
                </span>
              )}
            </div>
            <p className="mt-1 text-small text-muted">
              {doc
                ? TIPO_OP_LABEL[doc.tipo_operacion]
                : kardexFallback
                  ? `Asiento histórico · ${kardexFallback.tipo.toUpperCase()} · ${formatFecha(kardexFallback.created_at)}`
                  : "Cargando información del movimiento…"}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar detalle"
            className="press-tactile flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border border-subtle bg-page text-heading hover:border-primary"
          >
            ✕
          </button>
        </header>

        {/* Cuerpo con scroll */}
        <div className="sidebar-scroll flex-1 space-y-5 overflow-y-auto p-5">
          {cargando && (
            <div className="py-12 text-center text-small text-muted">
              Cargando detalle completo del movimiento…
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-r-sm border-l-4 border-danger bg-page px-4 py-3 text-small font-medium text-danger"
            >
              ⚠ {error}
            </div>
          )}

          {/* MODO 1: DOCUMENTO ERP COMPLETO */}
          {!cargando && doc && (
            <>
              {/* 4 KPIs del documento */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-sm border border-subtle bg-page px-3.5 py-2.5">
                  <p className="text-[11px] text-muted">Total unidades</p>
                  <p className="mt-0.5 text-h2 font-bold tabular-nums text-heading">
                    {doc.total_unidades.toLocaleString("es-VE")}
                  </p>
                  <p className="text-[11px] text-muted">{doc.lineas.length} línea(s)</p>
                </div>
                <div className="rounded-sm border border-subtle bg-page px-3.5 py-2.5">
                  <p className="text-[11px] text-muted">Pendiente en tránsito</p>
                  <p
                    className={`mt-0.5 text-h2 font-bold tabular-nums ${
                      doc.unidades_pendientes_transito > 0 ? "text-warning" : "text-success"
                    }`}
                  >
                    {doc.unidades_pendientes_transito.toLocaleString("es-VE")}
                  </p>
                  <p className="text-[11px] tabular-nums text-muted">
                    {doc.horas_en_transito !== null ? `${doc.horas_en_transito.toFixed(1)} h en ruta` : "Conciliado"}
                  </p>
                </div>
                <div className="rounded-sm border border-subtle bg-page px-3.5 py-2.5">
                  <p className="text-[11px] text-muted">Valorización USD</p>
                  <p className="mt-0.5 text-h2 font-bold tabular-nums text-heading">
                    {fmtUsd(doc.valor_total_usd)}
                  </p>
                  <p className="text-[11px] tabular-nums text-muted">
                    BCV: Bs. {Number(doc.tasa_bcv).toFixed(2)}
                  </p>
                </div>
                <div className="rounded-sm border border-subtle bg-page px-3.5 py-2.5">
                  <p className="text-[11px] text-muted">Valorización Bs.</p>
                  <p className="mt-0.5 text-body font-bold tabular-nums text-heading">
                    {fmtBs(doc.valor_total_bs)}
                  </p>
                  <p className="text-[11px] text-muted">Al momento del asiento</p>
                </div>
              </div>

              {/* Ruta y Trazabilidad */}
              <div className="grid grid-cols-1 gap-3 rounded-sm border border-subtle bg-page/60 p-4 text-small sm:grid-cols-2">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Almacén origen</p>
                  <p className="mt-0.5 font-semibold text-heading">{doc.almacen_origen_nombre}</p>
                  <p className="font-mono text-[11px] text-muted">{doc.almacen_origen_codigo}</p>
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Almacén destino</p>
                  <p className="mt-0.5 font-semibold text-heading">{doc.almacen_destino_nombre}</p>
                  <p className="font-mono text-[11px] text-muted">{doc.almacen_destino_codigo}</p>
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Referencia / Guía / Factura</p>
                  <p className="mt-0.5 font-mono text-heading">{doc.referencia_externa ?? "—"}</p>
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Creado / Despachado por</p>
                  <p className="mt-0.5 text-heading">
                    {doc.validado_por_nombre ?? doc.creado_por_nombre}
                    {doc.fecha_despacho && (
                      <span className="ml-1.5 tabular-nums text-muted">· {formatFecha(doc.fecha_despacho)}</span>
                    )}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Recepción física</p>
                  <p className="mt-0.5 text-heading">
                    {doc.recibido_por_nombre
                      ? `${doc.recibido_por_nombre}${doc.fecha_recepcion ? ` · ${formatFecha(doc.fecha_recepcion)}` : ""}`
                      : doc.estado === "en_transito"
                        ? "Pendiente de confirmación en destino"
                        : "—"}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Motivo / Observaciones</p>
                  <p className="mt-0.5 text-body">{doc.motivo ?? "Sin observaciones"}</p>
                </div>
              </div>

              {/* Tabla de líneas del documento */}
              <div>
                <h3 className="mb-2 text-small font-bold uppercase tracking-wide text-muted">
                  Detalle de productos ({doc.lineas.length})
                </h3>
                <div className="overflow-x-auto rounded-sm border border-subtle">
                  <table className="w-full text-left text-small">
                    <thead className="border-b border-subtle bg-page text-[11px] font-semibold uppercase tracking-wide text-muted">
                      <tr>
                        <th className="px-3.5 py-2.5">Producto / Lote</th>
                        <th className="px-3 py-2.5 text-right">Enviado</th>
                        <th className="px-3 py-2.5 text-right">Recibido</th>
                        <th className="px-3 py-2.5 text-right">Merma</th>
                        <th className="px-3 py-2.5 text-right">Pendiente</th>
                        <th className="px-3 py-2.5 text-right">Costo USD</th>
                        <th className="px-3.5 py-2.5 text-right">Total USD</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-subtle">
                      {doc.lineas.map((ln) => (
                        <tr key={ln.id}>
                          <td className="px-3.5 py-2.5">
                            <p className="font-semibold text-heading">{ln.producto_nombre}</p>
                            <p className="text-[11px] text-muted">
                              Lote {ln.lote}
                              {ln.fecha_vencimiento ? ` · Vence ${ln.fecha_vencimiento}` : ""}
                              {ln.notas ? ` · ${ln.notas}` : ""}
                            </p>
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-heading">
                            {ln.cantidad_enviada}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-success">
                            {ln.cantidad_recibida}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-danger">
                            {ln.cantidad_merma_transito}
                          </td>
                          <td
                            className={`px-3 py-2.5 text-right font-semibold tabular-nums ${
                              ln.cantidad_pendiente_transito > 0 ? "text-warning" : "text-muted"
                            }`}
                          >
                            {ln.cantidad_pendiente_transito}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-body">
                            {fmtUsd(ln.costo_unitario_usd)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-semibold tabular-nums text-heading">
                            {fmtUsd(ln.valor_total_usd)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Asientos contables de doble partida (Kardex) */}
              {asientos.length > 0 && (
                <div>
                  <h3 className="mb-2 text-small font-bold uppercase tracking-wide text-muted">
                    Asientos en Kardex Inmutable ({asientos.length})
                  </h3>
                  <div className="overflow-x-auto rounded-sm border border-subtle">
                    <table className="w-full text-left text-small">
                      <thead className="border-b border-subtle bg-page text-[11px] font-semibold uppercase tracking-wide text-muted">
                        <tr>
                          <th className="px-3 py-2">Cód.</th>
                          <th className="px-3 py-2">Producto</th>
                          <th className="px-3 py-2">Origen (Antes → Después)</th>
                          <th className="px-3 py-2">Destino (Antes → Después)</th>
                          <th className="px-3 py-2 text-right">Cant.</th>
                          <th className="px-3 py-2 text-right">Fecha</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-subtle">
                        {asientos.map((m) => {
                          const hl = highlightMovimientoId === m.id;
                          return (
                            <tr key={m.id} className={hl ? "bg-primary/10" : ""}>
                              <td className="px-3 py-2">
                                <span className="rounded-sm border border-subtle bg-page px-1.5 py-0.5 font-mono text-[11px] font-semibold text-heading">
                                  {m.codigo_movimiento ?? m.tipo}
                                </span>
                              </td>
                              <td className="px-3 py-2">
                                <p className="font-semibold text-heading">{m.producto_nombre}</p>
                                <p className="text-[11px] text-muted">Lote {m.lote}</p>
                              </td>
                              <td className="px-3 py-2">
                                <p className="text-body">{m.almacen_origen_nombre ?? "—"}</p>
                                {m.stock_origen_antes !== null && (
                                  <p className="font-mono text-[11px] tabular-nums text-muted">
                                    {m.stock_origen_antes} → {m.stock_origen_despues}
                                  </p>
                                )}
                              </td>
                              <td className="px-3 py-2">
                                <p className="text-body">{m.almacen_destino_nombre ?? "—"}</p>
                                {m.stock_destino_antes !== null && (
                                  <p className="font-mono text-[11px] tabular-nums text-success">
                                    {m.stock_destino_antes} → {m.stock_destino_despues}
                                  </p>
                                )}
                              </td>
                              <td className="px-3 py-2 text-right font-semibold tabular-nums text-heading">
                                {m.cantidad}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2 text-right text-[11px] tabular-nums text-muted">
                                {formatFecha(m.created_at)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}

          {/* MODO 2: ASIENTO HISTÓRICO INDIVIDUAL (sin documento ERP) */}
          {!cargando && !doc && kardexFallback && (
            <div className="grid grid-cols-1 gap-3 rounded-sm border border-subtle bg-page/60 p-4 text-small sm:grid-cols-2">
              <div>
                <p className="text-[11px] font-semibold uppercase text-muted">Producto</p>
                <p className="mt-0.5 font-semibold text-heading">{kardexFallback.producto_nombre}</p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase text-muted">Sede</p>
                <p className="mt-0.5 font-semibold text-heading">{kardexFallback.sede_nombre ?? "—"}</p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase text-muted">Tipo / Cantidad</p>
                <p className="mt-0.5 font-semibold text-heading">
                  {kardexFallback.tipo.toUpperCase()} · {kardexFallback.cantidad} u. (Lote {kardexFallback.lote})
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase text-muted">Registrado por</p>
                <p className="mt-0.5 text-heading">
                  {kardexFallback.empleado_nombre} · {formatFecha(kardexFallback.created_at)}
                </p>
              </div>
              <div className="sm:col-span-2">
                <p className="text-[11px] font-semibold uppercase text-muted">Motivo / Referencia</p>
                <p className="mt-0.5 text-body">
                  {kardexFallback.motivo ?? kardexFallback.referencia ?? "Registro histórico previo al motor ERP"}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Pie con acciones contextuales */}
        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-subtle bg-page/60 px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-2">
            {doc && (
              <button
                type="button"
                disabled={descargandoPdf}
                onClick={() => void handleActaPdf()}
                className="press-tactile h-9 rounded-sm border border-subtle bg-surface px-3.5 text-small font-semibold text-heading hover:border-primary disabled:opacity-50"
              >
                {descargandoPdf ? "Generando Acta…" : "Descargar Acta PDF"}
              </button>
            )}
            {doc && doc.estado === "borrador" && puedeOperar && onValidar && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onValidar(doc);
                }}
                className="press-tactile btn-primary-dark h-9 rounded-sm bg-primary px-3.5 text-small font-semibold text-inverse hover:bg-secondary"
              >
                Validar documento
              </button>
            )}
            {doc && doc.estado === "en_transito" && puedeOperar && onRecibir && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onRecibir(doc);
                }}
                className="press-tactile btn-primary-dark h-9 rounded-sm bg-primary px-3.5 text-small font-semibold text-inverse hover:bg-secondary"
              >
                Confirmar recepción
              </button>
            )}
            {doc &&
              puedeReversar &&
              (doc.estado === "validado" || doc.estado === "en_transito") &&
              doc.tipo_operacion !== "reverso" &&
              onReversar && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onReversar(doc);
                  }}
                  className="press-tactile h-9 rounded-sm border border-danger/40 bg-surface px-3.5 text-small font-semibold text-danger hover:bg-danger/10"
                >
                  Reversar 102
                </button>
              )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="press-tactile h-9 rounded-sm border border-subtle bg-surface px-4 text-small font-semibold text-heading hover:border-primary"
          >
            Cerrar
          </button>
        </footer>
        </div>
      </div>
    </ViewportPortal>
  );
}
