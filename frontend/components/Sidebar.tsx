"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { useAuth } from "@/context/AuthContext";
import { FEATURE_MANTENIMIENTO, FEATURE_RECLAMOS } from "@/lib/features";
import { ROLES_GESTIONAR_TURNOS } from "@/lib/format";
import type { Rol } from "@/types";

interface NavItem {
  href: string;
  label: string;
  hint: string;
  roles?: readonly Rol[];
  permission?: readonly [string, string];
  icon: ReactNode;
}

interface NavGroup {
  id: string;
  label: string;
  items: readonly NavItem[];
}

const iconProps = {
  width: 16,
  height: 16,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

const NAV_GROUPS: readonly NavGroup[] = [
  {
    id: "operacion",
    label: "Operación",
    items: [
      {
        href: "/resumen",
        label: "Resumen hoy",
        hint: "Excepciones activas y pulso del circuito",
        permission: ["resumen", "ver"],
        icon: (
          <svg {...iconProps}>
            <rect x="3" y="3" width="7" height="9" rx="1" />
            <rect x="14" y="3" width="7" height="5" rx="1" />
            <rect x="14" y="12" width="7" height="9" rx="1" />
            <rect x="3" y="16" width="7" height="5" rx="1" />
          </svg>
        ),
      },
      {
        href: "/checklists",
        label: "Checklist Operativo",
        hint: "Auditoría diaria de Apertura (10:30) y Cierre (23:00)",
        permission: ["checklists", "ver"],
        icon: (
          <svg {...iconProps}>
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <path d="m8 12 2.5 2.5L16 9" />
          </svg>
        ),
      },
      {
        href: "/sedes",
        label: "Sedes",
        hint: "Complejos y salas del circuito",
        permission: ["sedes", "ver"],
        icon: (
          <svg {...iconProps}>
            <g transform="rotate(-14 12 12)">
              <path d="M3 8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4V8Z" />
              <path d="M14.5 6.5v11" strokeDasharray="2 2.5" />
            </g>
          </svg>
        ),
      },
      {
        href: "/incidencias",
        label: "Incidencias",
        hint: "Reportes y fallas en salas",
        permission: ["incidencias", "ver"],
        icon: (
          <svg {...iconProps}>
            <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
            <path d="M12 9v4" />
            <path d="M12 17h.01" />
          </svg>
        ),
      },
      {
        href: "/reclamos",
        label: "Reclamos y NPS",
        hint: "Devoluciones, cortesías y pulso del invitado",
        permission: ["reclamos", "ver"],
        icon: (
          <svg {...iconProps}>
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </svg>
        ),
      },
      {
        href: "/bitacora",
        label: "Bitácora y Circulares",
        hint: "Plantas eléctricas, seguridad y circulares",
        permission: ["bitacora", "ver"],
        icon: (
          <svg {...iconProps}>
            <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
            <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
          </svg>
        ),
      },
    ],
  },
  {
    id: "mantenimiento",
    label: "Mantenimiento",
    items: [
      {
        href: "/activos",
        label: "Equipos de sala",
        hint: "Proyectores, sonido y refrigeración",
        permission: ["activos", "ver"],
        icon: (
          <svg {...iconProps}>
            <rect x="2" y="4" width="20" height="16" rx="2" />
            <path d="M7 4v16" />
            <path d="M17 4v16" />
            <path d="M2 8h5" />
            <path d="M2 12h5" />
            <path d="M2 16h5" />
            <path d="M17 8h5" />
            <path d="M17 12h5" />
            <path d="M17 16h5" />
          </svg>
        ),
      },
      {
        href: "/ordenes",
        label: "Órdenes",
        hint: "Mantenimiento preventivo y correctivo",
        permission: ["ordenes", "ver"],
        icon: (
          <svg {...iconProps}>
            <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z" />
          </svg>
        ),
      },
      {
        href: "/preventivo",
        label: "Preventivo y Horas",
        hint: "Horómetros lámpara/láser, HVAC y uptime",
        permission: ["preventivo", "ver"],
        icon: (
          <svg {...iconProps}>
            <circle cx="12" cy="12" r="9" />
            <polyline points="12 7 12 12 15 15" />
          </svg>
        ),
      },
    ],
  },
  {
    id: "carameleria",
    label: "Comercial e Inventario",
    items: [
      {
        href: "/facturacion",
        label: "Facturación",
        hint: "Taquilla, Caramelería, Películas e IVA/BCV",
        permission: ["facturacion", "ver"],
        icon: (
          <svg {...iconProps}>
            <line x1="12" y1="2" x2="12" y2="22" />
            <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
          </svg>
        ),
      },
      {
        href: "/cartelera",
        label: "Cartelera y Formatos",
        hint: "Programación, RevPAS y rentabilidad por formato",
        permission: ["cartelera", "ver"],
        icon: (
          <svg {...iconProps}>
            <rect x="2" y="4" width="20" height="16" rx="2" />
            <path d="M7 4v16" />
            <path d="M17 4v16" />
            <path d="M2 12h20" />
          </svg>
        ),
      },
      {
        href: "/eventos",
        label: "Eventos y Salas B2B",
        hint: "Alquiler de salas, cotizador, anticipos y orden sede",
        permission: ["eventos", "ver"],
        icon: (
          <svg {...iconProps}>
            <path d="M4 11V7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4" />
            <path d="M2 11h20v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-4Z" />
            <path d="M6 17v3" />
            <path d="M18 17v3" />
          </svg>
        ),
      },
      {
        href: "/productos",
        label: "Caramelería",
        hint: "Precios BCV y stock por almacén y sede",
        permission: ["productos", "ver"],
        icon: (
          <svg {...iconProps}>
            <path d="M7 10.5h10l-1.3 10a1.5 1.5 0 0 1-1.5 1.3H9.8a1.5 1.5 0 0 1-1.5-1.3L7 10.5Z" />
            <path d="M10.2 10.5 10.7 21.8" />
            <path d="M13.8 10.5 13.3 21.8" />
            <path d="M7.5 10.5a2.4 2.4 0 0 1 .4-4.6A2.9 2.9 0 0 1 12 4.2a2.9 2.9 0 0 1 4.1 1.7 2.4 2.4 0 0 1 .4 4.6" />
            <circle cx="4.3" cy="20.5" r="1" fill="currentColor" stroke="none" />
          </svg>
        ),
      },
      {
        href: "/movimientos",
        label: "Movimientos",
        hint: "Almacenes, doble partida y tránsito",
        permission: ["movimientos", "ver"],
        icon: (
          <svg {...iconProps}>
            <path d="M8 3 4 7l4 4" />
            <path d="M4 7h16" />
            <path d="m16 21 4-4-4-4" />
            <path d="M20 17H4" />
          </svg>
        ),
      },
      {
        href: "/mermas",
        label: "Mermas y Costos",
        hint: "Control de merma y costo teórico vs. real",
        permission: ["mermas", "ver"],
        icon: (
          <svg {...iconProps}>
            <path d="M3 3v18h18" />
            <path d="m7 14 4-4 4 3 5-6" />
          </svg>
        ),
      },
      {
        href: "/compras",
        label: "Compras y OCs",
        hint: "Proveedores, órdenes de compra y lead time",
        permission: ["compras", "ver"],
        icon: (
          <svg {...iconProps}>
            <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
            <line x1="3" y1="6" x2="21" y2="6" />
            <path d="M16 10a4 4 0 0 1-8 0" />
          </svg>
        ),
      },
    ],
  },
  {
    id: "personal",
    label: "Personal y admin",
    items: [
      {
        href: "/turnos",
        label: "Turnos",
        hint: "Cuadrante operativo del personal",
        permission: ["turnos", "ver"],
        icon: (
          <svg {...iconProps}>
            <rect x="3" y="4" width="18" height="18" rx="2" />
            <path d="M16 2v4" />
            <path d="M8 2v4" />
            <path d="M3 10h18" />
          </svg>
        ),
      },
      {
        href: "/disponibilidad",
        label: "Disponibilidad",
        hint: "Personal libre por horario y rol",
        roles: ROLES_GESTIONAR_TURNOS,
        icon: (
          <svg {...iconProps}>
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 2" />
          </svg>
        ),
      },
      {
        href: "/usuarios",
        label: "Usuarios",
        hint: "Cuentas, roles y permisos",
        permission: ["usuarios", "admin"],
        icon: (
          <svg {...iconProps}>
            <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="4" />
            <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
            <path d="M16 3.13a4 4 0 0 1 0 7.75" />
          </svg>
        ),
      },
      {
        href: "/auditoria",
        label: "Auditoría",
        hint: "Bitácora inmutable de acciones y seguridad",
        permission: ["auditoria", "ver"],
        icon: (
          <svg {...iconProps}>
            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
            <path d="m9 12 2 2 4-4" />
          </svg>
        ),
      },
      {
        href: "/configuracion",
        label: "Configuración",
        hint: "Sedes, salas, almacenes y tránsitos",
        permission: ["configuracion", "admin"],
        icon: (
          <svg {...iconProps}>
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
          </svg>
        ),
      },
    ],
  },
];

function BrandIsotipo({ className }: { className: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="86.32 88.29 567.18 567.18"
      className={className}
      aria-hidden="true"
    >
      <path
        fill="var(--color-accent)"
        d="M369.91,138.3c31.55,0,62.14,6.17,90.9,18.33,27.81,11.76,52.79,28.61,74.26,50.08,21.47,21.47,38.32,46.45,50.08,74.26,12.17,28.76,18.33,59.35,18.33,90.9s-6.17,62.14-18.33,90.9c-11.76,27.81-28.61,52.79-50.08,74.26-21.47,21.47-46.45,38.32-74.26,50.08-28.76,12.17-59.35,18.33-90.9,18.33s-62.14-6.17-90.9-18.33c-27.81-11.76-52.79-28.61-74.26-50.08-21.47-21.47-38.32-46.45-50.08-74.26-12.17-28.76-18.33-59.35-18.33-90.9s6.17-62.14,18.33-90.9c11.76-27.81,28.61-52.79,50.08-74.26,21.47-21.47,46.45-38.32,74.26-50.08,28.76-12.17,59.35-18.33,90.9-18.33M369.91,88.29c-156.62,0-283.59,126.97-283.59,283.59s126.97,283.59,283.59,283.59,283.59-126.97,283.59-283.59S526.53,88.29,369.91,88.29h0Z"
      />
      <path
        fill="var(--color-accent)"
        d="M338.54,525.08v-234.76l-66.48,20.67v-63.52l148.5-49.71v327.32h-82.01Z"
      />
    </svg>
  );
}

interface SidebarProps {
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

// Persiste la posición anterior de la píldora activa entre layouts por módulo
let lastSidebarPill: { top: number; height: number } | null = null;

export function Sidebar({
  isCollapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const { hasRole, hasPermission } = useAuth();
  const pathname = usePathname();
  const desktopNavRef = useRef<HTMLElement | null>(null);
  const [pillRect, setPillRect] = useState<{ top: number; height: number; ready: boolean }>(() =>
    lastSidebarPill
      ? { top: lastSidebarPill.top, height: lastSidebarPill.height, ready: true }
      : { top: 0, height: 36, ready: false },
  );

  useEffect(() => {
    if (!mobileOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onCloseMobile();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen, onCloseMobile]);

  useLayoutEffect(() => {
    const nav = desktopNavRef.current;
    if (!nav) return;
    const activeEl = nav.querySelector<HTMLElement>('[aria-current="page"]');
    if (!activeEl) {
      setPillRect((prev) => ({ ...prev, ready: false }));
      return;
    }
    const navRect = nav.getBoundingClientRect();
    const elRect = activeEl.getBoundingClientRect();
    const nextTop = elRect.top - navRect.top + nav.scrollTop;
    const nextHeight = elRect.height;

    if (lastSidebarPill && Math.abs(lastSidebarPill.top - nextTop) > 1) {
      // Pintar frame inicial en posición anterior y luego deslizar hacia el nuevo módulo
      const raf = requestAnimationFrame(() => {
        lastSidebarPill = { top: nextTop, height: nextHeight };
        setPillRect({ top: nextTop, height: nextHeight, ready: true });
      });
      return () => cancelAnimationFrame(raf);
    }

    lastSidebarPill = { top: nextTop, height: nextHeight };
    setPillRect({ top: nextTop, height: nextHeight, ready: true });
  }, [pathname, isCollapsed]);

  const visibleGroups = NAV_GROUPS.filter(
    (group) => FEATURE_MANTENIMIENTO || group.id !== "mantenimiento",
  )
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        if (!FEATURE_RECLAMOS && item.href === "/reclamos") return false;
        if (item.permission) {
          return hasPermission(item.permission[0], item.permission[1]);
        }
        return !item.roles || hasRole(item.roles);
      }),
    }))
    .filter((group) => group.items.length > 0);

  const sidebarContent = (collapsed: boolean, isDesktop: boolean) => (
    <div className="flex h-full flex-col bg-shell text-shell-text transition-colors duration-150">
      {/* Cabecera de marca adaptada a modo claro/oscuro */}
      <div
        className={`flex h-14 flex-shrink-0 items-center border-b border-shell-border ${
          collapsed ? "justify-center px-2" : "justify-between px-4"
        }`}
      >
        {collapsed ? (
          <div className="group relative">
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Expandir menú lateral"
              className="flex h-9 w-9 items-center justify-center rounded-sm transition-colors hover:bg-shell-hover"
            >
              <BrandIsotipo className="h-7 w-7" />
            </button>
            <span
              role="tooltip"
              className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 -translate-y-1/2 whitespace-nowrap rounded-sm border border-shell-border bg-shell-deep px-2.5 py-1.5 text-small font-semibold text-shell-text opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
            >
              Expandir menú
            </span>
          </div>
        ) : (
          <>
            <Link
              href="/resumen"
              onClick={onCloseMobile}
              className="flex min-w-0 items-center gap-2"
            >
              <BrandIsotipo className="h-7 w-7 flex-shrink-0" />
              <div className="min-w-0 leading-tight">
                <div className="flex items-center gap-2">
                  <p className="truncate text-body font-semibold text-shell-text">Cines Unidos</p>
                  {process.env.NEXT_PUBLIC_APP_ENV === "qa" && (
                    <span className="inline-flex flex-shrink-0 items-center rounded-sm bg-warning px-2 py-0.5 text-small font-semibold leading-none text-on-warning">
                      QA
                    </span>
                  )}
                </div>
                <p className="truncate text-small font-medium text-shell-muted">
                  {process.env.NEXT_PUBLIC_APP_ENV === "qa" ? "Ambiente de Pruebas" : "Operaciones"}
                </p>
              </div>
            </Link>

            <button
              type="button"
              onClick={onToggleCollapse}
              title="Colapsar barra lateral"
              aria-label="Colapsar barra lateral"
              className="hidden h-8 w-8 items-center justify-center rounded-sm text-shell-muted transition-colors hover:bg-shell-hover hover:text-shell-text lg:flex"
            >
              <svg {...iconProps} width={16} height={16}>
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <path d="M9 3v18" />
                <path d="m16 15-3-3 3-3" />
              </svg>
            </button>

            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Cerrar menú de navegación"
              className="flex h-9 w-9 items-center justify-center rounded-sm text-shell-muted transition-colors hover:bg-shell-hover hover:text-shell-text lg:hidden"
            >
              <svg {...iconProps} width={18} height={18}>
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </>
        )}
      </div>

      {/* Navegación corrida con indicador deslizante animado (estilo Operate) */}
      <nav
        ref={isDesktop ? desktopNavRef : undefined}
        aria-label="Navegación principal"
        className="sidebar-scroll relative flex-1 px-3 py-3"
      >
        {isDesktop && pillRect.ready && (
          <div
            aria-hidden="true"
            style={{
              transform: `translate3d(0, ${pillRect.top}px, 0)`,
              height: `${pillRect.height}px`,
            }}
            className="sidebar-active-pill pointer-events-none absolute left-3 right-3 top-0 z-0 rounded-sm bg-primary transition-[transform,height] duration-[280ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
          />
        )}
        {visibleGroups.map((group, groupIdx) => (
          <div
            key={group.id}
            className={`relative z-10 ${groupIdx > 0 ? "mt-5" : ""}`}
          >
            {!collapsed && (
              <p className="mb-2 px-3 text-small font-medium text-shell-muted">
                {group.label}
              </p>
            )}
            <ul className="space-y-1">
              {group.items.map((item) => {
                const activo = pathname === item.href || pathname.startsWith(`${item.href}/`);
                return (
                  <li key={item.href} className="group relative">
                    <Link
                      href={item.href}
                      onClick={onCloseMobile}
                      title={collapsed ? `${item.label} — ${item.hint}` : undefined}
                      aria-current={activo ? "page" : undefined}
                      className={`press-tactile flex h-9 items-center gap-2 rounded-sm px-3 text-body font-medium transition-[background-color,color,transform] duration-150 ${
                        collapsed ? "justify-center px-2" : ""
                      } ${
                        activo
                          ? isDesktop && pillRect.ready
                            ? "font-semibold text-inverse"
                            : "bg-primary font-semibold text-inverse"
                          : "text-shell-muted hover:bg-shell-hover hover:text-shell-text"
                      }`}
                    >
                      <span className="flex w-5 flex-shrink-0 items-center justify-center">
                        {item.icon}
                      </span>
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </Link>

                    {collapsed && (
                      <div
                        role="tooltip"
                        className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 -translate-y-1/2 whitespace-nowrap rounded-sm border border-shell-border bg-shell-deep px-3 py-2 text-left opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
                      >
                        <p className="text-small font-semibold text-shell-text">{item.label}</p>
                        <p className="mt-0.5 text-small text-shell-muted">{item.hint}</p>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
    </div>
  );

  return (
    <>
      <aside
        className={`relative z-30 hidden h-dvh flex-shrink-0 select-none border-r border-shell-border transition-[width] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] lg:block ${
          isCollapsed ? "w-16" : "w-60"
        }`}
      >
        {sidebarContent(isCollapsed, true)}
      </aside>

      {mobileOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Menú de navegación"
          className="fixed inset-0 z-50 flex lg:hidden"
        >
          <div
            className="backdrop-enter fixed inset-0 bg-overlay"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="drawer-enter relative z-10 h-full w-60 border-r border-shell-border bg-shell">
            {sidebarContent(false, false)}
          </aside>
        </div>
      )}
    </>
  );
}
