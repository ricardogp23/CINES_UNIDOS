"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";

import { ViewportPortal } from "@/components/ViewportPortal";
import { api, errorMessage } from "@/lib/api";
import type {
  Almacen,
  DocumentoInventario,
  Producto,
  StockAlmacenItem,
  TipoOperacionInventario,
} from "@/types";

interface OperacionInventarioModalProps {
  open: boolean;
  almacenes: Almacen[];
  sedeActivaId: number | null;
  initialTipo?: TipoOperacionInventario;
  initialProductoId?: number | null;
  initialDestinoSedeId?: number | null;
  onClose: () => void;
  onSuccess: (doc: DocumentoInventario) => void;
}

interface LineaDraft {
  uid: number;
  productoId: number | "";
  cantidad: number;
  lote: string;
  fechaVencimiento: string;
  costoUnitario: string;
}

const TIPOS_OP: { value: TipoOperacionInventario; label: string; desc: string }[] = [
  {
    value: "recepcion",
    label: "101 · Recepción de proveedor (Solo Depósito Principal)",
    desc: "Ingresa mercancía externa exclusivamente al Depósito Principal de la sede.",
  },
  {
    value: "traslado_interno",
    label: "311 / 313 · Traslado interno en sede (Depósito ↔ Barra / Cuarto Frío)",
    desc: "Abastece Barra Caramelería o Cuarto Frío desde el Depósito Principal de la misma sede.",
  },
  {
    value: "transferencia_sede",
    label: "303 · Transferencia entre sedes (Depósito → Tránsito → Depósito)",
    desc: "Envía mercancía entre Depósitos Principales de dos sedes con control en tránsito.",
  },
  {
    value: "salida_pos",
    label: "261 · Salida / Despacho POS (Barra / Cuarto Frío)",
    desc: "Descuenta stock operativo desde Barra Caramelería o Cuarto Frío.",
  },
  {
    value: "consumo_interno",
    label: "201 · Consumo interno",
    desc: "Salidas por personal, cortesías o eventos internos desde cualquier almacén físico.",
  },
  {
    value: "merma",
    label: "551 · Merma / Daño / Vencimiento",
    desc: "Descargo de producto dañado o vencido (motivo obligatorio).",
  },
];

