"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { ViewportPortal } from "@/components/ViewportPortal";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/context/ThemeContext";
import { FEATURE_MANTENIMIENTO, FEATURE_RECLAMOS } from "@/lib/features";
import { ROLES_GESTIONAR_TURNOS } from "@/lib/format";
import type { Rol } from "@/types";

interface CommandEntry {
  id: string;
  label: string;
  group: string;
  hint: string;
  href?: string;
  action?: () => void;
  roles?: readonly Rol[];
  permission?: readonly [string, string];
}

const ROUTES: readonly Omit<CommandEntry, "id" | "action">[] = [
  { href: "/resumen", label: "Resumen hoy", group: "Operación", hint: "Excepciones activas y pulso del circuito", permission: ["resumen", "ver"] },
  { href: "/checklists", label: "Checklist Operativo", group: "Operación", hint: "Auditoría de Apertura 10:30 y Cierre 23:00", permission: ["checklists", "ver"] },
  { href: "/sedes", label: "Sedes", group: "Operación", hint: "Complejos y salas del circuito", permission: ["sedes", "ver"] },
  { href: "/incidencias", label: "Incidencias", group: "Operación", hint: "Reportes y fallas en salas", permission: ["incidencias", "ver"] },
  ...(FEATURE_RECLAMOS
    ? ([
        { href: "/reclamos", label: "Reclamos y NPS", group: "Operación", hint: "Reembolsos, cortesías y encuestas", permission: ["reclamos", "ver"] },
      ] as const)
    : []),
  { href: "/bitacora", label: "Bitácora y Circulares", group: "Operación", hint: "Plantas eléctricas, seguridad y circulares", permission: ["bitacora", "ver"] },
  ...(FEATURE_MANTENIMIENTO
    ? ([
        { href: "/activos", label: "Equipos de sala", group: "Mantenimiento", hint: "Proyectores, sonido y refrigeración", permission: ["activos", "ver"] },
        { href: "/ordenes", label: "Órdenes de mantenimiento", group: "Mantenimiento", hint: "Preventivo y correctivo", permission: ["ordenes", "ver"] },
        { href: "/preventivo", label: "Preventivo y Horas", group: "Mantenimiento", hint: "Horómetros lámpara/láser y calendario", permission: ["preventivo", "ver"] },
      ] as const)
    : []),
  { href: "/facturacion", label: "Facturación", group: "Comercial e Inventario", hint: "Taquilla, caramelería, películas e IVA/BCV", permission: ["facturacion", "ver"] },
  { href: "/cartelera", label: "Cartelera y Formatos", group: "Comercial e Inventario", hint: "Programación, RevPAS y rentabilidad por formato", permission: ["cartelera", "ver"] },
  { href: "/eventos", label: "Eventos y Salas B2B", group: "Comercial e Inventario", hint: "Alquiler de salas y presupuestos", permission: ["eventos", "ver"] },
  { href: "/productos", label: "Caramelería", group: "Comercial e Inventario", hint: "Catálogo consolidado y stock por sede", permission: ["productos", "ver"] },
  { href: "/movimientos", label: "Movimientos", group: "Comercial e Inventario", hint: "Almacenes, doble partida y tránsito", permission: ["movimientos", "ver"] },
  { href: "/mermas", label: "Mermas y Costos", group: "Comercial e Inventario", hint: "Costo teórico vs. real y recetas", permission: ["mermas", "ver"] },
  { href: "/compras", label: "Compras y OCs", group: "Comercial e Inventario", hint: "Proveedores y órdenes de compra", permission: ["compras", "ver"] },
  { href: "/turnos", label: "Turnos", group: "Personal y admin", hint: "Cuadrante operativo del personal", permission: ["turnos", "ver"] },
  { href: "/disponibilidad", label: "Disponibilidad", group: "Personal y admin", hint: "Personal libre por horario y rol", roles: ROLES_GESTIONAR_TURNOS },
  { href: "/usuarios", label: "Usuarios y permisos", group: "Personal y admin", hint: "Cuentas, roles y permisos", permission: ["usuarios", "admin"] },
  { href: "/auditoria", label: "Auditoría (Audit Log)", group: "Personal y admin", hint: "Bitácora inmutable de acciones y seguridad", permission: ["auditoria", "ver"] },
  { href: "/configuracion", label: "Configuración", group: "Personal y admin", hint: "Catálogos de sedes, salas y almacenes", permission: ["configuracion", "admin"] },
];

