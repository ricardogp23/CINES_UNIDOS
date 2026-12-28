"use client";

import { useEffect, useState, type FormEvent } from "react";

import { CheckboxPermiso } from "@/components/CheckboxPermiso";
import { Modal } from "@/components/Modal";
import { useSedeActiva } from "@/context/SedeContext";
import { ApiError, api } from "@/lib/api";
import { ROL_LABEL } from "@/lib/format";
import {
  MODULO_LABEL,
  calcularOverridesDesdeMapa,
  tienePermisoBase,
} from "@/lib/permisos";
import type { CatalogoPermisos, Rol, Usuario, UsuarioCreateResponse } from "@/types";

const ROLES_EDITABLES: readonly Rol[] = [
  "acomodador",
  "supervisor",
  "tecnico",
  "gerente",
  "sistema",
];

interface ModalCrearUsuarioProps {
  open: boolean;
  usuarioEditar: Usuario | null;
  onClose: () => void;
  onCreated: (res: UsuarioCreateResponse) => void;
  onUpdated: (usuario: Usuario) => void;
}

export function ModalCrearUsuario({
  open,
  usuarioEditar,
  onClose,
  onCreated,
  onUpdated,
}: ModalCrearUsuarioProps) {
  const isEdit = usuarioEditar !== null;
  const { sedes, esCorporativo, sedeActivaId } = useSedeActiva();

  const [nombre, setNombre] = useState("");
  const [email, setEmail] = useState("");
  const [rol, setRol] = useState<Rol>("acomodador");
  const [cineId, setCineId] = useState<number | null>(null);
  const [generarTemporal, setGenerarTemporal] = useState(true);
  const [passwordInicial, setPasswordInicial] = useState("");
  const [mostrarPermisos, setMostrarPermisos] = useState(false);
  const [catalogo, setCatalogo] = useState<CatalogoPermisos>({});
  const [efectivos, setEfectivos] = useState<Record<string, boolean>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (usuarioEditar) {
      setNombre(usuarioEditar.nombre);
      setEmail(usuarioEditar.email);
      setRol(usuarioEditar.rol);
      setCineId(usuarioEditar.cine_id ?? null);
      setMostrarPermisos(false);
    } else {
      setNombre("");
      setEmail("");
      setRol("acomodador");
      setCineId(esCorporativo ? null : sedeActivaId);
      setGenerarTemporal(true);
      setPasswordInicial("");
      setMostrarPermisos(false);
    }
  }, [open, usuarioEditar, esCorporativo, sedeActivaId]);

  // Cargar catálogo cuando el admin despliega permisos opcionales al crear
  useEffect(() => {
    if (!open || isEdit || !mostrarPermisos) return;
    if (Object.keys(catalogo).length > 0) return;

    api
      .getCatalogoPermisos()
      .then((cat) => {
        setCatalogo(cat);
        const mapa: Record<string, boolean> = {};
        for (const [modulo, acciones] of Object.entries(cat)) {
          for (const accion of acciones) {
            mapa[`${modulo}:${accion}`] = tienePermisoBase(rol, modulo, accion);
          }
        }
        setEfectivos(mapa);
      })
      .catch(() => {
        // Silencioso; el admin puede crear sin overrides
      });
  }, [open, isEdit, mostrarPermisos, catalogo, rol]);

  // Al cambiar el rol en modo creación con permisos desplegados, reinicia el mapa al nuevo rol base
  function handleRolChange(nuevoRol: Rol) {
    setRol(nuevoRol);
    if (!isEdit && Object.keys(catalogo).length > 0) {
      const mapa: Record<string, boolean> = {};
      for (const [modulo, acciones] of Object.entries(catalogo)) {
        for (const accion of acciones) {
          mapa[`${modulo}:${accion}`] = tienePermisoBase(nuevoRol, modulo, accion);
        }
      }
      setEfectivos(mapa);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!isEdit && !generarTemporal && passwordInicial.length < 8) {
      setError("La contraseña inicial debe tener al menos 8 caracteres.");
      return;
    }

    setSubmitting(true);
    try {
      if (isEdit && usuarioEditar) {
        const updated = await api.actualizarUsuario(usuarioEditar.id, {
          nombre: nombre.trim(),
          email: email.trim(),
          rol,
          cine_id: esCorporativo ? cineId : (usuarioEditar.cine_id ?? sedeActivaId),
        });
        onUpdated(updated);
        onClose();
      } else {
        const overrides =
          mostrarPermisos && Object.keys(catalogo).length > 0
            ? calcularOverridesDesdeMapa(rol, catalogo, efectivos)
            : undefined;

        const created = await api.crearUsuario({
          nombre: nombre.trim(),
          email: email.trim(),
          rol,
          cine_id: esCorporativo ? cineId : sedeActivaId,
          password: generarTemporal ? null : passwordInicial,
          permisos: overrides && overrides.length > 0 ? overrides : undefined,
        });
        onCreated(created);
        onClose();
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "No se pudo guardar el usuario.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      title={isEdit ? "Editar usuario" : "Crear usuario"}
      description={
        isEdit
          ? "Actualiza los datos básicos y el rol base de la cuenta."
          : "Registra un nuevo colaborador. Puedes generar una contraseña temporal automática."
      }
      maxWidthClass={mostrarPermisos ? "max-w-3xl" : "max-w-lg"}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded-sm border-l-4 border-danger bg-page px-4 py-3 text-small text-danger"
          >
            <span aria-hidden="true" className="mr-1.5 font-semibold">
              ✕
            </span>
            {error}
          </div>
        )}

        <div>
          <label htmlFor="usr-nombre" className="block text-small font-semibold text-heading">
            Nombre completo
          </label>
          <input
            id="usr-nombre"
            type="text"
            required
            minLength={2}
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            placeholder="Ej. María González"
            className="mt-1 w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
          />
        </div>

        <div>
          <label htmlFor="usr-email" className="block text-small font-semibold text-heading">
            Correo electrónico
          </label>
          <input
            id="usr-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="colaborador@cinesunidos.com"
            className="mt-1 w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="usr-rol" className="block text-small font-semibold text-heading">
              Rol base
            </label>
            <select
              id="usr-rol"
              value={rol}
              onChange={(e) => handleRolChange(e.target.value as Rol)}
              className="mt-1 w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
            >
              {ROLES_EDITABLES.map((r) => (
                <option key={r} value={r}>
                  {ROL_LABEL[r]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="usr-sede" className="block text-small font-semibold text-heading">
              Alcance / Sede asignada
            </label>
            <select
              id="usr-sede"
              value={cineId ?? ""}
              disabled={!esCorporativo || submitting}
              onChange={(e) =>
                setCineId(e.target.value ? Number(e.target.value) : null)
              }
              className="mt-1 w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60 disabled:cursor-not-allowed disabled:bg-page disabled:opacity-75"
            >
              {esCorporativo && (
                <option value="">Corporativo (Todas las sedes)</option>
              )}
              {sedes.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nombre} — {s.ciudad}
                </option>
              ))}
            </select>
          </div>
        </div>

        <p className="rounded-sm border border-subtle bg-page px-3 py-2 text-small text-muted">
          {cineId === null ? (
            <>
              <span className="font-semibold text-heading">Acceso Corporativo:</span>{" "}
              verá y operará sobre las {sedes.length || 20} sedes del circuito con selector global en barra superior.
            </>
          ) : (
            <>
              <span className="font-semibold text-heading">Acceso restringido a sede:</span>{" "}
              solo podrá consultar y gestionar la operación de la sede seleccionada.
            </>
          )}
        </p>

        {!isEdit && (
          <>
            <div className="rounded-sm border border-subtle bg-page p-3">
              <label className="flex cursor-pointer items-center gap-2 text-small font-semibold text-heading">
                <input
                  type="checkbox"
                  checked={generarTemporal}
                  onChange={(e) => setGenerarTemporal(e.target.checked)}
                  className="h-4 w-4 accent-[var(--color-primary)]"
                />
                Generar contraseña temporal automáticamente
              </label>

              {!generarTemporal && (
                <div className="mt-3">
                  <label
                    htmlFor="usr-password"
                    className="block text-small font-semibold text-heading"
                  >
                    Contraseña inicial (mín. 8 caracteres)
                  </label>
                  <input
                    id="usr-password"
                    type="password"
                    required
                    minLength={8}
                    value={passwordInicial}
                    onChange={(e) => setPasswordInicial(e.target.value)}
                    placeholder="••••••••"
                    className="mt-1 w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
                  />
                </div>
              )}
            </div>

            <div className="border-t border-subtle pt-3">
              <button
                type="button"
                onClick={() => setMostrarPermisos((v) => !v)}
                className="text-small font-semibold text-primary-ink underline underline-offset-4 hover:text-secondary-ink"
              >
                {mostrarPermisos
                  ? "Ocultar permisos personalizados opcionales"
                  : "+ Configurar permisos personalizados (opcional)"}
              </button>

              {mostrarPermisos && Object.keys(catalogo).length > 0 && (
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {Object.entries(catalogo).map(([modulo, acciones]) => (
                    <fieldset
                      key={modulo}
                      className="rounded-sm border border-subtle bg-surface p-2.5"
                    >
                      <legend className="px-1 text-small font-semibold text-heading">
                        {MODULO_LABEL[modulo] ?? modulo}
                      </legend>
                      <div className="mt-1.5 space-y-1.5">
                        {acciones.map((accion) => {
                          const key = `${modulo}:${accion}`;
                          const checked = Boolean(efectivos[key]);
                          const base = tienePermisoBase(rol, modulo, accion);
                          return (
                            <CheckboxPermiso
                              key={key}
                              modulo={modulo}
                              accion={accion}
                              checked={checked}
                              personalizado={checked !== base}
                              disabled={submitting}
                              onChange={(next) =>
                                setEfectivos((prev) => ({ ...prev, [key]: next }))
                              }
                            />
                          );
                        })}
                      </div>
                    </fieldset>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        <div className="flex items-center justify-end gap-3 border-t border-subtle pt-4">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-sm border border-subtle bg-surface px-4 py-2 text-small font-semibold text-heading hover:bg-page"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-sm bg-primary px-4 py-2 text-small font-semibold text-inverse hover:bg-secondary disabled:opacity-60"
          >
            {submitting
              ? "Guardando…"
              : isEdit
                ? "Guardar cambios"
                : "Crear usuario"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
