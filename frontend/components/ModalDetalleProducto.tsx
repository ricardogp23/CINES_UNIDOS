"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { ViewportPortal } from "@/components/ViewportPortal";
import { CATEGORIA_LABEL, formatBolivares, formatMoneda } from "@/lib/format";
import type {
  EstadoStock,
  Producto,
  ProductoConsolidado,
  ProductoSedeStock,
  TasaBcv,
  TipoOperacionInventario,
} from "@/types";

interface ModalDetalleProductoProps {
  open: boolean;
  producto: ProductoConsolidado | null;
  tasaBcv: TasaBcv | null;
  puedeEditar: boolean;
  puedeRegistrarMovimiento: boolean;
  onClose: () => void;
  onEditar: (producto: Producto) => void;
  onOperacionErp: (producto: Producto, tipo: TipoOperacionInventario) => void;
}

export const ESTADO_STOCK_META: Record<
  EstadoStock,
  { label: string; symbol: string; className: string }
> = {
  agotado: {
    label: "Agotado",
    symbol: "✕",
    className: "border-danger/45 bg-danger/15 text-danger",
  },
  critico: {
    label: "Crítico",
    symbol: "▲",
    className: "border-danger/40 bg-danger/10 text-danger",
  },
  proximo: {
    label: "Próximo",
    symbol: "●",
    className: "border-warning/40 bg-warning/10 text-warning",
  },
  normal: {
    label: "Normal",
    symbol: "✓",
    className: "border-success/40 bg-success/10 text-success",
  },
};

function toProductoPlano(consolidado: ProductoConsolidado, sede: ProductoSedeStock): Producto {
  return {
    id: sede.producto_id,
    cine_id: sede.cine_id,
    nombre: consolidado.nombre,
    descripcion: consolidado.descripcion,
    foto_url: consolidado.foto_url,
    categoria: consolidado.categoria,
    precio: sede.precio,
    precio_bs: sede.precio_bs ?? null,
    stock_actual: sede.stock_actual,
    stock_minimo: sede.stock_minimo,
  };
}

