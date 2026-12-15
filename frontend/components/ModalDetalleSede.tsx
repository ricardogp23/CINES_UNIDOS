"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { Modal } from "@/components/Modal";
import { api, errorMessage } from "@/lib/api";
import type { Sala, Sede } from "@/types";

interface ModalDetalleSedeProps {
  open: boolean;
  sede: Sede | null;
  onClose: () => void;
}

export function ModalDetalleSede({ open, sede, onClose }: ModalDetalleSedeProps) {
  const [salas, setSalas] = useState<Sala[]>([]);
  const [cargandoSalas, setCargandoSalas] = useState(false);
  const [errorSalas, setErrorSalas] = useState<string | null>(null);

  const cargarSalas = useCallback(async (sedeId: number) => {
    setCargandoSalas(true);
    setErrorSalas(null);
    try {
      const data = await api.getSalasSede(sedeId);
      setSalas(data);
    } catch (err) {
      setErrorSalas(errorMessage(err));
    } finally {
      setCargandoSalas(false);
    }
  }, []);

  useEffect(() => {
    if (!open || !sede) return;
    void cargarSalas(sede.id);
  }, [open, sede, cargarSalas]);

  if (!sede) return null;

  const salasActivas = salas.filter((s) => s.activa);
  const totalButacas = salasActivas.reduce((acc, s) => acc + s.capacidad, 0);

  return (
    <Modal
      open={open}
      title={sede.nombre}
      description={`${sede.ciudad}${sede.codigo_externo ? ` · Código #${sede.codigo_externo}` : ""}`}
      maxWidthClass="max-w-4xl"
      onClose={onClose}
    >
      <div className="grid gap-6 md:grid-cols-12">
        {/* Columna izquierda: Fotografía completa sin recortes */}
        <div className="md:col-span-5">
          <div className="relative flex aspect-[43/50] w-full items-center justify-center overflow-hidden rounded-md border border-subtle bg-secondary">
            {sede.foto_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={sede.foto_url}
                alt={`Instalaciones Cines Unidos ${sede.nombre}`}
                loading="lazy"
                className="h-full w-full object-contain"
              />
            ) : (
              <div className="p-6 text-center text-small font-semibold text-inverse">
                Cines Unidos · {sede.nombre}
              </div>
            )}

            <span
              className={`absolute right-3 top-3 inline-flex items-center gap-1 rounded-sm px-2.5 py-1 text-small font-semibold text-inverse ${
                sede.activo ? "bg-success" : "bg-danger"
              }`}
            >
              <span aria-hidden="true">{sede.activo ? "✓" : "✕"}</span>
              {sede.activo ? "Activa" : "Inactiva"}
            </span>
          </div>
        </div>

        {/* Columna derecha: Información operativa (solo lectura) y accesos directos */}
        <div className="flex flex-col justify-between gap-5 md:col-span-7">
          <div className="space-y-4">
            {/* Ubicación */}
            <div className="rounded-md border border-subtle bg-page px-4 py-3">
              <p className="text-[11px] font-bold uppercase tracking-wider text-body">
                Dirección de la sede
              </p>
              <p className="mt-1 text-body font-medium text-heading">
                {sede.direccion || "Dirección no registrada"}
              </p>
            </div>

            {/* Métricas rápidas */}
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-md border border-subtle bg-surface px-3.5 py-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-body">
                  Salas activas
                </p>
                <p className="mt-1 text-h2 font-bold tabular-nums text-heading">
                  {cargandoSalas ? sede.total_salas : salasActivas.length}
                </p>
              </div>
              <div className="rounded-md border border-subtle bg-surface px-3.5 py-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-body">
                  Capacidad
                </p>
                <p className="mt-1 text-h2 font-bold tabular-nums text-heading">
                  {cargandoSalas ? "—" : `${totalButacas.toLocaleString("es-VE")} but.`}
                </p>
              </div>
              <div className="rounded-md border border-subtle bg-surface px-3.5 py-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-body">
                  Caramelería
                </p>
                <p className="mt-1 text-h2 font-bold tabular-nums text-heading">
                  {sede.total_productos} prod.
                </p>
              </div>
            </div>

            {/* Salas en modo solo información */}
            <div className="overflow-hidden rounded-md border border-subtle bg-surface">
              <div className="border-b border-subtle bg-page px-4 py-2.5">
                <h3 className="text-small font-bold uppercase tracking-wide text-heading">
                  Salas del complejo ({salas.length})
                </h3>
              </div>

              {errorSalas && (
                <p role="alert" className="px-4 py-3 text-small text-danger">
                  ✕ {errorSalas}
                </p>
              )}

              {cargandoSalas ? (
                <p className="px-4 py-5 text-center text-small text-body">
                  Cargando salas…
                </p>
              ) : salas.length === 0 ? (
                <p className="px-4 py-5 text-center text-small text-body">
                  Sin salas registradas para esta sede.
                </p>
              ) : (
                <ul className="max-h-48 divide-y divide-subtle overflow-y-auto">
                  {salas.map((sala) => (
                    <li
                      key={sala.id}
                      className="flex items-center justify-between gap-3 px-4 py-2.5 text-small"
                    >
                      <span className="font-semibold text-heading">{sala.nombre}</span>
                      <div className="flex items-center gap-3">
                        <span className="tabular-nums text-body">
                          {sala.capacidad} butacas
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-[11px] font-semibold text-inverse ${
                            sala.activa ? "bg-success" : "bg-danger"
                          }`}
                        >
                          {sala.activa ? "✓ Activa" : "✕ Inactiva"}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* Accesos rápidos hacia Caramelería y Turnos */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-subtle pt-4">
            <div className="flex flex-wrap gap-2.5">
              <Link
                href={`/productos?cine_id=${sede.id}`}
                className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2.5 text-small font-semibold text-inverse transition-colors hover:bg-secondary"
              >
                {/* Ícono de Caramelería (cotufas) */}
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M6 10h12l-1.5 11h-9L6 10Z" />
                  <path d="M10 10v11" />
                  <path d="M14 10v11" />
                  <path d="M7 10a2.5 2.5 0 0 1 1-4.6A2.8 2.8 0 0 1 12 4a2.8 2.8 0 0 1 4 1.4A2.5 2.5 0 0 1 17 10" />
                </svg>
                <span>Ver caramelería</span>
              </Link>

              <Link
                href={`/turnos?cine_id=${sede.id}`}
                className="inline-flex items-center gap-2 rounded-md border border-subtle bg-surface px-4 py-2.5 text-small font-semibold text-heading transition-colors hover:border-primary hover:text-primary"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="3" y="4" width="18" height="18" rx="2" />
                  <path d="M16 2v4" />
                  <path d="M8 2v4" />
                  <path d="M3 10h18" />
                </svg>
                <span>Ver turnos</span>
              </Link>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-subtle px-4 py-2.5 text-small font-semibold text-body transition-colors hover:bg-page hover:text-heading"
            >
              Cerrar
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