export function CommandPalette({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const { hasRole, hasPermission } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const items = useMemo<CommandEntry[]>(() => {
    const visibleRoutes: CommandEntry[] = ROUTES.filter((r) => {
      if (r.permission) return hasPermission(r.permission[0], r.permission[1]);
      return !r.roles || hasRole(r.roles);
    }).map((r) => ({ ...r, id: r.href ?? r.label }));

    visibleRoutes.push({
      id: "action-theme",
      label: isDark ? "Cambiar a modo claro" : "Cambiar a modo oscuro",
      group: "Acciones rápidas",
      hint: "Alternar apariencia visual del sistema",
      action: () => toggleTheme(),
    });

    const q = query.trim().toLowerCase();
    if (!q) return visibleRoutes;
    return visibleRoutes.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q) ||
        item.hint.toLowerCase().includes(q),
    );
  }, [hasRole, hasPermission, isDark, toggleTheme, query]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setActiveIndex(0);
      return;
    }
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  function execute(entry: CommandEntry | undefined) {
    if (!entry) return;
    onClose();
    if (entry.action) {
      entry.action();
    } else if (entry.href) {
      router.push(entry.href);
    }
  }

  if (!open) return null;

  return (
    <ViewportPortal>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Ir rápido a módulo o acción"
        className="backdrop-enter fixed inset-0 z-50 flex items-start justify-center bg-overlay px-4 pt-16 sm:pt-24"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div
          className="reveal-panel w-full max-w-lg overflow-hidden rounded-lg border border-subtle bg-surface shadow-float"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              onClose();
            } else if (e.key === "ArrowDown") {
              e.preventDefault();
              setActiveIndex((i) => (items.length > 0 ? (i + 1) % items.length : 0));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActiveIndex((i) => (items.length > 0 ? (i - 1 + items.length) % items.length : 0));
            } else if (e.key === "Enter") {
              e.preventDefault();
              execute(items[activeIndex]);
            }
          }}
        >
          <div className="flex items-center gap-3 border-b border-subtle px-4 py-3">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="shrink-0 text-muted"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <input
              ref={inputRef}
              type="search"
              role="combobox"
              aria-expanded={true}
              aria-controls="command-palette-listbox"
              aria-activedescendant={items[activeIndex] ? `cmd-opt-${items[activeIndex]!.id}` : undefined}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar módulo o acción…"
              aria-label="Buscar módulo o acción"
              className="w-full rounded-sm bg-transparent px-1 py-0.5 text-body text-heading placeholder:text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
            />
            <kbd className="rounded-sm border border-subtle bg-page px-2 py-0.5 font-mono text-small text-muted">
              Esc
            </kbd>
          </div>

          <ul
            id="command-palette-listbox"
            role="listbox"
            aria-label="Resultados de navegación"
            className="sidebar-scroll max-h-80 divide-y divide-subtle/60 overflow-y-auto py-1"
          >
            {items.length === 0 ? (
              <li className="px-4 py-8 text-center text-control text-muted">
                Sin módulos que coincidan con «{query}».
              </li>
            ) : (
              items.map((entry, idx) => {
                const selected = idx === activeIndex;
                return (
                  <li
                    key={entry.id}
                    id={`cmd-opt-${entry.id}`}
                    role="option"
                    aria-selected={selected}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => execute(entry)}
                    className={`flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
                      selected ? "bg-page text-heading" : "text-body hover:bg-page/60"
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-control font-semibold text-heading">{entry.label}</p>
                      <p className="truncate text-small text-muted">{entry.hint}</p>
                    </div>
                    <span className="shrink-0 rounded-sm border border-subtle bg-surface px-2 py-0.5 text-small text-muted">
                      {entry.group}
                    </span>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      </div>
    </ViewportPortal>
  );
}
