"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type CSSProperties, type FormEvent } from "react";

import { AnimatedNumber } from "@/components/AnimatedNumber";
import { CalendarioVenezuelaRange, getHoyVenezuelaIso } from "@/components/CalendarioVenezuelaRange";
import { CinesLoaderOverlay } from "@/components/CinesLoaderOverlay";
import { CinesSuccessOverlay } from "@/components/CinesSuccessOverlay";
import { Modal } from "@/components/Modal";
import { useSedeActiva } from "@/context/SedeContext";
import { api, errorMessage } from "@/lib/api";
import type {
  CanalNPS,
  EncuestaNPSItem,
  EstadoReclamo,
  IncidenciaVinculable,
  MotivoReclamo,
  ReclamoCaso,
  ReclamosResumen,
  TipoReclamo,
} from "@/types";

type TabReclamos = "resumen" | "casos" | "nps";

const TIPO_LABEL: Record<TipoReclamo, string> = {
  reclamo: "Reclamo",
  reembolso: "Reembolso",
  cortesia: "Cortesía",
};

const MOTIVO_LABEL: Record<MotivoReclamo, string> = {
  falla_proyeccion: "Falla de Proyección / Imagen",
  audio_sala: "Falla de Audio / Dolby",
  climatizacion: "Climatización / HVAC",
  atencion_barra: "Atención Caramelería",
  error_boleteria: "Error Boletería / Web",
  corte_electrico: "Corte Eléctrico",
  otros: "Otros Motivos",
};

const ESTADO_COLOR: Record<EstadoReclamo, string> = {
  abierto: "var(--color-danger)",
  en_revision: "var(--color-warning)",
  aprobado: "var(--color-primary)",
  resuelto: "var(--color-success)",
  rechazado: "var(--text-muted)",
};

