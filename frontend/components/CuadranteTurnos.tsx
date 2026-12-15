"use client";

import { useMemo } from "react";

import {
  AREA_TURNO_LABEL,
  ESTADO_TURNO_LABEL,
  formatCoberturaTurno,
  ROL_LABEL,
} from "@/lib/format";
import {
  calcularLayoutHorario,
  duracionHoras,
  formatHoraLocal,
  toLocalDateKey,
  type DiaSemana,
} from "@/lib/printHorario";
import type { AreaTurno, Empleado, EstadoTurno, Sede, Turno } from "@/types";

interface CuadranteTurnosProps {
  vista: "semana" | "dia";
  dias: DiaSemana[];
  diaActivoIso: string;
  onDiaActivoChange: (iso: string) => void;
  empleados: Empleado[];
  turnos: Turno[];
  sedeActivaId: number | null;
  sedePorId: Map<number, Sede>;
  salaPorId: Map<number, string>;
  puedeGestionar: boolean;
  onClickCelda: (empleadoId: number, fechaIso: string) => void;
  onSelectTurno: (turno: Turno) => void;
}

const ESTILO_ESTADO: Record<EstadoTurno, { borde: string; icono: string; texto: string }> = {
  programado: { borde: "border-l-secondary", icono: "●", texto: "text-secondary-ink" },
  en_curso: { borde: "border-l-primary", icono: "▶", texto: "text-primary" },
  finalizado: { borde: "border-l-success", icono: "✓", texto: "text-success" },
  cancelado: { borde: "border-l-danger opacity-60 line-through", icono: "✕", texto: "text-danger" },
};

const HORAS_TIMELINE = [8, 10, 12, 14, 16, 18, 20, 22, 24];

function posicionTimeline(turno: Turno): { leftPct: number; widthPct: number } {
  const ini = new Date(turno.fecha_inicio);
  const fin = new Date(turno.fecha_fin);
  const iniHora = ini.getHours() + ini.getMinutes() / 60;
  let finHora = fin.getHours() + fin.getMinutes() / 60;
  if (finHora <= iniHora) finHora = 24;

  const minH = 8;
  const maxH = 24;
  const span = maxH - minH;

  const clampedStart = Math.max(minH, Math.min(maxH, iniHora));
  const clampedEnd = Math.max(clampedStart + 0.5, Math.min(maxH, finHora));

  const leftPct = ((clampedStart - minH) / span) * 100;
  const widthPct = Math.max(4, ((clampedEnd - clampedStart) / span) * 100);
  return { leftPct, widthPct };
}

