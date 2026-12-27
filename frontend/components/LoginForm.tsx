"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

import { useAuth } from "@/context/AuthContext";
import { errorMessage } from "@/lib/api";

export function LoginForm() {
  const { user, ready, login } = useAuth();
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mostrarPassword, setMostrarPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [mostrarAyuda, setMostrarAyuda] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [despertando, setDespertando] = useState(false);

  // Pre-calentamiento silencioso del contenedor API + pool de BD mientras el usuario escribe
  useEffect(() => {
    const controller = new AbortController();
    fetch("/backend/health?warm=1", { cache: "no-store", signal: controller.signal }).catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!ready || !user) return;
    router.replace(user.debe_cambiar_password ? "/cambiar-password" : "/resumen");
  }, [ready, user, router]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("sesion") === "expirada") {
      setAviso("Su sesión expiró. Inicie sesión nuevamente.");
    }
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!email.trim() || !password) {
      setError("Ingrese su correo corporativo y contraseña.");
      return;
    }
    setEnviando(true);
    setDespertando(false);
    setError(null);
    const slowTimer = window.setTimeout(() => setDespertando(true), 3500);
    try {
      const sessionUser = await login(email, password);
      router.replace(sessionUser.debe_cambiar_password ? "/cambiar-password" : "/resumen");
    } catch (err) {
      setError(errorMessage(err));
      setEnviando(false);
    } finally {
      window.clearTimeout(slowTimer);
      setDespertando(false);
    }
  }

  return (
    <section
      aria-label="Acceso a Cines Unidos Operaciones"
      className="flex h-full w-full flex-col justify-between bg-surface text-body dark:bg-page lg:w-1/2"
    >
      <div className="flex flex-1 items-center px-6 sm:px-10">
        <div className="animate-cinema-enter mx-auto w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3.5">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="86.32 88.29 567.18 567.18"
              role="img"
              aria-label="Cines Unidos"
              className="h-12 w-12 shrink-0"
            >
              <path
                fill="var(--color-primary)"
                d="M369.91,138.3c31.55,0,62.14,6.17,90.9,18.33,27.81,11.76,52.79,28.61,74.26,50.08,21.47,21.47,38.32,46.45,50.08,74.26,12.17,28.76,18.33,59.35,18.33,90.9s-6.17,62.14-18.33,90.9c-11.76,27.81-28.61,52.79-50.08,74.26-21.47,21.47-46.45,38.32-74.26,50.08-28.76,12.17-59.35,18.33-90.9,18.33s-62.14-6.17-90.9-18.33c-27.81-11.76-52.79-28.61-74.26-50.08-21.47-21.47-38.32-46.45-50.08-74.26-12.17-28.76-18.33-59.35-18.33-90.9s6.17-62.14,18.33-90.9c11.76-27.81,28.61-52.79,50.08-74.26,21.47-21.47,46.45-38.32,74.26-50.08,28.76-12.17,59.35-18.33,90.9-18.33M369.91,88.29c-156.62,0-283.59,126.97-283.59,283.59s126.97,283.59,283.59,283.59,283.59-126.97,283.59-283.59S526.53,88.29,369.91,88.29h0Z"
              />
              <path
                fill="var(--color-primary)"
                d="M338.54,525.08v-234.76l-66.48,20.67v-63.52l148.5-49.71v327.32h-82.01Z"
              />
            </svg>
            <div className="flex flex-col leading-none">
              <span className="text-h2 font-semibold text-heading">
                Cines Unidos
              </span>
              <span className="mt-1 text-small font-semibold text-primary-ink">
                Operaciones del circuito
              </span>
            </div>
          </div>

          <h1 className="text-h1 text-heading">Iniciar sesión</h1>
          <p className="mt-2 text-body text-muted">
            Ingrese sus credenciales corporativas para acceder al sistema.
          </p>

          {process.env.NEXT_PUBLIC_APP_ENV === "qa" && (
            <div
              role="status"
              className="mt-4 rounded-r-sm border-l-4 border-warning bg-page px-3.5 py-2.5 text-small text-body dark:rounded-sm dark:border dark:border-subtle dark:border-l-2 dark:border-l-warning dark:bg-surface"
            >
              <p className="font-bold text-warning">
                <span aria-hidden="true">⚠ </span>
                Ambiente de Pruebas (QA)
              </p>
              <p className="mt-0.5 text-small text-muted">
                Conectado a <code>cines_db_qa</code> (:8011). Los cambios aquí no afectan producción.
              </p>
            </div>
          )}

          {aviso && (
            <p
              role="status"
              className="reveal-panel mt-5 rounded-r-sm border-l-4 border-warning bg-page px-3.5 py-2.5 text-small font-medium text-warning"
            >
              <span aria-hidden="true">⚠ </span>
              {aviso}
            </p>
          )}

          <form onSubmit={handleSubmit} noValidate className="mt-6 flex flex-col gap-4">
            <div>
              <label htmlFor="email" className="mb-1.5 block text-small font-semibold text-heading">
                Correo electrónico
              </label>
              <input
                id="email"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
                aria-invalid={Boolean(error && !email.trim())}
                placeholder="nombre@cinesunidos.com"
                className="login-input-themed h-11 w-full rounded-sm border border-subtle bg-surface px-3.5 text-body text-heading placeholder:text-muted focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label htmlFor="password" className="text-small font-semibold text-heading">
                  Contraseña
                </label>
                <button
                  type="button"
                  onClick={() => setMostrarAyuda((prev) => !prev)}
                  aria-expanded={mostrarAyuda}
                  aria-controls="login-ayuda"
                  className="press-text-action text-small font-semibold text-primary-ink hover:underline"
                >
                  ¿Olvidó su contraseña?
                </button>
              </div>

              <div className="relative flex items-center">
                <input
                  id="password"
                  type={mostrarPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                  aria-invalid={Boolean(error && !password)}
                  placeholder="Ingrese su contraseña"
                  className="login-input-themed h-11 w-full rounded-sm border border-subtle bg-surface pl-3.5 pr-11 text-body text-heading placeholder:text-muted focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
                />
                <button
                  type="button"
                  onClick={() => setMostrarPassword((prev) => !prev)}
                  aria-label={mostrarPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                  aria-pressed={mostrarPassword}
                  className="press-tactile absolute right-1 flex h-9 w-9 items-center justify-center rounded-sm text-muted hover:bg-page hover:text-heading"
                >
                  <span className="relative block h-[18px] w-[18px]">
                    <svg
                      data-visible={!mostrarPassword}
                      className="state-swap absolute inset-0"
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                    <svg
                      data-visible={mostrarPassword}
                      className="state-swap absolute inset-0"
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20C7 20 2.73 16.89 1 12c.73-2.06 1.98-3.87 3.6-5.27" />
                      <path d="M9.9 4.24A10.94 10.94 0 0 1 12 4c5 0 9.27 3.11 11 8a11.05 11.05 0 0 1-2.16 3.19" />
                      <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
                      <line x1="1" y1="1" x2="23" y2="23" />
                    </svg>
                  </span>
                </button>
              </div>

              <div
                id="login-ayuda"
                data-open={mostrarAyuda}
                aria-hidden={!mostrarAyuda}
                className="popover-layer"
              >
                <div className="popover-layer-inner">
                  <div className="mt-2.5 rounded-sm border border-subtle bg-page px-3 py-2.5 text-small text-body dark:bg-surface">
                    <p className="font-semibold text-heading">Restablecimiento de acceso</p>
                    <p className="mt-1">
                      Solicite al gerente de sede o al administrador del sistema generar una clave
                      temporal desde el módulo <strong>Usuarios y permisos</strong>.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {error && (
              <p
                role="alert"
                className="reveal-panel rounded-r-sm border-l-4 border-danger bg-page px-3.5 py-2.5 text-small font-medium text-danger"
              >
                <span aria-hidden="true">⚠ </span>
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={enviando}
              className="press-tactile btn-primary-dark relative mt-1 flex h-11 w-full items-center justify-center rounded-sm bg-primary px-4 text-body font-semibold text-inverse hover:bg-secondary disabled:cursor-wait disabled:opacity-60"
            >
              <span data-visible={!enviando} className="state-swap">
                Iniciar sesión
              </span>
              <span
                data-visible={enviando}
                aria-hidden={!enviando}
                className="state-swap absolute inset-0 flex items-center justify-center"
              >
                {despertando ? "Conectando servidor…" : "Validando…"}
              </span>
            </button>
          </form>
        </div>
      </div>

      <footer className="flex items-center justify-between border-t border-subtle px-6 py-5 text-small text-muted sm:px-10">
        <span>© Cines Unidos · Operaciones Internas</span>
        <button
          type="button"
          onClick={() => {
            setMostrarAyuda(true);
            requestAnimationFrame(() => {
              document.getElementById("login-ayuda")?.scrollIntoView({ behavior: "smooth", block: "center" });
            });
          }}
          className="press-text-action font-semibold text-body hover:text-primary-ink"
        >
          Soporte TI
        </button>
      </footer>
    </section>
  );
}
