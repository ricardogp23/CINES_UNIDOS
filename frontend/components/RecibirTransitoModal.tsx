"use client";

import { useEffect, useState, type FormEvent } from "react";

import { ViewportPortal } from "@/components/ViewportPortal";
import { api, errorMessage } from "@/lib/api";
import type { DocumentoInventario } from "@/types";

interface RecibirTransitoModalProps {
  documento: DocumentoInventario | null;
  onClose: () => void;
  onSuccess: (doc: DocumentoInventario) => void;
}

interface ConteoRecibo {
  recibir: number;
  merma: number;
  notas: string;
}

export function RecibirTransitoModal({
  documento,
  onClose,
  onSuccess,
}: RecibirTransitoModalProps) {
  const [valores, setValores] = useState<Record<number, ConteoRecibo>>({});
  const [motivoDiferencia, setMotivoDiferencia] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!documento) return;
    const init: Record<number, ConteoRecibo> = {};
    for (const ln of documento.lineas) {
      init[ln.id] = {
        recibir: ln.cantidad_pendiente_transito,
        merma: 0,
        notas: "",
      };
    }
    setValores(init);
    setMotivoDiferencia("");
    setError(null);
  }, [documento]);

  if (!documento) return null;

  const lineasPendientes = documento.lineas.filter((l) => l.cantidad_pendiente_transito > 0);
  const hayMerma = Object.values(valores).some((v) => v.merma > 0);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!documento) return;
    setError(null);
    if (hayMerma && motivoDiferencia.trim().length < 3) {
      setError("Indique el motivo de la merma o faltante detectado en la recepción.");
      return;
    }

    setEnviando(true);
    try {
      const res = await api.recibirTransito(documento.id, {
        motivo_diferencia: motivoDiferencia.trim() || null,
        lineas: lineasPendientes.map((ln) => {
          const v = valores[ln.id] ?? { recibir: 0, merma: 0, notas: "" };
          return {
            linea_id: ln.id,
            cantidad_recibida: Math.max(0, Number(v.recibir) || 0),
            cantidad_merma: Math.max(0, Number(v.merma) || 0),
            notas: v.notas.trim() || null,
          };
        }),
      });
      onSuccess(res);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <ViewportPortal>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-recibo-title"
        className="backdrop-enter fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-overlay px-3 pb-6 pt-5 backdrop-blur-[2px] sm:px-5 sm:pt-8"
      >
        <div className="reveal-panel flex max-h-[calc(100dvh-3.5rem)] w-full max-w-3xl flex-col overflow-hidden rounded-md border border-subtle bg-surface shadow-float">
        <div className="flex items-center justify-between border-b border-subtle px-5 py-4">
          <div>
            <h2 id="modal-recibo-title" className="text-h2 text-heading">
              Recepción física de tránsito — {documento.correlativo}
            </h2>
            <p className="mt-0.5 text-small text-muted">
              {documento.almacen_origen_nombre} → <strong className="text-heading">{documento.almacen_destino_nombre}</strong>
            </p>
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

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-hidden">
          <div className="sidebar-scroll flex-1 space-y-4 overflow-y-auto p-5">
            {error && (
              <div
                role="alert"
                className="rounded-r-sm border-l-4 border-danger bg-page px-3.5 py-2.5 text-small font-medium text-danger"
              >
                ⚠ {error}
              </div>
            )}

            <div className="rounded-sm border border-subtle bg-page/60 px-3.5 py-2.5 text-small text-muted">
              Verifique el conteo físico al llegar la mercancía. Puede registrar una{" "}
              <strong className="text-heading">recepción parcial</strong> (el remanente continúa en{" "}
              <code>TRN-CIRCUITO</code>) o declarar <strong className="text-heading">merma en ruta</strong>{" "}
              (genera asiento 551 automático).
            </div>

            <div className="overflow-x-auto rounded-sm border border-subtle">
              <table className="w-full text-left text-small">
                <thead className="sticky top-0 z-10 border-b border-subtle bg-thead text-small font-medium text-thead-text">
                  <tr>
                    <th className="px-3 py-2.5">Producto / Lote</th>
                    <th className="px-3 py-2.5 text-right">Pendiente</th>
                    <th className="px-3 py-2.5 text-right">Recibir bien</th>
                    <th className="px-3 py-2.5 text-right">Merma ruta</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-subtle">
                  {lineasPendientes.map((ln) => {
                    const v = valores[ln.id] ?? { recibir: ln.cantidad_pendiente_transito, merma: 0, notas: "" };
                    return (
                      <tr key={ln.id}>
                        <td className="px-3 py-2.5">
                          <p className="font-semibold text-heading">{ln.producto_nombre}</p>
                          <p className="text-[11px] text-muted">
                            Lote {ln.lote} · Costo ${Number(ln.costo_unitario_usd).toFixed(2)}
                          </p>
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-warning">
                          {ln.cantidad_pendiente_transito}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <input
                            type="number"
                            min={0}
                            max={ln.cantidad_pendiente_transito}
                            value={v.recibir}
                            onChange={(e) =>
                              setValores((prev) => ({
                                ...prev,
                                [ln.id]: { ...v, recibir: Number(e.target.value) },
                              }))
                            }
                            className="login-input-themed h-9 w-24 rounded-sm border border-subtle bg-surface px-2 text-right tabular-nums text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
                          />
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <input
                            type="number"
                            min={0}
                            max={ln.cantidad_pendiente_transito}
                            value={v.merma}
                            onChange={(e) =>
                              setValores((prev) => ({
                                ...prev,
                                [ln.id]: { ...v, merma: Number(e.target.value) },
                              }))
                            }
                            className="login-input-themed h-9 w-24 rounded-sm border border-subtle bg-surface px-2 text-right tabular-nums text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {hayMerma && (
              <div>
                <label className="mb-1 block text-small font-semibold text-heading">
                  Motivo de la merma / diferencia en tránsito <span className="text-danger">*</span>
                </label>
                <input
                  type="text"
                  value={motivoDiferencia}
                  onChange={(e) => setMotivoDiferencia(e.target.value)}
                  required
                  placeholder="Ej. Cajas dañadas durante el traslado entre sedes…"
                  className="login-input-themed h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-small text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
                />
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-subtle bg-page/50 px-5 py-3.5">
            <button
              type="button"
              onClick={onClose}
              className="press-tactile h-10 rounded-sm border border-subtle bg-surface px-4 text-small font-semibold text-heading hover:border-primary"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={enviando}
              className="press-tactile btn-primary-dark h-10 rounded-sm bg-primary px-5 text-small font-semibold text-inverse hover:bg-secondary disabled:opacity-50"
            >
              {enviando ? "Confirmando…" : "Confirmar recepción física"}
            </button>
          </div>
        </form>
        </div>
      </div>
    </ViewportPortal>
  );
}
