"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { CombosBomPanel } from "@/components/CombosBomPanel";
import { ModalCrearProducto } from "@/components/ModalCrearProducto";
import { ESTADO_STOCK_META, ModalDetalleProducto } from "@/components/ModalDetalleProducto";
import { ModalEditarProducto } from "@/components/ModalEditarProducto";
import { PageHeader, SegmentedTabs } from "@/components/ModuloUI";
import { OperacionInventarioModal } from "@/components/OperacionInventarioModal";
import { ExportarReporteButtons } from "@/components/ExportarReporteButtons";
import { useAuth } from "@/context/AuthContext";
import { useSedeActiva } from "@/context/SedeContext";
import { api, errorMessage } from "@/lib/api";
import {
  CATEGORIA_LABEL,
  formatBolivares,
  formatMoneda,
  ROLES_CRUD_PRODUCTO,
  ROLES_REGISTRAR_MOVIMIENTO,
} from "@/lib/format";
import type {
  Almacen,
  CategoriaProducto,
  DocumentoInventario,
  EstadoStock,
  Producto,
  ProductoConsolidado,
  ProductoConsolidadoResponse,
  Sede,
  TasaBcv,
  TipoOperacionInventario,
} from "@/types";

const OPCIONES_CATEGORIA: { valor: CategoriaProducto | ""; etiqueta: string }[] = [
  { valor: "", etiqueta: "Todas las categorías" },
  { valor: "combo", etiqueta: CATEGORIA_LABEL.combo },
  { valor: "cotufas", etiqueta: CATEGORIA_LABEL.cotufas },
  { valor: "bebida", etiqueta: CATEGORIA_LABEL.bebida },
  { valor: "golosina", etiqueta: CATEGORIA_LABEL.golosina },
  { valor: "salado", etiqueta: CATEGORIA_LABEL.salado },
  { valor: "comida", etiqueta: CATEGORIA_LABEL.comida },
];

