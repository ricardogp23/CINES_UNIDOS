"use client";

import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";

import { AnimatedNumber } from "@/components/AnimatedNumber";
import { DetalleDocumentoErpModal } from "@/components/DetalleDocumentoErpModal";
import { ExportarReporteButtons } from "@/components/ExportarReporteButtons";
import { ModalIngestaPOS } from "@/components/ModalIngestaPOS";
import { OperacionInventarioModal } from "@/components/OperacionInventarioModal";
import { RecibirTransitoModal } from "@/components/RecibirTransitoModal";
import { useAuth } from "@/context/AuthContext";
import { useSedeActiva } from "@/context/SedeContext";
import { api, errorMessage } from "@/lib/api";
import { formatFecha, ROLES_INGESTA_POS } from "@/lib/format";
import type {
  Almacen,
  DocumentoInventario,
  EstadoDocumentoInventario,
  KardexMovimiento,
  ResumenInventarioERP,
  StockAlmacenItem,
  TipoOperacionInventario,
} from "@/types";

type TabKey = "documentos" | "transito" | "kardex" | "almacenes" | "conteo";

const ESTADO_BADGE: Record<EstadoDocumentoInventario, { label: string; cls: string }> = {
  borrador: { label: "Borrador", cls: "border-subtle bg-page text-muted" },
  en_transito: { label: "En Tránsito", cls: "border-warning/40 bg-warning/10 text-warning" },
  validado: { label: "Validado", cls: "border-success/40 bg-success/10 text-success" },
  reversado: { label: "Reversado", cls: "border-danger/40 bg-danger/10 text-danger" },
};

const TIPO_OP_LABEL: Record<TipoOperacionInventario, string> = {
  recepcion: "Recepción",
  traslado_interno: "Traslado Interno",
  transferencia_sede: "Transferencia Sede",
  salida_pos: "Salida POS",
  consumo_interno: "Consumo Interno",
  merma: "Merma",
  ajuste_fisico: "Conteo Físico",
  reverso: "Reverso 102",
};