export function ModalDetalleProducto({
  open,
  producto,
  tasaBcv,
  puedeEditar,
  puedeRegistrarMovimiento,
  onClose,
  onEditar,
  onOperacionErp,
}: ModalDetalleProductoProps) {
  const titleId = useId();
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const [busquedaTienda, setBusquedaTienda] = useState("");
  const [estadoFiltro, setEstadoFiltro] = useState<EstadoStock | "todos">("todos");
  const [fotoAmpliada, setFotoAmpliada] = useState(false);

  useEffect(() => {
    if (!open) return;
    closeBtnRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        if (fotoAmpliada) {
          setFotoAmpliada(false);
          return;
        }
        setBusquedaTienda("");
        setEstadoFiltro("todos");
        onClose();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, fotoAmpliada, onClose]);

  const sedesFiltradas = useMemo(() => {
    if (!producto) return [];
    const term = busquedaTienda.trim().toLowerCase();
    return producto.sedes.filter((s) => {
      if (estadoFiltro !== "todos" && s.estado_stock !== estadoFiltro) return false;
      if (!term) return true;
      return (
        s.sede_nombre.toLowerCase().includes(term) ||
        (s.sede_ciudad ?? "").toLowerCase().includes(term)
      );
    });
  }, [producto, busquedaTienda, estadoFiltro]);

  if (!open || !producto) return null;

  const estadoGeneralMeta = ESTADO_STOCK_META[producto.estado_general];
  const tasaUsd = tasaBcv?.tasa_usd ?? null;

  const precioBsMin = producto.precio_bs_min != null ? Number(producto.precio_bs_min) : null;
  const precioBsMax = producto.precio_bs_max != null ? Number(producto.precio_bs_max) : null;
  const precioUsdMin =
    precioBsMin != null && tasaUsd && tasaUsd > 0 ? precioBsMin / tasaUsd : Number(producto.precio_min);
  const precioUsdMax =
    precioBsMax != null && tasaUsd && tasaUsd > 0 ? precioBsMax / tasaUsd : Number(producto.precio_max);

  const mismoPrecioUsd = Math.abs(precioUsdMin - precioUsdMax) < 0.01;
  const mismoPrecioBs =
    precioBsMin != null && precioBsMax != null && Math.abs(precioBsMin - precioBsMax) < 0.01;

  function cerrar() {
    setFotoAmpliada(false);
    setBusquedaTienda("");
    setEstadoFiltro("todos");
    onClose();
  }

  return (
    <ViewportPortal>
      <div
        className="backdrop-enter fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-overlay px-2 pb-4 pt-4 backdrop-blur-[2px] sm:px-4 sm:pt-6"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) cerrar();
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          className="reveal-panel flex h-[calc(100dvh-2.5rem)] w-[96vw] max-w-[1440px] flex-col overflow-hidden rounded-lg border border-subtle bg-surface shadow-float"
        >
        {/* Cabecera superior fija con foto protagonista del producto + KPIs */}
        <header className="shrink-0 border-b border-subtle bg-surface px-5 py-4 sm:px-6">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="flex min-w-0 flex-1 items-center gap-4 sm:gap-5">
              {producto.foto_url ? (
                <button
                  type="button"
                  onClick={() => setFotoAmpliada(true)}
                  title="Ampliar imagen del producto"
                  className="group relative flex h-28 w-28 shrink-0 items-center justify-center overflow-hidden rounded-md border border-subtle bg-white p-1.5 transition-colors hover:border-primary sm:h-36 sm:w-36"
                >
                  <img
                    src={producto.foto_url}
                    alt={producto.nombre}
                    className="h-full w-full object-contain"
                  />
                  <span className="pointer-events-none absolute bottom-1 right-1 rounded-sm bg-secondary/90 px-1.5 py-0.5 text-[10px] font-semibold text-inverse opacity-0 transition-opacity group-hover:opacity-100">
                    Ampliar
                  </span>
                </button>
              ) : (
                <div className="flex h-28 w-28 shrink-0 items-center justify-center rounded-md border border-subtle bg-page sm:h-36 sm:w-36">
                  <span className="text-h1 font-bold text-primary-ink" aria-hidden="true">
                    {producto.nombre.slice(0, 2).toUpperCase()}
                  </span>
                </div>
              )}

              <div className="min-w-0 flex-1 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 id={titleId} className="truncate text-h1 font-semibold text-heading">
                        {producto.nombre}
                      </h2>
                      <span className="rounded-sm bg-secondary px-2 py-0.5 text-small font-semibold text-inverse">
                        {CATEGORIA_LABEL[producto.categoria]}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-small font-semibold ${estadoGeneralMeta.className}`}
                      >
                        <span aria-hidden="true">{estadoGeneralMeta.symbol}</span>
                        Estado red: {estadoGeneralMeta.label}
                      </span>
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-0.5 text-small text-muted">
                      {producto.descripcion && (
                        <span className="max-w-2xl truncate text-body" title={producto.descripcion}>
                          {producto.descripcion}
                        </span>
                      )}
                      <span className="tabular-nums">
                        Precio:{" "}
                        <strong className="text-heading">
                          {mismoPrecioUsd
                            ? formatMoneda(precioUsdMin)
                            : `${formatMoneda(precioUsdMin)} – ${formatMoneda(precioUsdMax)}`}
                        </strong>
                        {precioBsMin != null && precioBsMax != null && (
                          <span className="ml-1.5">
                            ({mismoPrecioBs ? formatBolivares(precioBsMin) : `${formatBolivares(precioBsMin)} – ${formatBolivares(precioBsMax)}`})
                          </span>
                        )}
                      </span>
                      {tasaBcv && (
                        <span className="tabular-nums">BCV: {tasaBcv.tasa_usd.toFixed(2)} Bs/USD</span>
                      )}
                    </div>
                  </div>

                  <button
                    ref={closeBtnRef}
                    type="button"
                    onClick={cerrar}
                    aria-label="Cerrar detalle de producto"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm border border-subtle bg-page text-heading transition-colors hover:bg-surface"
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="h-5 w-5" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M6 6l12 12M18 6L6 18" />
                    </svg>
                  </button>
                </div>

                {/* 4 KPIs integrados junto a la foto protagonista */}
                <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                  <div className="rounded-sm border border-subtle bg-page px-3 py-2">
                    <p className="text-small text-muted">Stock total en red</p>
                    <p className="text-h2 font-semibold tabular-nums text-heading">
                      {producto.stock_total.toLocaleString("es-VE")}
                      <span className="ml-1.5 text-small font-normal text-muted">
                        uds. · {producto.total_sedes} {producto.total_sedes === 1 ? "tienda" : "tiendas"}
                      </span>
                    </p>
                    {producto.stock_en_transito_red > 0 && (
                      <p className="text-[11px] font-semibold tabular-nums text-warning">
                        +{producto.stock_en_transito_red.toLocaleString("es-VE")} uds. en tránsito
                      </p>
                    )}
                  </div>
                  <div className="rounded-sm border border-subtle bg-page px-3 py-2">
                    <p className="text-small text-muted">Tiendas en Normal</p>
                    <p className="text-h2 font-semibold tabular-nums text-success">
                      {producto.sedes_normal}
                    </p>
                  </div>
                  <div className="rounded-sm border border-subtle bg-page px-3 py-2">
                    <p className="text-small text-muted">Tiendas en Próximo</p>
                    <p className="text-h2 font-semibold tabular-nums text-warning">
                      {producto.sedes_proximo}
                    </p>
                  </div>
                  <div className="rounded-sm border border-subtle bg-page px-3 py-2">
                    <p className="text-small text-muted">Crítico / Agotado</p>
                    <p className="text-h2 font-semibold tabular-nums text-danger">
                      {producto.sedes_critico + producto.sedes_agotado}
                      <span className="ml-1.5 text-small font-normal text-muted">
                        ({producto.sedes_critico} crít. · {producto.sedes_agotado} agot.)
                      </span>
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </header>

        {/* Banda fija de filtros de tienda */}
        <div className="shrink-0 border-b border-subtle bg-page px-5 py-3 sm:px-6">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <input
              type="search"
              value={busquedaTienda}
              onChange={(e) => setBusquedaTienda(e.target.value)}
              placeholder="Filtrar por nombre de tienda o ciudad…"
              aria-label="Filtrar tiendas del producto"
              className="h-9 w-full rounded-sm border border-subtle bg-surface px-3 text-small text-heading placeholder:text-muted focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60 sm:max-w-sm"
            />

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { key: "todos", label: `Todas (${producto.total_sedes})` },
                  { key: "agotado", label: `Agotado (${producto.sedes_agotado})` },
                  { key: "critico", label: `Crítico (${producto.sedes_critico})` },
                  { key: "proximo", label: `Próximo (${producto.sedes_proximo})` },
                  { key: "normal", label: `Normal (${producto.sedes_normal})` },
                ] as { key: EstadoStock | "todos"; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setEstadoFiltro(opt.key)}
                  className={`rounded-sm border px-2.5 py-1 text-small font-medium transition-colors ${
                    estadoFiltro === opt.key
                      ? "border-secondary bg-secondary text-inverse"
                      : "border-subtle bg-surface text-body hover:border-primary hover:text-heading"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Único contenedor con scroll: ocupa todo el resto de la pantalla */}
        <div className="min-h-0 flex-1 overflow-auto bg-surface">
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-10">
              <tr className="border-b border-subtle bg-thead text-small font-semibold text-thead-text">
                <th className="px-5 py-3">Tienda / Sede</th>
                <th className="px-3 py-3 text-right">Precio USD</th>
                <th className="px-3 py-3 text-right">Depósito</th>
                <th className="px-3 py-3 text-right">Barra</th>
                <th className="px-3 py-3 text-right">C. Frío</th>
                <th className="px-3 py-3 text-right">Tránsito</th>
                <th className="px-3 py-3 text-right">Total / Mín.</th>
                <th className="px-3 py-3">Estado</th>
                <th className="px-5 py-3 text-right">Operaciones ERP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-subtle text-small">
              {sedesFiltradas.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-5 py-12 text-center text-body text-muted">
                    No hay tiendas que coincidan con este filtro.
                  </td>
                </tr>
              ) : (
                sedesFiltradas.map((sede) => {
                  const stMeta = ESTADO_STOCK_META[sede.estado_stock];
                  const precioBs = sede.precio_bs != null ? Number(sede.precio_bs) : null;
                  const precioUsd =
                    precioBs != null && tasaUsd && tasaUsd > 0
                      ? precioBs / tasaUsd
                      : Number(sede.precio);
                  const prodPlano = toProductoPlano(producto, sede);
                  const barraVaciaConDeposito =
                    sede.stock_deposito > 0 && sede.stock_carameleria === 0;

                  return (
                    <tr key={sede.producto_id} className="transition-colors hover:bg-page">
                      <td className="px-5 py-3">
                        <p className="font-semibold text-heading">{sede.sede_nombre}</p>
                        <p className="text-[11px] text-muted">{sede.sede_ciudad ?? "—"}</p>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums text-heading">
                        <p>{formatMoneda(precioUsd)}</p>
                        {precioBs != null && (
                          <p className="text-[11px] font-normal text-muted">{formatBolivares(precioBs)}</p>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums text-heading">
                        {sede.stock_deposito.toLocaleString("es-VE")}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                        <span className={barraVaciaConDeposito ? "font-semibold text-warning" : "text-body"}>
                          {sede.stock_carameleria.toLocaleString("es-VE")}
                        </span>
                        {barraVaciaConDeposito && (
                          <p className="text-[10px] font-semibold text-warning">Surtir barra</p>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-body">
                        {sede.stock_cuarto_frio.toLocaleString("es-VE")}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                        {sede.stock_en_transito > 0 ? (
                          <span className="rounded-sm bg-warning/15 px-1.5 py-0.5 font-semibold text-warning">
                            +{sede.stock_en_transito.toLocaleString("es-VE")}
                          </span>
                        ) : (
                          <span className="text-muted">0</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                        <p className="text-body font-bold text-heading">
                          {sede.stock_actual.toLocaleString("es-VE")}
                        </p>
                        <p className="text-[11px] text-muted">
                          mín. {sede.stock_minimo.toLocaleString("es-VE")}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <span
                          className={`inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-small font-semibold ${stMeta.className}`}
                        >
                          <span aria-hidden="true">{stMeta.symbol}</span>
                          {stMeta.label}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1">
                          {puedeRegistrarMovimiento && (
                            <>
                              <button
                                type="button"
                                onClick={() => onOperacionErp(prodPlano, "recepcion")}
                                title="Recepción de proveedor en Depósito Principal (101)"
                                className="press-tactile rounded-sm bg-primary px-2 py-1 text-[11px] font-semibold text-inverse hover:bg-secondary"
                              >
                                Recibir 101
                              </button>
                              <button
                                type="button"
                                onClick={() => onOperacionErp(prodPlano, "traslado_interno")}
                                title="Traslado interno: Depósito → Barra / Cuarto Frío (311)"
                                className="press-tactile rounded-sm border border-subtle bg-surface px-2 py-1 text-[11px] font-semibold text-heading hover:border-primary"
                              >
                                Surtir 311
                              </button>
                              <button
                                type="button"
                                onClick={() => onOperacionErp(prodPlano, "transferencia_sede")}
                                title="Transferencia entre depósitos de sedes con tránsito (303)"
                                className="press-tactile rounded-sm border border-subtle bg-surface px-2 py-1 text-[11px] font-semibold text-heading hover:border-primary"
                              >
                                Transf. 303
                              </button>
                            </>
                          )}
                          {puedeEditar && (
                            <button
                              type="button"
                              onClick={() => onEditar(prodPlano)}
                              className="press-tactile rounded-sm border border-subtle bg-page px-2 py-1 text-[11px] font-semibold text-heading hover:border-primary"
                            >
                              Editar
                            </button>
                          )}
                          <Link
                            href="/movimientos"
                            onClick={cerrar}
                            className="press-tactile rounded-sm border border-subtle bg-page px-2 py-1 text-[11px] font-medium text-muted hover:text-heading"
                            title="Abrir módulo ERP de almacenes y Kardex"
                          >
                            Kardex
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pie compacto */}
        <footer className="flex shrink-0 items-center justify-between border-t border-subtle bg-page px-5 py-2.5 text-small text-muted sm:px-6">
          <span className="tabular-nums">
            Mostrando <strong className="text-heading">{sedesFiltradas.length}</strong> de{" "}
            <strong className="text-heading">{producto.total_sedes}</strong> tiendas
          </span>
          <button
            type="button"
            onClick={cerrar}
            className="rounded-sm border border-subtle bg-surface px-3.5 py-1.5 font-semibold text-heading transition-colors hover:bg-page"
          >
            Cerrar
          </button>
        </footer>
      </div>

      {/* Vista ampliada de la imagen al hacer clic en la foto */}
      {fotoAmpliada && producto.foto_url && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-overlay p-4 backdrop-blur-[2px]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setFotoAmpliada(false);
          }}
        >
          <div className="relative flex max-h-[85dvh] max-w-xl flex-col items-center gap-3 rounded-lg border border-subtle bg-surface p-5">
            <div className="flex w-full items-center justify-between gap-4">
              <p className="truncate text-body font-semibold text-heading">{producto.nombre}</p>
              <button
                type="button"
                onClick={() => setFotoAmpliada(false)}
                aria-label="Cerrar vista ampliada"
                className="flex h-8 w-8 items-center justify-center rounded-sm border border-subtle bg-page text-heading hover:bg-surface"
              >
                ✕
              </button>
            </div>
            <div className="flex h-[52vh] w-full items-center justify-center rounded-md border border-subtle bg-white p-4">
              <img
                src={producto.foto_url}
                alt={producto.nombre}
                className="max-h-full max-w-full object-contain"
              />
            </div>
          </div>
        </div>
      )}
      </div>
    </ViewportPortal>
  );
}
