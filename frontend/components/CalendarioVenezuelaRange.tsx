"use client";

import { useEffect, useMemo, useRef, useState } from "react";

const MESES_VE = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
] as const;

// Calendario estándar Venezuela: Domingo a Sábado (D L M M J V S — sin 'X' de España)
const DIAS_VE = [
  { corta: "D", completa: "Domingo" },
  { corta: "L", completa: "Lunes" },
  { corta: "M", completa: "Martes" },
  { corta: "M", completa: "Miércoles" },
  { corta: "J", completa: "Jueves" },
  { corta: "V", completa: "Viernes" },
  { corta: "S", completa: "Sábado" },
] as const;

export function getHoyVenezuelaIso(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Caracas",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === "year")?.value ?? "2026";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}-${m}-${d}`;
}

function parseIso(iso: string): { y: number; m: number; d: number } {
  const [yStr, mStr, dStr] = iso.split("-");
  const y = Number(yStr) || 2026;
  const m = Math.min(12, Math.max(1, Number(mStr) || 1));
  const d = Math.min(31, Math.max(1, Number(dStr) || 1));
  return { y, m, d };
}

function toIso(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function formatVeDisplay(iso: string): string {
  const { y, m, d } = parseIso(iso);
  return `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y}`;
}

interface CalendarioVenezuelaRangeProps {
  fechaDesde: string;
  fechaHasta: string;
  onChange: (desde: string, hasta: string) => void;
}

export function CalendarioVenezuelaRange({
  fechaDesde,
  fechaHasta,
  onChange,
}: CalendarioVenezuelaRangeProps) {
  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState<number>(() => parseIso(fechaHasta).y);
  const [viewMonth, setViewMonth] = useState<number>(() => parseIso(fechaHasta).m); // 1..12
  const [draftStart, setDraftStart] = useState<string | null>(null);
  const [hoverIso, setHoverIso] = useState<string | null>(null);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const hoyIso = useMemo(() => getHoyVenezuelaIso(), []);

  useEffect(() => {
    if (!open) return;
    const target = parseIso(fechaHasta || fechaDesde);
    setViewYear(target.y);
    setViewMonth(target.m);
    setDraftStart(null);
    setHoverIso(null);
  }, [open, fechaDesde, fechaHasta]);

  useEffect(() => {
    if (!open) return;
    function onDocMouseDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDocMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const cells = useMemo(() => {
    const firstWeekday = new Date(viewYear, viewMonth - 1, 1).getDay(); // 0=Domingo .. 6=Sábado
    const daysInMonth = new Date(viewYear, viewMonth, 0).getDate();
    const prevMonthDays = new Date(viewYear, viewMonth - 1, 0).getDate();

    const list: { iso: string; day: number; inMonth: boolean }[] = [];

    // Días del mes anterior para completar la primera fila (empezando en Domingo)
    for (let i = firstWeekday - 1; i >= 0; i--) {
      const d = prevMonthDays - i;
      const pm = viewMonth === 1 ? 12 : viewMonth - 1;
      const py = viewMonth === 1 ? viewYear - 1 : viewYear;
      list.push({ iso: toIso(py, pm, d), day: d, inMonth: false });
    }

    // Días del mes actual
    for (let d = 1; d <= daysInMonth; d++) {
      list.push({ iso: toIso(viewYear, viewMonth, d), day: d, inMonth: true });
    }

    // Completar hasta 42 celdas (6 filas exactas, altura constante sin saltos)
    const remaining = 42 - list.length;
    for (let d = 1; d <= remaining; d++) {
      const nm = viewMonth === 12 ? 1 : viewMonth + 1;
      const ny = viewMonth === 12 ? viewYear + 1 : viewYear;
      list.push({ iso: toIso(ny, nm, d), day: d, inMonth: false });
    }

    return list;
  }, [viewYear, viewMonth]);

  function prevMonth() {
    if (viewMonth === 1) {
      setViewMonth(12);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  }

  function nextMonth() {
    if (viewMonth === 12) {
      setViewMonth(1);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  }

  function handleDayClick(iso: string) {
    if (draftStart === null) {
      setDraftStart(iso);
      return;
    }
    const [ini, fin] = draftStart <= iso ? [draftStart, iso] : [iso, draftStart];
    onChange(ini, fin);
    setDraftStart(null);
    setHoverIso(null);
    setOpen(false);
  }

  function handleIrHoy() {
    const h = parseIso(hoyIso);
    setViewYear(h.y);
    setViewMonth(h.m);
    onChange(hoyIso, hoyIso);
    setDraftStart(null);
    setOpen(false);
  }

  // Rango visual activo (mientras selecciona usa draftStart..hoverIso, si no fechaDesde..fechaHasta)
  const [rangeStart, rangeEnd] = useMemo(() => {
    if (draftStart !== null) {
      const endCand = hoverIso ?? draftStart;
      return draftStart <= endCand ? [draftStart, endCand] : [endCand, draftStart];
    }
    return fechaDesde <= fechaHasta ? [fechaDesde, fechaHasta] : [fechaHasta, fechaDesde];
  }, [draftStart, hoverIso, fechaDesde, fechaHasta]);

  const years = useMemo(() => {
    const cur = parseIso(hoyIso).y;
    return [cur - 2, cur - 1, cur, cur + 1];
  }, [hoyIso]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex h-9 items-center gap-2 rounded-sm border border-subtle bg-surface px-3 text-small font-medium tabular-nums text-heading transition-colors duration-150 hover:border-primary-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink"
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="text-muted"
          aria-hidden="true"
        >
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </svg>
        <span>{formatVeDisplay(fechaDesde)}</span>
        <span className="text-muted">—</span>
        <span>{formatVeDisplay(fechaHasta)}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Selector de fechas calendario Venezuela"
          className="reveal-panel fixed inset-x-3 top-24 z-50 mx-auto max-w-[336px] rounded-[12px] border border-subtle bg-surface p-4 shadow-float sm:absolute sm:inset-x-auto sm:left-0 sm:top-11 sm:w-[308px] xl:left-auto xl:right-0"
        >
          {/* Cabecera Mes / Año + flechas */}
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <select
                aria-label="Mes"
                value={viewMonth}
                onChange={(e) => setViewMonth(Number(e.target.value))}
                className="h-8 rounded-[6px] border border-subtle bg-page px-2 text-[12px] font-semibold text-heading focus:border-primary-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              >
                {MESES_VE.map((nombre, idx) => (
                  <option key={nombre} value={idx + 1}>
                    {nombre}
                  </option>
                ))}
              </select>

              <select
                aria-label="Año"
                value={viewYear}
                onChange={(e) => setViewYear(Number(e.target.value))}
                className="h-8 rounded-[6px] border border-subtle bg-page px-2 text-[12px] font-semibold tabular-nums text-heading focus:border-primary-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              >
                {years.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={prevMonth}
                aria-label="Mes anterior"
                className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] border border-subtle bg-page text-heading transition-colors hover:bg-surface"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <polyline points="15 18 9 12 15 6" />
                </svg>
              </button>
              <button
                type="button"
                onClick={nextMonth}
                aria-label="Mes siguiente"
                className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] border border-subtle bg-page text-heading transition-colors hover:bg-surface"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </button>
            </div>
          </div>

          {/* Cabecera Días Venezuela (Domingo a Sábado) */}
          <div className="mb-1 grid grid-cols-7 text-center">
            {DIAS_VE.map((d, i) => (
              <span
                key={`${d.completa}-${i}`}
                title={d.completa}
                className="py-1 text-[11px] font-semibold text-muted"
              >
                {d.corta}
              </span>
            ))}
          </div>

          {/* Grilla 7x6 días */}
          <div className="grid grid-cols-7 gap-y-0.5">
            {cells.map((c) => {
              const isStart = c.iso === rangeStart;
              const isEnd = c.iso === rangeEnd;
              const isEdge = isStart || isEnd;
              const inRange = c.iso > rangeStart && c.iso < rangeEnd;
              const isToday = c.iso === hoyIso;

              return (
                <button
                  key={c.iso}
                  type="button"
                  onMouseEnter={() => {
                    if (draftStart !== null) setHoverIso(c.iso);
                  }}
                  onClick={() => handleDayClick(c.iso)}
                  style={{
                    ...(inRange ? { backgroundColor: "color-mix(in srgb, var(--color-primary) 14%, transparent)" } : {}),
                    ...(!c.inMonth && !isEdge ? { opacity: 0.42 } : {}),
                  }}
                  className={`relative flex h-9 w-full items-center justify-center text-small tabular-nums transition-colors duration-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink ${
                    isEdge
                      ? "rounded-[6px] bg-primary font-semibold text-inverse"
                      : inRange
                        ? "font-medium text-heading"
                        : "rounded-[6px] text-heading hover:bg-page"
                  }`}
                >
                  <span>{c.day}</span>
                  {isToday && !isEdge && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-1 h-1 w-1 rounded-full bg-primary"
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* Pie contextual Venezuela */}
          <div className="mt-3 flex items-center justify-between border-t border-subtle pt-2.5 text-[11px]">
            <span className="text-muted">
              {draftStart
                ? `Inicio: ${formatVeDisplay(draftStart)} · Elija fecha fin`
                : "Venezuela (UTC-4 · D–S)"}
            </span>
            <button
              type="button"
              onClick={handleIrHoy}
              className="font-semibold text-primary-ink transition-colors hover:underline"
            >
              Hoy
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
