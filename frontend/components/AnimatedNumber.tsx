"use client";

import { useEffect, useRef, useState } from "react";

export type NumberFormatKind =
  | "usd"
  | "bs"
  | "int"
  | "percent1"
  | "percent0"
  | "percentSmart";

interface AnimatedNumberProps {
  value: number | string | null | undefined;
  format?: NumberFormatKind;
  formatter?: (val: number) => string;
  duration?: number;
  /** Cuando true, anima desde 0 al montarse por primera vez (ideal al cambiar de menú). */
  fromZero?: boolean;
  prefix?: string;
  suffix?: string;
  className?: string;
}

function formatByKind(n: number, kind: NumberFormatKind): string {
  const safe = Number.isFinite(n) ? n : 0;
  switch (kind) {
    case "usd":
      return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(safe);
    case "bs":
      return `Bs. ${new Intl.NumberFormat("es-VE", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(safe)}`;
    case "int":
      return Math.round(safe).toLocaleString("es-VE");
    case "percent1":
      return `${safe.toFixed(1)}%`;
    case "percent0":
      return `${Math.round(safe)}%`;
    case "percentSmart":
      return safe >= 10 || safe === 0 ? `${safe.toFixed(0)}%` : `${safe.toFixed(1)}%`;
  }
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Contador numérico animado a 60fps (ease-out cúbico, tabular-nums).
 * - Al cambiar de menú o rango de fechas interpola suavemente hacia el nuevo valor.
 * - Respeta prefers-reduced-motion sin saltos horizontales.
 */
export function AnimatedNumber({
  value,
  format = "int",
  formatter,
  duration = 520,
  fromZero = true,
  prefix = "",
  suffix = "",
  className,
}: AnimatedNumberProps) {
  const numericTarget = (() => {
    const parsed = Number(value ?? 0);
    return Number.isFinite(parsed) ? parsed : 0;
  })();

  const [display, setDisplay] = useState<number>(() =>
    fromZero && !prefersReducedMotion() ? 0 : numericTarget,
  );
  const currentRef = useRef<number>(display);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    if (prefersReducedMotion() || duration <= 0) {
      currentRef.current = numericTarget;
      setDisplay(numericTarget);
      return;
    }

    const startVal = currentRef.current;
    const delta = numericTarget - startVal;
    if (Math.abs(delta) < 0.0001) {
      currentRef.current = numericTarget;
      setDisplay(numericTarget);
      return;
    }

    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / duration);
      // Curva ease-out cúbica (emil-design-eng: arranca rápido, desacelera con precisión)
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = startVal + delta * eased;
      currentRef.current = next;
      setDisplay(next);

      if (progress < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        currentRef.current = numericTarget;
        setDisplay(numericTarget);
        rafRef.current = null;
      }
    };

    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [numericTarget, duration]);

  const formatted = formatter ? formatter(display) : formatByKind(display, format);

  return (
    <span className={className ? `tabular-nums ${className}` : "tabular-nums"}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}
