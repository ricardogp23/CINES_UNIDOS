"use client";

import { useState, type ChangeEvent, type FormEvent } from "react";

import { Modal } from "@/components/Modal";
import { api, errorMessage } from "@/lib/api";
import type { IngestaPOSResponse, RegistroVentaPOSItem } from "@/types";

interface ModalIngestaPOSProps {
  open: boolean;
  onClose: () => void;
}

const EJEMPLO_JSON = JSON.stringify(
  [
    {
      external_id: "POS-2026-0001",
      fecha: "2026-12-01T14:00:00Z",
      monto: 17.0,
      producto_sku: "COT-GDE-01",
      cine_id: 1,
    },
  ],
  null,
  2,
);

export function ModalIngestaPOS({ open, onClose }: ModalIngestaPOSProps) {
  const [jsonTexto, setJsonTexto] = useState(EJEMPLO_JSON);
  const [resumen, setResumen] = useState<IngestaPOSResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  function handleFileUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setJsonTexto(reader.result);
        setError(null);
        setResumen(null);
      }
    };
    reader.readAsText(file);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setResumen(null);

    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonTexto);
    } catch {
      setError("El contenido no es un JSON válido.");
      return;
    }

    if (!Array.isArray(parsed) || parsed.length === 0) {
      setError("Debe proporcionar un arreglo JSON con al menos un registro de venta POS.");
      return;
    }

    setEnviando(true);
    try {
      const resp = await api.ingestaPOS(parsed as RegistroVentaPOSItem[]);
      setResumen(resp);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal
      open={open}
      title="Ingesta de ventas POS"
      description="Operación idempotente: los external_id ya registrados se contabilizan como duplicados sin modificar stock."
      onClose={() => {
        if (!enviando) {
          setError(null);
          setResumen(null);
          onClose();
        }
      }}
    >
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        <div>
          <label htmlFor="pos-file" className="mb-1 block text-small font-semibold text-heading">
            Cargar archivo .json <span className="font-normal">(opcional)</span>
          </label>
          <input
            id="pos-file"
            type="file"
            accept=".json,application/json"
            onChange={handleFileUpload}
            className="w-full rounded-sm border border-subtle bg-surface px-3 py-1.5 text-small"
          />
        </div>

        <div>
          <label htmlFor="pos-json" className="mb-1 block text-small font-semibold text-heading">
            Payload JSON (RegistroVentaPOS[])
          </label>
          <textarea
            id="pos-json"
            value={jsonTexto}
            onChange={(event) => setJsonTexto(event.target.value)}
            rows={8}
            className="w-full resize-y rounded-sm border border-subtle bg-surface px-3 py-2 font-mono text-small"
          />
        </div>

        {error && (
          <p role="alert" className="border-l-4 border-danger bg-surface px-3 py-2 text-danger">
            <span aria-hidden="true">⚠ </span>
            {error}
          </p>
        )}

        {resumen && (
          <div
            role="status"
            className="grid grid-cols-3 gap-3 rounded-sm border border-subtle bg-page p-3 text-center"
          >
            <div>
              <p className="text-small text-body">Insertados</p>
              <p className="text-h2 tabular-nums text-success">{resumen.insertados}</p>
            </div>
            <div>
              <p className="text-small text-body">Duplicados</p>
              <p className="text-h2 tabular-nums text-warning">{resumen.duplicados}</p>
            </div>
            <div>
              <p className="text-small text-body">Errores</p>
              <p className="text-h2 tabular-nums text-danger">{resumen.errores}</p>
            </div>
          </div>
        )}

        <div className="flex justify-end gap-3 border-t border-subtle pt-4">
          <button
            type="button"
            onClick={onClose}
            disabled={enviando}
            className="rounded-sm border border-subtle px-4 py-2 font-semibold text-body hover:bg-page"
          >
            Cerrar
          </button>
          <button
            type="submit"
            disabled={enviando}
            className="rounded-sm bg-primary px-4 py-2 font-semibold text-inverse hover:bg-secondary disabled:cursor-wait disabled:opacity-60"
          >
            {enviando ? "Procesando…" : "Enviar ingesta POS"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
