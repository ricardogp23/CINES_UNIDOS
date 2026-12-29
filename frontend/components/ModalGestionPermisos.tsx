"use client";

import { useEffect, useState } from "react";

import { CheckboxPermiso } from "@/components/CheckboxPermiso";
import { Modal } from "@/components/Modal";
import { ApiError, api } from "@/lib/api";
import { isModuloHabilitado } from "@/lib/features";
import { ROL_LABEL } from "@/lib/format";
import {
  MODULO_LABEL,
  calcularOverridesDesdeMapa,
  tienePermisoBase,
} from "@/lib/permisos";
import type { CatalogoPermisos, Usuario } from "@/types";

interface ModalGestionPermisosProps {
  open: boolean;
  usuario: Usuario | null;
  onClose: () => void;
  onSaved: () => void;
}

export function ModalGestionPermisos({
  open,
  usuario,
  onClose,
  onSaved,
}: ModalGestionPermisosProps) {
  const [catalogo, setCatalogo] = useState<CatalogoPermisos>({});
  const [efectivos, setEfectivos] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !usuario) return;
    let active = true;
    setLoading(true);
    setError(null);

    Promise.all([api.getCatalogoPermisos(), api.getPermisos(usuario.id)])
      .then(([cat, resp]) => {
        if (!active) return;
        setCatalogo(cat);
        const mapa: Record<string, boolean> = {};
        for (const [modulo, acciones] of Object.entries(cat)) {
          const efMod = resp.permisos_efectivos[modulo] ?? [];
          for (const accion of acciones) {
            mapa[`${modulo}:${accion}`] = efMod.includes(accion);
          }
        }
        setEfectivos(mapa);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof ApiError ? err.message : "No se pudieron cargar los permisos.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, usuario]);

  if (!usuario) return null;

  const overridesActuales = calcularOverridesDesdeMapa(usuario.rol, catalogo, efectivos);

  function handleToggle(modulo: string, accion: string, nextChecked: boolean) {
    setEfectivos((prev) => ({ ...prev, [`${modulo}:${accion}`]: nextChecked }));
  }

  function handleRestablecerRolBase() {
    if (!usuario) return;
    const mapaBase: Record<string, boolean> = {};
    for (const [modulo, acciones] of Object.entries(catalogo)) {
      for (const accion of acciones) {
        mapaBase[`${modulo}:${accion}`] = tienePermisoBase(usuario.rol, modulo, accion);
      }
    }
    setEfectivos(mapaBase);
  }

  async function handleGuardar() {
    if (!usuario) return;
    setSaving(true);
    setError(null);
    try {
      const overrides = calcularOverridesDesdeMapa(usuario.rol, catalogo, efectivos);
      await api.actualizarPermisos(usuario.id, overrides);
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "No se pudieron guardar los permisos.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      title={`Permisos de ${usuario.nombre}`}
      description={`Rol base: ${ROL_LABEL[usuario.rol]} (${usuario.email}). Los cambios respecto al rol base se guardan como overrides.`}
      maxWidthClass="max-w-3xl"
      onClose={onClose}
    >
      {error && (
        <div
          role="alert"
          className="mb-4 rounded-sm border-l-4 border-danger bg-page px-4 py-3 text-small text-danger"
        >
          <span aria-hidden="true" className="mr-1.5 font-semibold">
            ✕
          </span>
          {error}
        </div>
      )}

      {loading ? (
        <p className="py-8 text-center text-body">Cargando catálogo de permisos…</p>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-subtle bg-page px-4 py-2.5 text-small">
            <span className="text-body">
              Overrides activos:{" "}
              <strong className="font-semibold text-heading tabular-nums">
                {overridesActuales.length}
              </strong>
            </span>
            <button
              type="button"
              onClick={handleRestablecerRolBase}
              disabled={saving || overridesActuales.length === 0}
              className="rounded-sm border border-subtle bg-surface px-3 py-1.5 text-small font-semibold text-heading hover:bg-page disabled:opacity-50"
            >
              Restablecer a rol base
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {Object.entries(catalogo)
              .filter(([modulo]) => isModuloHabilitado(modulo))
              .map(([modulo, acciones]) => (
              <fieldset
                key={modulo}
                className="rounded-sm border border-subtle bg-surface p-3"
              >
                <legend className="px-1 text-small font-semibold text-heading">
                  {MODULO_LABEL[modulo] ?? modulo}
                </legend>
                <div className="mt-2 space-y-2">
                  {acciones.map((accion) => {
                    const key = `${modulo}:${accion}`;
                    const checked = Boolean(efectivos[key]);
                    const base = tienePermisoBase(usuario.rol, modulo, accion);
                    return (
                      <CheckboxPermiso
                        key={key}
                        modulo={modulo}
                        accion={accion}
                        checked={checked}
                        personalizado={checked !== base}
                        disabled={saving}
                        onChange={(next) => handleToggle(modulo, accion, next)}
                      />
                    );
                  })}
                </div>
              </fieldset>
            ))}
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-subtle pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="rounded-sm border border-subtle bg-surface px-4 py-2 text-small font-semibold text-heading hover:bg-page"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => void handleGuardar()}
              disabled={saving}
              className="rounded-sm bg-primary px-4 py-2 text-small font-semibold text-inverse hover:bg-secondary disabled:opacity-60"
            >
              {saving ? "Guardando…" : "Guardar permisos"}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