export function CuadranteTurnos({
  vista,
  dias,
  diaActivoIso,
  onDiaActivoChange,
  empleados,
  turnos,
  sedeActivaId,
  sedePorId,
  salaPorId,
  puedeGestionar,
  onClickCelda,
  onSelectTurno,
}: CuadranteTurnosProps) {
  const hoyIso = toLocalDateKey(new Date());

  const { porEmpDia, horasPorEmp, conteoPorDia, totalHorasSemana } = useMemo(() => {
    const mapEmpDia = new Map<string, Turno[]>();
    const mapHoras = new Map<number, number>();
    const mapConteoDia = new Map<string, number>();
    let totalH = 0;

    for (const t of turnos) {
      const dayKey = toLocalDateKey(t.fecha_inicio);
      const cellKey = `${t.empleado_id}_${dayKey}`;
      const list = mapEmpDia.get(cellKey) ?? [];
      list.push(t);
      mapEmpDia.set(cellKey, list);

      if (t.estado !== "cancelado") {
        const hrs = duracionHoras(t);
        mapHoras.set(t.empleado_id, (mapHoras.get(t.empleado_id) ?? 0) + hrs);
        mapConteoDia.set(dayKey, (mapConteoDia.get(dayKey) ?? 0) + 1);
        totalH += hrs;
      }
    }

    return {
      porEmpDia: mapEmpDia,
      horasPorEmp: mapHoras,
      conteoPorDia: mapConteoDia,
      totalHorasSemana: totalH,
    };
  }, [turnos]);

  const layoutAuto = useMemo(
    () => calcularLayoutHorario({ dias, empleados, turnos, salaPorId }),
    [dias, empleados, turnos, salaPorId],
  );

  const turnosDelDia = useMemo(
    () =>
      turnos
        .filter((t) => toLocalDateKey(t.fecha_inicio) === diaActivoIso)
        .sort((a, b) => new Date(a.fecha_inicio).getTime() - new Date(b.fecha_inicio).getTime()),
    [turnos, diaActivoIso],
  );

  const coberturaPorArea = useMemo(() => {
    const counts = new Map<AreaTurno, number>();
    for (const t of turnosDelDia) {
      if (t.estado === "cancelado") continue;
      counts.set(t.area, (counts.get(t.area) ?? 0) + 1);
    }
    return counts;
  }, [turnosDelDia]);

  const empleadoPorId = useMemo(
    () => new Map(empleados.map((e) => [e.id, e])),
    [empleados],
  );

  const padCelda =
    layoutAuto.densidad === "compacta"
      ? "p-1"
      : layoutAuto.densidad === "normal"
        ? "p-1.5"
        : "p-2";
  const padEmp =
    layoutAuto.densidad === "compacta"
      ? "px-3 py-2"
      : layoutAuto.densidad === "normal"
        ? "px-3.5 py-2.5"
        : "px-4 py-3";

  if (vista === "dia") {
    const diaActual = dias.find((d) => d.iso === diaActivoIso) ?? dias[0];
    return (
      <div className="space-y-4">
        {/* Selector de día de la semana (scroll horizontal suave en celular) */}
        <div className="flex flex-col gap-2.5 rounded-md border border-subtle bg-surface p-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex gap-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:pb-0">
            {dias.map((dia) => {
              const activo = dia.iso === diaActivoIso;
              const conteo = conteoPorDia.get(dia.iso) ?? 0;
              return (
                <button
                  key={dia.iso}
                  type="button"
                  onClick={() => onDiaActivoChange(dia.iso)}
                  className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-sm border px-2.5 py-1.5 text-small font-semibold transition-colors ${
                    activo
                      ? "border-primary bg-primary text-inverse"
                      : "border-subtle bg-page text-heading hover:border-secondary"
                  }`}
                >
                  <span>{dia.labelCorto}</span>
                  <span
                    className={`rounded-sm px-1.5 py-0.5 text-[11px] tabular-nums ${
                      activo ? "bg-secondary text-inverse" : "bg-surface text-body"
                    }`}
                  >
                    {conteo}
                  </span>
                </button>
              );
            })}
          </div>

          <p className="text-small text-body">
            Cobertura del <strong className="text-heading">{diaActual?.labelCompleto}</strong>
          </p>
        </div>

        {/* Resumen de cobertura por área */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
          {(Object.keys(AREA_TURNO_LABEL) as AreaTurno[]).map((areaKey) => {
            const count = coberturaPorArea.get(areaKey) ?? 0;
            return (
              <div
                key={areaKey}
                className="rounded-sm border border-subtle bg-surface px-3 py-2"
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-body">
                  {AREA_TURNO_LABEL[areaKey]}
                </p>
                <p className="mt-0.5 text-h2 font-bold tabular-nums text-heading">
                  {count} <span className="text-small font-normal text-body">pers.</span>
                </p>
              </div>
            );
          })}
        </div>

        {/* Vista móvil de cobertura diaria (< md) */}
        <div className="space-y-2.5 md:hidden">
          {turnosDelDia.length === 0 ? (
            <div className="rounded-md border border-subtle bg-surface px-4 py-8 text-center">
              <p className="font-semibold text-heading">Sin turnos programados para este día.</p>
              <p className="mt-1 text-small text-body">
                Cambie de día arriba o pulse «+ Asignar horario».
              </p>
            </div>
          ) : (
            turnosDelDia.map((turno) => {
              const emp = empleadoPorId.get(turno.empleado_id);
              const est = ESTILO_ESTADO[turno.estado];
              const cob = formatCoberturaTurno(turno, salaPorId);
              return (
                <button
                  key={turno.id}
                  type="button"
                  onClick={() => onSelectTurno(turno)}
                  className={`w-full rounded-md border border-subtle border-l-4 bg-surface p-3 text-left transition-colors hover:border-primary ${est.borde}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-heading">
                        {emp ? emp.nombre : `Empleado #${turno.empleado_id}`}
                      </p>
                      <p className="text-small text-body">
                        {emp ? ROL_LABEL[emp.rol] : ""} · {cob.completo}
                      </p>
                    </div>
                    <span className="shrink-0 whitespace-nowrap rounded-sm border border-subtle bg-page px-2 py-0.5 text-small font-bold tabular-nums text-heading">
                      {formatHoraLocal(turno.fecha_inicio)}–{formatHoraLocal(turno.fecha_fin)}
                    </span>
                  </div>
                  {turno.notas && (
                    <p className="mt-1.5 text-[12px] text-body">{turno.notas}</p>
                  )}
                </button>
              );
            })
          )}
        </div>

        {/* Línea de tiempo 08:00 a 00:00 (Tablet, Laptop y PC) */}
        <div className="hidden overflow-x-auto rounded-md border border-subtle bg-surface md:block">
          <div className="min-w-[740px]">
            <div className="grid grid-cols-[220px_1fr] border-b border-subtle bg-secondary text-inverse">
              <div className="px-4 py-2.5 text-small font-semibold">Empleado · Cobertura</div>
              <div className="relative grid grid-cols-8 py-2.5 text-[11px] font-semibold tabular-nums">
                {HORAS_TIMELINE.slice(0, 8).map((h) => (
                  <div key={h} className="border-l border-white/15 pl-2">
                    {String(h).padStart(2, "0")}:00
                  </div>
                ))}
              </div>
            </div>

            {turnosDelDia.length === 0 ? (
              <div className="px-6 py-10 text-center">
                <p className="font-semibold text-heading">Sin turnos programados para este día.</p>
                <p className="mt-1 text-small text-body">
                  Cambie de día arriba o use «+ Asignar horario» para programar cobertura.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-subtle">
                {turnosDelDia.map((turno) => {
                  const emp = empleadoPorId.get(turno.empleado_id);
                  const pos = posicionTimeline(turno);
                  const est = ESTILO_ESTADO[turno.estado];
                  const cob = formatCoberturaTurno(turno, salaPorId);

                  return (
                    <div
                      key={turno.id}
                      className="grid grid-cols-[220px_1fr] items-center hover:bg-page/60"
                    >
                      <div className="border-r border-subtle px-4 py-2.5">
                        <p className="font-semibold leading-snug text-heading">
                          {emp ? emp.nombre : `Empleado #${turno.empleado_id}`}
                        </p>
                        <p className="mt-0.5 text-[12px] leading-snug text-body">
                          {emp ? ROL_LABEL[emp.rol] : ""} · {cob.completo}
                        </p>
                      </div>

                      <div className="relative h-14 px-1">
                        <div className="pointer-events-none absolute inset-0 grid grid-cols-8">
                          {HORAS_TIMELINE.slice(0, 8).map((h) => (
                            <div key={h} className="border-l border-subtle/60" />
                          ))}
                        </div>

                        <button
                          type="button"
                          onClick={() => onSelectTurno(turno)}
                          style={{ left: `${pos.leftPct}%`, width: `${pos.widthPct}%` }}
                          className={`absolute top-2 flex h-10 flex-col justify-center overflow-hidden rounded-sm border border-subtle border-l-4 bg-surface px-2.5 text-left transition-colors hover:border-primary ${est.borde}`}
                          title={`${formatHoraLocal(turno.fecha_inicio)}–${formatHoraLocal(turno.fecha_fin)} · ${cob.completo} (${ESTADO_TURNO_LABEL[turno.estado]})`}
                        >
                          <span className="whitespace-nowrap text-[12px] font-bold tabular-nums text-heading">
                            {formatHoraLocal(turno.fecha_inicio)}–{formatHoraLocal(turno.fecha_fin)}
                          </span>
                          <span className="truncate text-[11px] text-body">
                            {cob.completo}
                            {turno.notas ? ` · ${turno.notas}` : ""}
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // --- VISTA SEMANAL: AGENDA MÓVIL TÁCTIL (< md) + CUADRANTE COMPLETO (md+) ---
  const diaMovil = dias.find((d) => d.iso === diaActivoIso) ?? dias[0];

  return (
    <>
      {/* 1) Vista Celular (< md): Selector de día + tarjetas por empleado sin scroll horizontal */}
      <div className="space-y-3 md:hidden">
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {dias.map((dia) => {
            const activo = dia.iso === diaActivoIso;
            const conteo = conteoPorDia.get(dia.iso) ?? 0;
            return (
              <button
                key={dia.iso}
                type="button"
                onClick={() => onDiaActivoChange(dia.iso)}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-sm border px-2.5 py-1.5 text-small font-semibold ${
                  activo
                    ? "border-primary bg-primary text-inverse"
                    : "border-subtle bg-surface text-heading"
                }`}
              >
                <span>{dia.labelCorto}</span>
                <span
                  className={`rounded-sm px-1.5 py-0.5 text-[11px] tabular-nums ${
                    activo ? "bg-secondary text-inverse" : "bg-page text-body"
                  }`}
                >
                  {conteo}
                </span>
              </button>
            );
          })}
        </div>

        {empleados.length === 0 ? (
          <div className="rounded-md border border-subtle bg-surface px-4 py-8 text-center text-body">
            No hay empleados que coincidan con el filtro actual.
          </div>
        ) : (
          empleados.map((emp) => {
            const horas = horasPorEmp.get(emp.id) ?? 0;
            const excesoHoras = horas > 44;
            const items = diaMovil ? (porEmpDia.get(`${emp.id}_${diaMovil.iso}`) ?? []) : [];

            return (
              <div
                key={emp.id}
                className="rounded-md border border-subtle bg-surface p-3.5"
              >
                <div className="flex items-start justify-between gap-2 border-b border-subtle pb-2.5">
                  <div className="min-w-0">
                    <p className="font-semibold text-heading">{emp.nombre}</p>
                    <p className="text-small text-body">{ROL_LABEL[emp.rol]}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <span className="block text-[10px] font-semibold uppercase tracking-wide text-body">
                      Total Horas
                    </span>
                    <span
                      className={`inline-block whitespace-nowrap text-small font-bold tabular-nums ${
                        excesoHoras ? "text-warning" : "text-heading"
                      }`}
                    >
                      {excesoHoras ? "⚠ " : ""}
                      {horas.toFixed(1)} h
                    </span>
                  </div>
                </div>

                <div className="mt-2.5 space-y-2">
                  {items.length === 0 ? (
                    <p className="text-small text-body">Libre el {diaMovil?.labelCompleto}</p>
                  ) : (
                    items.map((turno) => {
                      const est = ESTILO_ESTADO[turno.estado];
                      const cob = formatCoberturaTurno(turno, salaPorId);
                      return (
                        <button
                          key={turno.id}
                          type="button"
                          onClick={() => onSelectTurno(turno)}
                          className={`w-full rounded-sm border border-subtle border-l-4 bg-page px-3 py-2 text-left ${est.borde}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="whitespace-nowrap text-small font-bold tabular-nums text-heading">
                              {formatHoraLocal(turno.fecha_inicio)}–{formatHoraLocal(turno.fecha_fin)}
                            </span>
                            <span className={`text-[11px] font-semibold ${est.texto}`}>
                              {est.icono} {ESTADO_TURNO_LABEL[turno.estado]}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[12px] leading-snug text-body">
                            {cob.completo}
                          </p>
                        </button>
                      );
                    })
                  )}

                  {puedeGestionar && diaMovil && (
                    <button
                      type="button"
                      onClick={() => onClickCelda(emp.id, diaMovil.iso)}
                      className="w-full rounded-sm border border-dashed border-subtle py-1.5 text-small font-semibold text-primary hover:border-primary hover:bg-page"
                    >
                      + Asignar horario ({diaMovil.labelCorto})
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* 2) Vista Tablet, Laptop y PC (md+): Cuadrante con anchos automáticos y Total Horas en una sola línea */}
      <div className="hidden overflow-x-auto rounded-md border border-subtle bg-surface md:block">
        <table className="w-full min-w-[880px] border-collapse text-left">
          <colgroup>
            <col style={{ width: `calc((100% - 88px) * ${(layoutAuto.colEmpPct / 100).toFixed(4)})` }} />
            {layoutAuto.colDiasPct.map((pct, idx) => (
              <col
                key={dias[idx]?.iso ?? idx}
                style={{ width: `calc((100% - 88px) * ${(pct / 100).toFixed(4)})` }}
              />
            ))}
            <col style={{ width: "88px" }} />
          </colgroup>

          <thead>
            <tr className="bg-secondary text-inverse">
              <th className="sticky left-0 z-10 border-r border-white/15 bg-secondary px-3.5 py-2.5 text-small font-semibold whitespace-nowrap">
                Empleado / Rol
              </th>
              {dias.map((dia) => {
                const esHoy = dia.iso === hoyIso;
                const conteo = conteoPorDia.get(dia.iso) ?? 0;
                return (
                  <th
                    key={dia.iso}
                    className={`border-r border-white/15 px-2 py-2.5 text-small font-semibold whitespace-nowrap ${
                      esHoy ? "border-b-4 border-b-accent bg-primary/90" : ""
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span>{dia.labelCorto}</span>
                      <span
                        className="rounded-sm bg-black/25 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums"
                        title={`${conteo} turnos programados`}
                      >
                        {conteo}
                      </span>
                    </div>
                  </th>
                );
              })}
              <th className="whitespace-nowrap px-2 py-2.5 text-right text-small font-semibold">
                Total Horas
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-subtle">
            {empleados.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-6 py-10 text-center text-body">
                  No hay empleados que coincidan con el filtro actual. Active «Incluir personal de otras sedes» o ajuste la búsqueda.
                </td>
              </tr>
            ) : (
              empleados.map((emp) => {
                const horas = horasPorEmp.get(emp.id) ?? 0;
                const excesoHoras = horas > 44;
                const sedeEmp = emp.cine_id ? sedePorId.get(emp.cine_id) : undefined;
                const esApoyo =
                  sedeActivaId !== null &&
                  emp.cine_id !== null &&
                  emp.cine_id !== undefined &&
                  emp.cine_id !== sedeActivaId;

                return (
                  <tr key={emp.id} className="align-middle hover:bg-page/40">
                    <td className={`sticky left-0 z-10 border-r border-subtle bg-surface ${padEmp}`}>
                      <div className="flex items-start justify-between gap-1.5">
                        <div className="min-w-0">
                          <p className="font-semibold leading-snug text-heading">
                            {emp.nombre}
                          </p>
                          <p className="mt-0.5 text-[12px] leading-snug text-body">
                            {ROL_LABEL[emp.rol]}
                            {sedeEmp ? ` · ${sedeEmp.nombre}` : ""}
                          </p>
                        </div>
                        {esApoyo && (
                          <span
                            className="shrink-0 whitespace-nowrap rounded-sm border border-warning px-1.5 py-0.5 text-[10px] font-semibold text-warning"
                            title="Personal asignado a otra sede en apoyo"
                          >
                            Apoyo
                          </span>
                        )}
                      </div>
                    </td>

                    {dias.map((dia) => {
                      const items = porEmpDia.get(`${emp.id}_${dia.iso}`) ?? [];
                      const esHoy = dia.iso === hoyIso;

                      return (
                        <td
                          key={dia.iso}
                          className={`border-r border-subtle align-middle ${padCelda} ${
                            esHoy ? "bg-primary/[0.04]" : ""
                          }`}
                        >
                          <div className="flex flex-col gap-1">
                            {items.map((turno) => {
                              const est = ESTILO_ESTADO[turno.estado];
                              const cob = formatCoberturaTurno(turno, salaPorId);

                              return (
                                <button
                                  key={turno.id}
                                  type="button"
                                  onClick={() => onSelectTurno(turno)}
                                  className={`w-full rounded-sm border border-subtle border-l-4 bg-surface px-2 py-1.5 text-left transition-colors hover:border-primary ${est.borde}`}
                                  title={`${formatHoraLocal(turno.fecha_inicio)}–${formatHoraLocal(turno.fecha_fin)} · ${cob.completo} · ${ESTADO_TURNO_LABEL[turno.estado]}`}
                                >
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="whitespace-nowrap text-[12px] font-bold tabular-nums text-heading">
                                      {formatHoraLocal(turno.fecha_inicio)}–{formatHoraLocal(turno.fecha_fin)}
                                    </span>
                                    <span className={`shrink-0 text-[10px] ${est.texto}`} aria-hidden="true">
                                      {est.icono}
                                    </span>
                                  </div>
                                  <p className="mt-0.5 break-words text-[11px] font-medium leading-snug text-body">
                                    {cob.completo}
                                  </p>
                                </button>
                              );
                            })}

                            {puedeGestionar && (
                              <button
                                type="button"
                                onClick={() => onClickCelda(emp.id, dia.iso)}
                                className={`w-full rounded-sm border border-dashed py-1 text-[11px] font-semibold transition-colors ${
                                  items.length === 0
                                    ? "border-subtle/80 text-body/75 hover:border-primary hover:bg-page hover:text-primary"
                                    : "border-transparent text-transparent hover:border-subtle hover:text-primary focus-visible:border-primary focus-visible:text-primary"
                                }`}
                                title={`Asignar turno a ${emp.nombre} el ${dia.labelCompleto}`}
                              >
                                {items.length === 0 ? "+ Asignar" : "+ Otro turno"}
                              </button>
                            )}

                            {!puedeGestionar && items.length === 0 && (
                              <span className="py-1 text-center text-[11px] text-body/60">Libre</span>
                            )}
                          </div>
                        </td>
                      );
                    })}

                    <td className="whitespace-nowrap px-2 py-2 text-right align-middle">
                      <span
                        className={`inline-flex items-center whitespace-nowrap rounded-sm px-1.5 py-0.5 text-small font-bold tabular-nums ${
                          excesoHoras
                            ? "border border-warning bg-surface text-warning"
                            : horas > 0
                              ? "text-heading"
                              : "text-body/60"
                        }`}
                        title={excesoHoras ? "Supera jornada semanal de 44 h" : "Total de horas semanales"}
                      >
                        {excesoHoras ? "⚠ " : ""}
                        {horas.toFixed(1)} h
                      </span>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>

          <tfoot>
            <tr className="border-t-2 border-subtle bg-page text-small font-semibold text-heading">
              <td className="sticky left-0 z-10 whitespace-nowrap border-r border-subtle bg-page px-3.5 py-2">
                Cobertura diaria ({empleados.length} pers.)
              </td>
              {dias.map((dia) => {
                const c = conteoPorDia.get(dia.iso) ?? 0;
                return (
                  <td
                    key={dia.iso}
                    className="whitespace-nowrap border-r border-subtle px-2 py-2 text-center tabular-nums"
                  >
                    {c} {c === 1 ? "turno" : "turnos"}
                  </td>
                );
              })}
              <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">
                {totalHorasSemana.toFixed(1)} h
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </>
  );
}
