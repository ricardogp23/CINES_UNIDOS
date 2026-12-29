import type { ReactNode } from "react";

import { AppShell } from "@/components/AppShell";
import { MantenimientoGate } from "@/components/MantenimientoGate";
import { RequireAuth } from "@/components/RequireAuth";

export default function PreventivoLayout({ children }: { children: ReactNode }) {
  return (
    <RequireAuth>
      <MantenimientoGate>
        <AppShell>{children}</AppShell>
      </MantenimientoGate>
    </RequireAuth>
  );
}
