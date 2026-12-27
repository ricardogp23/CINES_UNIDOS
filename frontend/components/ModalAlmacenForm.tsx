"use client";

import { useEffect, useId, useState, type FormEvent } from "react";

import { ViewportPortal } from "@/components/ViewportPortal";
import { api, errorMessage } from "@/lib/api";
import type { Almacen, Sede, TipoAlmacen } from "@/types";

interface ModalAlmacenFormProps {
  open: boolean;
  modo: "almacen" | "transito";
  almacenEditar: Almacen | null;
  sedes: Sede[];
  defaultCineId?: number | null;
  onClose: () => void;
  onSaved: (saved: Almacen, isEdit: boolean) => void;
}

const TIPOS_FISICOS: { value: TipoAlmacen; label: string; prefijo: string; etiqueta: string }[] = [
  { value: "deposito", label: "Depósito Principal", prefijo: "DEP", etiqueta: "Depósito Principal" },
  { value: "carameleria", label: "Barra Caramelería", prefijo: "CAR", etiqueta: "Barra Caramelería" },
  { value: "cuarto_frio", label: "Cuarto Frío", prefijo: "FRI", etiqueta: "Cuarto Frío" },
];

export function ModalAlmacenForm({
  open,
  modo,
  almacenEditar,
  sedes,
  defaultCineId,
  onClose,
  onSaved,
}: ModalAlmacenFormProps) {
  const titleId = useId();
  const isEdit = almacenEditar !== null;
  const esModoTransito = modo === "transito" || (almacenEditar?.es_transito ?? false);

  const [cineId, setCineId] = useState<string>("");
  const [tipo, setTipo] = useState<TipoAlmacen>("deposito");
  const [codigo, setCodigo] = useState("");
  const [nombre, setNombre] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (almacenEditar) {
      setCineId(almacenEditar.cine_id ? String(almacenEditar.cine_id) : "");
      setTipo(almacenEditar.tipo);
      setCodigo(almacenEditar.codigo);
      setNombre(almacenEditar.nombre);
    } else if (modo === "transito") {
      setCineId(defaultCineId ? String(defaultCineId) : "");
      setTipo("transito");
      if (defaultCineId) {
        const sede = sedes.find((s) => s.id === defaultCineId);
        setCodigo(`TRN-SEDE-${defaultCineId}`);
        setNombre(sede ? `Tránsito — ${sede.nombre}` : "Tránsito Regional");
      } else {
        setCodigo("TRN-RUTA-01");
        setNombre("Tránsito Regional / Ruta Circuito");
      }
    } else {
      const initialSede = defaultCineId
        ? sedes.find((s) => s.id === defaultCineId)
        : sedes[0];
      const nextCineId = initialSede ? String(initialSede.id) : "";
      setCineId(nextCineId);
      setTipo("deposito");
      setCodigo(initialSede ? `DEP-${initialSede.id}-2` : "");
      setNombre(initialSede ? `Depósito Auxiliar — ${initialSede.nombre}` : "");
    }
  }, [open, modo, almacenEditar, defaultCineId, sedes]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !guardando) {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, guardando, onClose]);

  if (!open) return null;

  function sugerirCodigoYNombre(nextCineId: string, nextTipo: TipoAlmacen) {
    if (isEdit) return;
    if (esModoTransito) {
      if (!nextCineId) {
        setCodigo("TRN-RUTA-01");
        setNombre("Tránsito Regional / Ruta Circuito");
      } else {
        const sede = sedes.find((s) => String(s.id) === nextCineId);
        if (sede) {
          setCodigo(`TRN-SEDE-${sede.id}`);
          setNombre(`Tránsito — ${sede.nombre}`);
        }
      }
      return;
    }
    const sede = sedes.find((s) => String(s.id) === nextCineId);
    const meta = TIPOS_FISICOS.find((t) => t.value === nextTipo) ?? TIPOS_FISICOS[0]!;
    if (sede) {
      setCodigo(`${meta.prefijo}-${sede.id}-2`);
      setNombre(`${meta.etiqueta} Auxiliar — ${sede.nombre}`);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const nombreTrim = nombre.trim();
    if (nombreTrim.length < 2) {
      setError("Ingrese un nombre descriptivo de al menos 2 caracteres.");
      return;
    }

    setGuardando(true);
    try {
      if (isEdit && almacenEditar) {
        const updated = await api.actualizarAlmacen(almacenEditar.id, {
          nombre: nombreTrim,
        });
        onSaved(updated, true);
        onClose();
      } else {
        const codTrim = codigo.trim().toUpperCase();
        if (codTrim.length < 2) {
          setError(
            esModoTransito
              ? "Ingrese un código único para el tránsito (ej. TRN-ORIENTE)."
              : "Ingrese un código único para el almacén (ej. DEP-1-AUX).",
          );
          setGuardando(false);
          return;
        }
        if (!esModoTransito && !Number(cineId)) {
          setError("Seleccione una sede válida para el almacén.");
          setGuardando(false);
          return;
        }
        const created = await api.crearAlmacen({
          cine_id: cineId ? Number(cineId) : null,
          codigo: codTrim,
          nombre: nombreTrim,
          tipo: esModoTransito ? "transito" : tipo,
        });
        onSaved(created, false);
        onClose();
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <ViewportPortal>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={() => {
          if (!guardando) onClose();
        }}
        className="backdrop-enter fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-overlay px-4 pb-6 pt-6 backdrop-blur-[2px] sm:pt-10"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="reveal-panel max-h-[calc(100dvh-4rem)] w-full max-w-lg overflow-y-auto rounded-md border border-subtle bg-surface shadow-float"
        >
        <div className="flex items-start justify-between gap-4 border-b border-subtle px-5 py-4">
          <div>
            <h2 id={titleId} className="text-h2 font-bold text-heading">
              {isEdit
                ? esModoTransito
                  ? `Editar tránsito ${almacenEditar?.codigo}`
                  : `Editar almacén ${almacenEditar?.codigo}`
                : esModoTransito
                  ? "Crear nuevo tránsito"
                  : "Crear nuevo almacén físico"}
            </h2>
            <p className="mt-0.5 text-small text-muted">
              {isEdit
                ? "Actualice el nombre descriptivo de la ubicación maestra. El código se mantiene inmutable."
                : esModoTransito
                  ? "Configure una ubicación o ruta maestra de tránsito para el circuito o una sede específica."
                  : "Configure un almacén físico asociado a una sede del circuito."}
            </p>
          </div>
          <button
            type="button"
            disabled={guardando}
            onClick={onClose}
            aria-label="Cerrar"
            className="press-tactile flex h-8 w-8 items-center justify-center rounded-sm border border-subtle bg-surface text-muted hover:border-primary hover:text-heading"
          >
            ✕
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 p-5">
          {error && (
            <div
              role="alert"
              className="rounded-r-sm border-l-4 border-danger bg-page px-3.5 py-2.5 text-small font-medium text-danger"
            >
              ⚠ {error}
            </div>
          )}

          {!isEdit && (
            <div className={esModoTransito ? "grid grid-cols-1 gap-3" : "grid grid-cols-1 gap-3 sm:grid-cols-2"}>
              <div>
                <label htmlFor="alm-sede" className="mb-1 block text-small font-semibold text-heading">
                  {esModoTransito ? "Alcance / Sede asignada" : "Sede"}{" "}
                  {!esModoTransito && <span className="text-danger">*</span>}
                </label>
                <select
                  id="alm-sede"
                  required={!esModoTransito}
                  value={cineId}
                  onChange={(e) => {
                    setCineId(e.target.value);
                    sugerirCodigoYNombre(e.target.value, esModoTransito ? "transito" : tipo);
                  }}
                  className="login-input-themed h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-small text-heading"
                >
                  {esModoTransito ? (
                    <option value="">Circuito Nacional (todas las sedes)</option>
                  ) : (
                    <option value="">Seleccione sede…</option>
                  )}
                  {sedes.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.nombre} ({s.ciudad})
                    </option>
                  ))}
                </select>
              </div>

              {!esModoTransito && (
                <div>
                  <label htmlFor="alm-tipo" className="mb-1 block text-small font-semibold text-heading">
                    Tipo de almacén <span className="text-danger">*</span>
                  </label>
                  <select
                    id="alm-tipo"
                    value={tipo}
                    onChange={(e) => {
                      const nextTipo = e.target.value as TipoAlmacen;
                      setTipo(nextTipo);
                      sugerirCodigoYNombre(cineId, nextTipo);
                    }}
                    className="login-input-themed h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-small text-heading"
                  >
                    {TIPOS_FISICOS.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="alm-codigo" className="mb-1 block text-small font-semibold text-heading">
                Código {!isEdit && <span className="text-danger">*</span>}
              </label>
              <input
                id="alm-codigo"
                type="text"
                required
                disabled={isEdit}
                maxLength={40}
                value={codigo}
                onChange={(e) => setCodigo(e.target.value.toUpperCase())}
                placeholder={esModoTransito ? "Ej. TRN-ORIENTE" : "Ej. DEP-1-2"}
                className="login-input-themed h-10 w-full rounded-sm border border-subtle bg-surface px-3 font-mono text-small uppercase text-heading disabled:opacity-60"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="alm-nombre" className="mb-1 block text-small font-semibold text-heading">
                Nombre descriptivo <span className="text-danger">*</span>
              </label>
              <input
                id="alm-nombre"
                type="text"
                required
                maxLength={140}
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                placeholder={
                  esModoTransito
                    ? "Ej. Tránsito Regional Oriente"
                    : "Ej. Depósito Auxiliar — Sambil Caracas"
                }
                className="login-input-themed h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-small text-heading"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-subtle pt-4">
            <button
              type="button"
              disabled={guardando}
              onClick={onClose}
              className="press-tactile h-9 rounded-sm border border-subtle bg-surface px-4 text-small font-semibold text-heading hover:bg-page"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardando}
              className="press-tactile btn-primary-dark h-9 rounded-sm bg-primary px-4 text-small font-semibold text-inverse hover:bg-secondary disabled:opacity-50"
            >
              {guardando
                ? "Guardando…"
                : isEdit
                  ? "Guardar cambios"
                  : esModoTransito
                    ? "Crear tránsito"
                    : "Crear almacén"}
            </button>
          </div>
        </form>
        </div>
      </div>
    </ViewportPortal>
  );
}
