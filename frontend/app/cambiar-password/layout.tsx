import type { ReactNode } from "react";

import { RequireAuth } from "@/components/RequireAuth";

export default function CambiarPasswordLayout({ children }: { children: ReactNode }) {
  return (
    <RequireAuth>
      <header className="border-b-2 border-accent bg-shell px-6 py-4 text-shell-text">
        <div className="mx-auto flex max-w-2xl items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex h-7 w-7 items-center justify-center rounded-sm bg-primary text-small font-semibold text-inverse"
            >
              1
            </span>
            <span className="text-body font-semibold text-shell-text">
              Cines Unidos · Operaciones
            </span>
          </div>
          <span className="text-small text-shell-muted">Seguridad de acceso</span>
        </div>
      </header>
      <main className="mx-auto max-w-2xl px-4 py-10 sm:px-6">{children}</main>
    </RequireAuth>
  );
}
