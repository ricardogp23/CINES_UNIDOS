"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

import { Modal } from "@/components/Modal";
import { api, errorMessage } from "@/lib/api";
import {
  COLORES_ESTADO_OPCIONES,
  getEstadoBadgeClass,
  getEstadoDotClass,
} from "@/lib/incidenciaStatus";
import type { IncidenciaEstadoConfig } from "@/types";

interface GestionarEstadosIncidenciaModalProps {
  open: boolean;
  onClose: () => void;
  onChanged: () => void;
}

export function GestionarEstadosIncidenciaModal({
  open,
  onClose,
  onChanged,
}: GestionarEstadosIncidenciaModalProps) {
  const [estados, setEstados] = useState<IncidenciaEstadoConfig[]>([]);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const [nombre, setNombre] = useState("");
  const [color, setColor] = useState("secondary");
  const [orden, setOrden] = useState("10");
  const [esCierre, setEsCierre] = useState(false);
  const [creando, setCreando] = useState(false);
  const [guardandoId, setGuardandoId] = useState<number | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const lista = await api.getEstadosIncidencia(true);
      setEstados(lista);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setAviso(null);
      void cargar();
    }
  }, [open, cargar]);

  async function handleCrear(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (nombre.trim().length < 2) return;
    setCreando(true);
    setError(null);
    setAviso(null);
    try {
      await api.crearEstadoIncidencia({
        nombre: nombre.trim(),
        color,
        orden: Number(orden) || 10,
        es_cierre: esCierre,
      });
      setNombre("");
      setEsCierre(false);
      setAviso("Nuevo estatus agregado al flujo de incidencias.");
      await cargar();
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCreando(false);
    }
  }

  async function toggleActivo(est: IncidenciaEstadoConfig) {
    setGuardandoId(est.id);
    setError(null);
    try {
      await api.actualizarEstadoIncidencia(est.id, { activo: !est.activo });
      await cargar();
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setGuardandoId(null);
    }
  }

  return (
    <Modal
      open={open}
      title="Estatus configurables de incidencias"
      description="Defina las etapas operativas que utiliza el equipo para gestionar incidencias en sala (igual que el flujo configurable de Venelectronics)."
      maxWidthClass="max-w-2xl"
      onClose={onClose}
    >
      <div className="space-y-5">
        {aviso && (
          <p className="rounded-r-sm border-l-4 border-success bg-page px-3 py-2 text-small text-heading">
            ✓ {aviso}
          </p>
        )}
        {error && (
          <p role="alert" className="rounded-r-sm border-l-4 border-danger bg-page px-3 py-2 text-small text-danger">
            ! {error}
          </p>
        )}

        {/* Listado actual */}
        <div className="overflow-hidden rounded-md border border-subtle">
          <table className="w-full border-collapse text-left text-small">
            <thead className="sticky top-0 z-10">
              <tr className="border-b border-subtle bg-thead text-thead-text">
                <th className="px-3 py-2 font-semibold">Orden</th>
                <th className="px-3 py-2 font-semibold">Estatus</th>
                <th className="px-3 py-2 font-semibold">Código</th>
                <th className="px-3 py-2 font-semibold">Tipo</th>
                <th className="px-3 py-2 text-right font-semibold">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-subtle bg-surface">
              {cargando ? (
                <tr>
                  <td colSpan={5} className="px-3 py-5 text-center text-muted">
                    Cargando estatus…
                  </td>
                </tr>
              ) : (
                estados.map((est) => (
                  <tr key={est.id} className={!est.activo ? "opacity-55" : ""}>
                    <td className="px-3 py-2.5 tabular-nums text-muted">{est.orden}</td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 font-semibold ${getEstadoBadgeClass(est.color, est.codigo)}`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${getEstadoDotClass(est.color, est.codigo)}`} />
                        {est.nombre}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-muted">{est.codigo}</td>
                    <td className="px-3 py-2.5 text-muted">
                      {est.es_cierre ? "Estatus de cierre" : "En seguimiento"}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        disabled={guardandoId === est.id}
                        onClick={() => void toggleActivo(est)}
                        className="rounded-sm border border-subtle bg-page px-2.5 py-1 text-small font-semibold text-heading hover:bg-surface disabled:opacity-40"
                      >
                        {est.activo ? "Desactivar" : "Activar"}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Formulario para agregar nuevo estatus */}
        <form onSubmit={handleCrear} className="space-y-3 rounded-md border border-subtle bg-page p-4">
          <h3 className="text-body font-semibold text-heading">Crear nuevo estatus</h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-1">
              <label htmlFor="est-nombre" className="mb-1 block text-small font-semibold text-heading">
                Nombre visible
              </label>
              <input
                id="est-nombre"
                type="text"
                required
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                placeholder="Ej.: Escalado a proveedor"
                className="h-9 w-full rounded-sm border border-subtle bg-surface px-3 text-small text-heading"
              />
            </div>

            <div>
              <label htmlFor="est-color" className="mb-1 block text-small font-semibold text-heading">
                Color indicador
              </label>
              <select
                id="est-color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="h-9 w-full rounded-sm border border-subtle bg-surface px-3 text-small text-heading"
              >
                {COLORES_ESTADO_OPCIONES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="est-orden" className="mb-1 block text-small font-semibold text-heading">
                Orden en flujo
              </label>
              <input
                id="est-orden"
                type="number"
                min={0}
                max={999}
                value={orden}
                onChange={(e) => setOrden(e.target.value)}
                className="h-9 w-full rounded-sm border border-subtle bg-surface px-3 text-small tabular-nums text-heading"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex cursor-pointer items-center gap-2 text-small font-medium text-heading">
              <input
                type="checkbox"
                checked={esCierre}
                onChange={(e) => setEsCierre(e.target.checked)}
                className="h-4 w-4 accent-primary"
              />
              Marca el caso como cerrado / resuelto
            </label>

            <button
              type="submit"
              disabled={creando || nombre.trim().length < 2}
              className="rounded-sm bg-primary px-4 py-2 text-small font-semibold text-inverse hover:bg-secondary disabled:opacity-50"
            >
              {creando ? "Guardando…" : "+ Agregar estatus"}
            </button>
          </div>
        </form>
      </div>
    </Modal>
  );
}
