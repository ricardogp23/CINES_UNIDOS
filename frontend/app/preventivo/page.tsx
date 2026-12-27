"use client";

import { useCallback, useEffect, useMemo, useState, type CSSProperties, type FormEvent } from "react";

import { CinesLoaderOverlay } from "@/components/CinesLoaderOverlay";
import { CinesSuccessOverlay } from "@/components/CinesSuccessOverlay";
import { ConfirmModal } from "@/components/ConfirmModal";
import { Modal } from "@/components/Modal";
import {
  ExportPairButtons,
  InlineAlertBanner,
  MetricSummaryBand,
  PageHeader,
  SegmentedTabs,
} from "@/components/ModuloUI";
import {
  OdometerNumber,
  RadialTickGauge,
} from "@/components/MotionCharts";
import { useSedeActiva } from "@/context/SedeContext";
import { api, errorMessage } from "@/lib/api";
import type {
  EstadoSaludEquipo,
  HorometroEquipo,
  PreventivoResumen,
  TipoEquipoHorometro,
  TipoEventoHorometro,
} from "@/types";

const SALUD_META: Record<EstadoSaludEquipo, { label: string; sym: string; colorVar: string }> = {
  optimo: { label: "Óptimo", sym: "✓", colorVar: "var(--color-success)" },
  preventivo_proximo: { label: "Preventivo Próximo", sym: "▲", colorVar: "var(--color-warning)" },
  critico: { label: "Crítico (>=92%)", sym: "✕", colorVar: "var(--color-danger)" },
  en_mantenimiento: { label: "En OT CMMS", sym: "◆", colorVar: "var(--color-primary)" },
};

function fmtFecha(iso: string | null | undefined): string {
  if (!iso) return "—";
  const p = iso.slice(0, 10).split("-");
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : iso;
}

const MESES_ANUALES = [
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
];

type VistaPreventivo = "equipos" | "calendario";

