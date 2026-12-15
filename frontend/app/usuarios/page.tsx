"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { ConfirmModal } from "@/components/ConfirmModal";
import { ModalCrearUsuario } from "@/components/ModalCrearUsuario";
import { ModalGestionPermisos } from "@/components/ModalGestionPermisos";
import { ModalResetPassword } from "@/components/ModalResetPassword";
import { TablaUsuarios } from "@/components/TablaUsuarios";
import { useAuth } from "@/context/AuthContext";
import { ApiError, api } from "@/lib/api";
import { ROL_LABEL } from "@/lib/format";
import type { Rol, Usuario, UsuarioCreateResponse } from "@/types";

const ROLES_FILTRO: readonly Rol[] = [
  "acomodador",
  "supervisor",
  "tecnico",
  "gerente",
  "sistema",
];

export default function UsuariosPage() {
  const { ready, user, hasPermission } = useAuth();
  const router = useRouter();
  const puedeAdmin = hasPermission("usuarios", "admin");

  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filtros
  const [filtroRol, setFiltroRol] = useState<string>("");
  const [filtroActivo, setFiltroActivo] = useState<string>("");
  const [filtroEmail, setFiltroEmail] = useState<string>("");

  // Modales
  const [modalCrearOpen, setModalCrearOpen] = useState(false);
  const [usuarioEditar, setUsuarioEditar] = useState<Usuario | null>(null);
  const [usuarioPermisos, setUsuarioPermisos] = useState<Usuario | null>(null);
  const [resetInfo, setResetInfo] = useState<{
    email: string;
    passwordTemporal: string;
    titulo: string;
  } | null>(null);
  const [usuarioConfirmToggle, setUsuarioConfirmToggle] = useState<Usuario | null>(null);
  const [usuarioConfirmReset, setUsuarioConfirmReset] = useState<Usuario | null>(null);

  useEffect(() => {
    if (!ready) return;
    if (user && !puedeAdmin) {
      router.replace("/incidencias");
    }
  }, [ready, user, puedeAdmin, router]);

  const cargarUsuarios = useCallback(async () => {
    if (!puedeAdmin) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.getUsuarios({
        rol: filtroRol ? (filtroRol as Rol) : undefined,
        activo:
          filtroActivo === "true"
            ? true
            : filtroActivo === "false"
              ? false
              : undefined,
        email: filtroEmail.trim() || undefined,
      });
      setUsuarios(res.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "No se pudo cargar la lista de usuarios.");
    } finally {
      setLoading(false);
    }
  }, [puedeAdmin, filtroRol, filtroActivo, filtroEmail]);

  useEffect(() => {
    if (!ready || !puedeAdmin) return;
    void cargarUsuarios();
  }, [ready, puedeAdmin, cargarUsuarios]);

  if (!ready || !puedeAdmin) {
    return (
      <div className="py-12 text-center text-body">Verificando permisos de administración…</div>
    );
  }

  async function handleToggleActivo(u: Usuario) {
    setBusyId(u.id);
    setError(null);
    setNotice(null);
    try {
      const updated = await api.activarDesactivarUsuario(u.id, !u.activo);
      setUsuarios((prev) => prev.map((item) => (item.id === u.id ? updated : item)));
      setNotice(
        `Usuario ${updated.nombre} ${updated.activo ? "activado" : "desactivado"} correctamente.`,
      );
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "No se pudo cambiar el estado del usuario.",
      );
    } finally {
      setBusyId(null);
      setUsuarioConfirmToggle(null);
    }
  }

  async function handleResetPassword(u: Usuario) {
    setBusyId(u.id);
    setError(null);
    setNotice(null);
    try {
      const res = await api.resetPassword(u.id);
      setUsuarios((prev) =>
        prev.map((item) =>
          item.id === u.id ? { ...item, debe_cambiar_password: true } : item,
        ),
      );
      setResetInfo({
        email: res.email,
        passwordTemporal: res.password_temporal,
        titulo: "Contraseña reseteada",
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "No se pudo resetear la contraseña.");
    } finally {
      setBusyId(null);
      setUsuarioConfirmReset(null);
    }
  }

  function handleCreated(res: UsuarioCreateResponse) {
    setNotice(`Usuario ${res.nombre} creado correctamente.`);
    void cargarUsuarios();
    if (res.password_temporal) {
      setResetInfo({
        email: res.email,
        passwordTemporal: res.password_temporal,
        titulo: "Usuario creado con clave temporal",
      });
    }
  }

  function handleUpdated(updated: Usuario) {
    setUsuarios((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    setNotice(`Usuario ${updated.nombre} actualizado correctamente.`);
  }

  const activosCount = usuarios.filter((u) => u.activo).length;
  const inactivosCount = usuarios.length - activosCount;

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-subtle pb-4">
        <div>
          <h1 className="text-h1 text-heading">Gestión de usuarios y permisos</h1>
          <p className="mt-1 text-body">
            Administre cuentas del personal, estados de acceso, reseteo de contraseñas y
            permisos granulares por módulo.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setUsuarioEditar(null);
            setModalCrearOpen(true);
          }}
          className="rounded-sm bg-primary px-4 py-2 text-small font-semibold text-inverse hover:bg-secondary"
        >
          + Crear usuario
        </button>
      </div>

      {/* KPIs rápidos */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-sm border border-subtle bg-surface px-4 py-3">
          <p className="text-small font-semibold uppercase tracking-wide text-body">
            Total mostrados
          </p>
          <p className="mt-1 text-h1 font-bold text-heading tabular-nums">
            {usuarios.length}
          </p>
        </div>
        <div className="rounded-sm border border-subtle bg-surface px-4 py-3">
          <p className="text-small font-semibold uppercase tracking-wide text-body">
            Cuentas activas
          </p>
          <p className="mt-1 text-h1 font-bold text-success tabular-nums">
            {activosCount}
          </p>
        </div>
        <div className="rounded-sm border border-subtle bg-surface px-4 py-3">
          <p className="text-small font-semibold uppercase tracking-wide text-body">
            Cuentas inactivas
          </p>
          <p className="mt-1 text-h1 font-bold text-danger tabular-nums">
            {inactivosCount}
          </p>
        </div>
      </div>

      {/* Filtros */}
      <div className="grid gap-3 rounded-md border border-subtle bg-surface p-4 sm:grid-cols-4">
        <div>
          <label htmlFor="f-rol" className="block text-small font-semibold text-heading">
            Rol
          </label>
          <select
            id="f-rol"
            value={filtroRol}
            onChange={(e) => setFiltroRol(e.target.value)}
            className="mt-1 w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-small text-heading focus:border-primary focus:outline-none"
          >
            <option value="">Todos los roles</option>
            {ROLES_FILTRO.map((r) => (
              <option key={r} value={r}>
                {ROL_LABEL[r]}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="f-activo" className="block text-small font-semibold text-heading">
            Estado
          </label>
          <select
            id="f-activo"
            value={filtroActivo}
            onChange={(e) => setFiltroActivo(e.target.value)}
            className="mt-1 w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-small text-heading focus:border-primary focus:outline-none"
          >
            <option value="">Todos</option>
            <option value="true">Activos</option>
            <option value="false">Inactivos</option>
          </select>
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="f-email" className="block text-small font-semibold text-heading">
            Buscar por email
          </label>
          <input
            id="f-email"
            type="search"
            value={filtroEmail}
            onChange={(e) => setFiltroEmail(e.target.value)}
            placeholder="Filtrar por correo electrónico…"
            className="mt-1 w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-small text-heading focus:border-primary focus:outline-none"
          />
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-r-sm border-l-4 border-danger bg-surface px-4 py-3 text-small text-danger"
        >
          <span>
            <span aria-hidden="true" className="mr-1.5 font-bold">
              ✕
            </span>
            {error}
          </span>
          <button
            type="button"
            onClick={() => void cargarUsuarios()}
            className="rounded-sm border border-subtle bg-surface px-3 py-1 font-semibold text-heading hover:bg-page"
          >
            Reintentar
          </button>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="rounded-sm border-l-4 border-success bg-surface px-4 py-3 text-small text-success"
        >
          <span aria-hidden="true" className="mr-1.5 font-bold">
            ✓
          </span>
          {notice}
        </div>
      )}

      {loading ? (
        <div className="rounded-md border border-subtle bg-surface px-6 py-10 text-center text-body">
          Cargando usuarios…
        </div>
      ) : (
        <TablaUsuarios
          usuarios={usuarios}
          busyId={busyId}
          onEditar={(u) => {
            setUsuarioEditar(u);
            setModalCrearOpen(true);
          }}
          onToggleActivo={(u) => setUsuarioConfirmToggle(u)}
          onResetPassword={(u) => setUsuarioConfirmReset(u)}
          onGestionarPermisos={(u) => setUsuarioPermisos(u)}
        />
      )}

      <ModalCrearUsuario
        open={modalCrearOpen}
        usuarioEditar={usuarioEditar}
        onClose={() => {
          setModalCrearOpen(false);
          setUsuarioEditar(null);
        }}
        onCreated={handleCreated}
        onUpdated={handleUpdated}
      />

      <ModalGestionPermisos
        open={usuarioPermisos !== null}
        usuario={usuarioPermisos}
        onClose={() => setUsuarioPermisos(null)}
        onSaved={() => {
          setNotice("Permisos actualizados correctamente.");
          void cargarUsuarios();
        }}
      />

      <ModalResetPassword
        open={resetInfo !== null}
        email={resetInfo?.email ?? ""}
        passwordTemporal={resetInfo?.passwordTemporal ?? ""}
        titulo={resetInfo?.titulo}
        onClose={() => setResetInfo(null)}
      />

      <ConfirmModal
        open={usuarioConfirmToggle !== null}
        title={
          usuarioConfirmToggle?.activo
            ? `Desactivar cuenta de ${usuarioConfirmToggle.nombre}`
            : `Reactivar cuenta de ${usuarioConfirmToggle?.nombre ?? ""}`
        }
        description={
          usuarioConfirmToggle?.activo
            ? `¿Confirma que desea suspender el acceso de ${usuarioConfirmToggle.email}?`
            : `¿Confirma que desea habilitar nuevamente el acceso de ${usuarioConfirmToggle?.email ?? ""}?`
        }
        impacto={
          usuarioConfirmToggle?.activo
            ? "El usuario no podrá iniciar sesión ni operar en ningún módulo hasta ser reactivado."
            : undefined
        }
        confirmLabel={usuarioConfirmToggle?.activo ? "Sí, desactivar" : "Sí, activar"}
        variant={usuarioConfirmToggle?.activo ? "danger" : "primary"}
        loading={usuarioConfirmToggle !== null && busyId === usuarioConfirmToggle.id}
        onConfirm={() => {
          if (usuarioConfirmToggle) void handleToggleActivo(usuarioConfirmToggle);
        }}
        onCancel={() => setUsuarioConfirmToggle(null)}
      />

      <ConfirmModal
        open={usuarioConfirmReset !== null}
        title={`Resetear contraseña de ${usuarioConfirmReset?.nombre ?? ""}`}
        description={`Se generará una contraseña temporal nueva para ${usuarioConfirmReset?.email ?? ""}.`}
        impacto="La contraseña actual dejará de funcionar de inmediato y el usuario deberá cambiarla al ingresar."
        confirmLabel="Sí, generar clave temporal"
        variant="danger"
        loading={usuarioConfirmReset !== null && busyId === usuarioConfirmReset.id}
        onConfirm={() => {
          if (usuarioConfirmReset) void handleResetPassword(usuarioConfirmReset);
        }}
        onCancel={() => setUsuarioConfirmReset(null)}
      />
    </section>
  );
}
