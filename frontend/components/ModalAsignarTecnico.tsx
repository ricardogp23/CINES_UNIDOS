"use client";

import { useEffect, useState, type FormEvent } from "react";

import { Modal } from "@/components/Modal";
import { api, errorMessage } from "@/lib/api";
import type { Empleado, OrdenTrabajo } from "@/types";

interface ModalAsignarTecnicoProps {
  orden: OrdenTrabajo | null;
  tecnicos: Empleado[];
  onClose: () => void;
  onAssigned: (actualizada: OrdenTrabajo) => void;
}

export function ModalAsignarTecnico({
  orden,
  tecnicos,
  onClose,
  onAssigned,
}: ModalAsignarTecnicoProps) {
  const [tecnicoId, setTecnicoId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    setTecnicoId(orden?.tecnico_id ? String(orden.tecnico_id) : "");
    setError(null);
  }, [orden]);

  function handleClose() {
    if (enviando) return;
    onClose();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!orden) return;
    if (!tecnicoId) {
      setError("Seleccione un técnico disponible.");
      return;
    }

    setEnviando(true);
    setError(null);
    try {
      const actualizada = await api.asignarTecnico(orden.id, Number(tecnicoId));
      onAssigned(actualizada);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal
      open={orden !== null}
      title={orden ? `Asignar técnico · Orden #${orden.id}` : "Asignar técnico"}
      description="Solo se muestran empleados activos con rol técnico."
      onClose={handleClose}
    >
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        <div>
          <label htmlFor="select-tecnico" className="mb-1 block text-small font-semibold text-heading">
            Técnico responsable
          </label>
          <select
            id="select-tecnico"
            value={tecnicoId}
            onChange={(event) => setTecnicoId(event.target.value)}
            required
            className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body"
          >
            <option value="">Seleccione un técnico</option>
            {tecnicos.map((tec) => (
              <option key={tec.id} value={tec.id}>
                {tec.nombre} ({tec.email})
              </option>
            ))}
          </select>
          {tecnicos.length === 0 && (
            <p className="mt-1 text-small text-warning">
              No hay empleados activos con rol técnico registrados.
            </p>
          )}
        </div>

        {error && (
          <p role="alert" className="border-l-4 border-danger bg-surface px-3 py-2 text-danger">
            <span aria-hidden="true">⚠ </span>
            {error}
          </p>
        )}

        <div className="flex justify-end gap-3 border-t border-subtle pt-4">
          <button
            type="button"
            onClick={handleClose}
            disabled={enviando}
            className="rounded-sm border border-subtle px-4 py-2 font-semibold text-body hover:bg-page"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={enviando || tecnicos.length === 0}
            className="rounded-sm bg-primary px-4 py-2 font-semibold text-inverse hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-60"
          >
            {enviando ? "Asignando…" : "Asignar técnico"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