export default function PreventivoPage() {
  const { sedes, sedeActivaId, sedeActiva } = useSedeActiva();
  const [vista, setVista] = useState<VistaPreventivo>("equipos");
  const [filtroTipo, setFiltroTipo] = useState("");
  const [filtroSalud, setFiltroSalud] = useState("");

  const [resumen, setResumen] = useState<PreventivoResumen | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportando, setExportando] = useState<"pdf" | "excel" | null>(null);
  const [exito, setExito] = useState<{ title: string; detail?: string } | null>(null);

  // Modal registrar lectura / cambio lámpara
  const [eqLectura, setEqLectura] = useState<HorometroEquipo | null>(null);
  const [horasInput, setHorasInput] = useState("");
  const [tipoEvento, setTipoEvento] = useState<TipoEventoHorometro>("lectura_diaria");
  const [reiniciar, setReiniciar] = useState(false);
  const [obsLectura, setObsLectura] = useState("");
  const [guardandoLec, setGuardandoLec] = useState(false);

  // Modal nuevo equipo
  const [modalNuevo, setModalNuevo] = useState(false);
  const [nCineId, setNCineId] = useState(0);
  const [nTipo, setNTipo] = useState<TipoEquipoHorometro>("proyector_laser");
  const [nNombre, setNNombre] = useState("");
  const [nModelo, setNModelo] = useState("");
  const [nHoras, setNHoras] = useState("0");
  const [nVida, setNVida] = useState("20000");
  const [nFreq, setNFreq] = useState("60");
  const [guardandoEq, setGuardandoEq] = useState(false);
  const [eqOrdenConfirm, setEqOrdenConfirm] = useState<HorometroEquipo | null>(null);
  const [generandoOrden, setGenerandoOrden] = useState(false);

  useEffect(() => {
    const def = sedeActivaId ?? sedes[0]?.id ?? 0;
    if (def > 0 && (nCineId === 0 || sedeActivaId)) setNCineId(def);
  }, [sedeActivaId, sedes, nCineId]);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const data = await api.obtenerResumenPreventivo({
        cineId: sedeActivaId,
        tipoEquipo: filtroTipo || undefined,
        estadoSalud: filtroSalud || undefined,
      });
      setResumen(data);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCargando(false);
    }
  }, [sedeActivaId, filtroTipo, filtroSalud]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  async function handleRegistrarLectura(e: FormEvent) {
    e.preventDefault();
    if (!eqLectura) return;
    setGuardandoLec(true);
    setError(null);
    try {
      const prevOt = eqLectura.ultima_orden_id;
      const upd = await api.registrarLecturaHorometro(eqLectura.id, {
        horas_registradas: Number(horasInput) || 0,
        tipo_evento: tipoEvento,
        reiniciar_horometro: reiniciar,
        observacion: obsLectura.trim() || null,
      });
      setEqLectura(null);
      setObsLectura("");
      const otDisparadaAuto =
        tipoEvento === "lectura_diaria" &&
        upd.ultima_orden_id !== null &&
        upd.ultima_orden_id !== prevOt;
      setExito({
        title: otDisparadaAuto
          ? "Umbral superado · OT CMMS creada"
          : tipoEvento === "cambio_lampara"
            ? "Cambio de lámpara registrado"
            : "Horómetro actualizado",
        detail: otDisparadaAuto
          ? `${upd.codigo} alcanzó ${Number(upd.desgaste_pct).toFixed(1)}% · OT Preventiva #${upd.ultima_orden_id} disparada automáticamente`
          : `${upd.codigo} · ${Number(upd.horas_actuales).toLocaleString()} h (${Number(upd.desgaste_pct).toFixed(1)}%)`,
      });
      void cargar();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setGuardandoLec(false);
    }
  }

  async function handleGenerarOrden(eq: HorometroEquipo) {
    setError(null);
    try {
      const upd = await api.generarOrdenPreventivaCMMS(eq.id);
      setExito({
        title: "Orden Preventiva creada en CMMS",
        detail: `${upd.codigo} · OT #${upd.ultima_orden_id ?? "OK"} · ${upd.sede_nombre}`,
      });
      void cargar();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function handleCrearEquipo(e: FormEvent) {
    e.preventDefault();
    if (!nCineId || !nNombre.trim()) return;
    setGuardandoEq(true);
    setError(null);
    try {
      const created = await api.crearEquipoHorometro({
        cine_id: nCineId,
        tipo_equipo: nTipo,
        nombre_equipo: nNombre.trim(),
        modelo: nModelo.trim() || null,
        horas_actuales: Number(nHoras) || 0,
        horas_vida_util: Number(nVida) || 2000,
        frecuencia_dias: Number(nFreq) || 30,
      });
      setModalNuevo(false);
      setNNombre("");
      setNModelo("");
      setExito({ title: "Equipo integrado al plan preventivo", detail: `${created.codigo} · ${created.nombre_equipo}` });
      void cargar();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setGuardandoEq(false);
    }
  }

  async function handleExport(formato: "pdf" | "excel") {
    setExportando(formato);
    try {
      await api.descargarArchivoModulo(
        `/preventivo/reportes/${formato}`,
        { cine_id: sedeActivaId },
        formato === "pdf" ? "Preventivo_Horometros.pdf" : "Preventivo_Horometros.xlsx",
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setExportando(null);
    }
  }

  const calendarioAnual = useMemo(() => {
    const anio = new Date().getFullYear();
    const meses: { mes: number; nombre: string; items: { eq: HorometroEquipo; fecha: string }[] }[] =
      MESES_ANUALES.map((nombre, idx) => ({ mes: idx, nombre, items: [] }));
    const equipos = resumen?.equipos ?? [];
    for (const eq of equipos) {
      const freq = Math.max(15, Number(eq.frecuencia_dias) || 60);
      const baseParts = eq.fecha_proximo_preventivo.slice(0, 10).split("-").map(Number);
      if (baseParts.length !== 3) continue;
      const base = new Date(baseParts[0] ?? anio, (baseParts[1] ?? 1) - 1, baseParts[2] ?? 1);
      // Proyectar hacia atrás y hacia adelante dentro del año calendario
      const cur = new Date(base);
      while (cur.getFullYear() > anio) cur.setDate(cur.getDate() - freq);
      while (cur.getFullYear() === anio) {
        const prev = new Date(cur);
        prev.setDate(prev.getDate() - freq);
        if (prev.getFullYear() < anio) break;
        cur.setDate(cur.getDate() - freq);
      }
      const iter = new Date(cur);
      while (iter.getFullYear() <= anio) {
        if (iter.getFullYear() === anio) {
          const mIdx = iter.getMonth();
          const bucket = meses[mIdx];
          if (bucket) {
            const iso = `${iter.getFullYear()}-${String(iter.getMonth() + 1).padStart(2, "0")}-${String(iter.getDate()).padStart(2, "0")}`;
            bucket.items.push({ eq, fecha: iso });
          }
        }
        iter.setDate(iter.getDate() + freq);
      }
    }
    return { anio, meses };
  }, [resumen?.equipos]);

  const saludPorTipo = useMemo(() => {
    const groups = new Map<string, { label: string; optimos: number; total: number; criticos: number }>();
    for (const eq of resumen?.equipos ?? []) {
      const cur = groups.get(eq.tipo_equipo) ?? {
        label: eq.tipo_label,
        optimos: 0,
        total: 0,
        criticos: 0,
      };
      cur.total += 1;
      if (eq.estado_salud === "optimo") cur.optimos += 1;
      if (eq.estado_salud === "critico") cur.criticos += 1;
      groups.set(eq.tipo_equipo, cur);
    }
    return Array.from(groups.entries()).map(([id, g]) => ({ id, ...g }));
  }, [resumen?.equipos]);

  return (
    <div className="space-y-6">
      <CinesLoaderOverlay visible={cargando && !resumen} label="Consultando horómetros y calendario preventivo…" />
      <CinesSuccessOverlay
        visible={exito !== null}
        title={exito?.title ?? ""}
        detail={exito?.detail}
        subtitle="Proyección y CMMS · Cines Unidos"
        onComplete={() => setExito(null)}
      />

      <PageHeader
        title="Preventivo y Horas de Lámpara / Láser"
        subtitle={`Horómetros, vida útil de proyectores y HVAC, calendario anual y OT preventiva automática en CMMS · ${
          sedeActiva ? sedeActiva.nombre : `Circuito (${sedes.length || 20} sedes)`
        }`}
        actions={
          <>
            <ExportPairButtons exportando={exportando} onExport={(f) => void handleExport(f)} />
            <button
              type="button"
              onClick={() => setModalNuevo(true)}
              className="press-tactile inline-flex h-10 items-center gap-2 rounded-sm bg-primary px-4 text-control font-semibold text-inverse transition-colors duration-150 hover:bg-secondary"
            >
              + Registrar Equipo
            </button>
          </>
        }
      />

      {error && <InlineAlertBanner message={error} />}

      {resumen && (
        <>
          <MetricSummaryBand
            ariaLabel="Indicadores de mantenimiento preventivo"
            items={[
              {
                label: "% Cumplimiento Preventivo",
                value: <OdometerNumber value={Number(resumen.cumplimiento_preventivo_pct)} decimals={1} suffix="%" />,
                subLeft: `${resumen.equipos_vencidos_calendario} vencido(s) en calendario`,
                tone: Number(resumen.cumplimiento_preventivo_pct) >= 90 ? "success" : "warning",
              },
              {
                label: "Uptime Promedio Sala",
                value: <OdometerNumber value={Number(resumen.uptime_promedio_pct)} decimals={1} suffix="%" />,
                subLeft: "Continuidad en franja Estelar",
              },
              {
                label: "Equipos Críticos (>=92%)",
                value: <OdometerNumber value={resumen.equipos_criticos} />,
                subLeft: `${resumen.equipos_alerta} próximos a preventivo`,
                tone: resumen.equipos_criticos > 0 ? "primary" : "success",
              },
              {
                label: "Parque Monitoreado",
                value: <OdometerNumber value={resumen.total_equipos} />,
                subLeft: `${resumen.equipos_optimos} óptimos · ${resumen.equipos_en_mantenimiento} en OT`,
              },
            ]}
          />

          <div className="grid items-start gap-6 xl:grid-cols-12">
            <div className="xl:col-span-5">
              <RadialTickGauge
                title="Cumplimiento preventivo"
                subtitle="Salud del parque de proyección, HVAC y energía"
                percentage={Number(resumen.cumplimiento_preventivo_pct)}
                centerDetail={`${resumen.total_equipos - resumen.equipos_vencidos_calendario} de ${resumen.total_equipos} al día`}
                tone={Number(resumen.cumplimiento_preventivo_pct) >= 90 ? "success" : "primary"}
                rows={saludPorTipo.slice(0, 4).map((g) => ({
                  id: g.id,
                  label: g.label,
                  value: g.optimos,
                  max: Math.max(1, g.total),
                  valueText: `${g.optimos}/${g.total}`,
                  deltaText: g.criticos > 0 ? `${g.criticos} crít.` : "OK",
                  deltaTone: g.criticos > 0 ? "danger" : "success",
                  tone: g.criticos > 0 ? "primary" : "success",
                }))}
              />
            </div>

            <div className="space-y-4 xl:col-span-7">
              <section className="rounded-lg border border-subtle bg-surface p-5">
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-subtle pb-3">
                  <div>
                    <h2 className="text-section font-semibold text-heading">
                      Estado por categoría de equipo
                    </h2>
                    <p className="mt-1 text-small text-muted">
                      Equipos óptimos vs. en umbral crítico dentro del parque monitoreado
                    </p>
                  </div>
                </div>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {saludPorTipo.map((g) => {
                    const pct = g.total > 0 ? Math.round((g.optimos / g.total) * 100) : 100;
                    return (
                      <div key={g.id} className="rounded-sm border border-subtle bg-page p-4">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="truncate text-control font-semibold text-heading">{g.label}</span>
                          <span className="font-mono text-small font-semibold tabular-nums text-heading">
                            {g.optimos}/{g.total}
                          </span>
                        </div>
                        <div className="mt-2 h-2 w-full overflow-hidden rounded-[4px] bg-surface">
                          <div
                            style={{
                              width: `${Math.max(4, pct)}%`,
                              backgroundColor: g.criticos > 0 ? "var(--color-primary)" : "var(--color-success)",
                            }}
                            className="h-full transition-[width] duration-300"
                          />
                        </div>
                        <p className="mt-2 text-small tabular-nums text-muted">
                          {pct}% óptimos{g.criticos > 0 ? ` · ${g.criticos} críticos` : " · sin críticos"}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </section>

              <div className="flex flex-col gap-4 rounded-lg border border-subtle bg-surface p-5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-section font-semibold text-heading">
                    Automatización CMMS al umbral de horómetro
                  </p>
                  <p className="mt-1 max-w-prose text-body text-muted">
                    Al registrar una lectura que supera el umbral de desgaste (≥80%), el sistema dispara automáticamente una Orden de Trabajo preventiva en CMMS.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setVista(vista === "equipos" ? "calendario" : "equipos")}
                  className="press-tactile shrink-0 rounded-sm border border-subtle bg-page px-4 py-2 text-control font-semibold text-heading hover:border-primary"
                >
                  {vista === "equipos" ? `Ver Calendario ${calendarioAnual.anio}` : "Ver Horómetros"}
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      <div className="flex flex-col gap-3 border-b border-subtle pb-3 xl:flex-row xl:items-center xl:justify-between">
        <SegmentedTabs
          ariaLabel="Vistas de mantenimiento preventivo"
          value={vista}
          onChange={setVista}
          items={[
            { id: "equipos", label: "Equipos y Horómetros", count: resumen?.equipos.length ?? 0 },
            { id: "calendario", label: `Calendario Anual ${calendarioAnual.anio}`, count: 12 },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Filtrar por tipo de equipo" value={filtroTipo} onChange={(e) => setFiltroTipo(e.target.value)} className="h-9 rounded-[8px] border border-subtle bg-surface px-3 text-[12.5px] font-medium text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60">
            <option value="">Todos los equipos</option>
            <option value="proyector_lampara">Proyector Lámpara Xenón</option>
            <option value="proyector_laser">Proyector Láser DCP</option>
            <option value="hvac_chiller">Chiller / HVAC</option>
            <option value="planta_electrica">Planta Eléctrica</option>
            <option value="cotufera">Cotufera Industrial</option>
          </select>
          <select aria-label="Filtrar por estado de salud" value={filtroSalud} onChange={(e) => setFiltroSalud(e.target.value)} className="h-9 rounded-[8px] border border-subtle bg-surface px-3 text-[12.5px] font-medium text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60">
            <option value="">Todos los estados</option>
            <option value="critico">Crítico (&gt;=92%)</option>
            <option value="preventivo_proximo">Preventivo Próximo</option>
            <option value="en_mantenimiento">En Mantenimiento</option>
            <option value="optimo">Óptimo</option>
          </select>
        </div>
      </div>

      {vista === "calendario" && (
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {calendarioAnual.meses.map((m) => (
            <div key={m.mes} className="flex flex-col rounded-[12px] border border-subtle bg-surface p-4">
              <div className="flex items-center justify-between border-b border-subtle pb-2.5">
                <h3 className="text-[14px] font-semibold text-heading">{m.nombre}</h3>
                <span className="rounded-[6px] border border-subtle bg-page px-2 py-0.5 text-[11px] font-semibold tabular-nums text-primary-ink">
                  {m.items.length} prev.
                </span>
              </div>
              <div className="mt-2.5 flex-1 space-y-1.5">
                {m.items.length === 0 ? (
                  <p className="py-4 text-center text-[12px] text-muted">Sin preventivos programados</p>
                ) : (
                  m.items.slice(0, 6).map((it, idx) => {
                    const sm = SALUD_META[it.eq.estado_salud] ?? SALUD_META.optimo;
                    return (
                      <button
                        key={`${it.eq.id}-${it.fecha}-${idx}`}
                        type="button"
                        onClick={() => {
                          setEqLectura(it.eq);
                          setHorasInput(String(it.eq.horas_actuales));
                          setTipoEvento("mantenimiento_preventivo");
                          setReiniciar(false);
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-[7px] border border-subtle bg-page px-2.5 py-2 text-left text-[11.5px] transition-colors duration-150 hover:border-primary"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-heading">{it.eq.nombre_equipo}</p>
                          <p className="truncate text-[10.5px] text-muted">
                            {it.eq.sede_nombre} · {fmtFecha(it.fecha)}
                          </p>
                        </div>
                        <span style={{ color: sm.colorVar }} className="shrink-0 font-semibold tabular-nums">
                          {Number(it.eq.desgaste_pct).toFixed(0)}%
                        </span>
                      </button>
                    );
                  })
                )}
                {m.items.length > 6 && (
                  <p className="pt-1 text-center text-[11px] font-medium text-muted">
                    +{m.items.length - 6} equipos adicionales
                  </p>
                )}
              </div>
            </div>
          ))}
        </section>
      )}

      {vista === "equipos" && resumen && (
        <section className="overflow-hidden rounded-[12px] border border-subtle bg-surface">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12.5px]">
              <thead className="sticky top-0 z-10">
                <tr className="border-b border-subtle bg-thead text-small font-medium text-thead-text">
                  <th className="px-4 py-2.5">Equipo / Sede</th>
                  <th className="px-3 py-2.5">Tipo</th>
                  <th className="px-3 py-2.5">Horómetro y Desgaste</th>
                  <th className="px-3 py-2.5 text-center">Próx. Preventivo</th>
                  <th className="px-3 py-2.5 text-right">Uptime</th>
                  <th className="px-3 py-2.5 text-center">Estado</th>
                  <th className="px-4 py-2.5 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle tabular-nums">
                {resumen.equipos.map((eq) => {
                  const meta = SALUD_META[eq.estado_salud] ?? SALUD_META.optimo;
                  const pct = Math.min(100, Number(eq.desgaste_pct));
                  return (
                    <tr key={eq.id} className="transition-colors hover:bg-page">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-heading">{eq.nombre_equipo}</p>
                        <p className="text-[11px] text-muted">
                          <span className="whitespace-nowrap font-mono font-semibold text-primary-ink">{eq.codigo}</span> · {eq.modelo ?? eq.sede_nombre}
                          {eq.ultima_orden_id ? ` · OT #${eq.ultima_orden_id}` : ""}
                        </p>
                      </td>
                      <td className="px-3 py-3 text-body">{eq.tipo_label}</td>
                      <td className="px-3 py-3 min-w-[200px]">
                        <div className="flex justify-between text-[11.5px]">
                          <strong className="text-heading">
                            {Number(eq.horas_actuales).toLocaleString()} / {Number(eq.horas_vida_util).toLocaleString()} h
                          </strong>
                          <span style={{ color: meta.colorVar }} className="font-bold">
                            {Number(eq.desgaste_pct).toFixed(1)}%
                          </span>
                        </div>
                        <div className="mt-1 h-2 w-full overflow-hidden rounded-sm bg-page">
                          <div style={{ width: `${pct}%`, backgroundColor: meta.colorVar }} className="h-full" />
                        </div>
                      </td>
                      <td className="px-3 py-3 text-center">
                        <span className="font-medium text-heading">{fmtFecha(eq.fecha_proximo_preventivo)}</span>
                        <span className="block text-[11px] text-muted">
                          {eq.dias_para_preventivo < 0 ? `Vencido ${Math.abs(eq.dias_para_preventivo)} d` : `En ${eq.dias_para_preventivo} días`}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right font-semibold text-heading">{Number(eq.uptime_pct).toFixed(2)}%</td>
                      <td className="px-3 py-3 text-center">
                        <span
                          style={{
                            color: meta.colorVar,
                            borderColor: `color-mix(in srgb, ${meta.colorVar} 35%, transparent)`,
                            backgroundColor: `color-mix(in srgb, ${meta.colorVar} 10%, transparent)`,
                          }}
                          className="inline-flex items-center gap-1 rounded-[5px] border px-2 py-0.5 text-[11px] font-bold"
                        >
                          {meta.sym} {meta.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEqLectura(eq);
                              setHorasInput(String(Number(eq.horas_actuales) + 10));
                              setTipoEvento("lectura_diaria");
                              setReiniciar(false);
                            }}
                            className="press-tactile rounded-sm border border-subtle bg-page px-3 py-1.5 text-small font-semibold text-heading hover:border-primary"
                          >
                            + Horas
                          </button>
                          {eq.estado_salud !== "en_mantenimiento" && (
                            <button
                              type="button"
                              onClick={() => setEqOrdenConfirm(eq)}
                              className="press-tactile rounded-sm bg-primary px-3 py-1.5 text-small font-semibold text-inverse hover:bg-secondary"
                            >
                              Orden trabajo
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <Modal open={eqLectura !== null} closeOnBackdrop={!obsLectura.trim() && !guardandoLec} onClose={() => setEqLectura(null)} title={eqLectura ? `Horómetro · ${eqLectura.codigo}` : "Lectura"} description={eqLectura?.nombre_equipo} maxWidthClass="max-w-md">
        <form onSubmit={(e) => void handleRegistrarLectura(e)} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-[12px] font-semibold text-heading">Tipo de evento</label>
            <select value={tipoEvento} onChange={(e) => setTipoEvento(e.target.value as TipoEventoHorometro)} className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading">
              <option value="lectura_diaria">Lectura de horas acumuladas</option>
              <option value="mantenimiento_preventivo">Mantenimiento Preventivo Completado</option>
              <option value="cambio_lampara">Cambio de Lámpara / Módulo Láser (Reinicia a 0h)</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold text-heading">Horas acumuladas actuales</label>
            <input type="number" step="0.1" min={0} required value={horasInput} onChange={(e) => setHorasInput(e.target.value)} className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] font-semibold tabular-nums text-heading" />
          </div>
          <label className="flex items-center gap-2 text-[12.5px] text-body">
            <input type="checkbox" checked={reiniciar} onChange={(e) => setReiniciar(e.target.checked)} className="h-4 w-4 accent-[var(--color-primary)]" />
            Reiniciar contador a 0 horas tras reemplazo
          </label>
          <div>
            <label className="mb-1 block text-[12px] font-semibold text-heading">Observación técnica</label>
            <textarea rows={2} value={obsLectura} onChange={(e) => setObsLectura(e.target.value)} className="w-full rounded-[8px] border border-subtle bg-page p-3 text-[13px] text-heading" />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setEqLectura(null)} className="h-10 rounded-[8px] border border-subtle bg-surface px-4 text-[13px] font-semibold text-heading">Cancelar</button>
            <button type="submit" disabled={guardandoLec} className="press-tactile h-10 rounded-[8px] bg-primary px-5 text-[13px] font-semibold text-inverse hover:bg-secondary disabled:opacity-60">
              {guardandoLec ? "Guardando…" : "✓ Registrar"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={modalNuevo} closeOnBackdrop={!nNombre.trim() && !guardandoEq} onClose={() => setModalNuevo(false)} title="Registrar Equipo en Plan Preventivo" maxWidthClass="max-w-md">
        <form onSubmit={(e) => void handleCrearEquipo(e)} className="space-y-3.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[12px] font-semibold text-heading">Sede *</label>
              <select required value={nCineId} onChange={(e) => setNCineId(Number(e.target.value))} className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading">
                {sedes.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-semibold text-heading">Tipo *</label>
              <select value={nTipo} onChange={(e) => setNTipo(e.target.value as TipoEquipoHorometro)} className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading">
                <option value="proyector_laser">Proyector Láser</option>
                <option value="proyector_lampara">Proyector Lámpara</option>
                <option value="hvac_chiller">Chiller HVAC</option>
                <option value="planta_electrica">Planta Eléctrica</option>
                <option value="cotufera">Cotufera</option>
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold text-heading">Nombre del equipo *</label>
            <input required value={nNombre} onChange={(e) => setNNombre(e.target.value)} placeholder="Ej. Proyector Sala 4 IMAX" className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading" />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold text-heading">Modelo / Serie</label>
            <input value={nModelo} onChange={(e) => setNModelo(e.target.value)} placeholder="Ej. Barco SP4K-25B" className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading" />
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="mb-1 block text-[11.5px] font-semibold text-heading">Horas act.</label>
              <input type="number" min={0} value={nHoras} onChange={(e) => setNHoras(e.target.value)} className="h-10 w-full rounded-[8px] border border-subtle bg-page px-2.5 text-[13px] tabular-nums text-heading" />
            </div>
            <div>
              <label className="mb-1 block text-[11.5px] font-semibold text-heading">Vida útil (h)</label>
              <input type="number" min={100} value={nVida} onChange={(e) => setNVida(e.target.value)} className="h-10 w-full rounded-[8px] border border-subtle bg-page px-2.5 text-[13px] tabular-nums text-heading" />
            </div>
            <div>
              <label className="mb-1 block text-[11.5px] font-semibold text-heading">Freq. (días)</label>
              <input type="number" min={7} value={nFreq} onChange={(e) => setNFreq(e.target.value)} className="h-10 w-full rounded-[8px] border border-subtle bg-page px-2.5 text-[13px] tabular-nums text-heading" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setModalNuevo(false)} className="h-10 rounded-[8px] border border-subtle bg-surface px-4 text-[13px] font-semibold text-heading">Cancelar</button>
            <button type="submit" disabled={guardandoEq} className="press-tactile h-10 rounded-[8px] bg-primary px-5 text-[13px] font-semibold text-inverse hover:bg-secondary disabled:opacity-60">
              {guardandoEq ? "Guardando…" : "Guardar Equipo"}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={eqOrdenConfirm !== null}
        title="Generar orden de mantenimiento"
        description={
          eqOrdenConfirm
            ? `¿Confirma crear una orden de trabajo preventiva para ${eqOrdenConfirm.nombre_equipo} (${eqOrdenConfirm.codigo})?`
            : ""
        }
        impacto="El equipo pasará a estado «En mantenimiento» y se abrirá un ticket activo en Órdenes."
        confirmLabel="Crear orden"
        variant="primary"
        loading={generandoOrden}
        onCancel={() => !generandoOrden && setEqOrdenConfirm(null)}
        onConfirm={() => {
          if (!eqOrdenConfirm) return;
          setGenerandoOrden(true);
          void handleGenerarOrden(eqOrdenConfirm).finally(() => {
            setGenerandoOrden(false);
            setEqOrdenConfirm(null);
          });
        }}
      />
    </div>
  );
}
