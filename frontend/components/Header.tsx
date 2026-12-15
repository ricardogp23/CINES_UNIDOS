"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

import { useAuth } from "@/context/AuthContext";
import { ROL_LABEL, ROLES_GESTIONAR_TURNOS } from "@/lib/format";
import type { Rol } from "@/types";

interface NavItem {
  href: string;
  label: string;
  roles?: readonly Rol[];
  permission?: readonly [string, string];
}

const NAV_ITEMS: readonly NavItem[] = [
  { href: "/sedes", label: "Sedes" },
  { href: "/incidencias", label: "Incidencias" },
  { href: "/activos", label: "Activos" },
  { href: "/ordenes", label: "Órdenes" },
  { href: "/turnos", label: "Turnos" },
  { href: "/disponibilidad", label: "Disponibilidad", roles: ROLES_GESTIONAR_TURNOS },
  { href: "/productos", label: "Productos" },
  { href: "/movimientos", label: "Movimientos" },
  { href: "/usuarios", label: "Usuarios", permission: ["usuarios", "admin"] },
];

export function Header() {
  const { user, logout, hasRole, hasPermission } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  function handleLogout() {
    logout();
    router.replace("/login");
  }

  return (
    <header className="border-b-[3px] border-accent bg-secondary text-inverse">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-4 py-3 sm:px-6">
        <Link href="/incidencias" className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-cines-unidos-oficial.png" alt="Cines Unidos Operaciones" className="h-9 w-auto rounded-sm" />
          <div className="hidden border-l border-subtle pl-3 sm:block">
            <p className="text-small font-semibold uppercase leading-tight">Cines Unidos</p>
            <p className="text-small leading-tight">Operaciones</p>
          </div>
        </Link>

        {user && (
          <nav aria-label="Navegación principal" className="flex flex-wrap items-center gap-1 sm:ml-4">
            {NAV_ITEMS.filter((item) => {
              if (item.permission) {
                return hasPermission(item.permission[0], item.permission[1]);
              }
              return !item.roles || hasRole(item.roles);
            }).map((item) => {
              const activo = pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={activo ? "page" : undefined}
                  className={`rounded-sm px-3 py-1.5 text-small font-semibold ${
                    activo
                      ? "bg-primary text-inverse"
                      : "text-inverse hover:bg-primary/60"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        )}

        {user && (
          <div className="ml-auto flex items-center gap-4">
            <div className="text-right">
              <p className="font-semibold leading-tight">{user.nombre}</p>
              <p className="text-small leading-tight">
                Rol: <span className="font-semibold">{ROL_LABEL[user.rol]}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-sm border border-inverse px-3 py-2 text-small font-semibold text-inverse hover:bg-primary"
            >
              Cerrar sesión
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
