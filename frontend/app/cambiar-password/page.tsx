"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

import { useAuth } from "@/context/AuthContext";
import { api, errorMessage } from "@/lib/api";

function EyeIcon({ visible }: { visible: boolean }) {
  return visible ? (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="h-4 w-4" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 3l18 18M10.58 10.58A3 3 0 0 0 13.42 13.42M9.88 5.09A10.45 10.45 0 0 1 12 4.88c5 0 9.27 3.11 11 7.5a11.78 11.78 0 0 1-4.17 5.21M6.61 6.61A11.8 11.8 0 0 0 1 12.38c1.73 4.39 6 7.5 11 7.5 1.56 0 3.04-.31 4.39-.86" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="h-4 w-4" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M2 12s3.64-7 10-7 10 7 10 7-3.64 7-10 7-10-7-10-7z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export default function CambiarPasswordPage() {
  const { user, ready, markPasswordChanged, logout } = useAuth();
  const router = useRouter();

  const [passwordNueva, setPasswordNueva] = useState("");
  const [confirmarNueva, setConfirmarNueva] = useState("");
  const [mostrarNueva, setMostrarNueva] = useState(false);
  const [mostrarConfirmar, setMostrarConfirmar] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (ready && user && !user.debe_cambiar_password) {
      router.replace("/resumen");
    }
  }, [ready, user, router]);

  const cumpleLargo = passwordNueva.length >= 6;
  const coincide = confirmarNueva.length > 0 && passwordNueva === confirmarNueva;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!cumpleLargo) {
      setError("La nueva contraseña debe tener al menos 6 caracteres.");
      return;
    }
    if (passwordNueva !== confirmarNueva) {
      setError("Las contraseñas nuevas no coinciden.");
      return;
    }

    setEnviando(true);
    try {
      await api.cambiarPasswordObligatorio(passwordNueva);
      markPasswordChanged();
      router.replace("/resumen");
    } catch (err) {
      setError(errorMessage(err));
      setEnviando(false);
    }
  }

  return (
    <section className="rounded-md border border-subtle bg-surface p-6 sm:p-8">
      <h1 className="text-h1 text-heading">Cambio obligatorio de contraseña</h1>
      <p className="mt-1 max-w-prose text-body">
        Su cuenta ({user?.nombre ?? "sesión activa"}) tiene una contraseña temporal asignada. Establezca una contraseña personal para continuar al sistema.
      </p>

      <form onSubmit={handleSubmit} noValidate className="mt-6 flex flex-col gap-4">
        <div>
          <label htmlFor="pwd-nueva" className="mb-1 block text-small font-semibold text-heading">
            Nueva contraseña
          </label>
          <div className="relative">
            <input
              id="pwd-nueva"
              type={mostrarNueva ? "text" : "password"}
              value={passwordNueva}
              onChange={(event) => setPasswordNueva(event.target.value)}
              minLength={6}
              required
              aria-invalid={Boolean(error && !cumpleLargo)}
              className="w-full rounded-sm border border-subtle bg-surface py-2 pl-3 pr-11 text-body text-heading"
            />
            <button
              type="button"
              onClick={() => setMostrarNueva((v) => !v)}
              aria-label={mostrarNueva ? "Ocultar nueva contraseña" : "Mostrar nueva contraseña"}
              className="absolute right-1 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-sm text-muted transition-colors hover:bg-page hover:text-heading"
            >
              <EyeIcon visible={mostrarNueva} />
            </button>
          </div>
          <p className={`mt-1 text-small ${cumpleLargo ? "text-success" : "text-muted"}`}>
            {cumpleLargo ? "✓ Mínimo 6 caracteres cumplido." : "Debe contener al menos 6 caracteres."}
          </p>
        </div>

        <div>
          <label htmlFor="pwd-confirmar" className="mb-1 block text-small font-semibold text-heading">
            Confirmar nueva contraseña
          </label>
          <div className="relative">
            <input
              id="pwd-confirmar"
              type={mostrarConfirmar ? "text" : "password"}
              value={confirmarNueva}
              onChange={(event) => setConfirmarNueva(event.target.value)}
              minLength={6}
              required
              aria-invalid={Boolean(error && passwordNueva !== confirmarNueva)}
              className="w-full rounded-sm border border-subtle bg-surface py-2 pl-3 pr-11 text-body text-heading"
            />
            <button
              type="button"
              onClick={() => setMostrarConfirmar((v) => !v)}
              aria-label={mostrarConfirmar ? "Ocultar confirmación" : "Mostrar confirmación"}
              className="absolute right-1 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-sm text-muted transition-colors hover:bg-page hover:text-heading"
            >
              <EyeIcon visible={mostrarConfirmar} />
            </button>
          </div>
          {confirmarNueva.length > 0 && (
            <p className={`mt-1 text-small ${coincide ? "text-success" : "text-danger"}`}>
              {coincide ? "✓ Las contraseñas coinciden." : "✕ Las contraseñas aún no coinciden."}
            </p>
          )}
        </div>

        {error && (
          <p role="alert" className="rounded-r-sm border-l-4 border-danger bg-page px-3 py-2 text-small text-danger">
            <span aria-hidden="true">⚠ </span>
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-subtle pt-4">
          <button
            type="button"
            onClick={() => {
              logout();
              router.replace("/login");
            }}
            className="rounded-sm border border-subtle bg-surface px-4 py-2 text-small font-semibold text-body transition-colors hover:bg-page hover:text-heading"
          >
            Cerrar sesión
          </button>
          <button
            type="submit"
            disabled={enviando}
            className="rounded-sm bg-primary px-5 py-2.5 text-small font-semibold text-inverse transition-colors hover:bg-secondary disabled:cursor-wait disabled:opacity-60"
          >
            {enviando ? "Guardando…" : "Actualizar y entrar"}
          </button>
        </div>
      </form>
    </section>
  );
}
