"use client";

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";

import { FEATURE_RECLAMOS } from "@/lib/features";

/**
 * Oculta temporalmente el módulo de Reclamos, Reembolsos y Cortesías sin borrar su código.
 * Si FEATURE_RECLAMOS es false, redirige limpiamente a /resumen.
 */
export function ReclamosGate({ children }: { children: ReactNode }) {
  const router = useRouter();

  useEffect(() => {
    if (!FEATURE_RECLAMOS) {
      router.replace("/resumen");
    }
  }, [router]);

  if (!FEATURE_RECLAMOS) {
    return null;
  }

  return <>{children}</>;
}
