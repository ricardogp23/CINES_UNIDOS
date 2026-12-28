"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";

import { Modal } from "@/components/Modal";
import { api, errorMessage } from "@/lib/api";
import type { Sala, Sede } from "@/types";

interface ModalSalaFormProps {
  open: boolean;
  salaEditar: Sala | null;
  sedes: Sede[];
  defaultCineId?: number;
  onClose: () => void;
  onSaved: (sala: Sala, isEdit: boolean) => void;
}

function extraerNumeroDeSala(nombreCompleto: string, nombreSede: string): string {
  let base = nombreCompleto.trim();
  if (nombreSede && base.toLowerCase().endsWith(nombreSede.toLowerCase())) {
    base = base.slice(0, -nombreSede.length).trim();
  }
  if (base.toLowerCase().startsWith("sala ")) {
    base = base.slice(5).trim();
  }
  return base;
}

function previsualizarNombreSala(numero: string, sedeNombre: string): string {
  const num = numero.trim().replace(/\s+/g, " ");
  if (!num || !sedeNombre) return "—";
  const conPrefijo = num.toLowerCase().startsWith("sala ") ? num : `Sala ${num}`;
  if (conPrefijo.toLowerCase().endsWith(sedeNombre.toLowerCase())) {
    return conPrefijo;
  }
  return `${conPrefijo} ${sedeNombre}`;
}

export function ModalSalaForm({
  open,
  salaEditar,
  sedes,
  defaultCineId,
  onClose,
  onSaved,
}: ModalSalaFormProps) {
  const isEdit = salaEditar !== null;

  const [cineId, setCineId] = useState<string>("");
  const [numero, setNumero] = useState<string>("");
  const [capacidad, setCapacidad] = useState<string>("140");
  const [vistaScreenNumber, setVistaScreenNumber] = useState<string>("");
  const [activa, setActiva] = useState<boolean>(true);
  const [guardando, setGuardando] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (salaEditar) {
      const sedeActual = sedes.find((s) => s.id === salaEditar.cine_id);
      setCineId(String(salaEditar.cine_id));
      setNumero(extraerNumeroDeSala(salaEditar.nombre, sedeActual?.nombre ?? salaEditar.sede_nombre ?? ""));
      setCapacidad(String(salaEditar.capacidad));
      setVistaScreenNumber(salaEditar.vista_screen_number ?? "");
      setActiva(salaEditar.activa);
    } else {
      const inicial = defaultCineId ?? sedes[0]?.id ?? "";
      setCineId(inicial ? String(inicial) : "");
      setNumero("");
      setCapacidad("140");
      setVistaScreenNumber("");
      setActiva(true);
    }
  }, [open, salaEditar, sedes, defaultCineId]);

  const sedeSeleccionada = useMemo(
    () => sedes.find((s) => String(s.id) === cineId) ?? null,
    [sedes, cineId],
  );

  const previewNombre = previsualizarNombreSala(numero, sedeSeleccionada?.nombre ?? "");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const parsedCineId = Number.parseInt(cineId, 10);
    const parsedCap = Number.parseInt(capacidad, 10);

    if (Number.isNaN(parsedCineId) || parsedCineId <= 0) {
      setError("Selecciona primero la sede correspondiente.");
      return;
    }
    if (!numero.trim()) {
      setError("Indica el número o identificador de la sala.");
      return;
    }
    if (Number.isNaN(parsedCap) || parsedCap <= 0 || parsedCap > 2000) {
      setError("La capacidad debe estar entre 1 y 2000 butacas.");
      return;
    }

    setGuardando(true);
    try {
      const saved =
        isEdit && salaEditar
          ? await api.actualizarSala(salaEditar.id, {
              cine_id: parsedCineId,
              numero: numero.trim(),
              capacidad: parsedCap,
              activa,
              vista_screen_number: vistaScreenNumber.trim() || null,
            })
          : await api.crearSala({
              cine_id: parsedCineId,
              numero: numero.trim(),
              capacidad: parsedCap,
              activa,
              vista_screen_number: vistaScreenNumber.trim() || null,
            });
      onSaved(saved, isEdit);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Modal
      open={open}
      title={isEdit ? `Editar sala · ${salaEditar.nombre}` : "Crear nueva sala"}
      description="Indica la sede, el número de sala y su capacidad en butacas. El sistema guarda el nombre estandarizado con la sede."
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded-sm border-l-4 border-danger bg-page px-3.5 py-2.5 text-small text-danger"
          >
            ✕ {error}
          </div>
        )}

        {/* Paso 1: Sede */}
        <div>
          <label htmlFor="sala-sede" className="block text-small font-semibold text-heading">
            1. Sede
          </label>
          <select
            id="sala-sede"
            required
            value={cineId}
            onChange={(e) => setCineId(e.target.value)}
            className="mt-1 w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
          >
            <option value="">Selecciona una sede…</option>
            {sedes.map((s) => (
              <option key={s.id} value={s.id}>
                {s.nombre} ({s.ciudad})
              </option>
            ))}
          </select>
        </div>

        {/* Paso 2: Número de sala */}
        <div>
          <label htmlFor="sala-numero" className="block text-small font-semibold text-heading">
            2. Número de sala
          </label>
          <input
            id="sala-numero"
            type="text"
            required
            value={numero}
            onChange={(e) => setNumero(e.target.value)}
            placeholder="Ej. 3, 4, VIP 1"
            className="mt-1 w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
          />
        </div>

        {/* Paso 3: Capacidad */}
        <div>
          <label htmlFor="sala-capacidad" className="block text-small font-semibold text-heading">
            3. Capacidad (butacas)
          </label>
          <input
            id="sala-capacidad"
            type="number"
            min={1}
            max={2000}
            required
            value={capacidad}
            onChange={(e) => setCapacidad(e.target.value)}
            placeholder="Ej. 160"
            className="mt-1 w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body tabular-nums text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
          />
        </div>

        {/* Paso 4: Código Screen VISTA */}
        <div>
          <label htmlFor="sala-vista-screen" className="block text-small font-semibold text-heading">
            4. Número de pantalla VISTA (opcional)
          </label>
          <input
            id="sala-vista-screen"
            type="text"
            maxLength={32}
            value={vistaScreenNumber}
            onChange={(e) => setVistaScreenNumber(e.target.value)}
            placeholder="Ej. 1, 2, 04 (Screen_bytNum en VISTA)"
            className="mt-1 w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
          />
        </div>

        {/* Vista previa en vivo del nombre estandarizado */}
        <div className="rounded-sm border border-subtle bg-page px-3.5 py-2.5 text-small">
          <p className="text-small font-semibold text-body">
            Se guardará como:
          </p>
          <p className="mt-0.5 text-body font-semibold text-primary">{previewNombre}</p>
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-small font-semibold text-heading">
          <input
            type="checkbox"
            checked={activa}
            onChange={(e) => setActiva(e.target.checked)}
            className="h-4 w-4 accent-[var(--color-primary)]"
          />
          Sala activa para operaciones
        </label>

        <div className="flex items-center justify-end gap-3 border-t border-subtle pt-4">
          <button
            type="button"
            disabled={guardando}
            onClick={onClose}
            className="rounded-sm border border-subtle bg-surface px-4 py-2 text-small font-semibold text-heading hover:bg-page"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={guardando}
            className="rounded-sm bg-primary px-4 py-2 text-small font-semibold text-inverse hover:bg-secondary disabled:opacity-60"
          >
            {guardando ? "Guardando…" : isEdit ? "Guardar cambios" : "Crear sala"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
