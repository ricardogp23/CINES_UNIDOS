import Link from "next/link";

import {
  CATEGORIA_LABEL,
  clasificarStock,
  formatBolivares,
  formatMoneda,
  type NivelStock,
} from "@/lib/format";
import type { Producto } from "@/types";

interface ProductoCardProps {
  producto: Producto;
  sedeNombre?: string;
  tasaBcvUsd?: number | null;
  puedeEditar: boolean;
  puedeRegistrarMovimiento: boolean;
  onVerDetalle: (producto: Producto) => void;
  onEditar: (producto: Producto) => void;
  onRegistrarMovimiento: (producto: Producto) => void;
}

const BADGE_STOCK: Record<NivelStock, { icono: string; texto: string; clase: string }> = {
  critico: {
    icono: "⚠",
    texto: "Bajo stock",
    clase: "border-danger text-danger",
  },
  cerca: {
    icono: "●",
    texto: "Stock próximo al mínimo",
    clase: "border-warning text-warning",
  },
  ok: {
    icono: "✓",
    texto: "Stock saludable",
    clase: "border-success text-success",
  },
};

export function ProductoCard({
  producto,
  sedeNombre,
  tasaBcvUsd,
  puedeEditar,
  puedeRegistrarMovimiento,
  onVerDetalle,
  onEditar,
  onRegistrarMovimiento,
}: ProductoCardProps) {
  const nivel = clasificarStock(producto.stock_actual, producto.stock_minimo);
  const badge = BADGE_STOCK[nivel];

  const precioUsdBase = Number(producto.precio);
  const precioBsNum =
    producto.precio_bs != null && Number.isFinite(Number(producto.precio_bs))
      ? Number(producto.precio_bs)
      : tasaBcvUsd && tasaBcvUsd > 0 && Number.isFinite(precioUsdBase)
        ? precioUsdBase * tasaBcvUsd
        : null;

  const precioUsdDinamico =
    precioBsNum != null && tasaBcvUsd && tasaBcvUsd > 0
      ? precioBsNum / tasaBcvUsd
      : precioUsdBase;

  return (
    <li className="group relative grid gap-4 border-b border-subtle px-4 py-4 transition-colors last:border-b-0 hover:bg-page lg:grid-cols-[minmax(18rem,1.4fr)_minmax(14rem,1fr)_auto] lg:items-center lg:gap-6">
      <div className="flex items-start gap-3">
        {producto.foto_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={producto.foto_url}
            alt={producto.nombre}
            loading="lazy"
            className="h-16 w-16 shrink-0 rounded-sm border border-subtle bg-surface p-1 object-contain"
          />
        ) : (
          <div
            aria-hidden="true"
            className="flex h-16 w-16 shrink-0 items-center justify-center rounded-sm border border-subtle bg-page text-small font-semibold text-body"
          >
            CU
          </div>
        )}
        <div className="min-w-0">
          <p className="font-semibold text-heading">
            <button
              type="button"
              onClick={() => onVerDetalle(producto)}
              className="text-left transition-colors after:absolute after:inset-0 hover:text-primary-ink"
            >
              {producto.nombre}
            </button>
          </p>
          <p className="mt-0.5 text-small text-body">
            #{producto.id} · {CATEGORIA_LABEL[producto.categoria] ?? producto.categoria}
            {sedeNombre ? ` · ${sedeNombre}` : ""}
          </p>
          {producto.descripcion && (
            <p
              className="mt-1 line-clamp-2 text-small text-muted"
              title={producto.descripcion}
            >
              {producto.descripcion}
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-small">
        <div className="flex flex-col">
          <span className="text-small font-medium text-muted">Precio oficial</span>
          <strong className="tabular-nums text-body font-semibold text-heading">
            {formatBolivares(precioBsNum)}
          </strong>
          <span className="tabular-nums text-small font-semibold text-secondary-ink">
            {formatMoneda(precioUsdDinamico)}
            {tasaBcvUsd ? " · BCV" : ""}
          </span>
        </div>

        <div className="flex flex-wrap gap-x-5 gap-y-1">
          <span>
            Stock actual:{" "}
            <strong className="tabular-nums text-heading">
              {producto.stock_actual.toLocaleString("es-VE")}
            </strong>
          </span>
          <span>
            Mínimo:{" "}
            <strong className="tabular-nums text-heading">
              {producto.stock_minimo.toLocaleString("es-VE")}
            </strong>
          </span>
        </div>
      </div>

      <div className="relative z-10 flex flex-wrap items-center gap-2 lg:flex-col lg:items-end">
        <span
          className={`inline-flex items-center gap-1 whitespace-nowrap rounded-sm border bg-surface px-2 py-0.5 text-small font-semibold ${badge.clase}`}
        >
          <span aria-hidden="true">{badge.icono}</span>
          {badge.texto}
        </span>

        <div className="flex flex-wrap justify-end gap-2">
          {puedeRegistrarMovimiento && (
            <button
              type="button"
              onClick={() => onRegistrarMovimiento(producto)}
              className="rounded-sm bg-primary px-3 py-1.5 text-small font-semibold text-inverse transition-colors hover:bg-secondary"
            >
              Registrar movimiento
            </button>
          )}

          {puedeEditar && (
            <button
              type="button"
              onClick={() => onEditar(producto)}
              className="rounded-sm border border-secondary px-3 py-1.5 text-small font-semibold text-secondary-ink transition-colors hover:bg-secondary hover:text-inverse"
            >
              Editar
            </button>
          )}

          <Link
            href={`/movimientos?producto_id=${producto.id}`}
            className="rounded-sm border border-subtle px-3 py-1.5 text-small font-semibold text-body transition-colors hover:bg-page"
          >
            Ver movimientos
          </Link>
        </div>
      </div>
    </li>
  );
}