export function OperacionInventarioModal({
  open,
  almacenes,
  sedeActivaId,
  initialTipo,
  initialProductoId,
  initialDestinoSedeId,
  onClose,
  onSuccess,
}: OperacionInventarioModalProps) {
  const almacenesFisicos = useMemo(
    () => almacenes.filter((a) => !a.es_virtual && !a.es_transito && a.activo),
    [almacenes],
  );

  const [tipo, setTipo] = useState<TipoOperacionInventario>(initialTipo ?? "traslado_interno");
  const [almacenOrigenId, setAlmacenOrigenId] = useState<number | "">("");
  const [almacenDestinoId, setAlmacenDestinoId] = useState<number | "">("");
  const [usarTransito, setUsarTransito] = useState(false);
  const [referencia, setReferencia] = useState("");
  const [motivo, setMotivo] = useState("");
  const [lineas, setLineas] = useState<LineaDraft[]>([
    { uid: 1, productoId: "", cantidad: 1, lote: "GENERAL", fechaVencimiento: "", costoUnitario: "" },
  ]);

  const [productosCatalogo, setProductosCatalogo] = useState<Producto[]>([]);
  const [stockOrigenMap, setStockOrigenMap] = useState<Map<number, number>>(new Map());
  const [cargandoProductos, setCargandoProductos] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const necesitaOrigen = tipo !== "recepcion";
  const necesitaDestino =
    tipo === "recepcion" || tipo === "traslado_interno" || tipo === "transferencia_sede";
  const soportaTransito = tipo === "traslado_interno" || tipo === "transferencia_sede";

  // Sincronizar initialTipo al abrir
  useEffect(() => {
    if (open && initialTipo) {
      setTipo(initialTipo);
    }
  }, [open, initialTipo]);

  // Almacenes válidos de origen según regla operativa estricta
  const origenesDisponibles = useMemo(() => {
    if (tipo === "transferencia_sede") {
      return almacenesFisicos.filter((a) => a.tipo === "deposito");
    }
    if (tipo === "salida_pos") {
      return almacenesFisicos.filter((a) => a.tipo === "carameleria" || a.tipo === "cuarto_frio");
    }
    return almacenesFisicos;
  }, [almacenesFisicos, tipo]);

  const almacenOrigenObj = useMemo(
    () => almacenesFisicos.find((a) => a.id === almacenOrigenId) ?? null,
    [almacenesFisicos, almacenOrigenId],
  );
  const almacenDestinoObj = useMemo(
    () => almacenesFisicos.find((a) => a.id === almacenDestinoId) ?? null,
    [almacenesFisicos, almacenDestinoId],
  );

  // Almacenes válidos de destino según regla operativa estricta
  const destinosDisponibles = useMemo(() => {
    if (tipo === "recepcion") {
      return almacenesFisicos.filter((a) => a.tipo === "deposito");
    }
    if (!almacenOrigenObj) return [];
    if (tipo === "traslado_interno") {
      return almacenesFisicos.filter(
        (a) => a.cine_id === almacenOrigenObj.cine_id && a.id !== almacenOrigenObj.id,
      );
    }
    if (tipo === "transferencia_sede") {
      return almacenesFisicos.filter(
        (a) => a.tipo === "deposito" && a.cine_id !== almacenOrigenObj.cine_id,
      );
    }
    return [];
  }, [almacenesFisicos, almacenOrigenObj, tipo]);

  // Inicializar almacenes por defecto al abrir o cambiar tipo
  useEffect(() => {
    if (!open) return;
    setError(null);
    setUsarTransito(tipo === "transferencia_sede");

    const deSede = sedeActivaId
      ? almacenesFisicos.filter((a) => a.cine_id === sedeActivaId)
      : almacenesFisicos;
    const dep = deSede.find((a) => a.tipo === "deposito") ?? almacenesFisicos.find((a) => a.tipo === "deposito") ?? null;
    const car = deSede.find((a) => a.tipo === "carameleria" && a.id !== dep?.id) ?? null;

    if (tipo === "recepcion") {
      setAlmacenOrigenId("");
      setAlmacenDestinoId(dep?.id ?? "");
    } else if (tipo === "traslado_interno") {
      setAlmacenOrigenId(dep?.id ?? "");
      setAlmacenDestinoId(car?.id ?? "");
    } else if (tipo === "transferencia_sede") {
      if (initialDestinoSedeId) {
        const destDep = almacenesFisicos.find(
          (a) => a.tipo === "deposito" && a.cine_id === initialDestinoSedeId,
        );
        const origDep = almacenesFisicos.find(
          (a) => a.tipo === "deposito" && a.cine_id !== initialDestinoSedeId && a.total_unidades > 0,
        );
        setAlmacenOrigenId(origDep?.id ?? dep?.id ?? "");
        setAlmacenDestinoId(destDep?.id ?? "");
      } else {
        setAlmacenOrigenId(dep?.id ?? "");
        const otraSede = almacenesFisicos.find(
          (a) => a.tipo === "deposito" && a.cine_id !== dep?.cine_id,
        );
        setAlmacenDestinoId(otraSede?.id ?? "");
      }
    } else if (tipo === "salida_pos") {
      setAlmacenOrigenId(car?.id ?? origenesDisponibles[0]?.id ?? "");
      setAlmacenDestinoId("");
    } else {
      setAlmacenOrigenId(dep?.id ?? car?.id ?? "");
      setAlmacenDestinoId("");
    }
  }, [open, tipo, sedeActivaId, initialDestinoSedeId, almacenesFisicos, origenesDisponibles]);

  // Cargar productos de la sede activa del almacén principal + existencias del almacén origen
  const sedeDeProductos = necesitaOrigen
    ? almacenOrigenObj?.cine_id ?? null
    : almacenDestinoObj?.cine_id ?? null;

  useEffect(() => {
    if (!open || !sedeDeProductos) {
      setProductosCatalogo([]);
      setStockOrigenMap(new Map());
      return;
    }
    let activo = true;
    setCargandoProductos(true);
    Promise.all([
      api.getProductos({ cineId: sedeDeProductos }),
      necesitaOrigen && almacenOrigenId
        ? api.listarExistenciasAlmacen({
            almacenId: Number(almacenOrigenId),
            soloConStock: true,
            incluirTransito: false,
            limit: 500,
          })
        : Promise.resolve({ items: [] as StockAlmacenItem[], total: 0, limit: 500, offset: 0 }),
    ])
      .then(([resProd, resStock]) => {
        if (!activo) return;
        setProductosCatalogo(resProd.items);
        const map = new Map<number, number>();
        for (const s of resStock.items) {
          map.set(s.producto_id, (map.get(s.producto_id) ?? 0) + s.cantidad_disponible);
        }
        setStockOrigenMap(map);

        if (initialProductoId && resProd.items.some((p) => p.id === initialProductoId)) {
          const pMatch = resProd.items.find((p) => p.id === initialProductoId);
          setLineas([
            {
              uid: Date.now(),
              productoId: initialProductoId,
              cantidad: 1,
              lote: "GENERAL",
              fechaVencimiento: "",
              costoUnitario: tipo === "recepcion" && pMatch ? String(pMatch.precio) : "",
            },
          ]);
        }
      })
      .catch(() => {
        if (!activo) return;
        setProductosCatalogo([]);
      })
      .finally(() => {
        if (activo) setCargandoProductos(false);
      });
    return () => {
      activo = false;
    };
  }, [open, sedeDeProductos, necesitaOrigen, almacenOrigenId, initialProductoId, tipo]);

  if (!open) return null;

  function addLinea() {
    setLineas((prev) => [
      ...prev,
      {
        uid: Date.now() + prev.length,
        productoId: "",
        cantidad: 1,
        lote: "GENERAL",
        fechaVencimiento: "",
        costoUnitario: "",
      },
    ]);
  }

  function updateLinea(uid: number, patch: Partial<LineaDraft>) {
    setLineas((prev) => prev.map((l) => (l.uid === uid ? { ...l, ...patch } : l)));
  }

  function removeLinea(uid: number) {
    setLineas((prev) => (prev.length > 1 ? prev.filter((l) => l.uid !== uid) : prev));
  }

  async function enviar(event: FormEvent, validarInmediatamente: boolean) {
    event.preventDefault();
    setError(null);

    const validas = lineas.filter((l) => l.productoId !== "" && l.cantidad > 0);
    if (validas.length === 0) {
      setError("Agregue al menos un producto con cantidad mayor a 0.");
      return;
    }
    if (tipo === "merma" && motivo.trim().length < 3) {
      setError("Las mermas requieren especificar un motivo.");
      return;
    }

    setEnviando(true);
    try {
      const doc = await api.crearDocumentoInventario({
        tipo_operacion: tipo,
        almacen_origen_id: necesitaOrigen && almacenOrigenId ? Number(almacenOrigenId) : null,
        almacen_destino_id: necesitaDestino && almacenDestinoId ? Number(almacenDestinoId) : null,
        usar_transito: soportaTransito ? usarTransito : false,
        referencia_externa: referencia.trim() || null,
        motivo: motivo.trim() || null,
        validar_inmediatamente: validarInmediatamente,
        lineas: validas.map((l) => ({
          producto_id: Number(l.productoId),
          cantidad: Number(l.cantidad),
          lote: l.lote.trim() || "GENERAL",
          fecha_vencimiento: l.fechaVencimiento || null,
          costo_unitario_usd:
            l.costoUnitario.trim() !== "" ? Number(l.costoUnitario) : null,
        })),
      });
      onSuccess(doc);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setEnviando(false);
    }
  }

  const tipoMeta = TIPOS_OP.find((t) => t.value === tipo) ?? TIPOS_OP[0]!;

  return (
    <ViewportPortal>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-op-inv-title"
        className="backdrop-enter fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-overlay px-3 pb-6 pt-5 backdrop-blur-[2px] sm:px-5 sm:pt-7"
      >
        <div className="reveal-panel flex max-h-[calc(100dvh-3.5rem)] w-full max-w-4xl flex-col overflow-hidden rounded-md border border-subtle bg-surface shadow-float">
        <div className="flex items-center justify-between border-b border-subtle px-5 py-4">
          <div>
            <h2 id="modal-op-inv-title" className="text-h2 text-heading">
              Nueva operación de inventario ERP
            </h2>
            <p className="mt-0.5 text-small text-muted">{tipoMeta.desc}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="press-tactile rounded-sm px-2.5 py-1 text-body text-muted hover:bg-page hover:text-heading"
          >
            ✕
          </button>
        </div>

        <form onSubmit={(e) => void enviar(e, true)} className="flex flex-1 flex-col overflow-hidden">
          <div className="sidebar-scroll flex-1 space-y-4 overflow-y-auto p-5">
            {error && (
              <div
                role="alert"
                className="rounded-r-sm border-l-4 border-danger bg-page px-3.5 py-2.5 text-small font-medium text-danger"
              >
                ⚠ {error}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-3">
                <label className="mb-1 block text-small font-semibold text-heading">
                  Tipo de operación (Código SAP)
                </label>
                <select
                  value={tipo}
                  onChange={(e) => setTipo(e.target.value as TipoOperacionInventario)}
                  className="login-input-themed h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-body text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
                >
                  {TIPOS_OP.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>

              {necesitaOrigen && (
                <div className={necesitaDestino ? "sm:col-span-1" : "sm:col-span-2"}>
                  <label className="mb-1 block text-small font-semibold text-heading">
                    Almacén origen
                  </label>
                  <select
                    value={almacenOrigenId}
                    onChange={(e) => {
                      const nextId = e.target.value ? Number(e.target.value) : "";
                      setAlmacenOrigenId(nextId);
                      setLineas([
                        { uid: Date.now(), productoId: "", cantidad: 1, lote: "GENERAL", fechaVencimiento: "", costoUnitario: "" },
                      ]);
                    }}
                    required
                    className="login-input-themed h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-small text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
                  >
                    <option value="">Seleccione origen…</option>
                    {origenesDisponibles.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.codigo} · {a.nombre} ({a.total_unidades} u.)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {necesitaDestino && (
                <div className={necesitaOrigen ? "sm:col-span-1" : "sm:col-span-2"}>
                  <label className="mb-1 block text-small font-semibold text-heading">
                    Almacén destino
                  </label>
                  <select
                    value={almacenDestinoId}
                    onChange={(e) => setAlmacenDestinoId(e.target.value ? Number(e.target.value) : "")}
                    required
                    className="login-input-themed h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-small text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
                  >
                    <option value="">Seleccione destino…</option>
                    {destinosDisponibles.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.codigo} · {a.nombre}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="mb-1 block text-small font-semibold text-heading">
                  N° Factura / Guía / Ref.
                </label>
                <input
                  type="text"
                  value={referencia}
                  onChange={(e) => setReferencia(e.target.value)}
                  placeholder="Ej. FAC-00482 / GUIA-19"
                  className="login-input-themed h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-small text-heading placeholder:text-muted focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
                />
              </div>
            </div>

            {soportaTransito && (
              <label className="flex cursor-pointer items-start gap-2.5 rounded-sm border border-subtle bg-page/70 px-3.5 py-2.5 text-small">
                <input
                  type="checkbox"
                  checked={usarTransito}
                  onChange={(e) => setUsarTransito(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-primary"
                />
                <span>
                  <strong className="text-heading">
                    Controlar en Inventario en Tránsito (2 pasos: Despacho → Recepción)
                  </strong>
                  <span className="mt-0.5 block text-muted">
                    El stock sale del origen y permanece contabilizado y valorizado en{" "}
                    <code>TRN-CIRCUITO</code> hasta que el receptor confirme el conteo físico en destino.
                  </span>
                </span>
              </label>
            )}

            <div>
              <label className="mb-1 block text-small font-semibold text-heading">
                Motivo / Observaciones {tipo === "merma" && <span className="text-danger">*</span>}
              </label>
              <input
                type="text"
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                required={tipo === "merma"}
                placeholder={
                  tipo === "merma"
                    ? "Indique causa obligatoria (ej. empaque roto, lote vencido)…"
                    : "Detalle operativo opcional…"
                }
                className="login-input-themed h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-small text-heading placeholder:text-muted focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              />
            </div>

            <div className="rounded-sm border border-subtle">
              <div className="flex items-center justify-between border-b border-subtle bg-page px-3.5 py-2.5">
                <span className="text-small font-semibold text-heading">
                  Productos del documento ({lineas.length})
                  {cargandoProductos && <span className="ml-2 font-normal text-muted">Cargando catálogo…</span>}
                </span>
                <button
                  type="button"
                  onClick={addLinea}
                  className="press-tactile rounded-sm border border-subtle bg-surface px-2.5 py-1 text-small font-semibold text-heading hover:border-primary hover:text-primary-ink"
                >
                  + Agregar línea
                </button>
              </div>

              <div className="divide-y divide-subtle">
                {lineas.map((ln) => {
                  const prodSel = productosCatalogo.find((p) => p.id === ln.productoId);
                  const dispOrigen = ln.productoId ? stockOrigenMap.get(Number(ln.productoId)) ?? 0 : null;
                  return (
                    <div key={ln.uid} className="grid grid-cols-12 items-end gap-2 p-3">
                      <div className="col-span-12 sm:col-span-5">
                        <label className="mb-1 block text-[11px] font-medium text-muted">
                          Producto {necesitaOrigen && dispOrigen !== null ? `(Disp. origen: ${dispOrigen})` : ""}
                        </label>
                        <select
                          value={ln.productoId}
                          onChange={(e) => {
                            const pid = e.target.value ? Number(e.target.value) : "";
                            const p = productosCatalogo.find((x) => x.id === pid);
                            updateLinea(ln.uid, {
                              productoId: pid,
                              costoUnitario: tipo === "recepcion" && p ? String(p.precio) : "",
                            });
                          }}
                          required
                          className="login-input-themed h-9 w-full rounded-sm border border-subtle bg-surface px-2.5 text-small text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
                        >
                          <option value="">Seleccione producto…</option>
                          {productosCatalogo.map((p) => {
                            const disp = stockOrigenMap.get(p.id) ?? 0;
                            if (necesitaOrigen && disp <= 0) return null;
                            return (
                              <option key={p.id} value={p.id}>
                                {p.nombre} {necesitaOrigen ? `(${disp} disp.)` : `($${p.precio})`}
                              </option>
                            );
                          })}
                        </select>
                      </div>

                      <div className="col-span-4 sm:col-span-2">
                        <label className="mb-1 block text-[11px] font-medium text-muted">Cantidad</label>
                        <input
                          type="number"
                          min={1}
                          max={necesitaOrigen && dispOrigen !== null ? Math.max(dispOrigen, 1) : undefined}
                          value={ln.cantidad}
                          onChange={(e) => updateLinea(ln.uid, { cantidad: Number(e.target.value) })}
                          required
                          className="login-input-themed h-9 w-full rounded-sm border border-subtle bg-surface px-2.5 text-right text-small tabular-nums text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
                        />
                      </div>

                      <div className="col-span-4 sm:col-span-2">
                        <label className="mb-1 block text-[11px] font-medium text-muted">Lote</label>
                        <input
                          type="text"
                          value={ln.lote}
                          onChange={(e) => updateLinea(ln.uid, { lote: e.target.value })}
                          placeholder="GENERAL"
                          className="login-input-themed h-9 w-full rounded-sm border border-subtle bg-surface px-2.5 text-small uppercase text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
                        />
                      </div>

                      <div className="col-span-3 sm:col-span-2">
                        <label className="mb-1 block text-[11px] font-medium text-muted">
                          {tipo === "recepcion" ? "Costo USD" : "Vencimiento"}
                        </label>
                        {tipo === "recepcion" ? (
                          <input
                            type="number"
                            step="0.01"
                            min={0}
                            value={ln.costoUnitario}
                            onChange={(e) => updateLinea(ln.uid, { costoUnitario: e.target.value })}
                            placeholder={prodSel ? String(prodSel.precio) : "0.00"}
                            className="login-input-themed h-9 w-full rounded-sm border border-subtle bg-surface px-2.5 text-right text-small tabular-nums text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
                          />
                        ) : (
                          <input
                            type="date"
                            value={ln.fechaVencimiento}
                            onChange={(e) => updateLinea(ln.uid, { fechaVencimiento: e.target.value })}
                            className="login-input-themed h-9 w-full rounded-sm border border-subtle bg-surface px-2 text-small text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
                          />
                        )}
                      </div>

                      <div className="col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() => removeLinea(ln.uid)}
                          disabled={lineas.length <= 1}
                          aria-label="Quitar línea"
                          className="press-tactile h-9 w-8 rounded-sm border border-subtle text-small text-muted hover:border-danger hover:text-danger disabled:opacity-40"
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-subtle bg-page/50 px-5 py-3.5">
            <button
              type="button"
              onClick={onClose}
              className="press-tactile h-10 rounded-sm border border-subtle bg-surface px-4 text-small font-semibold text-heading hover:border-primary"
            >
              Cancelar
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={enviando}
                onClick={(e) => void enviar(e, false)}
                className="press-tactile h-10 rounded-sm border border-subtle bg-surface px-4 text-small font-semibold text-heading hover:border-primary disabled:opacity-50"
              >
                Guardar borrador
              </button>
              <button
                type="submit"
                disabled={enviando}
                className="press-tactile btn-primary-dark h-10 rounded-sm bg-primary px-5 text-small font-semibold text-inverse hover:bg-secondary disabled:opacity-50"
              >
                {enviando
                  ? "Procesando…"
                  : soportaTransito && usarTransito
                    ? "Despachar a Tránsito"
                    : "Validar y Contabilizar"}
              </button>
            </div>
          </div>
        </form>
        </div>
      </div>
    </ViewportPortal>
  );
}
