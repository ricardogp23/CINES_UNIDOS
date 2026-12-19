"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";

import { AnimatedNumber } from "@/components/AnimatedNumber";
import {
  CalendarioVenezuelaRange,
  getHoyVenezuelaIso,
} from "@/components/CalendarioVenezuelaRange";
import { CinesLoaderOverlay } from "@/components/CinesLoaderOverlay";
import { CinesSuccessOverlay } from "@/components/CinesSuccessOverlay";
import { Modal } from "@/components/Modal";
import { useSedeActiva } from "@/context/SedeContext";
import { api, errorMessage } from "@/lib/api";
import type {
  CategoriaItemEvento,
  DisponibilidadSalasResponse,
  EstadoEventoB2B,
  EventoB2BDetalle,
  EventoB2BResumen,
  EventosPipelineResumen,
  MetodoPagoEvento,
  SalaDisponibilidadItem,
  TipoEventoB2B,
} from "@/types";

type TabEventos = "pipeline" | "disponibilidad" | "cotizador";
type SubTabModal = "resumen" | "seguimiento" | "pagos" | "operativa";

const TIPO_LABELS: Record<TipoEventoB2B, string> = {
  corporativo: "Corporativo",
  colegio: "Colegio",
  cumpleanos: "Cumpleaños",
  premiere: "Premiere",
  privado: "Privado",
};

const ESTADO_META: Record<EstadoEventoB2B, { label: string; cls: string }> = {
  prospecto: { label: "Prospecto", cls: "border-subtle bg-page text-muted" },
  cotizado: { label: "Cotizado", cls: "border-primary/40 bg-primary/10 text-primary-ink" },
  anticipo_recibido: { label: "Anticipo recibido", cls: "border-warning/40 bg-warning/10 text-warning" },
  confirmado: { label: "Confirmado", cls: "border-success/40 bg-success/10 text-success" },
  ejecutado: { label: "Ejecutado", cls: "border-secondary/40 bg-secondary/10 text-heading" },
  cancelado: { label: "Cancelado", cls: "border-danger/40 bg-danger/10 text-danger" },
};

const METODO_PAGO_LABEL: Record<MetodoPagoEvento, string> = {
  zelle: "Zelle (USD)",
  transferencia_usd: "Transferencia USD",
  pago_movil: "Pago Móvil (Bs.)",
  punto_venta: "Punto de Venta",
  efectivo_usd: "Efectivo USD",
  transferencia_bs: "Transferencia Bs.",
};

const SEGUIMIENTO_LABEL: Record<string, string> = {
  creacion: "Creación",
  llamada: "Llamada",
  whatsapp: "WhatsApp",
  correo: "Correo",
  visita: "Visita / Prueba",
  cambio_estado: "Cambio de Estado",
  anticipo: "Anticipo Recibido",
  nota: "Nota Interna",
};

const COMBOS_PREDEFINIDOS: { categoria: CategoriaItemEvento; descripcion: string; precio: number }[] = [
  { categoria: "carameleria", descripcion: "Combo Corporativo Cotufa Mediana + Refresco 22oz", precio: 7.5 },
  { categoria: "carameleria", descripcion: "Combo Infantil Cotufa Pequeña + Bebida 16oz", precio: 5.2 },
  { categoria: "carameleria", descripcion: "Mega Combo Premiere Cotufa Grande + Bebida 32oz", precio: 9.8 },
  { categoria: "carameleria", descripcion: "Combo Cumpleaños Cotufa + Bebida + Tequeños", precio: 8.9 },
  { categoria: "servicio", descripcion: "Soporte técnico cabina + 2 micrófonos inalámbricos + pódium", precio: 140 },
  { categoria: "servicio", descripcion: "Alfombra roja, backing y delimitación prensa en lobby", precio: 260 },
  { categoria: "servicio", descripcion: "Espacio reservado en lobby 45 min para torta y fotos", precio: 85 },
];

function isoInicioMes(): string {
  const [y, m] = getHoyVenezuelaIso().split("-");
  return `${y}-${m}-01`;
}

function isoMasDias(dias: number): string {
  const [y, m, d] = getHoyVenezuelaIso().split("-").map(Number);
  const dt = new Date(y ?? 2026, (m ?? 1) - 1, d ?? 1);
  dt.setDate(dt.getDate() + dias);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

function fmtUsd(val: string | number | null | undefined): string {
  const n = Number(val ?? 0);
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(n) ? n : 0);
}

function fmtBs(val: string | number | null | undefined): string {
  const n = Number(val ?? 0);
  return `Bs. ${new Intl.NumberFormat("es-VE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(n) ? n : 0)}`;
}

function fmtFecha(iso: string | null | undefined): string {
  if (!iso) return "—";
  const parts = iso.slice(0, 10).split("-");
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : iso;
}

