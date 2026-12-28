"use client";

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

/**
 * Formateador numérico tabular inmediato (modo Operate: sin retraso de conteo desde 0).
 * Conserva la firma de props para compatibilidad con todos los módulos.
 */
export function AnimatedNumber({
  value,
  format = "int",
  formatter,
  prefix = "",
  suffix = "",
  className,
}: AnimatedNumberProps) {
  const parsed = Number(value ?? 0);
  const numericTarget = Number.isFinite(parsed) ? parsed : 0;
  const formatted = formatter ? formatter(numericTarget) : formatByKind(numericTarget, format);

  return (
    <span className={className ? `tabular-nums ${className}` : "tabular-nums"}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}
