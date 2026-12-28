"use client";

import { ROL_LABEL } from "@/lib/format";
import type { Usuario } from "@/types";

interface TablaUsuariosProps {
  usuarios: Usuario[];
  sedePorId: Map<number, string>;
  busyId: number | null;
  puedeCambiarPermisos: boolean;
  onEditar: (usuario: Usuario) => void;
  onToggleActivo: (usuario: Usuario) => void;
  onResetPassword: (usuario: Usuario) => void;
  onGestionarPermisos: (usuario: Usuario) => void;
}

export function TablaUsuarios({
  usuarios,
  sedePorId,
  busyId,
  puedeCambiarPermisos,
  onEditar,
  onToggleActivo,
  onResetPassword,
  onGestionarPermisos,
}: TablaUsuariosProps) {
  if (usuarios.length === 0) {
    return (
      <div className="rounded-md border border-subtle bg-surface px-6 py-10 text-center text-body">
        No se encontraron usuarios con los filtros seleccionados.
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-md border border-subtle bg-surface">
      <table className="w-full border-collapse text-left text-body">
        <thead className="sticky top-0 z-10 bg-thead text-small font-semibold text-thead-text">
          <tr>
            <th className="px-4 py-3">Nombre</th>
            <th className="px-4 py-3">Email</th>
            <th className="px-4 py-3">Rol</th>
            <th className="px-4 py-3">Alcance / Sede</th>
            <th className="px-4 py-3">Estado</th>
            <th className="px-4 py-3 text-right">Acciones</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-subtle">
          {usuarios.map((u) => {
            const isBusy = busyId === u.id;
            const esCorp = u.cine_id == null;
            const nombreSede = u.cine_id != null ? (sedePorId.get(u.cine_id) ?? `Sede #${u.cine_id}`) : null;
            return (
              <tr key={u.id} className="hover:bg-page">
                <td className="px-4 py-3 font-semibold text-heading">
                  {u.nombre}
                  {u.debe_cambiar_password && (
                    <span className="ml-2 inline-flex items-center gap-1 rounded-sm bg-warning px-1.5 py-0.5 text-small font-semibold text-on-warning">
                      <span aria-hidden="true">⚠</span>
                      Clave temporal
                    </span>
                  )}
                </td>
                <td className="px-4 py-3 text-body">{u.email}</td>
                <td className="px-4 py-3">
                  <span className="inline-flex items-center rounded-sm border border-subtle bg-page px-2 py-0.5 text-small font-semibold text-heading">
                    {ROL_LABEL[u.rol]}
                  </span>
                </td>
                <td className="px-4 py-3">
                  {esCorp ? (
                    <span className="inline-flex items-center gap-1.5 rounded-sm border border-primary/40 bg-page px-2 py-0.5 text-small font-semibold text-primary-ink">
                      <span aria-hidden="true">◆</span>
                      Corporativo
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-sm border border-subtle bg-page px-2 py-0.5 text-small font-medium text-heading">
                      <span aria-hidden="true" className="text-muted">●</span>
                      {nombreSede}
                    </span>
                  )}
                </td>
                <td className="px-4 py-3">
                  {u.activo ? (
                    <span className="inline-flex items-center gap-1 rounded-sm bg-success px-2 py-0.5 text-small font-semibold text-inverse">
                      <span aria-hidden="true">✓</span>
                      Activo
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-sm bg-danger px-2 py-0.5 text-small font-semibold text-on-danger">
                      <span aria-hidden="true">✕</span>
                      Inactivo
                    </span>
                  )}
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap justify-end gap-1.5">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onEditar(u)}
                      className="rounded-sm border border-subtle bg-surface px-2.5 py-1 text-small font-semibold text-heading hover:bg-page disabled:opacity-50"
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onToggleActivo(u)}
                      className="rounded-sm border border-subtle bg-surface px-2.5 py-1 text-small font-semibold text-heading hover:bg-page disabled:opacity-50"
                    >
                      {u.activo ? "Desactivar" : "Activar"}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onResetPassword(u)}
                      className="rounded-sm border border-subtle bg-surface px-2.5 py-1 text-small font-semibold text-heading hover:bg-page disabled:opacity-50"
                    >
                      Resetear clave
                    </button>
                    {puedeCambiarPermisos && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onGestionarPermisos(u)}
                        className="rounded-sm bg-primary px-2.5 py-1 text-small font-semibold text-inverse hover:bg-secondary disabled:opacity-50"
                      >
                        Permisos
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
