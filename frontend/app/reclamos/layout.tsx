import type { ReactNode } from "react";

import { AppShell } from "@/components/AppShell";
import { ReclamosGate } from "@/components/ReclamosGate";
import { RequireAuth } from "@/components/RequireAuth";

export default function ReclamosLayout({ children }: { children: ReactNode }) {
  return (
    <RequireAuth>
      <AppShell>
        <ReclamosGate>{children}</ReclamosGate>
      </AppShell>
    </RequireAuth>
  );
}