export default function ProductosPage() {
  const { user, hasRole } = useAuth();
  const { sedeActivaId, setSedeActivaId } = useSedeActiva();
  const puedeCrud = hasRole(ROLES_CRUD_PRODUCTO);
  const puedeRegistrarMovimiento = hasRole(ROLES_REGISTRAR_MOVIMIENTO);

  const [vistaCarameleria, setVistaCarameleria] = useState<"catalogo" | "combos">("catalogo");
  const [sedes, setSedes] = useState<Sede[]>([]);
  const [tasaBcv, setTasaBcv] = useState<TasaBcv | null>(null);
  const cineId = sedeActivaId ?? null;
  const [categoria, setCategoria] = useState<CategoriaProducto | null>(null);
  const [estadoStock, setEstadoStock] = useState<EstadoStock | "">("");
  const [busqueda, setBusqueda] = useState("");
  const [busquedaDebounced, setBusquedaDebounced] = useState("");
  const [soloBajoStock, setSoloBajoStock] = useState(false);

  const [consolidado, setConsolidado] = useState<ProductoConsolidadoResponse | null>(null);
  const [almacenes, setAlmacenes] = useState<Almacen[]>([]);

  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const [modalCrearAbierto, setModalCrearAbierto] = useState(false);
  const [detalleClave, setDetalleClave] = useState<string | null>(null);
  const [productoEditar, setProductoEditar] = useState<Producto | null>(null);
  const [opErpCtx, setOpErpCtx] = useState<{
    producto: Producto;
    tipo: TipoOperacionInventario;
  } | null>(null);
  const [pagina, setPagina] = useState(1);
  const [porPagina, setPorPagina] = useState(20);
  const tablaRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const paramCine = Number(params.get("cine_id"));
    if (Number.isInteger(paramCine) && paramCine > 0) {
      setSedeActivaId(paramCine);
    }
    if (params.get("bajo_stock") === "1") {
      setSoloBajoStock(true);
    }
    const paramQ = params.get("q");
    if (paramQ) {
      setBusqueda(paramQ);
      setBusquedaDebounced(paramQ.trim());
    }
  }, [setSedeActivaId]);

  useEffect(() => {
    const t = setTimeout(() => setBusquedaDebounced(busqueda.trim()), 250);
    return () => clearTimeout(t);
  }, [busqueda]);

  useEffect(() => {
    Promise.all([
      api.getSedes().then((res) => setSedes(res.items)),
      api
        .getTasaBcv()
        .then((res) => setTasaBcv(res))
        .catch(() => null),
    ]).catch(() => {});
  }, []);

  useEffect(() => {
    if (!puedeRegistrarMovimiento) return;
    api
      .listarAlmacenes({ incluirTransito: false })
      .then((res) => setAlmacenes(res))
      .catch(() => {});
  }, [puedeRegistrarMovimiento]);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const res = await api.getProductosConsolidados({
        cineId: cineId ?? undefined,
        categoria: categoria ?? undefined,
        bajoStock: soloBajoStock ? true : undefined,
        estadoStock: estadoStock || undefined,
        q: busquedaDebounced || undefined,
      });
      setConsolidado(res);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCargando(false);
    }
  }, [cineId, categoria, soloBajoStock, estadoStock, busquedaDebounced]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  // Volver a página 1 al cambiar cualquier filtro
  useEffect(() => {
    setPagina(1);
  }, [cineId, categoria, soloBajoStock, estadoStock, busquedaDebounced, porPagina]);

  const items = useMemo(() => consolidado?.items ?? [], [consolidado]);
  const totalPaginas = Math.max(1, Math.ceil(items.length / porPagina));
  const paginaSegura = Math.min(pagina, totalPaginas);
  const inicioIdx = (paginaSegura - 1) * porPagina;
  const finIdx = Math.min(inicioIdx + porPagina, items.length);
  const itemsPagina = useMemo(
    () => items.slice(inicioIdx, finIdx),
    [items, inicioIdx, finIdx],
  );

  const paginasVisibles = useMemo(() => {
    const pages: (number | "ellipsis")[] = [];
    if (totalPaginas <= 7) {
      for (let i = 1; i <= totalPaginas; i += 1) pages.push(i);
      return pages;
    }
    pages.push(1);
    if (paginaSegura > 3) pages.push("ellipsis");
    const start = Math.max(2, paginaSegura - 1);
    const end = Math.min(totalPaginas - 1, paginaSegura + 1);
    for (let i = start; i <= end; i += 1) pages.push(i);
    if (paginaSegura < totalPaginas - 2) pages.push("ellipsis");
    pages.push(totalPaginas);
    return pages;
  }, [paginaSegura, totalPaginas]);

  function irAPagina(nueva: number) {
    const clamped = Math.max(1, Math.min(totalPaginas, nueva));
    setPagina(clamped);
    tablaRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const productoDetalle: ProductoConsolidado | null =
    detalleClave !== null ? items.find((p) => p.clave === detalleClave) ?? null : null;

  function handleCreado(nuevo: Producto) {
    setModalCrearAbierto(false);
    setAviso(`Producto «${nuevo.nombre}» creado correctamente.`);
    void cargar();
  }

  function handleActualizado(actualizado: Producto) {
    setProductoEditar(null);
    setAviso(`Producto «${actualizado.nombre}» actualizado en la sede.`);
    void cargar();
  }

  function handleOperacionErpCreada(doc: DocumentoInventario) {
    setOpErpCtx(null);
    setAviso(
      doc.estado === "en_transito"
        ? `Documento ${doc.correlativo} despachado a Inventario en Tránsito (${doc.total_unidades} uds.).`
        : `Documento ${doc.correlativo} contabilizado correctamente (${doc.total_unidades} uds.).`,
    );
    void cargar();
    api
      .listarAlmacenes({ incluirTransito: false })
      .then((res) => setAlmacenes(res))
      .catch(() => {});
  }

  const hayFiltros = Boolean(
    categoria || estadoStock || soloBajoStock || busqueda.trim(),
  );

  function limpiarFiltros() {
    setCategoria(null);
    setEstadoStock("");
    setSoloBajoStock(false);
    setBusqueda("");
  }

  const tasaUsd = tasaBcv?.tasa_usd ?? null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Caramelería"
        subtitle={
          vistaCarameleria === "combos"
            ? "Recetas de combos, cálculo de costo real, margen bruto y rebaje automático en ventas POS (261)."
            : "Cada producto aparece una sola vez con su stock total consolidado en la red. Haga clic en cualquier producto para revisar el inventario y estado por tienda."
        }
        actions={
          vistaCarameleria === "catalogo" ? (
            <>
              <ExportarReporteButtons
                path="/reportes/productos"
                params={{
                  cine_id: cineId,
                  categoria,
                  bajo_stock: soloBajoStock ? true : undefined,
                  estado_stock: estadoStock || undefined,
                  q: busquedaDebounced || undefined,
                }}
                fallbackName="inventario_carameleria"
                onError={(msg) => setError(msg)}
              />
              {puedeCrud && (
                <button
                  type="button"
                  onClick={() => setModalCrearAbierto(true)}
                  className="press-tactile inline-flex h-10 items-center rounded-sm bg-primary px-4 text-control font-semibold text-inverse transition-colors hover:bg-secondary"
                >
                  + Crear producto
                </button>
              )}
            </>
          ) : undefined
        }
      />

      {/* Pestañas Segmented Control: Catálogo vs. Combos y Recetas */}
      <div className="border-b border-subtle pb-3">
        <SegmentedTabs
          ariaLabel="Vistas de Caramelería"
          value={vistaCarameleria}
          onChange={setVistaCarameleria}
          items={[
            { id: "catalogo", label: "Catálogo Consolidado", count: consolidado?.total_productos_unicos },
            { id: "combos", label: "Combos y Recetas BOM" },
          ]}
        />
      </div>

      {vistaCarameleria === "combos" ? (
        <CombosBomPanel
          cineId={cineId}
          sedes={sedes}
          puedeEditar={puedeCrud}
          onInventoryChanged={() => void cargar()}
        />
      ) : (
        <>

      {/* 4 Tarjetas KPI consolidadas */}
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-md border border-subtle bg-surface px-4 py-3">
          <p className="text-small text-muted">Productos únicos</p>
          <p className="mt-1 text-h2 font-semibold tabular-nums text-heading">
            {consolidado ? consolidado.total_productos_unicos.toLocaleString("es-VE") : "—"}
          </p>
          <p className="mt-0.5 text-small tabular-nums text-muted">
            {consolidado ? `${consolidado.total_registros_sede.toLocaleString("es-VE")} registros por tienda` : "Cargando…"}
          </p>
        </div>

        <div className="rounded-md border border-subtle bg-surface px-4 py-3">
          <p className="text-small text-muted">Stock total consolidado</p>
          <p className="mt-1 text-h2 font-semibold tabular-nums text-heading">
            {consolidado ? consolidado.stock_total_red.toLocaleString("es-VE") : "—"}
          </p>
          <p className="mt-0.5 text-small tabular-nums text-muted">
            {consolidado && consolidado.stock_en_transito_total > 0 ? (
              <span className="font-semibold text-warning">
                +{consolidado.stock_en_transito_total.toLocaleString("es-VE")} uds. en tránsito
              </span>
            ) : (
              "unidades físicas en sedes"
            )}
          </p>
        </div>

        <div className="rounded-md border border-subtle bg-surface px-4 py-3">
          <p className="text-small text-muted">Con sedes críticas / agotadas</p>
          <p className="mt-1 text-h2 font-semibold tabular-nums text-danger">
            {consolidado ? consolidado.productos_con_critico.toLocaleString("es-VE") : "—"}
          </p>
          <p className="mt-0.5 text-small tabular-nums text-muted">
            {consolidado ? `${consolidado.productos_agotados} totalmente agotados` : "—"}
          </p>
        </div>

        <div className="rounded-md border border-subtle bg-surface px-4 py-3">
          <p className="text-small text-muted">En estado normal</p>
          <p className="mt-1 text-h2 font-semibold tabular-nums text-success">
            {consolidado ? consolidado.productos_normales.toLocaleString("es-VE") : "—"}
          </p>
          <p className="mt-0.5 text-small tabular-nums text-muted">
            {consolidado ? `${consolidado.productos_proximo} en nivel próximo` : "—"}
          </p>
        </div>
      </div>

      {aviso && (
        <div
          role="status"
          className="mb-4 flex items-start justify-between gap-4 rounded-r-sm border-l-4 border-success bg-surface px-4 py-3 text-small text-heading"
        >
          <p>
            <span className="text-success" aria-hidden="true">✓ </span>
            {aviso}
          </p>
          <button
            type="button"
            onClick={() => setAviso(null)}
            aria-label="Descartar aviso"
            className="px-1 text-muted hover:text-heading"
          >
            ✕
          </button>
        </div>
      )}

      {/* Barra de filtros */}
      <div className="mb-4 flex flex-col gap-3 rounded-md border border-subtle bg-surface p-3.5">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-end">
          <div className="min-w-0 flex-1">
            <label htmlFor="filtro-prod-busqueda" className="mb-1 block text-small font-semibold text-heading">
              Buscar producto
            </label>
            <input
              id="filtro-prod-busqueda"
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Combo, cotufas, refresco, golosina…"
              className="h-9 w-full rounded-sm border border-subtle bg-page px-3 text-small text-heading placeholder:text-muted focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
            />
          </div>

          <div>
            <label htmlFor="filtro-prod-cat" className="mb-1 block text-small font-semibold text-heading">
              Categoría
            </label>
            <select
              id="filtro-prod-cat"
              value={categoria ?? ""}
              onChange={(e) =>
                setCategoria(e.target.value ? (e.target.value as CategoriaProducto) : null)
              }
              className="h-9 min-w-40 rounded-sm border border-subtle bg-page px-3 text-small text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
            >
              {OPCIONES_CATEGORIA.map((op) => (
                <option key={op.etiqueta} value={op.valor}>
                  {op.etiqueta}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filtro-prod-estado" className="mb-1 block text-small font-semibold text-heading">
              Estado de stock
            </label>
            <select
              id="filtro-prod-estado"
              value={estadoStock}
              onChange={(e) => setEstadoStock(e.target.value as EstadoStock | "")}
              className="h-9 min-w-40 rounded-sm border border-subtle bg-page px-3 text-small text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
            >
              <option value="">Todos los estados</option>
              <option value="agotado">✕ Agotado</option>
              <option value="critico">▲ Crítico</option>
              <option value="proximo">● Próximo</option>
              <option value="normal">✓ Normal</option>
            </select>
          </div>

          <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-sm border border-subtle bg-page px-3 text-small font-semibold text-heading">
            <input
              type="checkbox"
              checked={soloBajoStock}
              onChange={(e) => setSoloBajoStock(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            Solo alerta
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-subtle pt-2.5 text-small">
          <div>
            {hayFiltros && (
              <button
                type="button"
                onClick={limpiarFiltros}
                className="rounded-sm border border-subtle bg-page px-2.5 py-1 font-semibold text-heading hover:bg-surface"
              >
                Limpiar filtros
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 text-small text-muted">
              <span>Mostrar</span>
              <select
                value={porPagina}
                onChange={(e) => setPorPagina(Number(e.target.value))}
                aria-label="Productos por página"
                className="h-7 rounded-sm border border-subtle bg-page px-2 text-small font-semibold text-heading"
              >
                <option value={15}>15</option>
                <option value={20}>20</option>
                <option value={30}>30</option>
                <option value={50}>50</option>
              </select>
              <span>por página</span>
            </label>
            <p className="tabular-nums text-muted" aria-live="polite">
              {cargando
                ? "Actualizando catálogo…"
                : items.length === 0
                  ? "0 productos únicos"
                  : `Mostrando ${inicioIdx + 1}–${finIdx} de ${items.length.toLocaleString("es-VE")} productos únicos`}
            </p>
          </div>
        </div>
      </div>

      {/* Tabla consolidada: 1 fila por producto único */}
      <section
        ref={tablaRef}
        aria-label="Catálogo consolidado de productos"
        className="overflow-hidden rounded-md border border-subtle bg-surface"
      >
        {error ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-4 border-l-4 border-danger px-4 py-4">
            <p className="text-danger">! {error}</p>
            <button
              type="button"
              onClick={() => void cargar()}
              className="rounded-sm border border-subtle px-3 py-1.5 text-small font-semibold text-heading hover:bg-page"
            >
              Reintentar
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left lg:table-fixed">
              <colgroup>
                <col className="lg:w-[32%]" />
                <col className="lg:w-[96px]" />
                <col className="lg:w-[164px]" />
                <col className="lg:w-[92px]" />
                <col className="lg:w-[132px]" />
                <col className="lg:w-[104px]" />
                <col className="lg:w-[112px]" />
              </colgroup>
              <thead className="sticky top-0 z-10">
                <tr className="border-b border-subtle bg-thead text-small font-semibold text-thead-text">
                  <th className="px-3 py-3">Producto</th>
                  <th className="px-2.5 py-3">Categoría</th>
                  <th className="px-2.5 py-3 text-right">Precio (USD / Bs.)</th>
                  <th className="px-2.5 py-3 text-right">Stock total</th>
                  <th className="px-2.5 py-3">Tiendas</th>
                  <th className="px-2.5 py-3">Estado</th>
                  <th className="px-3 py-3 text-right">Detalle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle text-small">
                {cargando ? (
                  [1, 2, 3, 4, 5, 6].map((n) => (
                    <tr key={n}>
                      <td colSpan={7} className="px-4 py-3.5">
                        <div className="h-6 w-full rounded-sm bg-page" />
                      </td>
                    </tr>
                  ))
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-12 text-center text-body text-muted">
                      No se encontraron productos para los filtros seleccionados.
                    </td>
                  </tr>
                ) : (
                  itemsPagina.map((prod) => {
                    const stMeta = ESTADO_STOCK_META[prod.estado_general];
                    const bsMin = prod.precio_bs_min != null ? Number(prod.precio_bs_min) : null;
                    const bsMax = prod.precio_bs_max != null ? Number(prod.precio_bs_max) : null;
                    const usdMin =
                      bsMin != null && tasaUsd && tasaUsd > 0 ? bsMin / tasaUsd : Number(prod.precio_min);
                    const usdMax =
                      bsMax != null && tasaUsd && tasaUsd > 0 ? bsMax / tasaUsd : Number(prod.precio_max);
                    const mismoUsd = Math.abs(usdMin - usdMax) < 0.01;
                    const mismoBs = bsMin != null && bsMax != null && Math.abs(bsMin - bsMax) < 0.01;

                    return (
                      <tr
                        key={prod.clave}
                        tabIndex={0}
                        onClick={() => setDetalleClave(prod.clave)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setDetalleClave(prod.clave);
                          }
                        }}
                        className="group cursor-pointer transition-colors hover:bg-page focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-ink"
                      >
                        <td className="px-3 py-3">
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-sm border border-subtle bg-page p-1">
                              {prod.foto_url ? (
                                <img
                                  src={prod.foto_url}
                                  alt={prod.nombre}
                                  loading="lazy"
                                  className="h-full w-full object-contain"
                                />
                              ) : (
                                <span className="text-body font-semibold text-primary-ink" aria-hidden="true">
                                  {prod.nombre.slice(0, 2).toUpperCase()}
                                </span>
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="truncate font-semibold text-heading" title={prod.nombre}>
                                {prod.nombre}
                              </div>
                              {prod.descripcion && (
                                <div className="truncate text-small text-muted" title={prod.descripcion}>
                                  {prod.descripcion}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-3">
                          <span className="rounded-sm border border-subtle bg-page px-2 py-0.5 text-small font-medium text-body">
                            {CATEGORIA_LABEL[prod.categoria]}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-3 text-right tabular-nums">
                          <div className="font-semibold text-heading">
                            {mismoUsd ? formatMoneda(usdMin) : `${formatMoneda(usdMin)} – ${formatMoneda(usdMax)}`}
                          </div>
                          {bsMin != null && bsMax != null && (
                            <div className="truncate text-small text-muted" title={mismoBs ? formatBolivares(bsMin) : `${formatBolivares(bsMin)} – ${formatBolivares(bsMax)}`}>
                              {mismoBs ? formatBolivares(bsMin) : `${formatBolivares(bsMin)} – ${formatBolivares(bsMax)}`}
                            </div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-3 text-right tabular-nums">
                          <div className="text-body font-semibold text-heading">
                            {prod.stock_total.toLocaleString("es-VE")}
                          </div>
                          <div className="text-small text-muted">
                            mín. {prod.stock_minimo_total.toLocaleString("es-VE")}
                          </div>
                          {prod.stock_en_transito_red > 0 && (
                            <div className="text-small font-semibold text-warning">
                              +{prod.stock_en_transito_red.toLocaleString("es-VE")} tránsito
                            </div>
                          )}
                        </td>
                        <td className="px-2.5 py-3 tabular-nums">
                          <div className="font-medium text-heading">
                            {prod.total_sedes} {prod.total_sedes === 1 ? "tienda" : "tiendas"}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-small text-muted">
                            {prod.sedes_agotado > 0 && (
                              <span className="font-semibold text-danger">{prod.sedes_agotado} agot.</span>
                            )}
                            {prod.sedes_critico > 0 && (
                              <span className="font-semibold text-danger">{prod.sedes_critico} crít.</span>
                            )}
                            {prod.sedes_proximo > 0 && (
                              <span className="font-semibold text-warning">{prod.sedes_proximo} próx.</span>
                            )}
                            {prod.sedes_normal > 0 && (
                              <span className="text-success">{prod.sedes_normal} norm.</span>
                            )}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-3">
                          <span
                            className={`inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-small font-semibold ${stMeta.className}`}
                          >
                            <span aria-hidden="true">{stMeta.symbol}</span>
                            {stMeta.label}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right">
                          <span className="inline-flex items-center gap-1 font-semibold text-primary-ink group-hover:underline">
                            Ver tiendas →
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Paginación */}
        {!cargando && !error && totalPaginas > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-subtle bg-page px-4 py-3 text-small">
            <span className="tabular-nums text-muted">
              Página <strong className="text-heading">{paginaSegura}</strong> de{" "}
              <strong className="text-heading">{totalPaginas}</strong> ·{" "}
              {items.length.toLocaleString("es-VE")} productos únicos
            </span>

            <nav aria-label="Paginación de productos" className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={paginaSegura <= 1}
                onClick={() => irAPagina(paginaSegura - 1)}
                className="h-8 rounded-sm border border-subtle bg-surface px-3 font-medium text-heading transition-colors hover:bg-page disabled:opacity-40"
              >
                ← Anterior
              </button>

              {paginasVisibles.map((p, idx) =>
                p === "ellipsis" ? (
                  <span key={`el-${idx}`} className="px-1.5 text-muted">
                    …
                  </span>
                ) : (
                  <button
                    key={p}
                    type="button"
                    onClick={() => irAPagina(p)}
                    aria-current={p === paginaSegura ? "page" : undefined}
                    className={`h-8 min-w-8 rounded-sm border px-2 font-semibold tabular-nums transition-colors ${
                      p === paginaSegura
                        ? "border-primary bg-primary text-inverse"
                        : "border-subtle bg-surface text-heading hover:bg-page"
                    }`}
                  >
                    {p}
                  </button>
                ),
              )}

              <button
                type="button"
                disabled={paginaSegura >= totalPaginas}
                onClick={() => irAPagina(paginaSegura + 1)}
                className="h-8 rounded-sm border border-subtle bg-surface px-3 font-medium text-heading transition-colors hover:bg-page disabled:opacity-40"
              >
                Siguiente →
              </button>
            </nav>
          </div>
        )}
      </section>

      <ModalDetalleProducto
        open={productoDetalle !== null}
        producto={productoDetalle}
        tasaBcv={tasaBcv}
        puedeEditar={puedeCrud}
        puedeRegistrarMovimiento={puedeRegistrarMovimiento}
        onClose={() => setDetalleClave(null)}
        onEditar={(prod) => setProductoEditar(prod)}
        onOperacionErp={(prod, tipo) => setOpErpCtx({ producto: prod, tipo })}
      />

      {puedeCrud && (
        <>
          <ModalCrearProducto
            open={modalCrearAbierto}
            sedes={sedes}
            cineIdInicial={cineId}
            tasaBcvUsd={tasaBcv?.tasa_usd ?? null}
            onClose={() => setModalCrearAbierto(false)}
            onCreated={handleCreado}
          />
          <ModalEditarProducto
            producto={productoEditar}
            tasaBcvUsd={tasaBcv?.tasa_usd ?? null}
            onClose={() => setProductoEditar(null)}
            onUpdated={handleActualizado}
          />
        </>
      )}

      {puedeRegistrarMovimiento && user && (
        <OperacionInventarioModal
          open={opErpCtx !== null}
          almacenes={almacenes}
          sedeActivaId={opErpCtx?.producto.cine_id ?? cineId}
          initialTipo={opErpCtx?.tipo}
          initialProductoId={opErpCtx?.tipo === "transferencia_sede" ? null : opErpCtx?.producto.id}
          initialDestinoSedeId={opErpCtx?.tipo === "transferencia_sede" ? opErpCtx?.producto.cine_id : null}
          onClose={() => setOpErpCtx(null)}
          onSuccess={handleOperacionErpCreada}
        />
      )}
        </>
      )}
    </div>
  );
}
