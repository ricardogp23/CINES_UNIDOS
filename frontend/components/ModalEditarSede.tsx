"use client";

import { useEffect, useState, type FormEvent } from "react";

import { Modal } from "@/components/Modal";
import { api, errorMessage } from "@/lib/api";
import type { Sede } from "@/types";

interface ModalEditarSedeProps {
  open: boolean;
  sede: Sede | null;
  onClose: () => void;
  onSaved: (sede: Sede) => void;
}

export function ModalEditarSede({
  open,
  sede,
  onClose,
  onSaved,
}: ModalEditarSedeProps) {
  const isEdit = sede !== null;

  const [nombre, setNombre] = useState("");
  const [ciudad, setCiudad] = useState("");
  const [codigoExterno, setCodigoExterno] = useState("");
  const [direccion, setDireccion] = useState("");
  const [fotoUrl, setFotoUrl] = useState("");
  const [numSalas, setNumSalas] = useState("6");
  const [capacidadDefault, setCapacidadDefault] = useState("120");
  const [activo, setActivo] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (sede) {
      setNombre(sede.nombre);
      setCiudad(sede.ciudad);
      setCodigoExterno(sede.codigo_externo ?? "");
      setDireccion(sede.direccion ?? "");
      setFotoUrl(sede.foto_url ?? "");
      setNumSalas(String(sede.total_salas));
      setCapacidadDefault("120");
      setActivo(sede.activo);
    } else {
      setNombre("");
      setCiudad("Caracas");
      setCodigoExterno("");
      setDireccion("");
      setFotoUrl("");
      setNumSalas("6");
      setCapacidadDefault("120");
      setActivo(true);
    }
  }, [open, sede]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const parsedSalas = Number.parseInt(numSalas, 10);
    const parsedCap = Number.parseInt(capacidadDefault, 10);

    if (!nombre.trim() || !ciudad.trim()) {
      setError("El nombre y la ciudad de la sede son obligatorios.");
      return;
    }
    if (Number.isNaN(parsedSalas) || parsedSalas < 0 || parsedSalas > 50) {
      setError("El número de salas debe estar entre 0 y 50.");
      return;
    }
    if (Number.isNaN(parsedCap) || parsedCap < 10 || parsedCap > 1000) {
      setError("La capacidad por defecto debe estar entre 10 y 1000 butacas.");
      return;
    }

    setGuardando(true);
    try {
      const payload = {
        nombre: nombre.trim(),
        ciudad: ciudad.trim(),
        codigo_externo: codigoExterno.trim() || null,
        direccion: direccion.trim() || null,
        foto_url: fotoUrl.trim() || null,
        activo,
        num_salas: parsedSalas,
        capacidad_default: parsedCap,
      };

      const saved = isEdit && sede
        ? await api.actualizarSede(sede.id, payload)
        : await api.crearSede(payload);

      onSaved(saved);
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
      title={isEdit ? `Editar sede · ${sede.nombre}` : "Nueva sede Cines Unidos"}
      description={
        isEdit
          ? "Actualiza los datos operativos, estado y el número de salas activas del complejo."
          : "Registra un nuevo complejo y genera automáticamente sus salas iniciales."
      }
      maxWidthClass="max-w-2xl"
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded-sm border-l-4 border-danger bg-page px-4 py-2.5 text-small text-danger"
          >
            ✕ {error}
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="sede-nombre" className="block text-small font-semibold text-heading">
              Nombre de la sede
            </label>
            <input
              id="sede-nombre"
              type="text"
              required
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder="Ej. Sambil Chacao"
              className="mt-1 w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
            />
          </div>

          <div>
            <label htmlFor="sede-ciudad" className="block text-small font-semibold text-heading">
              Ciudad
            </label>
            <input
              id="sede-ciudad"
              type="text"
              required
              value={ciudad}
              onChange={(e) => setCiudad(e.target.value)}
              placeholder="Ej. Caracas"
              className="mt-1 w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
            />
          </div>
        </div>

        {/* Configuración de Número de Salas */}
        <div className="rounded-sm border border-subtle bg-page p-4">
          <p className="text-small font-semibold text-heading">
            Configuración de salas
          </p>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="sede-num-salas" className="block text-small font-semibold text-heading">
                Número de salas activas
              </label>
              <input
                id="sede-num-salas"
                type="number"
                min={0}
                max={50}
                required
                value={numSalas}
                onChange={(e) => setNumSalas(e.target.value)}
                className="mt-1 w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body font-semibold tabular-nums text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              />
            </div>

            <div>
              <label htmlFor="sede-cap-default" className="block text-small font-semibold text-heading">
                Butacas por sala nueva
              </label>
              <input
                id="sede-cap-default"
                type="number"
                min={10}
                max={1000}
                required
                value={capacidadDefault}
                onChange={(e) => setCapacidadDefault(e.target.value)}
                className="mt-1 w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body tabular-nums text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              />
            </div>
          </div>
          <p className="mt-2 text-small text-body">
            Al aumentar el número se reactivan o crean salas automáticamente; al reducirlo se desactivan las salas excedentes conservando su historial.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="sede-codigo" className="block text-small font-semibold text-heading">
              Código externo (opcional)
            </label>
            <input
              id="sede-codigo"
              type="text"
              value={codigoExterno}
              onChange={(e) => setCodigoExterno(e.target.value)}
              placeholder="Ej. 1024"
              className="mt-1 w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
            />
          </div>

          <div>
            <label htmlFor="sede-foto" className="block text-small font-semibold text-heading">
              Ruta o URL de fotografía
            </label>
            <input
              id="sede-foto"
              type="text"
              value={fotoUrl}
              onChange={(e) => setFotoUrl(e.target.value)}
              placeholder="/sedes/1019.jpg"
              className="mt-1 w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
            />
          </div>
        </div>

        <div>
          <label htmlFor="sede-direccion" className="block text-small font-semibold text-heading">
            Dirección
          </label>
          <textarea
            id="sede-direccion"
            rows={2}
            value={direccion}
            onChange={(e) => setDireccion(e.target.value)}
            placeholder="Centro Comercial, Avenida, Municipio..."
            className="mt-1 w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
          />
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-small font-semibold text-heading">
          <input
            type="checkbox"
            checked={activo}
            onChange={(e) => setActivo(e.target.checked)}
            className="h-4 w-4 accent-[var(--color-primary)]"
          />
          Sede operativa activa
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
            {guardando ? "Guardando…" : isEdit ? "Guardar cambios" : "Crear sede"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