function fmtUsd(val: string | number | null | undefined): string {
  const n = Number(val ?? 0);
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtBs(val: string | number | null | undefined): string {
  const n = Number(val ?? 0);
  return `Bs. ${n.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function MovimientosPage() {
  const { user, hasRole, hasPermission } = useAuth();
  const { sedes, sedeActivaId } = useSedeActiva();

  const puedeIngestaPOS = hasRole(ROLES_INGESTA_POS);
  const puedeCrearOp = hasPermission("movimientos", "crear") || hasRole(["gerente", "supervisor", "sistema"]);
  const puedeReversar = hasRole(["gerente", "sistema"]);
  const puedeConteo = hasRole(["supervisor", "gerente", "sistema"]);

  const [tab, setTab] = useState<TabKey>("documentos");
  const [cineId, setCineId] = useState<number | null>(null);

  const [resumen, setResumen] = useState<ResumenInventarioERP | null>(null);
  const [almacenes, setAlmacenes] = useState<Almacen[]>([]);
  const [documentos, setDocumentos] = useState<DocumentoInventario[]>([]);
  const [kardex, setKardex] = useState<KardexMovimiento[]>([]);
  const [existencias, setExistencias] = useState<StockAlmacenItem[]>([]);

  // Filtros
  const [filtroTipoDoc, setFiltroTipoDoc] = useState<TipoOperacionInventario | "">("");
  const [filtroEstadoDoc, setFiltroEstadoDoc] = useState<EstadoDocumentoInventario | "">("");
  const [busquedaDoc, setBusquedaDoc] = useState("");

  const [filtroAlmacenKardex, setFiltroAlmacenKardex] = useState<number | "">("");
  const [filtroCodKardex, setFiltroCodKardex] = useState("");
  const [busquedaKardex, setBusquedaKardex] = useState("");

  const [filtroAlmacenStock, setFiltroAlmacenStock] = useState<number | "">("");
  const [busquedaStock, setBusquedaStock] = useState("");
  const [soloBajoMinimo, setSoloBajoMinimo] = useState(false);

  // Conteo Físico
  const [conteoAlmacenId, setConteoAlmacenId] = useState<number | "">("");
  const [conteoItems, setConteoItems] = useState<StockAlmacenItem[]>([]);
  const [conteoCantidades, setConteoCantidades] = useState<Record<number, string>>({});
  const [conteoMotivo, setConteoMotivo] = useState("");
  const [conteoRef, setConteoRef] = useState("");
  const [aplicandoConteo, setAplicandoConteo] = useState(false);

  // Modales y estado
  const [modalNuevaOp, setModalNuevaOp] = useState(false);
  const [docRecibir, setDocRecibir] = useState<DocumentoInventario | null>(null);
  const [docReversar, setDocReversar] = useState<DocumentoInventario | null>(null);
  const [motivoReverso, setMotivoReverso] = useState("");
  const [procesandoAccion, setProcesandoAccion] = useState(false);
  const [modalPOSAbierto, setModalPOSAbierto] = useState(false);
  const [detalleModal, setDetalleModal] = useState<{
    documentoId: number | null;
    kardexFallback: KardexMovimiento | null;
    highlightMovimientoId?: number | null;
  } | null>(null);

  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    setCineId(sedeActivaId ?? null);
  }, [sedeActivaId]);

  const cargarTodo = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const [resErp, resAlm, resDocs] = await Promise.all([
        api.obtenerResumenInventarioErp(cineId),
        api.listarAlmacenes({ cineId: null, incluirTransito: true }),
        api.listarDocumentosInventario({
          cineId,
          tipoOperacion: filtroTipoDoc || null,
          estado: filtroEstadoDoc || null,
          q: busquedaDoc,
          limit: 60,
        }),
      ]);
      setResumen(resErp);
      setAlmacenes(resAlm);
      setDocumentos(resDocs.items);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCargando(false);
    }
  }, [cineId, filtroTipoDoc, filtroEstadoDoc, busquedaDoc]);

  useEffect(() => {
    void cargarTodo();
  }, [cargarTodo]);

  // Cargar Kardex cuando está en esa pestaña
  const cargarKardex = useCallback(async () => {
    try {
      const res = await api.listarKardexErp({
        cineId,
        almacenId: filtroAlmacenKardex ? Number(filtroAlmacenKardex) : null,
        codigoMovimiento: filtroCodKardex || null,
        q: busquedaKardex,
        limit: 100,
      });
      setKardex(res.items);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [cineId, filtroAlmacenKardex, filtroCodKardex, busquedaKardex]);

  useEffect(() => {
    if (tab === "kardex") void cargarKardex();
  }, [tab, cargarKardex]);

  // Cargar Existencias por Almacén cuando está en esa pestaña
  const cargarExistencias = useCallback(async () => {
    try {
      const res = await api.listarExistenciasAlmacen({
        cineId,
        almacenId: filtroAlmacenStock ? Number(filtroAlmacenStock) : null,
        q: busquedaStock,
        soloConStock: true,
        soloBajoMinimo,
        incluirTransito: true,
        limit: 150,
      });
      setExistencias(res.items);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [cineId, filtroAlmacenStock, busquedaStock, soloBajoMinimo]);

  useEffect(() => {
    if (tab === "almacenes") void cargarExistencias();
  }, [tab, cargarExistencias]);

  // Cargar existencias del almacén elegido para Conteo Físico
  useEffect(() => {
    if (tab !== "conteo" || !conteoAlmacenId) {
      setConteoItems([]);
      setConteoCantidades({});
      return;
    }
    api
      .listarExistenciasAlmacen({
        almacenId: Number(conteoAlmacenId),
        soloConStock: false,
        incluirTransito: false,
        limit: 250,
      })
      .then((res) => {
        setConteoItems(res.items);
        const init: Record<number, string> = {};
        for (const it of res.items) init[it.id] = String(it.cantidad_disponible);
        setConteoCantidades(init);
      })
      .catch((err) => setError(errorMessage(err)));
  }, [tab, conteoAlmacenId]);

  const almacenesVisibles = useMemo(() => {
    if (!cineId) return almacenes;
    return almacenes.filter((a) => a.cine_id === cineId || a.es_transito);
  }, [almacenes, cineId]);

  const almacenesPorSede = useMemo(() => {
    const transito = almacenesVisibles.find((a) => a.es_transito) ?? null;
    const grupos = new Map<string, { sedeNombre: string; cineId: number; items: Almacen[]; unidades: number; valorUsd: number }>();
    for (const a of almacenesVisibles) {
      if (a.es_transito || a.es_virtual) continue;
      const key = String(a.cine_id ?? 0);
      const curr = grupos.get(key) ?? {
        sedeNombre: a.sede_nombre ?? `Sede #${a.cine_id}`,
        cineId: a.cine_id ?? 0,
        items: [],
        unidades: 0,
        valorUsd: 0,
      };
      curr.items.push(a);
      curr.unidades += a.total_unidades;
      curr.valorUsd += Number(a.valor_usd ?? 0);
      grupos.set(key, curr);
    }
    const ordenTipo: Record<string, number> = { deposito: 1, carameleria: 2, cuarto_frio: 3 };
    const lista = Array.from(grupos.values()).sort((a, b) => a.sedeNombre.localeCompare(b.sedeNombre));
    for (const g of lista) {
      g.items.sort((a, b) => (ordenTipo[a.tipo] ?? 9) - (ordenTipo[b.tipo] ?? 9));
    }
    return { transito, sedes: lista };
  }, [almacenesVisibles]);

  const almacenesFisicosVisibles = useMemo(
    () => almacenesVisibles.filter((a) => !a.es_virtual && !a.es_transito && a.activo),
    [almacenesVisibles],
  );

  async function handleAbrirReciboPorId(docId: number) {
    try {
      const doc = await api.obtenerDocumentoInventario(docId);
      setDocRecibir(doc);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function handleValidarBorrador(doc: DocumentoInventario) {
    setProcesandoAccion(true);
    setError(null);
    try {
      const updated = await api.validarDocumentoInventario(doc.id);
      setAviso(
        updated.estado === "en_transito"
          ? `Documento ${updated.correlativo} despachado a Inventario en Tránsito.`
          : `Documento ${updated.correlativo} validado y contabilizado.`,
      );
      await cargarTodo();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setProcesandoAccion(false);
    }
  }

  async function handleConfirmarReverso() {
    if (!docReversar || motivoReverso.trim().length < 4) return;
    setProcesandoAccion(true);
    setError(null);
    try {
      const rev = await api.reversarDocumentoInventario(docReversar.id, motivoReverso.trim());
      setAviso(`Contra-asiento 102 generado (${rev.correlativo}). Stock restaurado con exactitud.`);
      setDocReversar(null);
      setMotivoReverso("");
      await cargarTodo();
      if (tab === "kardex") await cargarKardex();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setProcesandoAccion(false);
    }
  }

  async function handleAplicarConteo() {
    if (!conteoAlmacenId || conteoMotivo.trim().length < 4) {
      setError("Seleccione un almacén e indique el motivo del conteo físico (mínimo 4 caracteres).");
      return;
    }
    const lineas = conteoItems
      .map((it) => ({
        producto_id: it.producto_id,
        lote: it.lote,
        cantidad_contada: Math.max(0, Number(conteoCantidades[it.id] ?? it.cantidad_disponible)),
      }))
      .filter((l, idx) => l.cantidad_contada !== conteoItems[idx]!.cantidad_disponible);

    if (lineas.length === 0) {
      setAviso("No hay diferencias entre el conteo físico y el stock teórico. Inventario cuadrado al 100%.");
      return;
    }

    setAplicandoConteo(true);
    setError(null);
    try {
      const res = await api.aplicarConteoFisico({
        almacen_id: Number(conteoAlmacenId),
        referencia_externa: conteoRef.trim() || null,
        motivo: conteoMotivo.trim(),
        lineas,
      });
      setAviso(
        res.documento
          ? `Ajuste ${res.documento.correlativo} aplicado: ${res.items_con_diferencia} ítems ajustados (+${res.unidades_sobrantes} / -${res.unidades_faltantes} u., impacto ${fmtUsd(res.impacto_neto_usd)}).`
          : "Sin diferencias detectadas.",
      );
      setConteoMotivo("");
      setConteoRef("");
      await cargarTodo();
      // Refrescar tabla de conteo
      const refreshed = await api.listarExistenciasAlmacen({
        almacenId: Number(conteoAlmacenId),
        soloConStock: false,
        incluirTransito: false,
        limit: 250,
      });
      setConteoItems(refreshed.items);
      const nextMap: Record<number, string> = {};
      for (const it of refreshed.items) nextMap[it.id] = String(it.cantidad_disponible);
      setConteoCantidades(nextMap);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setAplicandoConteo(false);
    }
  }

  const diferenciasConteo = useMemo(() => {
    let itemsDiff = 0;
    let deltaU = 0;
    let deltaUsd = 0;
    for (const it of conteoItems) {
      const val = Number(conteoCantidades[it.id] ?? it.cantidad_disponible);
      const d = val - it.cantidad_disponible;
      if (d !== 0) {
        itemsDiff += 1;
        deltaU += d;
        deltaUsd += d * Number(it.costo_promedio_usd);
      }
    }
    return { itemsDiff, deltaU, deltaUsd };
  }, [conteoItems, conteoCantidades]);

  return (
    <div className="space-y-5">
      {/* Cabecera */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-subtle pb-4">
        <div>
          <h1 className="text-h1 text-heading">Inventario ERP · Almacenes y Tránsito</h1>
          <p className="mt-1 max-w-prose text-body text-muted">
            Control de doble partida por almacén, trazabilidad inmutable de saldos, valorización en tránsito y conteo físico.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filtrar por sede"
            value={cineId ?? ""}
            onChange={(e) => setCineId(e.target.value ? Number(e.target.value) : null)}
            className="login-input-themed h-9 rounded-sm border border-subtle bg-surface px-3 text-small font-medium text-heading focus:border-primary focus:outline-none"
          >
            <option value="">Todas las sedes ({sedes.length})</option>
            {sedes.map((s) => (
              <option key={s.id} value={s.id}>
                {s.nombre}
              </option>
            ))}
          </select>

          {puedeIngestaPOS && (
            <button
              type="button"
              onClick={() => setModalPOSAbierto(true)}
              className="press-tactile h-9 rounded-sm border border-subtle bg-surface px-3 text-small font-semibold text-heading hover:border-primary hover:text-primary-ink"
            >
              Sincronizar POS
            </button>
          )}

          {puedeCrearOp && (
            <button
              type="button"
              onClick={() => setModalNuevaOp(true)}
              className="press-tactile btn-primary-dark h-9 rounded-sm bg-primary px-4 text-small font-semibold text-inverse hover:bg-secondary"
            >
              + Nueva operación
            </button>
          )}
        </div>
      </div>

      {/* 4 Tarjetas KPI Valorizadas (Sedes + Tránsito = Total Empresa) */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div
          style={{ "--stagger-delay": "0ms" } as CSSProperties}
          className="panel-stagger rounded-md border border-subtle bg-surface px-4 py-3.5"
        >
          <p className="text-small text-muted">Disponible en Sedes</p>
          <p className="mt-1 text-h2 font-bold tabular-nums text-heading">
            {resumen ? <AnimatedNumber value={resumen.valor_sedes_usd} format="usd" duration={560} /> : "—"}
          </p>
          <p className="mt-0.5 text-small tabular-nums text-muted">
            {resumen ? (
              <>
                <AnimatedNumber value={resumen.total_unidades_sedes} format="int" duration={520} /> u. ·{" "}
                <AnimatedNumber value={resumen.valor_sedes_bs} format="bs" duration={560} />
              </>
            ) : (
              "Cargando…"
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setTab("transito")}
          style={{ "--stagger-delay": "45ms" } as CSSProperties}
          className={`panel-stagger press-tactile rounded-md border px-4 py-3.5 text-left ${
            resumen && resumen.total_unidades_transito > 0
              ? "border-warning/50 bg-warning/5"
              : "border-subtle bg-surface"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-small font-medium text-warning">Inventario en Tránsito</p>
            {resumen && resumen.documentos_en_transito > 0 && (
              <span className="rounded-sm bg-warning/15 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-warning">
                <AnimatedNumber value={resumen.documentos_en_transito} format="int" duration={450} /> en ruta
              </span>
            )}
          </div>
          <p className="mt-1 text-h2 font-bold tabular-nums text-heading">
            {resumen ? <AnimatedNumber value={resumen.valor_transito_usd} format="usd" duration={560} /> : "—"}
          </p>
          <p className="mt-0.5 text-small tabular-nums text-muted">
            {resumen ? (
              <>
                <AnimatedNumber value={resumen.total_unidades_transito} format="int" duration={520} /> u. ·{" "}
                <AnimatedNumber value={resumen.valor_transito_bs} format="bs" duration={560} />
              </>
            ) : (
              "Cargando…"
            )}
          </p>
        </button>

        <div
          style={{ "--stagger-delay": "90ms" } as CSSProperties}
          className="panel-stagger rounded-md border border-subtle bg-surface px-4 py-3.5"
        >
          <p className="text-small text-muted">Total Empresa (Sedes + Tránsito)</p>
          <p className="mt-1 text-h2 font-bold tabular-nums text-heading">
            {resumen ? <AnimatedNumber value={resumen.valor_total_empresa_usd} format="usd" duration={580} /> : "—"}
          </p>
          <p className="mt-0.5 text-small tabular-nums text-muted">
            {resumen ? (
              <>
                <AnimatedNumber value={resumen.total_unidades_empresa} format="int" duration={520} /> u. ·{" "}
                <AnimatedNumber value={resumen.valor_total_empresa_bs} format="bs" duration={580} />
              </>
            ) : (
              "Cargando…"
            )}
          </p>
        </div>

        <div
          style={{ "--stagger-delay": "135ms" } as CSSProperties}
          className="panel-stagger rounded-md border border-subtle bg-surface px-4 py-3.5"
        >
          <p className="text-small text-muted">Almacenes y Tasa BCV</p>
          <p className="mt-1 text-h2 font-bold tabular-nums text-heading">
            <AnimatedNumber value={almacenesFisicosVisibles.length} format="int" duration={480} /> físicos
          </p>
          <p className="mt-0.5 text-small tabular-nums text-muted">
            {resumen && Number(resumen.tasa_bcv) > 0
              ? `BCV: Bs. ${Number(resumen.tasa_bcv).toFixed(2)}/USD`
              : "Tasa BCV pendiente"}
          </p>
        </div>
      </div>

      {/* Alertas */}
      {error && (
        <div
          role="alert"
          className="reveal-panel flex items-center justify-between gap-3 rounded-r-sm border-l-4 border-danger bg-surface px-4 py-3 text-small font-medium text-danger"
        >
          <span>⚠ {error}</span>
          <button type="button" onClick={() => setError(null)} className="text-muted hover:text-heading">
            ✕
          </button>
        </div>
      )}
      {aviso && (
        <div
          role="status"
          className="reveal-panel flex items-center justify-between gap-3 rounded-r-sm border-l-4 border-success bg-surface px-4 py-3 text-small font-medium text-success"
        >
          <span>✓ {aviso}</span>
          <button type="button" onClick={() => setAviso(null)} className="text-muted hover:text-heading">
            ✕
          </button>
        </div>
      )}

      {/* Pestañas ERP */}
      <div className="flex flex-wrap items-center gap-1 border-b border-subtle">
        {(
          [
            { id: "documentos", label: `Documentos ERP (${documentos.length})` },
            {
              id: "transito",
              label: `En Tránsito (${resumen?.total_unidades_transito ?? 0} u.)`,
            },
            { id: "kardex", label: "Kardex Inmutable" },
            { id: "almacenes", label: `Almacenes y Existencias` },
            ...(puedeConteo ? [{ id: "conteo" as TabKey, label: "Conteo Físico (701/702)" }] : []),
          ] as { id: TabKey; label: string }[]
        ).map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`press-tactile border-b-2 px-4 py-2.5 text-small font-semibold ${
                active
                  ? "border-primary text-primary-ink"
                  : "border-transparent text-muted hover:text-heading"
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: DOCUMENTOS ERP */}
      {tab === "documentos" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={filtroTipoDoc}
                onChange={(e) => setFiltroTipoDoc(e.target.value as TipoOperacionInventario | "")}
                className="login-input-themed h-9 rounded-sm border border-subtle bg-surface px-3 text-small text-heading"
              >
                <option value="">Todos los tipos</option>
                <option value="recepcion">101 · Recepción</option>
                <option value="traslado_interno">311/313 · Traslado Interno</option>
                <option value="transferencia_sede">303 · Transferencia Sede</option>
                <option value="salida_pos">261 · Salida POS</option>
                <option value="consumo_interno">201 · Consumo Interno</option>
                <option value="merma">551 · Merma</option>
                <option value="ajuste_fisico">701/702 · Conteo Físico</option>
                <option value="reverso">102 · Reverso</option>
              </select>

              <select
                value={filtroEstadoDoc}
                onChange={(e) => setFiltroEstadoDoc(e.target.value as EstadoDocumentoInventario | "")}
                className="login-input-themed h-9 rounded-sm border border-subtle bg-surface px-3 text-small text-heading"
              >
                <option value="">Todos los estados</option>
                <option value="en_transito">En Tránsito</option>
                <option value="validado">Validado</option>
                <option value="borrador">Borrador</option>
                <option value="reversado">Reversado</option>
              </select>

              <input
                type="search"
                value={busquedaDoc}
                onChange={(e) => setBusquedaDoc(e.target.value)}
                placeholder="Buscar correlativo, guía o motivo…"
                className="login-input-themed h-9 w-60 rounded-sm border border-subtle bg-surface px-3 text-small text-heading placeholder:text-muted"
              />
            </div>
          </div>

          <div className="overflow-x-auto rounded-md border border-subtle bg-surface">
            <table className="w-full text-left text-small">
              <thead className="border-b border-subtle bg-page text-[11px] font-semibold uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-4 py-3">Documento / Código</th>
                  <th className="px-4 py-3">Tipo</th>
                  <th className="px-4 py-3">Origen → Destino</th>
                  <th className="px-4 py-3 text-right">Unidades</th>
                  <th className="px-4 py-3 text-right">Valor USD</th>
                  <th className="px-4 py-3 text-center">Estado</th>
                  <th className="px-4 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle">
                {cargando ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-muted">
                      Cargando documentos…
                    </td>
                  </tr>
                ) : documentos.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-muted">
                      No hay documentos registrados. Use <strong>+ Nueva operación</strong> para crear una recepción, traslado o transferencia.
                    </td>
                  </tr>
                ) : (
                  documentos.map((doc) => {
                    const est = ESTADO_BADGE[doc.estado];
                    return (
                      <tr
                        key={doc.id}
                        role="button"
                        tabIndex={0}
                        title="Click para ver el detalle completo del documento"
                        onClick={() => setDetalleModal({ documentoId: doc.id, kardexFallback: null })}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setDetalleModal({ documentoId: doc.id, kardexFallback: null });
                          }
                        }}
                        className="group cursor-pointer transition-colors hover:bg-page/70 focus-visible:bg-page/80 focus-visible:outline-none"
                      >
                        <td className="px-4 py-3">
                          <p className="font-mono font-semibold text-heading group-hover:text-primary-ink group-hover:underline">
                            {doc.correlativo}
                          </p>
                          <p className="text-[11px] text-muted">
                            Cód. {doc.codigo_sap} · {formatFecha(doc.created_at)}
                            {doc.referencia_externa ? ` · Ref: ${doc.referencia_externa}` : ""}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-heading">
                          {TIPO_OP_LABEL[doc.tipo_operacion]}
                          <p className="text-[11px] text-muted">{doc.lineas.length} línea(s)</p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="text-body">{doc.almacen_origen_nombre}</p>
                          <p className="text-[11px] font-medium text-heading">→ {doc.almacen_destino_nombre}</p>
                        </td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums text-heading">
                          {doc.total_unidades.toLocaleString("es-VE")}
                          {doc.unidades_pendientes_transito > 0 && (
                            <p className="text-[11px] font-semibold text-warning">
                              {doc.unidades_pendientes_transito} en tránsito
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums text-heading">
                          {fmtUsd(doc.valor_total_usd)}
                          <p className="text-[11px] font-normal text-muted">{fmtBs(doc.valor_total_bs)}</p>
                        </td>
                        <td className="px-4 py-3 text-center">
                          <span className={`inline-block rounded-sm border px-2 py-0.5 text-[11px] font-semibold ${est.cls}`}>
                            {est.label}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setDetalleModal({ documentoId: doc.id, kardexFallback: null })}
                              className="press-tactile rounded-sm border border-subtle bg-surface px-2.5 py-1 text-[11px] font-semibold text-heading hover:border-primary hover:text-primary-ink"
                            >
                              Detalle
                            </button>
                            {doc.estado === "borrador" && puedeCrearOp && (
                              <button
                                type="button"
                                disabled={procesandoAccion}
                                onClick={() => void handleValidarBorrador(doc)}
                                className="press-tactile rounded-sm bg-primary px-2.5 py-1 text-[11px] font-semibold text-inverse hover:bg-secondary"
                              >
                                Validar
                              </button>
                            )}
                            {doc.estado === "en_transito" && puedeCrearOp && (
                              <button
                                type="button"
                                onClick={() => setDocRecibir(doc)}
                                className="press-tactile rounded-sm bg-primary px-2.5 py-1 text-[11px] font-semibold text-inverse hover:bg-secondary"
                              >
                                Recibir
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                void api.descargarReporte(
                                  `/reportes/documentos/${doc.id}`,
                                  "pdf",
                                  {},
                                  `acta_${doc.correlativo}`,
                                )
                              }
                              className="press-tactile rounded-sm border border-subtle bg-surface px-2.5 py-1 text-[11px] font-semibold text-heading hover:border-primary"
                            >
                              Acta PDF
                            </button>
                            {puedeReversar &&
                              (doc.estado === "validado" || doc.estado === "en_transito") &&
                              doc.tipo_operacion !== "reverso" && (
                                <button
                                  type="button"
                                  onClick={() => setDocReversar(doc)}
                                  className="press-tactile rounded-sm border border-danger/40 px-2.5 py-1 text-[11px] font-semibold text-danger hover:bg-danger/10"
                                >
                                  Reversar 102
                                </button>
                              )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: CONTROL Y VALORIZACIÓN DE INVENTARIO EN TRÁNSITO */}
      {tab === "transito" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-body font-semibold text-heading">
                Mercancía en custodia de tránsito (TRN-CIRCUITO)
              </h2>
              <p className="text-small text-muted">
                Despachos descontados del almacén origen y aún pendientes de verificación física en destino.
              </p>
            </div>
            <ExportarReporteButtons
              path="/reportes/transito"
              params={{ cine_id: cineId }}
              fallbackName="inventario_transito"
              onError={(m) => setError(m)}
            />
          </div>

          <div className="overflow-x-auto rounded-md border border-subtle bg-surface">
            <table className="w-full text-left text-small">
              <thead className="border-b border-subtle bg-page text-[11px] font-semibold uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-4 py-3">Guía / Doc.</th>
                  <th className="px-4 py-3">Producto / Lote</th>
                  <th className="px-4 py-3">Ruta (Origen → Destino)</th>
                  <th className="px-4 py-3 text-right">Env. / Rec. / Pend.</th>
                  <th className="px-4 py-3 text-right">Valor en Tránsito</th>
                  <th className="px-4 py-3 text-right">Tiempo</th>
                  <th className="px-4 py-3 text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle">
                {!resumen || resumen.items_en_transito.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-muted">
                      No hay inventario en tránsito en este momento. Todo el stock está conciliado en almacenes físicos.
                    </td>
                  </tr>
                ) : (
                  resumen.items_en_transito.map((it) => (
                    <tr
                      key={it.linea_id}
                      role="button"
                      tabIndex={0}
                      title="Click para ver el detalle completo del despacho en tránsito"
                      onClick={() => setDetalleModal({ documentoId: it.documento_id, kardexFallback: null })}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setDetalleModal({ documentoId: it.documento_id, kardexFallback: null });
                        }
                      }}
                      className="group cursor-pointer transition-colors hover:bg-page/70 focus-visible:bg-page/80 focus-visible:outline-none"
                    >
                      <td className="px-4 py-3">
                        <p className="font-mono font-semibold text-heading group-hover:text-primary-ink group-hover:underline">
                          {it.correlativo}
                        </p>
                        {it.referencia_externa && (
                          <p className="text-[11px] text-muted">Ref: {it.referencia_externa}</p>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-heading">{it.producto_nombre}</p>
                        <p className="text-[11px] text-muted">Lote {it.lote}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-body">{it.almacen_origen_nombre}</p>
                        <p className="text-[11px] font-semibold text-heading">→ {it.almacen_destino_nombre}</p>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        <span className="text-muted">{it.cantidad_enviada}</span> /{" "}
                        <span className="text-success">{it.cantidad_recibida}</span> /{" "}
                        <strong className="text-warning">{it.cantidad_pendiente}</strong>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        <p className="font-semibold text-heading">{fmtUsd(it.valor_pendiente_usd)}</p>
                        <p className="text-[11px] text-muted">{fmtBs(it.valor_pendiente_bs)}</p>
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums text-warning">
                        {it.horas_en_transito.toFixed(1)} h
                      </td>
                      <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setDetalleModal({ documentoId: it.documento_id, kardexFallback: null })}
                            className="press-tactile rounded-sm border border-subtle bg-surface px-2.5 py-1 text-[11px] font-semibold text-heading hover:border-primary hover:text-primary-ink"
                          >
                            Detalle
                          </button>
                          {puedeCrearOp && (
                            <button
                              type="button"
                              onClick={() => void handleAbrirReciboPorId(it.documento_id)}
                              className="press-tactile rounded-sm bg-primary px-3 py-1 text-[11px] font-semibold text-inverse hover:bg-secondary"
                            >
                              Confirmar recepción
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: KARDEX INMUTABLE DE DOBLE PARTIDA */}
      {tab === "kardex" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={filtroAlmacenKardex}
                onChange={(e) => setFiltroAlmacenKardex(e.target.value ? Number(e.target.value) : "")}
                className="login-input-themed h-9 rounded-sm border border-subtle bg-surface px-3 text-small text-heading"
              >
                <option value="">Todos los almacenes</option>
                {almacenesVisibles.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.codigo} · {a.nombre}
                  </option>
                ))}
              </select>

              <select
                value={filtroCodKardex}
                onChange={(e) => setFiltroCodKardex(e.target.value)}
                className="login-input-themed h-9 rounded-sm border border-subtle bg-surface px-3 text-small text-heading"
              >
                <option value="">Todos los códigos SAP</option>
                <option value="101">101 · Recepción</option>
                <option value="311">311 · Traslado directo</option>
                <option value="313">313 · Despacho interno tránsito</option>
                <option value="315">315 · Recepción interna tránsito</option>
                <option value="303">303 · Despacho inter-sede</option>
                <option value="305">305 · Recepción inter-sede</option>
                <option value="261">261 · Salida POS</option>
                <option value="201">201 · Consumo interno</option>
                <option value="551">551 · Merma</option>
                <option value="701">701 · Ajuste sobrante</option>
                <option value="702">702 · Ajuste faltante</option>
                <option value="102">102 · Reverso</option>
              </select>

              <input
                type="search"
                value={busquedaKardex}
                onChange={(e) => setBusquedaKardex(e.target.value)}
                placeholder="Buscar producto, lote o ref…"
                className="login-input-themed h-9 w-56 rounded-sm border border-subtle bg-surface px-3 text-small text-heading placeholder:text-muted"
              />
            </div>

            <ExportarReporteButtons
              path="/reportes/kardex"
              params={{
                cine_id: cineId,
                almacen_id: filtroAlmacenKardex || undefined,
                codigo_movimiento: filtroCodKardex || undefined,
                q: busquedaKardex || undefined,
              }}
              fallbackName="kardex_erp"
              onError={(m) => setError(m)}
            />
          </div>

          <div className="overflow-x-auto rounded-md border border-subtle bg-surface">
            <table className="w-full text-left text-small">
              <thead className="border-b border-subtle bg-page text-[11px] font-semibold uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-3.5 py-3">Fecha / Doc.</th>
                  <th className="px-3.5 py-3 text-center">Cód.</th>
                  <th className="px-3.5 py-3">Producto / Lote</th>
                  <th className="px-3.5 py-3">Origen (Saldo)</th>
                  <th className="px-3.5 py-3">Destino (Saldo)</th>
                  <th className="px-3.5 py-3 text-right">Cant.</th>
                  <th className="px-3.5 py-3 text-right">Valor USD</th>
                  <th className="px-3.5 py-3">Usuario</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle">
                {kardex.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-muted">
                      Sin asientos en el Kardex para los filtros aplicados.
                    </td>
                  </tr>
                ) : (
                  kardex.map((m) => (
                    <tr
                      key={m.id}
                      role="button"
                      tabIndex={0}
                      title="Click para ver el detalle del asiento y documento asociado"
                      onClick={() =>
                        setDetalleModal({
                          documentoId: m.documento_id,
                          kardexFallback: m,
                          highlightMovimientoId: m.id,
                        })
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setDetalleModal({
                            documentoId: m.documento_id,
                            kardexFallback: m,
                            highlightMovimientoId: m.id,
                          });
                        }
                      }}
                      className="group cursor-pointer transition-colors hover:bg-page/70 focus-visible:bg-page/80 focus-visible:outline-none"
                    >
                      <td className="px-3.5 py-2.5">
                        <p className="font-mono text-[12px] font-semibold text-heading group-hover:text-primary-ink group-hover:underline">
                          {m.documento_correlativo ?? `MOV-${String(m.id).padStart(5, "0")}`}
                        </p>
                        <p className="text-[11px] tabular-nums text-muted">{formatFecha(m.created_at)}</p>
                      </td>
                      <td className="px-3.5 py-2.5 text-center">
                        <span className="rounded-sm border border-subtle bg-page px-1.5 py-0.5 font-mono text-[11px] font-semibold text-heading">
                          {m.codigo_movimiento ?? m.tipo.toUpperCase()}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5">
                        <p className="font-semibold text-heading">{m.producto_nombre}</p>
                        <p className="text-[11px] text-muted">Lote {m.lote}</p>
                      </td>
                      <td className="px-3.5 py-2.5">
                        <p className="text-body">{m.almacen_origen_nombre ?? "—"}</p>
                        {m.stock_origen_antes !== null && (
                          <p className="font-mono text-[11px] tabular-nums text-muted">
                            {m.stock_origen_antes} → {m.stock_origen_despues}
                          </p>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <p className="text-body">{m.almacen_destino_nombre ?? "—"}</p>
                        {m.stock_destino_antes !== null && (
                          <p className="font-mono text-[11px] tabular-nums text-success">
                            {m.stock_destino_antes} → {m.stock_destino_despues}
                          </p>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-semibold tabular-nums text-heading">
                        {m.cantidad}
                      </td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums text-heading">
                        {m.valor_total_usd ? fmtUsd(m.valor_total_usd) : "—"}
                      </td>
                      <td className="px-3.5 py-2.5 text-muted">{m.empleado_nombre}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: ALMACENES (SOLO LECTURA PARA GERENTE/OPERACIÓN) Y EXISTENCIAS */}
      {tab === "almacenes" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-small text-muted">
              Almacenes configurados por sede.{" "}
              <span className="font-medium text-heading">
                La creación, edición o desactivación de almacenes está reservada exclusivamente al Superusuario / Base de Datos.
              </span>
            </p>
            {user?.rol === "sistema" && (
              <span className="rounded-sm border border-primary/40 bg-primary/10 px-2.5 py-1 text-[11px] font-semibold text-primary-ink">
                Modo Superusuario (API /v1/inventario/almacenes habilitada)
              </span>
            )}
          </div>

          {/* Banda global de Tránsito */}
          {almacenesPorSede.transito && (() => {
            const trn = almacenesPorSede.transito;
            const selected = filtroAlmacenStock === trn.id;
            return (
              <button
                type="button"
                onClick={() => setFiltroAlmacenStock(selected ? "" : trn.id)}
                className={`press-tactile flex w-full flex-wrap items-center justify-between gap-3 rounded-md border px-4 py-3 text-left ${
                  selected
                    ? "border-primary bg-primary/5"
                    : "border-warning/40 bg-warning/5 hover:border-warning"
                }`}
              >
                <div className="flex items-center gap-3">
                  <span className="rounded-sm border border-warning/40 bg-warning/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-warning">
                    {trn.codigo}
                  </span>
                  <div>
                    <p className="text-small font-semibold text-heading">{trn.nombre}</p>
                    <p className="text-[11px] text-muted">
                      Custodia temporal de traslados y transferencias entre sedes pendientes de recepción
                    </p>
                  </div>
                </div>
                <div className="flex items-baseline gap-4 tabular-nums">
                  <span className="text-body font-bold text-heading">
                    {trn.total_unidades.toLocaleString("es-VE")} u.
                  </span>
                  <span className="text-small font-semibold text-warning">{fmtUsd(trn.valor_usd)}</span>
                </div>
              </button>
            );
          })()}

          {/* Todas las sedes (sin recorte), cada una con su Depósito Principal, Barra Caramelería y Cuarto Frío */}
          <div className="sidebar-scroll max-h-[460px] space-y-3 overflow-y-auto pr-1">
            {almacenesPorSede.sedes.map((grupo) => (
              <div key={grupo.cineId} className="rounded-md border border-subtle bg-surface p-3.5">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-subtle pb-2">
                  <div className="flex items-center gap-2">
                    <h3 className="text-small font-bold text-heading">{grupo.sedeNombre}</h3>
                    <span className="text-[11px] text-muted">
                      · {grupo.items.length} almacenes
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-small tabular-nums">
                    <span className="font-semibold text-heading">
                      {grupo.unidades.toLocaleString("es-VE")} u.
                    </span>
                    <span className="font-semibold text-primary-ink">{fmtUsd(grupo.valorUsd)}</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  {grupo.items.map((a) => {
                    const selected = filtroAlmacenStock === a.id;
                    return (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => setFiltroAlmacenStock(selected ? "" : a.id)}
                        className={`press-tactile rounded-sm border p-3 text-left ${
                          selected
                            ? "border-primary bg-primary/5"
                            : "border-subtle bg-page/60 hover:border-primary/60"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] font-semibold text-muted">{a.codigo}</span>
                          <span className="rounded-sm border border-subtle bg-surface px-1.5 py-0.5 text-[10px] font-semibold uppercase text-muted">
                            {a.tipo.replace("_", " ")}
                          </span>
                        </div>
                        <p className="mt-1 truncate text-small font-semibold text-heading" title={a.nombre}>
                          {a.tipo === "deposito"
                            ? "Depósito Principal"
                            : a.tipo === "carameleria"
                              ? "Barra Caramelería"
                              : a.tipo === "cuarto_frio"
                                ? "Cuarto Frío"
                                : a.nombre}
                        </p>
                        <div className="mt-1.5 flex items-baseline justify-between gap-2 tabular-nums">
                          <span className="text-body font-bold text-heading">
                            {a.total_unidades.toLocaleString("es-VE")} u.
                          </span>
                          <span className="text-small font-semibold text-primary-ink">{fmtUsd(a.valor_usd)}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={filtroAlmacenStock}
              onChange={(e) => setFiltroAlmacenStock(e.target.value ? Number(e.target.value) : "")}
              className="login-input-themed h-9 rounded-sm border border-subtle bg-surface px-3 text-small text-heading"
            >
              <option value="">Todos los almacenes</option>
              {almacenesVisibles.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.codigo} · {a.nombre}
                </option>
              ))}
            </select>

            <input
              type="search"
              value={busquedaStock}
              onChange={(e) => setBusquedaStock(e.target.value)}
              placeholder="Buscar producto o lote…"
              className="login-input-themed h-9 w-60 rounded-sm border border-subtle bg-surface px-3 text-small text-heading placeholder:text-muted"
            />

            <label className="flex items-center gap-2 text-small text-body">
              <input
                type="checkbox"
                checked={soloBajoMinimo}
                onChange={(e) => setSoloBajoMinimo(e.target.checked)}
                className="h-4 w-4 accent-primary"
              />
              Solo bajo mínimo
            </label>
          </div>

          <div className="overflow-x-auto rounded-md border border-subtle bg-surface">
            <table className="w-full text-left text-small">
              <thead className="border-b border-subtle bg-page text-[11px] font-semibold uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-4 py-3">Almacén</th>
                  <th className="px-4 py-3">Producto / Categoría</th>
                  <th className="px-4 py-3 text-center">Lote / Venc.</th>
                  <th className="px-4 py-3 text-right">Disponible</th>
                  <th className="px-4 py-3 text-right">Mínimo</th>
                  <th className="px-4 py-3 text-right">Costo Prom. USD</th>
                  <th className="px-4 py-3 text-right">Valor Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle">
                {existencias.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-muted">
                      Sin existencias para los filtros seleccionados.
                    </td>
                  </tr>
                ) : (
                  existencias.map((s) => (
                    <tr key={s.id} className="hover:bg-page/60">
                      <td className="px-4 py-2.5">
                        <p className="font-semibold text-heading">{s.almacen_nombre}</p>
                        <p className="font-mono text-[11px] text-muted">{s.almacen_codigo}</p>
                      </td>
                      <td className="px-4 py-2.5">
                        <p className="font-semibold text-heading">{s.producto_nombre}</p>
                        <p className="text-[11px] capitalize text-muted">{s.categoria}</p>
                      </td>
                      <td className="px-4 py-2.5 text-center">
                        <span className="font-mono text-[11px] text-heading">{s.lote}</span>
                        {s.fecha_vencimiento && (
                          <p className="text-[11px] text-muted">{s.fecha_vencimiento}</p>
                        )}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-bold tabular-nums ${
                          s.cantidad_disponible <= s.stock_minimo ? "text-danger" : "text-heading"
                        }`}
                      >
                        {s.cantidad_disponible.toLocaleString("es-VE")}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-muted">
                        {s.stock_minimo.toLocaleString("es-VE")}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-body">
                        {fmtUsd(s.costo_promedio_usd)}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        <p className="font-semibold text-heading">{fmtUsd(s.valor_total_usd)}</p>
                        <p className="text-[11px] text-muted">{fmtBs(s.valor_total_bs)}</p>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: CONTEO FÍSICO (AJUSTE 701/702) */}
      {tab === "conteo" && puedeConteo && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 rounded-md border border-subtle bg-surface p-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">Almacén a auditar</label>
              <select
                value={conteoAlmacenId}
                onChange={(e) => setConteoAlmacenId(e.target.value ? Number(e.target.value) : "")}
                className="login-input-themed h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-small text-heading"
              >
                <option value="">Seleccione almacén físico…</option>
                {almacenesFisicosVisibles.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.codigo} · {a.nombre}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">Referencia / Acta física</label>
              <input
                type="text"
                value={conteoRef}
                onChange={(e) => setConteoRef(e.target.value)}
                placeholder="Ej. INV-SEM-50"
                className="login-input-themed h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-small text-heading"
              />
            </div>
            <div>
              <label className="mb-1 block text-small font-semibold text-heading">
                Motivo del conteo <span className="text-danger">*</span>
              </label>
              <input
                type="text"
                value={conteoMotivo}
                onChange={(e) => setConteoMotivo(e.target.value)}
                placeholder="Ej. Conteo físico semanal de cierre"
                className="login-input-themed h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-small text-heading"
              />
            </div>
          </div>

          {conteoAlmacenId !== "" && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-subtle bg-page px-4 py-3 text-small">
                <div className="flex flex-wrap items-center gap-4 tabular-nums">
                  <span>
                    Ítems con diferencia: <strong className="text-heading">{diferenciasConteo.itemsDiff}</strong>
                  </span>
                  <span>
                    Variación neta:{" "}
                    <strong className={diferenciasConteo.deltaU < 0 ? "text-danger" : "text-success"}>
                      {diferenciasConteo.deltaU > 0 ? `+${diferenciasConteo.deltaU}` : diferenciasConteo.deltaU} u.
                    </strong>
                  </span>
                  <span>
                    Impacto valorizado:{" "}
                    <strong className={diferenciasConteo.deltaUsd < 0 ? "text-danger" : "text-success"}>
                      {fmtUsd(diferenciasConteo.deltaUsd)}
                    </strong>
                  </span>
                </div>

                <button
                  type="button"
                  disabled={aplicandoConteo || diferenciasConteo.itemsDiff === 0}
                  onClick={() => void handleAplicarConteo()}
                  className="press-tactile btn-primary-dark h-9 rounded-sm bg-primary px-4 text-small font-semibold text-inverse hover:bg-secondary disabled:opacity-50"
                >
                  {aplicandoConteo ? "Aplicando ajuste…" : "Aplicar ajuste 701/702"}
                </button>
              </div>

              <div className="overflow-x-auto rounded-md border border-subtle bg-surface">
                <table className="w-full text-left text-small">
                  <thead className="border-b border-subtle bg-page text-[11px] font-semibold uppercase tracking-wide text-muted">
                    <tr>
                      <th className="px-4 py-3">Producto / Lote</th>
                      <th className="px-4 py-3 text-right">Stock teórico</th>
                      <th className="px-4 py-3 text-right">Conteo físico</th>
                      <th className="px-4 py-3 text-right">Diferencia</th>
                      <th className="px-4 py-3 text-right">Impacto USD</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-subtle">
                    {conteoItems.map((it) => {
                      const contado = Number(conteoCantidades[it.id] ?? it.cantidad_disponible);
                      const diff = contado - it.cantidad_disponible;
                      const imp = diff * Number(it.costo_promedio_usd);
                      return (
                        <tr key={it.id} className={diff !== 0 ? "bg-warning/5" : ""}>
                          <td className="px-4 py-2.5">
                            <p className="font-semibold text-heading">{it.producto_nombre}</p>
                            <p className="text-[11px] text-muted">Lote {it.lote}</p>
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-muted">
                            {it.cantidad_disponible}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <input
                              type="number"
                              min={0}
                              value={conteoCantidades[it.id] ?? String(it.cantidad_disponible)}
                              onChange={(e) =>
                                setConteoCantidades((prev) => ({ ...prev, [it.id]: e.target.value }))
                              }
                              className="login-input-themed h-8 w-24 rounded-sm border border-subtle bg-surface px-2 text-right tabular-nums text-heading"
                            />
                          </td>
                          <td
                            className={`px-4 py-2.5 text-right font-semibold tabular-nums ${
                              diff < 0 ? "text-danger" : diff > 0 ? "text-success" : "text-muted"
                            }`}
                          >
                            {diff > 0 ? `+${diff}` : diff}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-heading">
                            {diff !== 0 ? fmtUsd(imp) : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* Modal Nueva Operación */}
      <OperacionInventarioModal
        open={modalNuevaOp}
        almacenes={almacenes}
        sedeActivaId={cineId}
        onClose={() => setModalNuevaOp(false)}
        onSuccess={(doc) => {
          setAviso(
            doc.estado === "en_transito"
              ? `Despacho ${doc.correlativo} registrado en Inventario en Tránsito (${doc.total_unidades} u. · ${fmtUsd(doc.valor_total_usd)}).`
              : `Documento ${doc.correlativo} contabilizado correctamente (${doc.total_unidades} u.).`,
          );
          void cargarTodo();
          if (doc.estado === "en_transito") setTab("transito");
        }}
      />

      {/* Modal Recepción de Tránsito */}
      <RecibirTransitoModal
        documento={docRecibir}
        onClose={() => setDocRecibir(null)}
        onSuccess={(doc) => {
          setAviso(
            doc.estado === "validado"
              ? `Recepción completada para ${doc.correlativo}. Inventario conciliado en almacén destino.`
              : `Recepción parcial registrada para ${doc.correlativo}. Quedan ${doc.unidades_pendientes_transito} u. en tránsito.`,
          );
          void cargarTodo();
        }}
      />

      {/* Modal Reverso 102 */}
      {docReversar && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-overlay p-4"
        >
          <div className="reveal-panel w-full max-w-md rounded-md border border-subtle bg-surface p-5">
            <h2 className="text-h2 text-heading">Reversar documento {docReversar.correlativo}</h2>
            <p className="mt-1.5 text-small text-muted">
              Los asientos de inventario son inmutables. Se generará un contra-asiento <strong>código 102</strong>{" "}
              que revertirá el stock exacto.
            </p>
            <div className="mt-4">
              <label className="mb-1 block text-small font-semibold text-heading">
                Motivo del reverso <span className="text-danger">*</span>
              </label>
              <input
                type="text"
                value={motivoReverso}
                onChange={(e) => setMotivoReverso(e.target.value)}
                placeholder="Ej. Error en almacén destino seleccionado"
                className="login-input-themed h-10 w-full rounded-sm border border-subtle bg-surface px-3 text-small text-heading"
              />
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setDocReversar(null);
                  setMotivoReverso("");
                }}
                className="press-tactile h-9 rounded-sm border border-subtle bg-surface px-4 text-small font-semibold text-heading"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={procesandoAccion || motivoReverso.trim().length < 4}
                onClick={() => void handleConfirmarReverso()}
                className="press-tactile h-9 rounded-sm bg-danger px-4 text-small font-semibold text-inverse disabled:opacity-50"
              >
                {procesandoAccion ? "Reversando…" : "Confirmar Reverso 102"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Detalle de Documento ERP / Asiento Kardex */}
      <DetalleDocumentoErpModal
        open={detalleModal !== null}
        documentoId={detalleModal?.documentoId ?? null}
        kardexFallback={detalleModal?.kardexFallback ?? null}
        highlightMovimientoId={detalleModal?.highlightMovimientoId ?? null}
        puedeOperar={puedeCrearOp}
        puedeReversar={puedeReversar}
        onClose={() => setDetalleModal(null)}
        onValidar={(doc) => {
          setDetalleModal(null);
          void handleValidarBorrador(doc);
        }}
        onRecibir={(doc) => {
          setDetalleModal(null);
          setDocRecibir(doc);
        }}
        onReversar={(doc) => {
          setDetalleModal(null);
          setDocReversar(doc);
        }}
      />

      {puedeIngestaPOS && (
        <ModalIngestaPOS open={modalPOSAbierto} onClose={() => setModalPOSAbierto(false)} />
      )}
    </div>
  );
}
