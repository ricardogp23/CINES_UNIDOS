"use client";

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";

import { useAuth } from "@/context/AuthContext";

/** Protección de rutas en cliente: sin sesión válida redirige a /login. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, ready } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (ready && !user) router.replace("/login");
  }, [ready, user, router]);

  if (!ready || !user) {
    return (
      <p className="px-6 py-8 text-body" role="status" aria-live="polite">
        Verificando sesión…
      </p>
    );
  }

  return <>{children}</>;
}