function fmtFechaHora(iso: string | null | undefined): string {
  if (!iso) return "—";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString("es-VE", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

interface DraftItemLine {
  uid: string;
  categoria: CategoriaItemEvento;
  descripcion: string;
  cantidad: number;
  precio: number;
}

export default function EventosB2BPage() {
  const { sedes, sedeActivaId } = useSedeActiva();

  const [tab, setTab] = useState<TabEventos>("pipeline");
  const [fechaDesde, setFechaDesde] = useState<string>(() => isoInicioMes());
  const [fechaHasta, setFechaHasta] = useState<string>(() => isoMasDias(45));
  const [filtroEstado, setFiltroEstado] = useState<EstadoEventoB2B | "">("");
  const [filtroTipo, setFiltroTipo] = useState<TipoEventoB2B | "">("");
  const [busqueda, setBusqueda] = useState("");

  // Datos pipeline
  const [resumen, setResumen] = useState<EventosPipelineResumen | null>(null);
  const [eventos, setEventos] = useState<EventoB2BResumen[]>([]);
  const [cargando, setCargando] = useState(true);
  const [exportando, setExportando] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  // Disponibilidad de salas
  const [dispCineId, setDispCineId] = useState<number>(0);
  const [dispFecha, setDispFecha] = useState<string>(() => isoMasDias(3));
  const [dispIni, setDispIni] = useState("10:00");
  const [dispFin, setDispFin] = useState("13:00");
  const [dispRes, setDispRes] = useState<DisponibilidadSalasResponse | null>(null);
  const [cargandoDisp, setCargandoDisp] = useState(false);

  // Cotizador automático
  const [cotCineId, setCotCineId] = useState<number>(0);
  const [cotSalaId, setCotSalaId] = useState<number | "">("");
  const [cotSalasDisp, setCotSalasDisp] = useState<SalaDisponibilidadItem[]>([]);
  const [cotTipo, setCotTipo] = useState<TipoEventoB2B>("corporativo");
  const [cotTitulo, setCotTitulo] = useState("");
  const [cotCliente, setCotCliente] = useState("");
  const [cotEmpresa, setCotEmpresa] = useState("");
  const [cotRif, setCotRif] = useState("");
  const [cotTel, setCotTel] = useState("");
  const [cotEmail, setCotEmail] = useState("");
  const [cotFecha, setCotFecha] = useState<string>(() => isoMasDias(7));
  const [cotIni, setCotIni] = useState("09:30");
  const [cotFin, setCotFin] = useState("12:30");
  const [cotAsistentes, setCotAsistentes] = useState<number>(80);
  const [cotContenido, setCotContenido] = useState("");
  const [cotFormato, setCotFormato] = useState("DCP");
  const [cotPrueba, setCotPrueba] = useState("08:30");
  const [cotNotas, setCotNotas] = useState("");
  const [cotTarifaSala, setCotTarifaSala] = useState<number>(480);
  const [cotAnticipoPct, setCotAnticipoPct] = useState<number>(50);
  const [cotItems, setCotItems] = useState<DraftItemLine[]>([
    {
      uid: "init-1",
      categoria: "carameleria",
      descripcion: "Combo Corporativo Cotufa Mediana + Refresco 22oz",
      cantidad: 80,
      precio: 7.5,
    },
  ]);
  const [creandoEvento, setCreandoEvento] = useState(false);

  // Modal de gestión de evento (Cotización, Seguimiento, Pagos, Orden Operativa)
  const [eventoModal, setEventoModal] = useState<EventoB2BDetalle | null>(null);
  const [modalTab, setModalTab] = useState<SubTabModal>("resumen");
  const [segTipo, setSegTipo] = useState<"llamada" | "whatsapp" | "correo" | "visita" | "nota">("nota");
  const [segComentario, setSegComentario] = useState("");
  const [guardandoSeg, setGuardandoSeg] = useState(false);
  const [pagoMonto, setPagoMonto] = useState("");
  const [pagoMetodo, setPagoMetodo] = useState<MetodoPagoEvento>("zelle");
  const [pagoRef, setPagoRef] = useState("");
  const [pagoObs, setPagoObs] = useState("");
  const [guardandoPago, setGuardandoPago] = useState(false);
  const [actualizandoEstado, setActualizandoEstado] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [exitoOverlay, setExitoOverlay] = useState<{
    title: string;
    detail?: string;
    subtitle?: string;
    onDone?: () => void;
  } | null>(null);

  // Cápsula deslizante de pestañas
  const tabRefs = useRef<Record<TabEventos, HTMLButtonElement | null>>({
    pipeline: null,
    disponibilidad: null,
    cotizador: null,
  });
  const [tabIndicator, setTabIndicator] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

  useLayoutEffect(() => {
    const sync = () => {
      const el = tabRefs.current[tab];
      if (!el) return;
      setTabIndicator({ left: el.offsetLeft, width: el.offsetWidth, ready: true });
    };
    sync();
    window.addEventListener("resize", sync);
    return () => window.removeEventListener("resize", sync);
  }, [tab]);

  useEffect(() => {
    const defaultId = sedeActivaId ?? sedes[0]?.id ?? 0;
    if (defaultId > 0) {
      if (dispCineId === 0 || sedeActivaId) setDispCineId(defaultId);
      if (cotCineId === 0 || sedeActivaId) setCotCineId(defaultId);
    }
  }, [sedeActivaId, sedes, dispCineId, cotCineId]);

  const cargarPipeline = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const [resPipe, listEv] = await Promise.all([
        api.obtenerResumenEventos({
          fechaDesde,
          fechaHasta,
          cineId: sedeActivaId,
          tipoEvento: filtroTipo || null,
        }),
        api.listarEventosB2B({
          fechaDesde,
          fechaHasta,
          cineId: sedeActivaId,
          estado: filtroEstado || null,
          tipoEvento: filtroTipo || null,
          q: busqueda || null,
        }),
      ]);
      setResumen(resPipe);
      setEventos(listEv);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCargando(false);
    }
  }, [fechaDesde, fechaHasta, sedeActivaId, filtroEstado, filtroTipo, busqueda]);

  useEffect(() => {
    void cargarPipeline();
  }, [cargarPipeline]);

  const cargarDisponibilidad = useCallback(async () => {
    if (!dispCineId) return;
    setCargandoDisp(true);
    setError(null);
    try {
      const data = await api.consultarDisponibilidadSalas({
        cineId: dispCineId,
        fechaEvento: dispFecha,
        horaInicio: dispIni,
        horaFin: dispFin,
      });
      setDispRes(data);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCargandoDisp(false);
    }
  }, [dispCineId, dispFecha, dispIni, dispFin]);

  useEffect(() => {
    if (tab === "disponibilidad" && dispCineId > 0) {
      void cargarDisponibilidad();
    }
  }, [tab, dispCineId, cargarDisponibilidad]);

  // Verificar salas disponibles en vivo dentro del cotizador
  useEffect(() => {
    if (tab !== "cotizador" || !cotCineId || !cotFecha || cotFin <= cotIni) return;
    let cancel = false;
    api
      .consultarDisponibilidadSalas({
        cineId: cotCineId,
        fechaEvento: cotFecha,
        horaInicio: cotIni,
        horaFin: cotFin,
      })
      .then((res) => {
        if (!cancel) setCotSalasDisp(res.salas);
      })
      .catch(() => {
        if (!cancel) setCotSalasDisp([]);
      });
    return () => {
      cancel = true;
    };
  }, [tab, cotCineId, cotFecha, cotIni, cotFin]);

  // Cálculos en vivo del cotizador automático (Base Sin IVA + IVA 16% + BCV)
  const calcCotizador = useMemo(() => {
    const tasa = Number(resumen?.tasa_bcv_vigente ?? 1) || 1;
    const combos = cotItems
      .filter((i) => i.categoria === "carameleria")
      .reduce((acc, i) => acc + i.cantidad * i.precio, 0);
    const servicios = cotItems
      .filter((i) => i.categoria !== "carameleria")
      .reduce((acc, i) => acc + i.cantidad * i.precio, 0);
    const baseUsd = cotTarifaSala + combos + servicios;
    const ivaUsd = baseUsd * 0.16;
    const totalUsd = baseUsd + ivaUsd;
    const anticipoUsd = totalUsd * (cotAnticipoPct / 100);
    return {
      tasa,
      combos,
      servicios,
      baseUsd,
      ivaUsd,
      totalUsd,
      baseBs: baseUsd * tasa,
      ivaBs: ivaUsd * tasa,
      totalBs: totalUsd * tasa,
      anticipoUsd,
    };
  }, [cotItems, cotTarifaSala, cotAnticipoPct, resumen?.tasa_bcv_vigente]);

  async function handleAbrirEvento(eventoId: number, initialSubTab: SubTabModal = "resumen") {
    setError(null);
    try {
      const det = await api.obtenerEventoB2B(eventoId);
      setEventoModal(det);
      setModalTab(initialSubTab);
      setPagoMonto(Number(det.saldo_pendiente_usd) > 0 ? String(Number(det.saldo_pendiente_usd).toFixed(2)) : "");
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function handleCrearPresupuesto(e: FormEvent) {
    e.preventDefault();
    if (!cotCineId || !cotTitulo.trim() || !cotCliente.trim()) {
      setError("Complete sede, título del evento y nombre del cliente.");
      return;
    }
    setCreandoEvento(true);
    setError(null);
    setAviso(null);
    try {
      const created = await api.crearEventoB2B({
        cine_id: cotCineId,
        sala_id: cotSalaId === "" ? null : Number(cotSalaId),
        tipo_evento: cotTipo,
        estado: "cotizado",
        titulo_evento: cotTitulo.trim(),
        cliente_nombre: cotCliente.trim(),
        cliente_empresa: cotEmpresa.trim() || null,
        cliente_rif: cotRif.trim() || null,
        cliente_telefono: cotTel.trim() || null,
        cliente_email: cotEmail.trim() || null,
        fecha_evento: cotFecha,
        hora_inicio: cotIni,
        hora_fin: cotFin,
        asistentes_estimados: cotAsistentes,
        pelicula_o_contenido: cotContenido.trim() || null,
        formato_proyeccion: cotFormato,
        hora_prueba_tecnica: cotPrueba || null,
        notas_operativas: cotNotas.trim() || null,
        tarifa_sala_sin_iva_usd: cotTarifaSala,
        anticipo_requerido_pct: cotAnticipoPct,
        items: cotItems
          .filter((i) => i.descripcion.trim().length >= 2 && i.cantidad > 0)
          .map((i) => ({
            categoria: i.categoria,
            descripcion: i.descripcion.trim(),
            cantidad: i.cantidad,
            precio_unitario_sin_iva_usd: i.precio,
          })),
      });
      setAviso(`Presupuesto ${created.codigo} creado por ${fmtUsd(created.total_con_iva_usd)} Con IVA 16%.`);
      setCotTitulo("");
      setCotCliente("");
      setCotEmpresa("");
      setCotRif("");
      setCotTel("");
      setCotEmail("");
      setCotContenido("");
      setCotNotas("");
      setTab("pipeline");
      void cargarPipeline();
      setExitoOverlay({
        title: "Presupuesto generado",
        detail: `${created.codigo} · ${fmtUsd(created.total_con_iva_usd)} Con IVA`,
        subtitle: "Proforma comercial B2B · Cines Unidos",
        onDone: () => {
          setEventoModal(created);
          setModalTab("resumen");
        },
      });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCreandoEvento(false);
    }
  }

  async function handleCambiarEstado(nuevoEstado: EstadoEventoB2B) {
    if (!eventoModal || eventoModal.estado === nuevoEstado) return;
    setActualizandoEstado(true);
    setError(null);
    try {
      const upd = await api.actualizarEventoB2B(eventoModal.id, { estado: nuevoEstado });
      setEventoModal(upd);
      void cargarPipeline();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setActualizandoEstado(false);
    }
  }

  async function handleAgregarSeguimiento(e: FormEvent) {
    e.preventDefault();
    if (!eventoModal) return;
    if (segComentario.trim().length < 2) {
      setModalError("Escriba al menos 2 caracteres para registrar el comentario de seguimiento.");
      return;
    }
    setGuardandoSeg(true);
    setModalError(null);
    setError(null);
    try {
      const upd = await api.agregarSeguimientoEventoB2B(eventoModal.id, {
        tipo: segTipo,
        comentario: segComentario.trim(),
      });
      setEventoModal(upd);
      setSegComentario("");
      void cargarPipeline();
    } catch (err) {
      setModalError(errorMessage(err));
    } finally {
      setGuardandoSeg(false);
    }
  }

  async function handleRegistrarPago(e: FormEvent) {
    e.preventDefault();
    if (!eventoModal) return;
    const monto = Number(pagoMonto);
    if (!Number.isFinite(monto) || monto <= 0) {
      setError("Indique un monto válido en USD mayor a 0.");
      return;
    }
    setGuardandoPago(true);
    setError(null);
    try {
      const upd = await api.registrarPagoEventoB2B(eventoModal.id, {
        monto_usd: monto,
        metodo_pago: pagoMetodo,
        referencia: pagoRef.trim() || null,
        observacion: pagoObs.trim() || null,
      });
      setEventoModal(upd);
      setPagoRef("");
      setPagoObs("");
      setPagoMonto(Number(upd.saldo_pendiente_usd) > 0 ? String(Number(upd.saldo_pendiente_usd).toFixed(2)) : "");
      void cargarPipeline();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setGuardandoPago(false);
    }
  }

  async function handleDescargarPdfEvento(eventoId: number, tipo: "presupuesto" | "orden_servicio") {
    setExportando(`${tipo}-${eventoId}`);
    setError(null);
    try {
      await api.descargarPdfEventoB2B(eventoId, tipo);
      if (tipo === "presupuesto") {
        const refEv =
          eventoModal?.id === eventoId
            ? eventoModal
            : eventos.find((e) => e.id === eventoId) ?? null;
        setExitoOverlay({
          title: "Presupuesto generado",
          detail: refEv
            ? `${refEv.codigo} · Proforma PDF lista`
            : "Proforma comercial PDF descargada",
          subtitle: "Cines Unidos · Eventos B2B",
        });
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setExportando(null);
    }
  }

  async function handleDescargarPipeline(formato: "pdf" | "excel") {
    setExportando(formato);
    setError(null);
    try {
      await api.descargarReportePipelineEventos({
        formato,
        fechaDesde,
        fechaHasta,
        cineId: sedeActivaId,
        tipoEvento: filtroTipo || null,
      });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setExportando(null);
    }
  }

  function cotizarDesdeSala(sala: SalaDisponibilidadItem) {
    setCotCineId(dispCineId);
    setCotSalaId(sala.sala_id);
    setCotFecha(dispFecha);
    setCotIni(dispIni);
    setCotFin(dispFin);
    setCotTarifaSala(Number(sala.tarifa_sugerida_sin_iva_usd));
    setCotAsistentes(Math.min(sala.capacidad, 100));
    setTab("cotizador");
  }

  return (
    <div className="space-y-5">
      <CinesSuccessOverlay
        visible={exitoOverlay !== null}
        title={exitoOverlay?.title ?? ""}
        detail={exitoOverlay?.detail}
        subtitle={exitoOverlay?.subtitle}
        onComplete={() => {
          const cb = exitoOverlay?.onDone;
          setExitoOverlay(null);
          cb?.();
        }}
      />

      {/* Cabecera */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-[24px] font-semibold leading-[1.15] tracking-[-0.02em] text-heading sm:text-[28px]">
            Alquiler de Salas y Eventos B2B
          </h1>
          <p className="mt-1 text-[13px] text-muted sm:text-[14px]">
            Pipeline comercial, disponibilidad de salas, cotizador IVA 16% / BCV, anticipos y orden operativa para sede
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exportando !== null}
            onClick={() => void handleDescargarPipeline("excel")}
            className="press-tactile inline-flex h-10 items-center gap-1.5 rounded-[8px] border border-subtle bg-surface px-3 text-[13px] font-semibold text-heading hover:border-primary disabled:opacity-60"
          >
            Excel
          </button>
          <button
            type="button"
            disabled={exportando !== null}
            onClick={() => void handleDescargarPipeline("pdf")}
            className="press-tactile inline-flex h-10 items-center gap-1.5 rounded-[8px] border border-subtle bg-surface px-3.5 text-[13px] font-semibold text-heading hover:border-primary disabled:opacity-60"
          >
            PDF Pipeline
          </button>
          <button
            type="button"
            onClick={() => setTab("cotizador")}
            className="press-tactile inline-flex h-10 items-center gap-1.5 rounded-[8px] bg-primary px-4 text-[13px] font-semibold text-inverse hover:bg-secondary"
          >
            + Nuevo Presupuesto
          </button>
        </div>
      </header>

      {/* 4 KPIs ejecutivos */}
      {resumen && (
        <section aria-label="Indicadores comerciales B2B" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div style={{ "--stagger-delay": "0ms" } as CSSProperties} className="panel-stagger rounded-[10px] border border-subtle bg-surface p-4">
            <p className="text-[11.5px] font-semibold text-muted">Pipeline activo (Con IVA)</p>
            <p className="mt-1 text-[22px] font-bold leading-none tabular-nums text-heading sm:text-[26px]">
              <AnimatedNumber value={resumen.pipeline_total_con_iva_usd} format="usd" duration={540} />
            </p>
            <p className="mt-1.5 text-[11.5px] tabular-nums text-muted">
              {resumen.total_eventos} eventos · {fmtBs(resumen.pipeline_total_con_iva_bs)}
            </p>
          </div>

          <div style={{ "--stagger-delay": "45ms" } as CSSProperties} className="panel-stagger rounded-[10px] border border-subtle bg-surface p-4">
            <p className="text-[11.5px] font-semibold text-muted">Ingresos confirmados</p>
            <p className="mt-1 text-[22px] font-bold leading-none tabular-nums text-success sm:text-[26px]">
              <AnimatedNumber value={resumen.ingresos_confirmados_usd} format="usd" duration={540} />
            </p>
            <p className="mt-1.5 text-[11.5px] tabular-nums text-muted">
              {resumen.eventos_confirmados} cerrados · Tasa cierre {Number(resumen.tasa_cierre_pct).toFixed(0)}%
            </p>
          </div>

          <div style={{ "--stagger-delay": "90ms" } as CSSProperties} className="panel-stagger rounded-[10px] border border-subtle bg-surface p-4">
            <p className="text-[11.5px] font-semibold text-muted">Anticipos cobrados</p>
            <p className="mt-1 text-[22px] font-bold leading-none tabular-nums text-primary-ink sm:text-[26px]">
              <AnimatedNumber value={resumen.anticipos_cobrados_usd} format="usd" duration={540} />
            </p>
            <p className="mt-1.5 text-[11.5px] tabular-nums text-muted">
              Por cobrar: {fmtUsd(resumen.saldo_por_cobrar_usd)}
            </p>
          </div>

          <div style={{ "--stagger-delay": "135ms" } as CSSProperties} className="panel-stagger rounded-[10px] border border-subtle bg-surface p-4">
            <p className="text-[11.5px] font-semibold text-muted">Asistentes proyectados</p>
            <p className="mt-1 text-[22px] font-bold leading-none tabular-nums text-heading sm:text-[26px]">
              <AnimatedNumber value={resumen.asistentes_totales} format="int" duration={500} />
            </p>
            <p className="mt-1.5 text-[11.5px] tabular-nums text-muted">
              BCV: Bs. {Number(resumen.tasa_bcv_vigente).toFixed(2)}/USD
            </p>
          </div>
        </section>
      )}

      {/* Barra de pestañas deslizante + Filtros */}
      <div className="flex flex-col gap-3 border-b border-subtle pb-3 xl:flex-row xl:items-center xl:justify-between">
        <nav className="relative inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-[10px] border border-subtle bg-page p-1">
          {tabIndicator.ready && (
            <span
              aria-hidden="true"
              style={{
                width: `${tabIndicator.width}px`,
                transform: `translate3d(${tabIndicator.left}px, 0, 0)`,
              }}
              className="pointer-events-none absolute bottom-1 left-0 top-1 rounded-[7px] bg-surface ring-1 ring-inset ring-subtle transition-[transform,width] duration-[240ms] ease-[cubic-bezier(0.23,1,0.32,1)]"
            />
          )}
          {(
            [
              { id: "pipeline", label: "Pipeline B2B" },
              { id: "disponibilidad", label: "Disponibilidad de salas" },
              { id: "cotizador", label: "Cotizador automático" },
            ] as const
          ).map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                ref={(node) => {
                  tabRefs.current[item.id] = node;
                }}
                type="button"
                onClick={() => setTab(item.id)}
                className={`press-tactile relative z-10 whitespace-nowrap rounded-[7px] px-3.5 py-1.5 text-[13px] font-semibold transition-colors duration-150 ${
                  active ? "text-heading" : "text-muted hover:text-heading"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-primary align-middle transition-[transform,opacity] duration-200 ${
                    active ? "scale-100 opacity-100" : "scale-0 opacity-0"
                  }`}
                />
                {item.label}
              </button>
            );
          })}
        </nav>

        {tab === "pipeline" && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filtrar por tipo de evento"
              value={filtroTipo}
              onChange={(e) => setFiltroTipo(e.target.value as TipoEventoB2B | "")}
              className="h-9 rounded-[8px] border border-subtle bg-surface px-2.5 text-[12.5px] font-medium text-heading"
            >
              <option value="">Todos los tipos</option>
              {Object.entries(TIPO_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>

            <CalendarioVenezuelaRange
              fechaDesde={fechaDesde}
              fechaHasta={fechaHasta}
              onChange={(d, h) => {
                setFechaDesde(d);
                setFechaHasta(h);
              }}
            />
          </div>
        )}
      </div>

      {error && (
        <div role="alert" className="reveal-panel rounded-[8px] border-l-4 border-danger bg-surface px-4 py-3 text-[13px] font-medium text-danger">
          ⚠ {error}
        </div>
      )}
      {aviso && (
        <div role="status" className="reveal-panel flex items-center justify-between gap-2 rounded-[8px] border-l-4 border-success bg-surface px-4 py-3 text-[13px] font-medium text-success">
          <span>✓ {aviso}</span>
          <button type="button" onClick={() => setAviso(null)} className="text-muted hover:text-heading">
            ✕
          </button>
        </div>
      )}

      <CinesLoaderOverlay
        visible={(cargando && !resumen) || exportando !== null}
        label={exportando ? "Generando documento PDF/Excel…" : "Cargando pipeline comercial…"}
      />

      {/* ===================== TAB 1: PIPELINE B2B ===================== */}
      {tab === "pipeline" && (
        <div key="tab-pipeline" className="panel-stagger space-y-4">
          {/* Chips de estado + buscador */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setFiltroEstado("")}
                className={`rounded-[6px] border px-2.5 py-1 text-[12px] font-semibold transition-colors ${
                  filtroEstado === "" ? "border-primary bg-primary text-inverse" : "border-subtle bg-surface text-muted hover:text-heading"
                }`}
              >
                Todos ({eventos.length})
              </button>
              {(Object.keys(ESTADO_META) as EstadoEventoB2B[]).map((est) => {
                const count = resumen?.por_estado[est] ?? 0;
                return (
                  <button
                    key={est}
                    type="button"
                    onClick={() => setFiltroEstado(est)}
                    className={`rounded-[6px] border px-2.5 py-1 text-[12px] font-semibold transition-colors ${
                      filtroEstado === est ? "border-primary bg-primary text-inverse" : "border-subtle bg-surface text-muted hover:text-heading"
                    }`}
                  >
                    {ESTADO_META[est].label} ({count})
                  </button>
                );
              })}
            </div>

            <input
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar código, empresa o evento…"
              className="h-9 w-full rounded-[8px] border border-subtle bg-surface px-3 text-[13px] text-heading sm:w-64"
            />
          </div>

          <section className="overflow-hidden rounded-[12px] border border-subtle bg-surface">
            {/* Tarjetas en móvil (< lg) */}
            <div className="divide-y divide-subtle lg:hidden">
              {eventos.length === 0 ? (
                <p className="px-4 py-10 text-center text-[13px] text-muted">
                  No hay eventos B2B registrados para los filtros seleccionados.
                </p>
              ) : (
                eventos.map((ev) => (
                  <div key={ev.id} className="space-y-2.5 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono text-[11px] font-bold text-primary-ink">{ev.codigo}</span>
                        <h3 className="text-[14px] font-semibold text-heading">{ev.titulo_evento}</h3>
                        <p className="text-[12px] text-muted">
                          {ev.cliente_empresa || ev.cliente_nombre} · {ev.sede_nombre} ({ev.sala_nombre ?? "Sala por asignar"})
                        </p>
                      </div>
                      <span className={`shrink-0 rounded-[4px] border px-2 py-0.5 text-[11px] font-semibold ${ESTADO_META[ev.estado].cls}`}>
                        {ESTADO_META[ev.estado].label}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] tabular-nums">
                      <span className="text-muted">
                        {fmtFecha(ev.fecha_evento)} · {ev.hora_inicio}–{ev.hora_fin} · {ev.asistentes_estimados} pers.
                      </span>
                      <span className="font-bold text-heading">{fmtUsd(ev.total_con_iva_usd)}</span>
                    </div>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => void handleAbrirEvento(ev.id, "resumen")}
                        className="press-tactile flex-1 rounded-[6px] border border-subtle bg-page py-2 text-[12px] font-semibold text-heading"
                      >
                        Gestionar
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleAbrirEvento(ev.id, "seguimiento")}
                        className="press-tactile flex-1 rounded-[6px] border border-subtle bg-page py-2 text-[12px] font-semibold text-heading"
                      >
                        Seguimiento
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDescargarPdfEvento(ev.id, "presupuesto")}
                        className="press-tactile rounded-[6px] bg-primary px-3 py-2 text-[12px] font-semibold text-inverse"
                      >
                        PDF
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Tabla en desktop (lg+) */}
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full text-left text-[13px]">
                <thead>
                  <tr className="border-b border-subtle bg-page text-[11px] font-semibold text-muted">
                    <th className="px-4 py-3">Código / Tipo</th>
                    <th className="px-3 py-3">Cliente y Evento</th>
                    <th className="px-3 py-3">Sede / Sala</th>
                    <th className="px-3 py-3">Fecha y Horario</th>
                    <th className="px-3 py-3 text-right">Total Con IVA</th>
                    <th className="px-3 py-3 text-right">Anticipo / Saldo</th>
                    <th className="px-3 py-3 text-center">Estado</th>
                    <th className="px-4 py-3 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-subtle">
                  {eventos.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-5 py-10 text-center text-muted">
                        Sin eventos B2B en el rango seleccionado.
                      </td>
                    </tr>
                  ) : (
                    eventos.map((ev) => (
                      <tr
                        key={ev.id}
                        onClick={() => void handleAbrirEvento(ev.id, "resumen")}
                        className="cursor-pointer transition-colors hover:bg-page/70"
                      >
                        <td className="px-4 py-3">
                          <div className="font-mono text-[12px] font-bold text-primary-ink">{ev.codigo}</div>
                          <div className="text-[11px] text-muted">{TIPO_LABELS[ev.tipo_evento]}</div>
                        </td>
                        <td className="px-3 py-3">
                          <div className="font-semibold text-heading">{ev.cliente_empresa || ev.cliente_nombre}</div>
                          <div className="max-w-[260px] truncate text-[12px] text-muted" title={ev.titulo_evento}>
                            {ev.titulo_evento}
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <div className="font-medium text-heading">{ev.sede_nombre}</div>
                          <div className="text-[11px] text-muted">
                            {ev.sala_nombre ?? "Por asignar"} · {ev.asistentes_estimados} pers.
                          </div>
                        </td>
                        <td className="px-3 py-3 tabular-nums">
                          <div className="font-medium text-heading">{fmtFecha(ev.fecha_evento)}</div>
                          <div className="text-[11px] text-muted">
                            {ev.hora_inicio}–{ev.hora_fin} · {ev.formato_proyeccion}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums">
                          <div className="font-semibold text-heading">{fmtUsd(ev.total_con_iva_usd)}</div>
                          <div className="text-[11px] text-muted">{fmtBs(ev.total_con_iva_bs)}</div>
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums">
                          <div className="font-semibold text-success">{fmtUsd(ev.anticipo_pagado_usd)}</div>
                          <div className="text-[11px] text-muted">
                            Saldo: {fmtUsd(ev.saldo_pendiente_usd)}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-center">
                          <span className={`inline-block rounded-[4px] border px-2 py-0.5 text-[11px] font-semibold ${ESTADO_META[ev.estado].cls}`}>
                            {ESTADO_META[ev.estado].label}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleAbrirEvento(ev.id, "seguimiento")}
                              className="press-tactile rounded-[6px] border border-subtle bg-surface px-2.5 py-1 text-[11.5px] font-semibold text-heading hover:border-primary"
                            >
                              Bitácora
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDescargarPdfEvento(ev.id, "presupuesto")}
                              className="press-tactile rounded-[6px] bg-primary px-2.5 py-1 text-[11.5px] font-semibold text-inverse hover:bg-secondary"
                            >
                              PDF
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* ===================== TAB 2: DISPONIBILIDAD DE SALAS ===================== */}
      {tab === "disponibilidad" && (
        <div key="tab-disp" className="panel-stagger space-y-4">
          <section className="rounded-[12px] border border-subtle bg-surface p-4 sm:p-5">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-12 lg:items-end">
              <div className="lg:col-span-4">
                <label className="block text-[12px] font-semibold text-muted">Sede</label>
                <select
                  value={dispCineId}
                  onChange={(e) => setDispCineId(Number(e.target.value))}
                  className="mt-1 h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] font-medium text-heading"
                >
                  {sedes.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.nombre} ({s.ciudad})
                    </option>
                  ))}
                </select>
              </div>
              <div className="lg:col-span-3">
                <label className="block text-[12px] font-semibold text-muted">Fecha del evento</label>
                <input
                  type="date"
                  value={dispFecha}
                  onChange={(e) => setDispFecha(e.target.value)}
                  className="mt-1 h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] tabular-nums text-heading"
                />
              </div>
              <div className="lg:col-span-2">
                <label className="block text-[12px] font-semibold text-muted">Inicio</label>
                <input
                  type="time"
                  value={dispIni}
                  onChange={(e) => setDispIni(e.target.value)}
                  className="mt-1 h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] tabular-nums text-heading"
                />
              </div>
              <div className="lg:col-span-2">
                <label className="block text-[12px] font-semibold text-muted">Fin</label>
                <input
                  type="time"
                  value={dispFin}
                  onChange={(e) => setDispFin(e.target.value)}
                  className="mt-1 h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] tabular-nums text-heading"
                />
              </div>
              <div className="lg:col-span-1">
                <button
                  type="button"
                  onClick={() => void cargarDisponibilidad()}
                  className="press-tactile h-10 w-full rounded-[8px] bg-primary px-3 text-[13px] font-semibold text-inverse hover:bg-secondary"
                >
                  Ver
                </button>
              </div>
            </div>
          </section>

          {cargandoDisp ? (
            <p className="py-8 text-center text-[13px] text-muted">Consultando agenda de salas…</p>
          ) : (
            dispRes && (
              <div className="space-y-3">
                <p className="text-[13px] text-muted">
                  <strong className="text-heading">{dispRes.sede_nombre}</strong> · {fmtFecha(dispRes.fecha_evento)} ({dispRes.hora_inicio}–{dispRes.hora_fin}):{" "}
                  <strong className="text-success">{dispRes.salas_disponibles} de {dispRes.salas_totales} salas disponibles</strong>
                </p>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {dispRes.salas.map((sala) => (
                    <div
                      key={sala.sala_id}
                      className={`flex flex-col justify-between rounded-[10px] border p-4 ${
                        sala.disponible ? "border-subtle bg-surface" : "border-danger/40 bg-danger/5"
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="text-[15px] font-semibold text-heading">{sala.sala_nombre}</h3>
                            <p className="text-[12px] tabular-nums text-muted">
                              Capacidad: {sala.capacidad} butacas · Sugerido: {fmtUsd(sala.tarifa_sugerida_sin_iva_usd)} + IVA
                            </p>
                          </div>
                          <span
                            className={`rounded-[4px] px-2 py-0.5 text-[11px] font-bold ${
                              sala.disponible ? "bg-success/15 text-success" : "bg-danger/15 text-danger"
                            }`}
                          >
                            {sala.disponible ? "✓ Disponible" : "✕ Reservada"}
                          </span>
                        </div>
                        {!sala.disponible && (
                          <p className="mt-2 text-[12px] text-danger">
                            Bloqueada por <strong>{sala.conflicto_codigo}</strong> ({sala.conflicto_titulo} · {sala.conflicto_horario})
                          </p>
                        )}
                      </div>

                      {sala.disponible && (
                        <button
                          type="button"
                          onClick={() => cotizarDesdeSala(sala)}
                          className="press-tactile mt-4 h-9 w-full rounded-[6px] border border-primary bg-surface text-[12.5px] font-semibold text-primary-ink hover:bg-primary hover:text-inverse"
                        >
                          Cotizar esta sala →
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )
          )}
        </div>
      )}

      {/* ===================== TAB 3: COTIZADOR AUTOMÁTICO B2B ===================== */}
      {tab === "cotizador" && (
        <form key="tab-cotizador" onSubmit={(e) => void handleCrearPresupuesto(e)} className="panel-stagger grid gap-5 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-8">
            {/* 1. Cliente y Evento */}
            <section className="rounded-[12px] border border-subtle bg-surface p-4 sm:p-5">
              <h2 className="text-[15px] font-semibold text-heading">1. Datos del Cliente y Evento</h2>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="block text-[12px] font-semibold text-muted">Título del evento *</label>
                  <input
                    required
                    value={cotTitulo}
                    onChange={(e) => setCotTitulo(e.target.value)}
                    placeholder="Ej. Convención Anual Ventas / Cumpleaños VIP / Función Escolar"
                    className="mt-1 h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-muted">Tipo de evento</label>
                  <select
                    value={cotTipo}
                    onChange={(e) => setCotTipo(e.target.value as TipoEventoB2B)}
                    className="mt-1 h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading"
                  >
                    {Object.entries(TIPO_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-muted">Contacto principal *</label>
                  <input
                    required
                    value={cotCliente}
                    onChange={(e) => setCotCliente(e.target.value)}
                    placeholder="Nombre y apellido"
                    className="mt-1 h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-muted">Empresa / Colegio / Familia</label>
                  <input
                    value={cotEmpresa}
                    onChange={(e) => setCotEmpresa(e.target.value)}
                    placeholder="Razón social"
                    className="mt-1 h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-muted">RIF / Cédula</label>
                  <input
                    value={cotRif}
                    onChange={(e) => setCotRif(e.target.value)}
                    placeholder="J-00000000-0"
                    className="mt-1 h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-muted">Teléfono / WhatsApp</label>
                  <input
                    value={cotTel}
                    onChange={(e) => setCotTel(e.target.value)}
                    placeholder="0414-0000000"
                    className="mt-1 h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-muted">Correo electrónico</label>
                  <input
                    type="email"
                    value={cotEmail}
                    onChange={(e) => setCotEmail(e.target.value)}
                    placeholder="cliente@empresa.com"
                    className="mt-1 h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading"
                  />
                </div>
              </div>
            </section>

            {/* 2. Sede, Sala, Horario y Ficha Operativa */}
            <section className="rounded-[12px] border border-subtle bg-surface p-4 sm:p-5">
              <h2 className="text-[15px] font-semibold text-heading">2. Sede, Sala y Especificaciones Operativas</h2>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-[12px] font-semibold text-muted">Sede *</label>
                  <select
                    value={cotCineId}
                    onChange={(e) => {
                      setCotCineId(Number(e.target.value));
                      setCotSalaId("");
                    }}
                    className="mt-1 h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading"
                  >
                    {sedes.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.nombre} ({s.ciudad})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-muted">Sala (disponibilidad en vivo)</label>
                  <select
                    value={cotSalaId}
                    onChange={(e) => {
                      const val = e.target.value ? Number(e.target.value) : "";
                      setCotSalaId(val);
                      const found = cotSalasDisp.find((s) => s.sala_id === val);
                      if (found) setCotTarifaSala(Number(found.tarifa_sugerida_sin_iva_usd));
                    }}
                    className="mt-1 h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading"
                  >
                    <option value="">Por asignar después</option>
                    {cotSalasDisp.map((s) => (
                      <option key={s.sala_id} value={s.sala_id} disabled={!s.disponible}>
                        {s.sala_nombre} ({s.capacidad} but.) — {s.disponible ? "✓ Libre" : `✕ ${s.conflicto_codigo}`}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-muted">Tarifa Sala Sin IVA (USD)</label>
                  <input
                    type="number"
                    min="0"
                    step="10"
                    value={cotTarifaSala}
                    onChange={(e) => setCotTarifaSala(Number(e.target.value) || 0)}
                    className="mt-1 h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] font-semibold tabular-nums text-heading"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-muted">Fecha del evento *</label>
                  <input
                    type="date"
                    required
                    value={cotFecha}
                    onChange={(e) => setCotFecha(e.target.value)}
                    className="mt-1 h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] tabular-nums text-heading"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-muted">Hora inicio / fin</label>
                  <div className="mt-1 grid grid-cols-2 gap-1.5">
                    <input
                      type="time"
                      value={cotIni}
                      onChange={(e) => setCotIni(e.target.value)}
                      className="h-10 rounded-[8px] border border-subtle bg-page px-2 text-[13px] tabular-nums text-heading"
                    />
                    <input
                      type="time"
                      value={cotFin}
                      onChange={(e) => setCotFin(e.target.value)}
                      className="h-10 rounded-[8px] border border-subtle bg-page px-2 text-[13px] tabular-nums text-heading"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-muted">Asistentes estimados</label>
                  <input
                    type="number"
                    min="5"
                    max="1500"
                    value={cotAsistentes}
                    onChange={(e) => setCotAsistentes(Number(e.target.value) || 10)}
                    className="mt-1 h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] tabular-nums text-heading"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-muted">Película / Contenido</label>
                  <input
                    value={cotContenido}
                    onChange={(e) => setCotContenido(e.target.value)}
                    placeholder="Ej. Zootopia 2 / Presentación HDMI"
                    className="mt-1 h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-muted">Formato proyección</label>
                  <select
                    value={cotFormato}
                    onChange={(e) => setCotFormato(e.target.value)}
                    className="mt-1 h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading"
                  >
                    <option value="DCP">DCP (Película Cine)</option>
                    <option value="HDMI">HDMI (Laptop / Consola)</option>
                    <option value="3D">3D Digital</option>
                    <option value="IMAX">IMAX</option>
                    <option value="Streaming">Streaming / Videoconferencia</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-muted">Hora prueba técnica</label>
                  <input
                    type="time"
                    value={cotPrueba}
                    onChange={(e) => setCotPrueba(e.target.value)}
                    className="mt-1 h-10 w-full rounded-[8px] border border-subtle bg-page px-3 text-[13px] tabular-nums text-heading"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[12px] font-semibold text-muted">Instrucciones operativas para la sede</label>
                  <textarea
                    rows={2}
                    value={cotNotas}
                    onChange={(e) => setCotNotas(e.target.value)}
                    placeholder="Ej. Abrir lobby 30 min antes, temperatura sala 20°C, recibir 2 autobuses…"
                    className="mt-1 w-full rounded-[8px] border border-subtle bg-page p-2.5 text-[13px] text-heading"
                  />
                </div>
              </div>
            </section>

            {/* 3. Combos de Caramelería y Servicios */}
            <section className="rounded-[12px] border border-subtle bg-surface p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[15px] font-semibold text-heading">3. Combos de Caramelería y Servicios Adicionales</h2>
                <button
                  type="button"
                  onClick={() =>
                    setCotItems((prev) => [
                      ...prev,
                      {
                        uid: `custom-${Date.now()}`,
                        categoria: "carameleria",
                        descripcion: "",
                        cantidad: cotAsistentes,
                        precio: 7.5,
                      },
                    ])
                  }
                  className="press-tactile rounded-[6px] border border-subtle bg-page px-2.5 py-1 text-[12px] font-semibold text-heading hover:border-primary"
                >
                  + Agregar línea
                </button>
              </div>

              {/* Accesos rápidos de combos */}
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {COMBOS_PREDEFINIDOS.map((c) => (
                  <button
                    key={c.descripcion}
                    type="button"
                    onClick={() =>
                      setCotItems((prev) => [
                        ...prev,
                        {
                          uid: `pre-${Date.now()}-${Math.random()}`,
                          categoria: c.categoria,
                          descripcion: c.descripcion,
                          cantidad: c.categoria === "carameleria" ? cotAsistentes : 1,
                          precio: c.precio,
                        },
                      ])
                    }
                    className="rounded-[6px] border border-subtle bg-page px-2 py-1 text-[11px] font-medium text-muted hover:border-primary hover:text-heading"
                  >
                    + {c.descripcion.slice(0, 32)}… (${c.precio})
                  </button>
                ))}
              </div>

              <div className="mt-3 space-y-2.5">
                {cotItems.map((it) => (
                  <div key={it.uid} className="grid gap-2 rounded-[8px] border border-subtle bg-page p-3 sm:grid-cols-12">
                    <select
                      value={it.categoria}
                      onChange={(e) =>
                        setCotItems((prev) =>
                          prev.map((x) => (x.uid === it.uid ? { ...x, categoria: e.target.value as CategoriaItemEvento } : x)),
                        )
                      }
                      className="h-9 rounded-[6px] border border-subtle bg-surface px-2 text-[12px] text-heading sm:col-span-2"
                    >
                      <option value="carameleria">Caramelería</option>
                      <option value="servicio">Servicio</option>
                    </select>
                    <input
                      value={it.descripcion}
                      onChange={(e) =>
                        setCotItems((prev) =>
                          prev.map((x) => (x.uid === it.uid ? { ...x, descripcion: e.target.value } : x)),
                        )
                      }
                      placeholder="Descripción del combo o servicio"
                      className="h-9 rounded-[6px] border border-subtle bg-surface px-2.5 text-[12.5px] text-heading sm:col-span-5"
                    />
                    <input
                      type="number"
                      min="1"
                      value={it.cantidad}
                      onChange={(e) =>
                        setCotItems((prev) =>
                          prev.map((x) => (x.uid === it.uid ? { ...x, cantidad: Math.max(1, Number(e.target.value) || 1) } : x)),
                        )
                      }
                      className="h-9 rounded-[6px] border border-subtle bg-surface px-2 text-right text-[12.5px] tabular-nums text-heading sm:col-span-2"
                    />
                    <input
                      type="number"
                      min="0"
                      step="0.1"
                      value={it.precio}
                      onChange={(e) =>
                        setCotItems((prev) =>
                          prev.map((x) => (x.uid === it.uid ? { ...x, precio: Math.max(0, Number(e.target.value) || 0) } : x)),
                        )
                      }
                      className="h-9 rounded-[6px] border border-subtle bg-surface px-2 text-right text-[12.5px] tabular-nums text-heading sm:col-span-2"
                    />
                    <button
                      type="button"
                      onClick={() => setCotItems((prev) => prev.filter((x) => x.uid !== it.uid))}
                      aria-label="Eliminar línea"
                      className="h-9 rounded-[6px] border border-subtle bg-surface text-[12px] font-semibold text-danger hover:bg-danger/10 sm:col-span-1"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Resumen Fiscal en Vivo (Derecha / Abajo en móvil) */}
          <aside className="lg:col-span-4">
            <div className="sticky top-4 space-y-4 rounded-[12px] border border-subtle bg-surface p-5">
              <div>
                <h2 className="text-[15px] font-semibold text-heading">Resumen Fiscal del Presupuesto</h2>
                <p className="text-[12px] text-muted">
                  Cálculo automático IVA 16% Venezuela · BCV Bs. {calcCotizador.tasa.toFixed(2)}/USD
                </p>
              </div>

              <dl className="space-y-2 border-y border-subtle py-3 text-[13px] tabular-nums">
                <div className="flex justify-between">
                  <dt className="text-muted">Alquiler de sala (Sin IVA)</dt>
                  <dd className="font-medium text-heading">{fmtUsd(cotTarifaSala)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted">Combos caramelería</dt>
                  <dd className="font-medium text-heading">{fmtUsd(calcCotizador.combos)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted">Servicios adicionales</dt>
                  <dd className="font-medium text-heading">{fmtUsd(calcCotizador.servicios)}</dd>
                </div>
                <div className="flex justify-between border-t border-subtle pt-2 font-semibold">
                  <dt className="text-heading">Base imponible (Sin IVA)</dt>
                  <dd className="text-heading">{fmtUsd(calcCotizador.baseUsd)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted">IVA 16% Venezuela</dt>
                  <dd className="font-semibold text-primary-ink">{fmtUsd(calcCotizador.ivaUsd)}</dd>
                </div>
              </dl>

              <div>
                <p className="text-[11.5px] font-semibold uppercase tracking-wide text-muted">Total Presupuesto Con IVA</p>
                <p className="mt-1 text-[28px] font-bold leading-none tabular-nums text-heading">
                  {fmtUsd(calcCotizador.totalUsd)}
                </p>
                <p className="mt-1 text-[13px] font-semibold tabular-nums text-muted">
                  {fmtBs(calcCotizador.totalBs)}
                </p>
              </div>

              <div className="rounded-[8px] border border-subtle bg-page p-3 text-[12px] tabular-nums">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-heading">Anticipo para bloqueo (%)</span>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={cotAnticipoPct}
                    onChange={(e) => setCotAnticipoPct(Math.min(100, Math.max(0, Number(e.target.value) || 0)))}
                    className="h-8 w-16 rounded-[6px] border border-subtle bg-surface px-2 text-right font-semibold text-heading"
                  />
                </div>
                <p className="mt-1.5 text-muted">
                  Anticipo requerido: <strong className="text-primary-ink">{fmtUsd(calcCotizador.anticipoUsd)}</strong>
                </p>
              </div>

              <button
                type="submit"
                disabled={creandoEvento}
                className="press-tactile h-11 w-full rounded-[8px] bg-primary text-[14px] font-semibold text-inverse hover:bg-secondary disabled:opacity-60"
              >
                {creandoEvento ? "Emitiendo presupuesto…" : "✓ Emitir Presupuesto B2B"}
              </button>
            </div>
          </aside>
        </form>
      )}

      {/* ===================== MODAL DE GESTIÓN COMERCIAL Y OPERATIVA ===================== */}
      <Modal
        open={eventoModal !== null}
        onClose={() => {
          setEventoModal(null);
          setModalError(null);
        }}
        title={eventoModal ? `${eventoModal.codigo} · ${eventoModal.titulo_evento}` : "Evento B2B"}
        description={
          eventoModal
            ? `${eventoModal.cliente_empresa || eventoModal.cliente_nombre} · ${eventoModal.sede_nombre} (${eventoModal.sala_nombre ?? "Sala por asignar"}) · ${fmtFecha(eventoModal.fecha_evento)} ${eventoModal.hora_inicio}–${eventoModal.hora_fin}`
            : undefined
        }
        maxWidthClass="max-w-4xl"
      >
        {eventoModal && (
          <div className="space-y-4">
            {modalError && (
              <div
                role="alert"
                className="rounded-r-[6px] border-l-4 border-danger bg-page px-3.5 py-2.5 text-[12.5px] font-medium text-danger"
              >
                ⚠ {modalError}
              </div>
            )}
            {/* Barra de acciones PDF + Selector de Estado */}
            <div className="flex flex-col gap-2.5 rounded-[10px] border border-subtle bg-page p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="evt-estado-sel" className="text-[12px] font-semibold text-muted">
                  Estado:
                </label>
                <select
                  id="evt-estado-sel"
                  disabled={actualizandoEstado}
                  value={eventoModal.estado}
                  onChange={(e) => void handleCambiarEstado(e.target.value as EstadoEventoB2B)}
                  className="h-9 rounded-[6px] border border-subtle bg-surface px-2.5 text-[12.5px] font-semibold text-heading"
                >
                  {(Object.keys(ESTADO_META) as EstadoEventoB2B[]).map((k) => (
                    <option key={k} value={k}>
                      {ESTADO_META[k].label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:flex">
                <button
                  type="button"
                  disabled={exportando !== null}
                  onClick={() => void handleDescargarPdfEvento(eventoModal.id, "presupuesto")}
                  className="press-tactile h-9 rounded-[6px] bg-primary px-3.5 text-[12px] font-semibold text-inverse hover:bg-secondary disabled:opacity-60"
                >
                  PDF Presupuesto
                </button>
                <button
                  type="button"
                  disabled={exportando !== null}
                  onClick={() => void handleDescargarPdfEvento(eventoModal.id, "orden_servicio")}
                  className="press-tactile h-9 rounded-[6px] border border-subtle bg-surface px-3.5 text-[12px] font-semibold text-heading hover:border-primary disabled:opacity-60"
                >
                  PDF Orden Sede
                </button>
              </div>
            </div>

            {/* Sub-pestañas del modal */}
            <div className="flex gap-1 overflow-x-auto border-b border-subtle">
              {(
                [
                  { id: "resumen", label: "Cotización" },
                  { id: "seguimiento", label: `Seguimiento (${eventoModal.seguimientos.length})` },
                  { id: "pagos", label: `Anticipos (${eventoModal.pagos.length})` },
                  { id: "operativa", label: "Orden Operativa Sede" },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setModalTab(t.id)}
                  className={`whitespace-nowrap border-b-2 px-3.5 py-2 text-[13px] font-semibold transition-colors ${
                    modalTab === t.id ? "border-primary text-primary-ink" : "border-transparent text-muted hover:text-heading"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* SUB-TAB 1: COTIZACIÓN */}
            {modalTab === "resumen" && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div className="rounded-[8px] border border-subtle bg-page p-3">
                    <p className="text-[11px] font-semibold text-muted">Total Con IVA (USD)</p>
                    <p className="mt-0.5 text-[18px] font-bold tabular-nums text-heading">{fmtUsd(eventoModal.total_con_iva_usd)}</p>
                    <p className="text-[11px] text-muted">Sin IVA: {fmtUsd(eventoModal.base_sin_iva_usd)}</p>
                  </div>
                  <div className="rounded-[8px] border border-subtle bg-page p-3">
                    <p className="text-[11px] font-semibold text-muted">Equiv. Bs. BCV</p>
                    <p className="mt-0.5 text-[15px] font-bold tabular-nums text-heading">{fmtBs(eventoModal.total_con_iva_bs)}</p>
                    <p className="text-[11px] text-muted">BCV {Number(eventoModal.tasa_bcv).toFixed(2)}</p>
                  </div>
                  <div className="rounded-[8px] border border-subtle bg-page p-3">
                    <p className="text-[11px] font-semibold text-muted">Anticipo pagado</p>
                    <p className="mt-0.5 text-[18px] font-bold tabular-nums text-success">{fmtUsd(eventoModal.anticipo_pagado_usd)}</p>
                    <p className="text-[11px] text-muted">{Number(eventoModal.porcentaje_pagado).toFixed(0)}% cubierto</p>
                  </div>
                  <div className="rounded-[8px] border border-subtle bg-page p-3">
                    <p className="text-[11px] font-semibold text-muted">Saldo pendiente</p>
                    <p className="mt-0.5 text-[18px] font-bold tabular-nums text-primary-ink">{fmtUsd(eventoModal.saldo_pendiente_usd)}</p>
                    <p className="text-[11px] text-muted">{eventoModal.asistentes_estimados} asistentes</p>
                  </div>
                </div>

                <div className="overflow-x-auto rounded-[8px] border border-subtle">
                  <table className="w-full text-left text-[12.5px]">
                    <thead>
                      <tr className="border-b border-subtle bg-page text-[11px] font-semibold text-muted">
                        <th className="px-3 py-2">Rubro</th>
                        <th className="px-3 py-2">Descripción</th>
                        <th className="px-3 py-2 text-right">Cant.</th>
                        <th className="px-3 py-2 text-right">Unit. ($)</th>
                        <th className="px-3 py-2 text-right">Subtotal ($)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-subtle tabular-nums">
                      <tr>
                        <td className="px-3 py-2 font-semibold text-heading">Sala</td>
                        <td className="px-3 py-2 text-body">
                          Alquiler {eventoModal.sala_nombre ?? "Sala"} ({eventoModal.hora_inicio}–{eventoModal.hora_fin})
                        </td>
                        <td className="px-3 py-2 text-right">1</td>
                        <td className="px-3 py-2 text-right">{fmtUsd(eventoModal.tarifa_sala_sin_iva_usd)}</td>
                        <td className="px-3 py-2 text-right font-semibold text-heading">{fmtUsd(eventoModal.tarifa_sala_sin_iva_usd)}</td>
                      </tr>
                      {eventoModal.items.map((it) => (
                        <tr key={it.id}>
                          <td className="px-3 py-2 font-medium text-muted">
                            {it.categoria === "carameleria" ? "Caramelería" : "Servicio"}
                          </td>
                          <td className="px-3 py-2 text-body">{it.descripcion}</td>
                          <td className="px-3 py-2 text-right">{it.cantidad}</td>
                          <td className="px-3 py-2 text-right">{fmtUsd(it.precio_unitario_sin_iva_usd)}</td>
                          <td className="px-3 py-2 text-right font-semibold text-heading">{fmtUsd(it.subtotal_sin_iva_usd)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* SUB-TAB 2: SEGUIMIENTO COMERCIAL (ESTILO VENELECTRONICS) */}
            {modalTab === "seguimiento" && (
              <div className="space-y-4">
                <div className="max-h-[300px] space-y-2.5 overflow-y-auto pr-1">
                  {eventoModal.seguimientos.map((s) => (
                    <div key={s.id} className="rounded-[10px] border border-subtle bg-page p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[13px] font-bold text-heading">
                          {SEGUIMIENTO_LABEL[s.tipo] ?? s.tipo}
                        </span>
                        <span className="text-[11.5px] tabular-nums text-muted">{fmtFechaHora(s.created_at)}</span>
                      </div>
                      <p className="mt-1.5 text-[13px] text-body">{s.comentario}</p>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-muted">
                        <span>Por: {s.autor_nombre ?? "Cines Unidos"}</span>
                        {s.estado_anterior && s.estado_nuevo && (
                          <span className="rounded-[4px] border border-subtle bg-surface px-2 py-0.5 font-mono text-[10.5px] font-semibold uppercase text-heading">
                            {s.estado_anterior} → {s.estado_nuevo}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <form onSubmit={(e) => void handleAgregarSeguimiento(e)} className="space-y-2.5 border-t border-subtle pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-[13px] font-semibold text-heading">Registrar nueva gestión comercial</label>
                    <select
                      value={segTipo}
                      onChange={(e) => setSegTipo(e.target.value as typeof segTipo)}
                      className="h-9 rounded-[6px] border border-subtle bg-page px-2.5 text-[12.5px] font-medium text-heading"
                    >
                      <option value="nota">Nota interna</option>
                      <option value="llamada">Llamada</option>
                      <option value="whatsapp">WhatsApp</option>
                      <option value="correo">Correo enviado</option>
                      <option value="visita">Visita / Prueba técnica</option>
                    </select>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      required
                      value={segComentario}
                      onChange={(e) => setSegComentario(e.target.value)}
                      placeholder="Detalle del seguimiento con el cliente…"
                      className="h-10 flex-1 rounded-[8px] border border-subtle bg-page px-3 text-[13px] text-heading"
                    />
                    <button
                      type="submit"
                      disabled={guardandoSeg}
                      className="press-tactile h-10 rounded-[8px] bg-primary px-4 text-[13px] font-semibold text-inverse hover:bg-secondary disabled:opacity-60"
                    >
                      {guardandoSeg ? "Guardando…" : "Registrar"}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* SUB-TAB 3: ANTICIPOS Y PAGOS */}
            {modalTab === "pagos" && (
              <div className="space-y-4">
                <div className="rounded-[8px] border border-subtle bg-page p-3.5">
                  <div className="flex items-center justify-between text-[12.5px] font-semibold">
                    <span className="text-heading">Cobertura de pago ({Number(eventoModal.porcentaje_pagado).toFixed(0)}%)</span>
                    <span className="tabular-nums text-primary-ink">
                      Saldo pendiente: {fmtUsd(eventoModal.saldo_pendiente_usd)}
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-[4px] bg-surface">
                    <div
                      style={{
                        width: `${Math.min(100, Number(eventoModal.porcentaje_pagado))}%`,
                        backgroundColor: Number(eventoModal.saldo_pendiente_usd) === 0 ? "var(--color-success)" : "var(--color-primary)",
                      }}
                      className="h-full"
                    />
                  </div>
                </div>

                {eventoModal.pagos.length > 0 && (
                  <div className="divide-y divide-subtle rounded-[8px] border border-subtle">
                    {eventoModal.pagos.map((p) => (
                      <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-[12.5px]">
                        <div>
                          <span className="font-semibold text-heading">{METODO_PAGO_LABEL[p.metodo_pago] ?? p.metodo_pago}</span>
                          {p.referencia && <span className="ml-2 font-mono text-[11px] text-muted">Ref. {p.referencia}</span>}
                          <div className="text-[11px] text-muted">
                            {fmtFecha(p.fecha_pago)} · Registrado por {p.registrado_por ?? "—"}
                          </div>
                        </div>
                        <div className="text-right tabular-nums">
                          <div className="font-bold text-success">{fmtUsd(p.monto_usd)}</div>
                          <div className="text-[11px] text-muted">{fmtBs(p.monto_bs)}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {eventoModal.estado !== "cancelado" && (
                  <form onSubmit={(e) => void handleRegistrarPago(e)} className="grid gap-2.5 rounded-[8px] border border-subtle bg-page p-3.5 sm:grid-cols-12">
                    <div className="sm:col-span-3">
                      <label className="block text-[11px] font-semibold text-muted">Monto USD *</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        value={pagoMonto}
                        onChange={(e) => setPagoMonto(e.target.value)}
                        className="mt-1 h-9 w-full rounded-[6px] border border-subtle bg-surface px-2.5 text-[13px] font-semibold tabular-nums text-heading"
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <label className="block text-[11px] font-semibold text-muted">Método de pago</label>
                      <select
                        value={pagoMetodo}
                        onChange={(e) => setPagoMetodo(e.target.value as MetodoPagoEvento)}
                        className="mt-1 h-9 w-full rounded-[6px] border border-subtle bg-surface px-2 text-[12.5px] text-heading"
                      >
                        {Object.entries(METODO_PAGO_LABEL).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-5">
                      <label className="block text-[11px] font-semibold text-muted">Referencia bancaria</label>
                      <input
                        value={pagoRef}
                        onChange={(e) => setPagoRef(e.target.value)}
                        placeholder="Ej. ZLL-88412 / PM-4490"
                        className="mt-1 h-9 w-full rounded-[6px] border border-subtle bg-surface px-2.5 text-[12.5px] text-heading"
                      />
                    </div>
                    <div className="sm:col-span-9">
                      <input
                        value={pagoObs}
                        onChange={(e) => setPagoObs(e.target.value)}
                        placeholder="Observación del abono (opcional)"
                        className="h-9 w-full rounded-[6px] border border-subtle bg-surface px-2.5 text-[12.5px] text-heading"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <button
                        type="submit"
                        disabled={guardandoPago}
                        className="press-tactile h-9 w-full rounded-[6px] bg-primary text-[12.5px] font-semibold text-inverse hover:bg-secondary disabled:opacity-60"
                      >
                        {guardandoPago ? "Guardando…" : "+ Abonar"}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}

            {/* SUB-TAB 4: ORDEN OPERATIVA PARA SEDE */}
            {modalTab === "operativa" && (
              <div className="space-y-3 text-[13px]">
                <div className="grid gap-3 rounded-[8px] border border-subtle bg-page p-4 sm:grid-cols-2">
                  <div>
                    <p className="text-[11px] font-semibold uppercase text-muted">Sede y Sala asignada</p>
                    <p className="font-semibold text-heading">
                      {eventoModal.sede_nombre} · {eventoModal.sala_nombre ?? "Por asignar"}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold uppercase text-muted">Horario y Prueba Técnica</p>
                    <p className="font-semibold tabular-nums text-heading">
                      {fmtFecha(eventoModal.fecha_evento)} · {eventoModal.hora_inicio}–{eventoModal.hora_fin} (Prueba: {eventoModal.hora_prueba_tecnica ?? "24h antes"})
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold uppercase text-muted">Proyección y Contenido</p>
                    <p className="font-semibold text-heading">
                      {eventoModal.formato_proyeccion} · {eventoModal.pelicula_o_contenido ?? "Material cliente"}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold uppercase text-muted">Contacto en Sitio</p>
                    <p className="font-semibold text-heading">
                      {eventoModal.cliente_nombre} · {eventoModal.cliente_telefono ?? "—"}
                    </p>
                  </div>
                </div>

                <div className="rounded-[8px] border border-subtle bg-surface p-4">
                  <p className="text-[12px] font-bold uppercase text-muted">Preparación Barra Caramelería y Servicios</p>
                  <ul className="mt-2 divide-y divide-subtle">
                    {eventoModal.items.map((it) => (
                      <li key={it.id} className="flex items-center justify-between py-2">
                        <span className="text-heading">{it.descripcion}</span>
                        <span className="font-bold tabular-nums text-primary-ink">{it.cantidad} unid.</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {eventoModal.notas_operativas && (
                  <div className="rounded-[8px] border-l-4 border-primary bg-page p-3.5 text-[12.5px]">
                    <p className="font-bold text-heading">Notas operativas para el Gerente de Sede</p>
                    <p className="mt-1 text-body">{eventoModal.notas_operativas}</p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
