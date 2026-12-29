"use client";

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";

import { FEATURE_MANTENIMIENTO } from "@/lib/features";

/**
 * Oculta temporalmente las rutas del módulo de Mantenimiento sin borrar su código.
 * Si FEATURE_MANTENIMIENTO es false, redirige limpiamente a /resumen.
 */
export function MantenimientoGate({ children }: { children: ReactNode }) {
  const router = useRouter();

  useEffect(() => {
    if (!FEATURE_MANTENIMIENTO) {
      router.replace("/resumen");
    }
  }, [router]);

  if (!FEATURE_MANTENIMIENTO) {
    return null;
  }

  return <>{children}</>;
}