function isoHaceDias(dias: number): string {
  const [y, m, d] = getHoyVenezuelaIso().split("-").map(Number);
  const dt = new Date(y ?? 2026, (m ?? 1) - 1, d ?? 1);
  dt.setDate(dt.getDate() - dias);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

function fmtUsd(v: number | string | null | undefined): string {
  return `$${Number(v ?? 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtFecha(iso: string | null | undefined): string {
  if (!iso) return "—";
  const p = iso.slice(0, 10).split("-");
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : iso;
}

export default function ReclamosPage() {
  const { sedes, sedeActivaId, sedeActiva } = useSedeActiva();
  const [tab, setTab] = useState<TabReclamos>("resumen");
  const [fechaDesde, setFechaDesde] = useState(() => isoHaceDias(13));
  const [fechaHasta, setFechaHasta] = useState(() => getHoyVenezuelaIso());
  const [filtroTipo, setFiltroTipo] = useState("");
  const [filtroEstado, setFiltroEstado] = useState("");

  const [resumen, setResumen] = useState<ReclamosResumen | null>(null);
  const [casos, setCasos] = useState<ReclamoCaso[]>([]);
  const [encuestas, setEncuestas] = useState<EncuestaNPSItem[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportando, setExportando] = useState<"pdf" | "excel" | null>(null);
  const [exito, setExito] = useState<{ title: string; detail?: string } | null>(null);

  // Modal nuevo caso
  const [modalCaso, setModalCaso] = useState(false);
  const [cineId, setCineId] = useState(0);
  const [incidenciaId, setIncidenciaId] = useState<string>("");
  const [incidenciasDisp, setIncidenciasDisp] = useState<IncidenciaVinculable[]>([]);
  const [tipo, setTipo] = useState<TipoReclamo>("cortesia");
  const [motivo, setMotivo] = useState<MotivoReclamo>("falla_proyeccion");
  const [cliente, setCliente] = useState("");
  const [contacto, setContacto] = useState("");
  const [pelicula, setPelicula] = useState("");
  const [boletos, setBoletos] = useState("2");
  const [montoUsd, setMontoUsd] = useState("15.00");
  const [obs, setObs] = useState("");
  const [guardandoCaso, setGuardandoCaso] = useState(false);

  // Modal nueva encuesta NPS
  const [modalNps, setModalNps] = useState(false);
  const [npsCineId, setNpsCineId] = useState(0);
  const [npsPuntaje, setNpsPuntaje] = useState(9);
  const [npsCanal, setNpsCanal] = useState<CanalNPS>("qr_sala");
  const [npsPelicula, setNpsPelicula] = useState("");
  const [npsComentario, setNpsComentario] = useState("");
  const [guardandoNps, setGuardandoNps] = useState(false);

  useEffect(() => {
    const def = sedeActivaId ?? sedes[0]?.id ?? 0;
    if (def > 0) {
      if (cineId === 0 || sedeActivaId) setCineId(def);
      if (npsCineId === 0 || sedeActivaId) setNpsCineId(def);
    }
  }, [sedeActivaId, sedes, cineId, npsCineId]);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const [res, listCasos, listNps] = await Promise.all([
        api.obtenerResumenReclamos({ fechaDesde, fechaHasta, cineId: sedeActivaId }),
        api.listarCasosReclamos({
          fechaDesde,
          fechaHasta,
          cineId: sedeActivaId,
          tipo: filtroTipo || undefined,
          estado: filtroEstado || undefined,
        }),
        api.listarEncuestasNPS({ fechaDesde, fechaHasta, cineId: sedeActivaId }),
      ]);
      setResumen(res);
      setCasos(listCasos);
      setEncuestas(listNps);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCargando(false);
    }
  }, [fechaDesde, fechaHasta, sedeActivaId, filtroTipo, filtroEstado]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  useEffect(() => {
    if (!modalCaso) return;
    let cancelled = false;
    void api
      .listarIncidenciasParaReclamo(cineId || sedeActivaId)
      .then((list) => {
        if (cancelled) return;
        setIncidenciasDisp(list);
        if (list[0] && !incidenciaId) {
          setIncidenciaId(String(list[0].id));
        }
      })
      .catch(() => {
        if (!cancelled) setIncidenciasDisp([]);
      });
    return () => {
      cancelled = true;
    };
  }, [modalCaso, cineId, sedeActivaId, incidenciaId]);

  async function handleCrearCaso(e: FormEvent) {
    e.preventDefault();
    if (!cineId || !cliente.trim()) return;
    if (tipo === "cortesia" && !incidenciaId) {
      setError("Política antifraude: toda cortesía exige motivo, aprobador y un ticket de incidencia vinculado.");
      return;
    }
    setGuardandoCaso(true);
    setError(null);
    try {
      const created = await api.crearCasoReclamo({
        cine_id: cineId,
        incidencia_id: incidenciaId ? Number(incidenciaId) : null,
        tipo,
        motivo,
        cliente_nombre: cliente.trim(),
        cliente_contacto: contacto.trim() || null,
        pelicula_titulo: pelicula.trim() || null,
        boletos_afectados: Number(boletos) || 0,
        monto_usd: Number(montoUsd) || 0,
        observacion: obs.trim() || null,
      });
      setModalCaso(false);
      setCliente("");
      setContacto("");
      setObs("");
      setExito({
        title: `${TIPO_LABEL[tipo]} registrado`,
        detail: `${created.codigo} · ${created.sede_nombre} · ${fmtUsd(created.monto_usd)}`,
      });
      void cargar();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setGuardandoCaso(false);
    }
  }

  async function handleCambiarEstado(id: number, estado: EstadoReclamo) {
    try {
      await api.actualizarEstadoReclamo(id, { estado });
      void cargar();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function handleCrearNps(e: FormEvent) {
    e.preventDefault();
    if (!npsCineId) return;
    setGuardandoNps(true);
    setError(null);
    try {
      const created = await api.registrarEncuestaNPS({
        cine_id: npsCineId,
        puntaje: npsPuntaje,
        canal: npsCanal,
        pelicula_titulo: npsPelicula.trim() || null,
        comentario: npsComentario.trim() || null,
      });
      setModalNps(false);
      setNpsComentario("");
      setExito({
        title: "Encuesta NPS registrada",
        detail: `${created.sede_nombre} · Puntaje ${created.puntaje}/10 (${created.categoria_nps.toUpperCase()})`,
      });
      void cargar();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setGuardandoNps(false);
    }
  }

  async function handleExport(formato: "pdf" | "excel") {
    setExportando(formato);
    try {
      await api.descargarArchivoModulo(
        `/reclamos/reportes/${formato}`,
        { fecha_desde: fechaDesde, fecha_hasta: fechaHasta, cine_id: sedeActivaId },
        formato === "pdf" ? "Reclamos_NPS_Cines_Unidos.pdf" : "Reclamos_NPS_Cines_Unidos.xlsx",
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setExportando(null);
    }
  }

  return (
    <div className="space-y-5">
      <CinesLoaderOverlay visible={cargando && !resumen} label="Cargando atención al invitado y NPS…" />
      <CinesSuccessOverlay
        visible={exito !== null}
        title={exito?.title ?? ""}
        detail={exito?.detail}
        subtitle="Atención al Invitado · Cines Unidos"
        onComplete={() => setExito(null)}
      />

      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-[24px] font-semibold leading-[1.15] tracking-[-0.02em] text-heading sm:text-[28px]">
            Reclamos, Reembolsos y Cortesías
          </h1>
          <p className="mt-1 text-[13px] text-muted sm:text-[14px]">
            Control antifraude de devoluciones y pases de cortesía + pulso de satisfacción NPS ·{" "}
            {sedeActiva ? sedeActiva.nombre : `Circuito (${sedes.length || 20} sedes)`}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <button
            type="button"
            disabled={exportando !== null}
            onClick={() => void handleExport("excel")}
            className="press-tactile h-10 rounded-[8px] border border-subtle bg-surface px-3 text-[13px] font-semibold text-heading hover:border-primary disabled:opacity-60"
          >
            {exportando === "excel" ? "Generando…" : "Excel"}
          </button>
          <button
            type="button"
            disabled={exportando !== null}
            onClick={() => void handleExport("pdf")}
            className="press-tactile h-10 rounded-[8px] border border-subtle bg-surface px-3.5 text-[13px] font-semibold text-heading hover:border-primary disabled:opacity-60"
          >
            {exportando === "pdf" ? "Generando…" : "Reporte PDF"}
          </button>
          <button
            type="button"
            onClick={() => setModalNps(true)}
            className="press-tactile h-10 rounded-[8px] border border-subtle bg-surface px-3.5 text-[13px] font-semibold text-heading hover:border-primary"
          >
            + Encuesta NPS
          </button>
          <button
            type="button"
            onClick={() => setModalCaso(true)}
            className="press-tactile h-10 rounded-[8px] bg-primary px-4 text-[13px] font-semibold text-inverse hover:bg-secondary"
          >
            + Nuevo Caso
          </button>
        </div>
      </header>

      {error && (
        <div role="alert" className="rounded-r-[6px] border-l-4 border-danger bg-surface px-4 py-3 text-[13px] font-medium text-danger">
          ⚠ {error}
        </div>
      )}

      {resumen && (
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div style={{ "--stagger-delay": "0ms" } as CSSProperties} className="panel-stagger rounded-[10px] border border-subtle bg-surface p-4">
            <p className="text-[11.5px] font-semibold text-muted">NPS Global del Circuito</p>
            <p className="mt-1 text-[24px] font-bold leading-none tabular-nums text-success sm:text-[26px]">
              {Number(resumen.nps_global) >= 0 ? "+" : ""}
              {Number(resumen.nps_global).toFixed(1)}
            </p>
            <p className="mt-1.5 text-[11.5px] tabular-nums text-muted">
              {resumen.total_encuestas_nps} encuestas · {Number(resumen.promotores_pct).toFixed(0)}% promotores
            </p>
          </div>
          <div style={{ "--stagger-delay": "45ms" } as CSSProperties} className="panel-stagger rounded-[10px] border border-subtle bg-surface p-4">
            <p className="text-[11.5px] font-semibold text-muted">Tasa Reembolso / 1.000 bol.</p>
            <p className="mt-1 text-[24px] font-bold leading-none tabular-nums text-primary-ink sm:text-[26px]">
              {Number(resumen.tasa_reembolso_por_1000).toFixed(2)}‰
            </p>
            <p className="mt-1.5 text-[11.5px] tabular-nums text-muted">
              {resumen.boletos_afectados_totales} boletos afectados de {resumen.boletos_vendidos_circuito.toLocaleString()}
            </p>
          </div>
          <div style={{ "--stagger-delay": "90ms" } as CSSProperties} className="panel-stagger rounded-[10px] border border-subtle bg-surface p-4">
            <p className="text-[11.5px] font-semibold text-muted">Impacto Económico (USD)</p>
            <p className="mt-1 text-[24px] font-bold leading-none tabular-nums text-heading sm:text-[26px]">
              <AnimatedNumber value={Number(resumen.monto_impacto_usd)} format="usd" duration={520} />
            </p>
            <p className="mt-1.5 text-[11.5px] tabular-nums text-muted">
              {resumen.reembolsos_totales} reembolsos · {resumen.cortesias_totales} cortesías
            </p>
          </div>
          <div style={{ "--stagger-delay": "135ms" } as CSSProperties} className="panel-stagger rounded-[10px] border border-subtle bg-surface p-4">
            <p className="text-[11.5px] font-semibold text-muted">Casos Registrados</p>
            <p className="mt-1 text-[24px] font-bold leading-none tabular-nums text-heading sm:text-[26px]">
              <AnimatedNumber value={resumen.casos_totales} format="int" duration={500} />
            </p>
            <p className="mt-1.5 text-[11.5px] tabular-nums text-muted">
              <strong className={resumen.casos_abiertos > 0 ? "text-warning" : "text-success"}>
                {resumen.casos_abiertos} pendientes de cierre
              </strong>
            </p>
          </div>
        </section>
      )}

      <div className="flex flex-col gap-3 rounded-[10px] border border-subtle bg-surface p-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex gap-1 overflow-x-auto rounded-[8px] border border-subtle bg-page p-1">
          {(
            [
              { id: "resumen", label: "Ranking Sedes y Motivos" },
              { id: "casos", label: `Casos y Cortesías (${casos.length})` },
              { id: "nps", label: `Encuestas NPS (${encuestas.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`whitespace-nowrap rounded-[6px] px-3.5 py-1.5 text-[13px] font-semibold transition-colors ${
                tab === t.id ? "bg-surface text-heading shadow-sm" : "text-muted hover:text-heading"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <CalendarioVenezuelaRange
          fechaDesde={fechaDesde}
          fechaHasta={fechaHasta}
          onChange={(d, h) => {
            setFechaDesde(d);
            setFechaHasta(h);
          }}
        />
      </div>

      {tab === "resumen" && resumen && (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
            <section className="rounded-[10px] border border-subtle bg-surface p-4 sm:p-5">
              <h2 className="border-b border-subtle pb-3 text-[16px] font-semibold text-heading">
                Distribución NPS del Invitado
              </h2>
              <div className="mt-4 space-y-3">
                <div className="flex h-4 w-full overflow-hidden rounded-[6px] bg-page">
                  <div style={{ width: `${resumen.promotores_pct}%`, backgroundColor: "var(--color-success)" }} />
                  <div style={{ width: `${resumen.pasivos_pct}%`, backgroundColor: "var(--color-warning)" }} />
                  <div style={{ width: `${resumen.detractores_pct}%`, backgroundColor: "var(--color-danger)" }} />
                </div>
                <div className="grid grid-cols-3 gap-2 text-[12px] tabular-nums">
                  <div className="rounded-[8px] border border-subtle bg-page p-3">
                    <span className="block font-semibold text-success">✓ Promotores (9–10)</span>
                    <strong className="text-[18px] text-heading">{Number(resumen.promotores_pct).toFixed(1)}%</strong>
                  </div>
                  <div className="rounded-[8px] border border-subtle bg-page p-3">
                    <span className="block font-semibold text-warning">● Pasivos (7–8)</span>
                    <strong className="text-[18px] text-heading">{Number(resumen.pasivos_pct).toFixed(1)}%</strong>
                  </div>
                  <div className="rounded-[8px] border border-subtle bg-page p-3">
                    <span className="block font-semibold text-danger">✕ Detractores (0–6)</span>
                    <strong className="text-[18px] text-heading">{Number(resumen.detractores_pct).toFixed(1)}%</strong>
                  </div>
                </div>
              </div>
            </section>

            <section className="rounded-[10px] border border-subtle bg-surface p-4 sm:p-5">
              <h2 className="border-b border-subtle pb-3 text-[16px] font-semibold text-heading">
                Motivos Principales de Reclamo / Cortesía
              </h2>
              <div className="mt-3 space-y-2.5">
                {resumen.por_motivo.map((m) => (
                  <div key={m.motivo} className="space-y-1 text-[12.5px]">
                    <div className="flex justify-between gap-2">
                      <span className="font-semibold text-heading">{m.motivo_label}</span>
                      <span className="tabular-nums text-muted">
                        <strong className="text-heading">{m.casos}</strong> ({Number(m.porcentaje).toFixed(0)}%) · {fmtUsd(m.monto_usd)}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-sm bg-page">
                      <div style={{ width: `${Math.max(4, Number(m.porcentaje))}%`, backgroundColor: "var(--color-primary)" }} className="h-full" />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>

          <section className="rounded-[10px] border border-subtle bg-surface">
            <div className="border-b border-subtle px-4 py-3.5 sm:px-5">
              <h2 className="text-[16px] font-semibold text-heading">
                Ranking por Sede — Tasa de Reembolso y NPS ({resumen.por_sede.length} complejos)
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12.5px]">
                <thead>
                  <tr className="border-b border-subtle bg-secondary text-[11px] font-semibold uppercase tracking-wide text-inverse">
                    <th className="px-4 py-2.5">Sede</th>
                    <th className="px-3 py-2.5 text-right">Boletos Vend.</th>
                    <th className="px-3 py-2.5 text-right">Reemb.</th>
                    <th className="px-3 py-2.5 text-right">Cortesías</th>
                    <th className="px-3 py-2.5 text-right">Tasa / 1.000</th>
                    <th className="px-3 py-2.5 text-right">Impacto ($)</th>
                    <th className="px-3 py-2.5 text-right">Encuestas</th>
                    <th className="px-4 py-2.5 text-right">NPS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-subtle tabular-nums">
                  {resumen.por_sede.map((s) => (
                    <tr key={s.cine_id} className="hover:bg-page">
                      <td className="px-4 py-2.5 font-semibold text-heading">
                        {s.sede_nombre} <span className="font-normal text-muted">({s.ciudad})</span>
                      </td>
                      <td className="px-3 py-2.5 text-right text-muted">{s.boletos_vendidos_periodo.toLocaleString()}</td>
                      <td className="px-3 py-2.5 text-right text-body">{s.reembolsos_count}</td>
                      <td className="px-3 py-2.5 text-right text-body">{s.cortesias_count}</td>
                      <td className="px-3 py-2.5 text-right font-bold text-primary-ink">
                        {Number(s.tasa_reembolso_por_1000).toFixed(2)}‰
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold text-heading">{fmtUsd(s.monto_impacto_usd)}</td>
                      <td className="px-3 py-2.5 text-right text-muted">{s.encuestas_nps}</td>
                      <td className="px-4 py-2.5 text-right font-bold" style={{ color: Number(s.nps_score) >= 50 ? "var(--color-success)" : "var(--color-warning)" }}>
                        {Number(s.nps_score) >= 0 ? "+" : ""}
                        {Number(s.nps_score).toFixed(1)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {tab === "casos" && (
        <section className="rounded-[10px] border border-subtle bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle p-4">
            <h2 className="text-[16px] font-semibold text-heading">Bitácora Antifraude de Casos ({casos.length})</h2>
            <div className="flex gap-2">
              <select value={filtroTipo} onChange={(e) => setFiltroTipo(e.target.value)} className="h-9 rounded-[8px] border border-subtle bg-page px-2.5 text-[12.5px] text-heading">
                <option value="">Todos los tipos</option>
                <option value="reembolso">Reembolsos</option>
                <option value="cortesia">Cortesías</option>
                <option value="reclamo">Reclamos</option>
              </select>
              <select value={filtroEstado} onChange={(e) => setFiltroEstado(e.target.value)} className="h-9 rounded-[8px] border border-subtle bg-page px-2.5 text-[12.5px] text-heading">
                <option value="">Todos los estados</option>
                <option value="abierto">Abierto</option>
                <option value="en_revision">En revisión</option>
                <option value="aprobado">Aprobado</option>
                <option value="resuelto">Resuelto</option>
              </select>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-subtle bg-secondary text-[11px] font-semibold uppercase tracking-wide text-inverse">
                  <th className="px-4 py-2.5">Código</th>
                  <th className="px-3 py-2.5">Fecha</th>
                  <th className="px-3 py-2.5">Sede</th>
                  <th className="px-3 py-2.5">Tipo / Motivo</th>
                  <th className="px-3 py-2.5">Invitado</th>
                  <th className="px-3 py-2.5 text-right">Bol. / USD</th>
                  <th className="px-4 py-2.5">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle tabular-nums">
                {casos.map((c) => (
                  <tr key={c.id} className="hover:bg-page">
                    <td className="px-4 py-2.5">
                      <div className="font-mono text-[12px] font-bold text-primary-ink">{c.codigo}</div>
                      {c.incidencia_id && (
                        <Link
                          href={`/incidencias/${c.incidencia_id}`}
                          className="mt-0.5 inline-block text-[11px] font-semibold text-primary hover:underline"
                        >
                          Ticket #{c.incidencia_id}
                        </Link>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-muted">{fmtFecha(c.fecha_evento)}</td>
                    <td className="px-3 py-2.5 font-semibold text-heading">{c.sede_nombre}</td>
                    <td className="px-3 py-2.5">
                      <span className="font-semibold text-heading">{TIPO_LABEL[c.tipo]}</span> ·{" "}
                      <span className="text-muted">{c.motivo_label}</span>
                      {c.aprobado_por_nombre && (
                        <div className="text-[11px] text-muted">Aprobado: {c.aprobado_por_nombre}</div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-body">{c.cliente_nombre}</td>
                    <td className="px-3 py-2.5 text-right font-semibold text-heading">
                      {c.boletos_afectados} bol. · {fmtUsd(c.monto_usd)}
                    </td>
                    <td className="px-4 py-2.5">
                      <select
                        value={c.estado}
                        onChange={(e) => void handleCambiarEstado(c.id, e.target.value as EstadoReclamo)}
                        style={{ color: ESTADO_COLOR[c.estado] }}
                        className="h-8 rounded-[6px] border border-subtle bg-page px-2 text-[12px] font-bold"
                      >
                        <option value="abierto">Abierto</option>
                        <option value="en_revision">En revisión</option>
                        <option value="aprobado">Aprobado</option>
                        <option value="resuelto">Resuelto</option>
                        <option value="rechazado">Rechazado</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === "nps" && (
        <section className="rounded-[10px] border border-subtle bg-surface">
          <div className="border-b border-subtle px-4 py-3.5 sm:px-5">
            <h2 className="text-[16px] font-semibold text-heading">Encuestas Recientes del Invitado ({encuestas.length})</h2>
          </div>
          <div className="divide-y divide-subtle">
            {encuestas.slice(0, 40).map((e) => (
              <div key={e.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[12.5px]">
                <div className="min-w-0">
                  <p className="font-semibold text-heading">
                    {e.sede_nombre} · <span className="font-normal text-muted">{e.pelicula_titulo ?? "Experiencia General"}</span>
                  </p>
                  {e.comentario && <p className="mt-0.5 text-body">{e.comentario}</p>}
                  <p className="mt-0.5 text-[11px] text-muted">{fmtFecha(e.fecha)} · Canal: {e.canal}</p>
                </div>
                <span
                  style={{
                    color: e.categoria_nps === "promotor" ? "var(--color-success)" : e.categoria_nps === "pasivo" ? "var(--color-warning)" : "var(--color-danger)",
                  }}
                  className="rounded-[6px] border border-subtle bg-page px-3 py-1 text-[14px] font-bold tabular-nums"
                >
                  {e.puntaje}/10
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      <Modal open={modalCaso} onClose={() => setModalCaso(false)} title="Registrar Reclamo, Reembolso o Cortesía" maxWidthClass="max-w-lg">
        <form onSubmit={(e) => void handleCrearCaso(e)} className="space-y-3.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[12px] font-semibold text-heading">Sede *</label>
              <select required value={cineId} onChange={(e) => setCineId(Number(e.target.value))} className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading">
                {sedes.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-semibold text-heading">Tipo *</label>
              <select value={tipo} onChange={(e) => setTipo(e.target.value as TipoReclamo)} className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading">
                <option value="reembolso">Reembolso</option>
                <option value="cortesia">Pase de Cortesía</option>
                <option value="reclamo">Reclamo de Servicio</option>
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold text-heading">Motivo *</label>
            <select value={motivo} onChange={(e) => setMotivo(e.target.value as MotivoReclamo)} className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading">
              {Object.entries(MOTIVO_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold text-heading">
              Ticket de Incidencia vinculado {tipo === "cortesia" ? "* (Obligatorio Antifraude)" : "(Opcional)"}
            </label>
            <select
              required={tipo === "cortesia"}
              value={incidenciaId}
              onChange={(e) => setIncidenciaId(e.target.value)}
              className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading"
            >
              <option value="">
                {tipo === "cortesia" ? "Seleccione ticket de incidencia obligatorio…" : "Sin ticket vinculado"}
              </option>
              {incidenciasDisp.map((inc) => (
                <option key={inc.id} value={inc.id}>
                  #{inc.id} · {inc.sede_nombre} — {inc.titulo} ({inc.estado})
                </option>
              ))}
            </select>
            {tipo === "cortesia" && (
              <p className="mt-1 text-[11px] text-muted">
                Control antifraude activo: toda cortesía exige motivo, aprobador automático (usuario actual) y ticket de incidencia.
              </p>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[12px] font-semibold text-heading">Nombre del invitado *</label>
              <input required value={cliente} onChange={(e) => setCliente(e.target.value)} placeholder="Ej. Ana María Gómez" className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading" />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-semibold text-heading">Teléfono / Correo</label>
              <input value={contacto} onChange={(e) => setContacto(e.target.value)} placeholder="0414-0000000" className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading" />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[12px] font-semibold text-heading">Película</label>
              <input value={pelicula} onChange={(e) => setPelicula(e.target.value)} placeholder="Título" className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading" />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-semibold text-heading">Boletos</label>
              <input type="number" min={0} value={boletos} onChange={(e) => setBoletos(e.target.value)} className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] tabular-nums text-heading" />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-semibold text-heading">Monto USD</label>
              <input type="number" step="0.01" min={0} value={montoUsd} onChange={(e) => setMontoUsd(e.target.value)} className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] tabular-nums text-heading" />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold text-heading">Detalle / Aprobación</label>
            <textarea rows={2} value={obs} onChange={(e) => setObs(e.target.value)} className="w-full rounded-[8px] border border-subtle bg-page p-3 text-[13px] text-heading" />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setModalCaso(false)} className="h-10 rounded-[8px] border border-subtle bg-surface px-4 text-[13px] font-semibold text-heading">Cancelar</button>
            <button type="submit" disabled={guardandoCaso} className="press-tactile h-10 rounded-[8px] bg-primary px-5 text-[13px] font-semibold text-inverse hover:bg-secondary disabled:opacity-60">
              {guardandoCaso ? "Guardando…" : "✓ Registrar Caso"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={modalNps} onClose={() => setModalNps(false)} title="Registrar Encuesta de Satisfacción (NPS)" maxWidthClass="max-w-md">
        <form onSubmit={(e) => void handleCrearNps(e)} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-[12px] font-semibold text-heading">Sede *</label>
            <select required value={npsCineId} onChange={(e) => setNpsCineId(Number(e.target.value))} className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading">
              {sedes.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold text-heading">Calificación del invitado (0–10): <strong>{npsPuntaje}</strong></label>
            <input type="range" min={0} max={10} value={npsPuntaje} onChange={(e) => setNpsPuntaje(Number(e.target.value))} className="w-full accent-[var(--color-primary)]" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[12px] font-semibold text-heading">Canal</label>
              <select value={npsCanal} onChange={(e) => setNpsCanal(e.target.value as CanalNPS)} className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading">
                <option value="qr_sala">QR en Sala</option>
                <option value="web">Web / App</option>
                <option value="taquilla">Taquilla</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-semibold text-heading">Película</label>
              <input value={npsPelicula} onChange={(e) => setNpsPelicula(e.target.value)} placeholder="Opcional" className="h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading" />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold text-heading">Comentario del invitado</label>
            <textarea rows={2} value={npsComentario} onChange={(e) => setNpsComentario(e.target.value)} className="w-full rounded-[8px] border border-subtle bg-page p-3 text-[13px] text-heading" />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setModalNps(false)} className="h-10 rounded-[8px] border border-subtle bg-surface px-4 text-[13px] font-semibold text-heading">Cancelar</button>
            <button type="submit" disabled={guardandoNps} className="press-tactile h-10 rounded-[8px] bg-primary px-5 text-[13px] font-semibold text-inverse hover:bg-secondary disabled:opacity-60">
              {guardandoNps ? "Guardando…" : "Guardar NPS"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
