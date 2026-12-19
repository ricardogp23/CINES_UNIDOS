"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * Renderiza cualquier modal, diálogo o loader directamente en `document.body`.
 * Garantiza que `position: fixed` se ancle siempre al viewport completo del navegador
 * (inmune a contenedores padres con `transform`, `filter`, `overflow` o scroll interno).
 */
export function ViewportPortal({ children }: { children: ReactNode }) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted || typeof document === "undefined") {
    return null;
  }

  return createPortal(children, document.body);
}
