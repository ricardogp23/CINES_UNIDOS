"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { BcvHeaderPill } from "@/components/BcvFilmstripRibbon";
import { Sidebar } from "@/components/Sidebar";

const CommandPalette = dynamic(
  () => import("@/components/CommandPalette").then((m) => m.CommandPalette),
  { ssr: false },
);
import { useAuth } from "@/context/AuthContext";
import { useSedeActiva } from "@/context/SedeContext";
import { useTheme } from "@/context/ThemeContext";
import { ROL_LABEL } from "@/lib/format";

const SIDEBAR_STORAGE_KEY = "cu_sidebar_collapsed";
const IS_QA = process.env.NEXT_PUBLIC_APP_ENV === "qa";

function getBreadcrumbModule(pathname: string): string {
  if (pathname.startsWith("/resumen")) return "Resumen hoy";
  if (pathname.startsWith("/checklists")) return "Checklist Operativo";
  if (pathname.startsWith("/sedes")) return "Sedes";
  if (pathname.startsWith("/incidencias")) return "Incidencias";
  if (pathname.startsWith("/reclamos")) return "Reclamos, Reembolsos y NPS";
  if (pathname.startsWith("/bitacora")) return "Bitácora Eléctrica y Circulares";
  if (pathname.startsWith("/activos")) return "Equipos de sala";
  if (pathname.startsWith("/ordenes")) return "Órdenes de mantenimiento";
  if (pathname.startsWith("/preventivo")) return "Preventivo y Horas Lámpara";
  if (pathname.startsWith("/turnos")) return "Turnos";
  if (pathname.startsWith("/disponibilidad")) return "Disponibilidad";
  if (pathname.startsWith("/productos")) return "Caramelería";
  if (pathname.startsWith("/movimientos")) return "Movimientos POS";
  if (pathname.startsWith("/mermas")) return "Mermas y Costos";
  if (pathname.startsWith("/compras")) return "Órdenes de Compra";
  if (pathname.startsWith("/facturacion")) return "Facturación";
  if (pathname.startsWith("/cartelera")) return "Cartelera y Formatos";
  if (pathname.startsWith("/eventos")) return "Eventos y Salas B2B";
  if (pathname.startsWith("/usuarios")) return "Usuarios y permisos";
  if (pathname.startsWith("/auditoria")) return "Auditoría del Sistema";
  if (pathname.startsWith("/configuracion")) return "Configuración";
  return "Operaciones";
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();
  const { sedes, sedeActivaId, sedeActiva, esCorporativo, setSedeActivaId } = useSedeActiva();
  const { isDark, toggleTheme } = useTheme();
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [sinRed, setSinRed] = useState(false);
  const mainRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [pathname]);

  useEffect(() => {
    try {
      setIsCollapsed(localStorage.getItem(SIDEBAR_STORAGE_KEY) === "true");
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    const syncNetwork = () => setSinRed(!navigator.onLine);
    syncNetwork();
    window.addEventListener("online", syncNetwork);
    window.addEventListener("offline", syncNetwork);
    return () => {
      window.removeEventListener("online", syncNetwork);
      window.removeEventListener("offline", syncNetwork);
    };
  }, []);

  function handleToggleCollapse() {
    setIsCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }

  function handleGoBack() {
    if (pathname === "/resumen") return;
    if (typeof window !== "undefined" && document.referrer.startsWith(window.location.origin)) {
      router.back();
    } else {
      router.push("/resumen");
    }
  }

  function handleLogout() {
    logout();
    router.replace("/login");
  }

  const initials = (user?.nombre || "CU")
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const modulo = getBreadcrumbModule(pathname);

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-page text-body">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-sm focus:bg-primary focus:px-4 focus:py-2 focus:text-small focus:font-semibold focus:text-inverse"
      >
        Saltar al contenido principal
      </a>

      <Sidebar
        isCollapsed={isCollapsed}
        onToggleCollapse={handleToggleCollapse}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {IS_QA && (
          <div
            role="status"
            aria-label="Entorno de pruebas QA"
            className="flex flex-shrink-0 items-center justify-between gap-2 bg-warning px-3 py-1 text-small font-semibold text-on-warning sm:px-6"
          >
            <span className="truncate">
              <span aria-hidden="true">⚠ </span>
              AMBIENTE DE PRUEBAS (QA) · Base de datos aislada: cines_db_qa
            </span>
            <span className="hidden flex-shrink-0 tabular-nums sm:inline">
              Web :3001 · API :8011
            </span>
          </div>
        )}

        <header className="flex h-14 flex-shrink-0 items-center justify-between gap-3 border-b border-subtle bg-surface px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Abrir menú de navegación"
              className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-sm border border-subtle text-heading transition-colors hover:bg-page lg:hidden"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <line x1="4" y1="6" x2="20" y2="6" />
                <line x1="4" y1="12" x2="20" y2="12" />
                <line x1="4" y1="18" x2="20" y2="18" />
              </svg>
            </button>

            {pathname !== "/resumen" && (
              <button
                type="button"
                onClick={handleGoBack}
                title="Volver"
                aria-label="Volver a la vista anterior"
                className="flex h-9 items-center gap-2 rounded-sm border border-subtle bg-surface px-3 text-small font-semibold text-heading transition-colors hover:border-primary hover:text-primary-ink"
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M19 12H5" />
                  <path d="m12 19-7-7 7-7" />
                </svg>
                <span className="hidden sm:inline">Volver</span>
              </button>
            )}

            <nav aria-label="Ruta actual" className="flex min-w-0 items-center gap-2 text-small">
              <Link
                href="/resumen"
                className="hidden font-medium text-muted transition-colors hover:text-heading md:inline"
              >
                Circuito
              </Link>
              <span aria-hidden="true" className="hidden text-muted md:inline">
                /
              </span>
              <span key={modulo} className="breadcrumb-enter truncate font-semibold text-heading">
                {modulo}
              </span>
              {IS_QA && (
                <span className="ml-1 inline-flex items-center rounded-sm border border-warning bg-page px-2 py-0.5 text-small font-semibold text-warning">
                  QA
                </span>
              )}
            </nav>
          </div>

          <div className="flex flex-shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Ir rápido a módulo (Ctrl+K)"
              title="Buscar módulo (Ctrl+K)"
              className="hidden h-9 items-center gap-2 rounded-sm border border-subtle bg-page px-3 text-small text-muted transition-colors hover:border-primary hover:text-heading md:inline-flex"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" />
              </svg>
              <span>Ir a…</span>
              <kbd className="rounded-sm border border-subtle bg-surface px-1.5 py-0.5 font-mono text-small text-muted">
                Ctrl K
              </kbd>
            </button>

            <BcvHeaderPill />

            {esCorporativo ? (
              sedes.length > 0 && (
                <div className="hidden items-center sm:flex">
                  <label htmlFor="sede-activa-global" className="sr-only">
                    Alcance o sede activa del circuito
                  </label>
                  <select
                    id="sede-activa-global"
                    value={sedeActivaId ?? ""}
                    onChange={(event) =>
                      setSedeActivaId(event.target.value ? Number(event.target.value) : null)
                    }
                    className="h-9 max-w-56 rounded-sm border border-subtle bg-page px-3 text-small font-medium text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
                  >
                    <option value="">Corporativo · Todas ({sedes.length})</option>
                    {sedes.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.nombre}
                      </option>
                    ))}
                  </select>
                </div>
              )
            ) : (
              user && (
                <div
                  title="Usuario con acceso exclusivo a esta sede"
                  className="hidden h-9 items-center gap-2 rounded-sm border border-subtle bg-page px-3 text-small font-semibold text-heading sm:inline-flex"
                >
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    className="shrink-0 text-primary-ink"
                  >
                    <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
                    <circle cx="12" cy="10" r="3" />
                  </svg>
                  <span className="max-w-44 truncate">
                    {sedeActiva?.nombre ?? user.cine_nombre ?? "Sede asignada"}
                  </span>
                </div>
              )
            )}

            {sinRed && (
              <span
                role="alert"
                className="inline-flex h-9 items-center gap-2 rounded-sm border border-danger bg-surface px-3 text-small font-semibold text-danger"
              >
                <span aria-hidden="true">⚠</span>
                Sin conexión
              </span>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
              title={isDark ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
              className="inline-flex h-9 items-center gap-2 rounded-sm border border-subtle bg-page px-3 text-small font-semibold text-heading transition-colors hover:border-primary hover:text-primary-ink"
            >
              {isDark ? (
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2" />
                  <path d="M12 20v2" />
                  <path d="m4.93 4.93 1.41 1.41" />
                  <path d="m17.66 17.66 1.41 1.41" />
                  <path d="M2 12h2" />
                  <path d="M20 12h2" />
                  <path d="m6.34 17.66-1.41 1.41" />
                  <path d="m19.07 4.93-1.41 1.41" />
                </svg>
              ) : (
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
                </svg>
              )}
              <span className="hidden xl:inline">{isDark ? "Claro" : "Oscuro"}</span>
            </button>

            {/* Usuario activo + Cerrar sesión arriba a la derecha */}
            {user && (
              <div className="flex items-center gap-2 border-l border-subtle pl-3">
                <div className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-sm bg-primary text-small font-semibold text-inverse"
                  >
                    {initials}
                  </span>
                  <div className="hidden text-left leading-tight md:block">
                    <p className="max-w-44 truncate text-small font-semibold text-heading">
                      {user.nombre}
                    </p>
                    <p className="max-w-44 truncate text-small text-muted">
                      {ROL_LABEL[user.rol]} ·{" "}
                      {esCorporativo
                        ? "Corporativo"
                        : (sedeActiva?.nombre ?? user.cine_nombre ?? "Sede")}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleLogout}
                  title="Cerrar sesión"
                  aria-label="Cerrar sesión"
                  className="inline-flex h-9 items-center gap-2 rounded-sm border border-subtle bg-surface px-3 text-small font-semibold text-heading transition-colors hover:border-primary hover:bg-primary hover:text-inverse"
                >
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                    <polyline points="16 17 21 12 16 7" />
                    <line x1="21" y1="12" x2="9" y2="12" />
                  </svg>
                  <span className="hidden sm:inline">Cerrar sesión</span>
                </button>
              </div>
            )}
          </div>
        </header>

        {/* Barra móvil de selección de sede (visible en celulares < 640px) */}
        {esCorporativo ? (
          sedes.length > 0 && (
            <div className="flex flex-shrink-0 items-center gap-2 border-b border-subtle bg-surface px-4 py-2 sm:hidden">
              <label htmlFor="sede-activa-mobile" className="shrink-0 text-small font-medium text-muted">
                Alcance:
              </label>
              <select
                id="sede-activa-mobile"
                value={sedeActivaId ?? ""}
                onChange={(event) =>
                  setSedeActivaId(event.target.value ? Number(event.target.value) : null)
                }
                className="h-9 min-w-0 flex-1 rounded-sm border border-subtle bg-page px-3 text-control font-medium text-heading"
              >
                <option value="">Corporativo · Todas ({sedes.length})</option>
                {sedes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre}
                  </option>
                ))}
              </select>
            </div>
          )
        ) : (
          user && (
            <div className="flex flex-shrink-0 items-center justify-between gap-2 border-b border-subtle bg-surface px-4 py-2 text-small sm:hidden">
              <span className="font-medium text-muted">Sede asignada:</span>
              <span className="truncate font-semibold text-heading">
                {sedeActiva?.nombre ?? user.cine_nombre ?? "Sede asignada"}
              </span>
            </div>
          )
        )}

        <main
          ref={mainRef}
          id="main-content"
          className="flex-1 overflow-y-auto px-4 py-6 sm:px-6 lg:px-8"
        >
          <div key={pathname} className="mx-auto w-full max-w-[1560px]">
            {children}
          </div>
        </main>
      </div>

      {paletteOpen && (
        <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      )}
    </div>
  );
}
