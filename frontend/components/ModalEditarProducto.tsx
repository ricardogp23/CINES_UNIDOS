"use client";

import { useEffect, useState, type FormEvent } from "react";

import { Modal } from "@/components/Modal";
import { api, errorMessage } from "@/lib/api";
import { CATEGORIA_LABEL } from "@/lib/format";
import type { CategoriaProducto, Producto } from "@/types";

interface ModalEditarProductoProps {
  producto: Producto | null;
  tasaBcvUsd?: number | null;
  onClose: () => void;
  onUpdated: (actualizado: Producto) => void;
}

const CATEGORIAS: CategoriaProducto[] = [
  "combo",
  "cotufas",
  "bebida",
  "golosina",
  "salado",
  "comida",
];

export function ModalEditarProducto({
  producto,
  tasaBcvUsd = null,
  onClose,
  onUpdated,
}: ModalEditarProductoProps) {
  const [nombre, setNombre] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [categoria, setCategoria] = useState<CategoriaProducto>("cotufas");
  const [precioBs, setPrecioBs] = useState("");
  const [precio, setPrecio] = useState("");
  const [stockMinimo, setStockMinimo] = useState("");
  const [vistaItemCode, setVistaItemCode] = useState("");
  const [esCombo, setEsCombo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (!producto) return;
    setNombre(producto.nombre);
    setDescripcion(producto.descripcion ?? "");
    setCategoria(producto.categoria);
    const bsInicial =
      producto.precio_bs != null
        ? String(producto.precio_bs)
        : tasaBcvUsd && tasaBcvUsd > 0
          ? (Number(producto.precio) * tasaBcvUsd).toFixed(2)
          : "";
    setPrecioBs(bsInicial);
    setPrecio(
      producto.precio_bs != null && tasaBcvUsd && tasaBcvUsd > 0
        ? (Number(producto.precio_bs) / tasaBcvUsd).toFixed(2)
        : String(producto.precio),
    );
    setStockMinimo(String(producto.stock_minimo));
    setVistaItemCode(producto.vista_item_code ?? "");
    setEsCombo(Boolean(producto.es_combo));
    setError(null);
  }, [producto, tasaBcvUsd]);

  function handlePrecioBsChange(valor: string) {
    setPrecioBs(valor);
    const num = Number(valor);
    if (tasaBcvUsd && tasaBcvUsd > 0 && Number.isFinite(num) && num > 0) {
      setPrecio((num / tasaBcvUsd).toFixed(2));
    }
  }

  function handlePrecioUsdChange(valor: string) {
    setPrecio(valor);
    const num = Number(valor);
    if (tasaBcvUsd && tasaBcvUsd > 0 && Number.isFinite(num) && num > 0) {
      setPrecioBs((num * tasaBcvUsd).toFixed(2));
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!producto) return;

    const precioBsNum = precioBs.trim() ? Number(precioBs) : null;
    const precioNum = Number(precio);
    const minNum = Number(stockMinimo);
    if (!nombre.trim() || !Number.isFinite(precioNum) || precioNum <= 0) {
      setError("Verifique nombre y precio (> 0).");
      return;
    }

    setEnviando(true);
    setError(null);
    try {
      const actualizado = await api.actualizarProducto(producto.id, {
        nombre: nombre.trim(),
        descripcion: descripcion.trim() ? descripcion.trim() : null,
        categoria,
        precio: precioNum,
        precio_bs:
          precioBsNum !== null && Number.isFinite(precioBsNum) && precioBsNum > 0
            ? precioBsNum
            : tasaBcvUsd && tasaBcvUsd > 0
              ? Number((precioNum * tasaBcvUsd).toFixed(2))
              : null,
        stock_minimo: minNum,
        vista_item_code: vistaItemCode.trim() || null,
        es_combo: esCombo,
      });
      onUpdated(actualizado);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal
      open={producto !== null}
      title={producto ? `Editar · ${producto.nombre}` : "Editar producto"}
      description="El stock actual se ajusta mediante movimientos de inventario."
      onClose={() => {
        if (!enviando) onClose();
      }}
    >
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        <div>
          <label htmlFor="edit-prod-nombre" className="mb-1 block text-small font-semibold text-heading">
            Nombre
          </label>
          <input
            id="edit-prod-nombre"
            type="text"
            value={nombre}
            onChange={(event) => setNombre(event.target.value)}
            required
            className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body"
          />
        </div>

        <div>
          <label htmlFor="edit-prod-desc" className="mb-1 block text-small font-semibold text-heading">
            Descripción
          </label>
          <input
            id="edit-prod-desc"
            type="text"
            value={descripcion}
            onChange={(event) => setDescripcion(event.target.value)}
            maxLength={300}
            className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="edit-prod-cat" className="mb-1 block text-small font-semibold text-heading">
              Categoría
            </label>
            <select
              id="edit-prod-cat"
              value={categoria}
              onChange={(event) => setCategoria(event.target.value as CategoriaProducto)}
              className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body"
            >
              {CATEGORIAS.map((cat) => (
                <option key={cat} value={cat}>
                  {CATEGORIA_LABEL[cat]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="edit-prod-min" className="mb-1 block text-small font-semibold text-heading">
              Stock mínimo
            </label>
            <input
              id="edit-prod-min"
              type="number"
              min={0}
              step={1}
              value={stockMinimo}
              onChange={(event) => setStockMinimo(event.target.value)}
              className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body tabular-nums"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 items-end rounded-sm border border-subtle bg-page p-3">
          <div>
            <label htmlFor="edit-prod-vista-sku" className="mb-1 block text-small font-semibold text-heading">
              Código SKU VISTA (Item_strItemId)
            </label>
            <input
              id="edit-prod-vista-sku"
              type="text"
              maxLength={64}
              value={vistaItemCode}
              onChange={(event) => setVistaItemCode(event.target.value)}
              placeholder="Ej. VST-0101"
              className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body"
            />
          </div>
          <label className="flex cursor-pointer items-center gap-2 pb-2 text-small font-semibold text-heading">
            <input
              type="checkbox"
              checked={esCombo}
              onChange={(event) => setEsCombo(event.target.checked)}
              className="h-4 w-4 accent-[var(--color-primary)]"
            />
            Es combo / usa receta BOM
          </label>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="edit-prod-precio-bs" className="mb-1 block text-small font-semibold text-heading">
              Precio oficial (Bs.)
            </label>
            <input
              id="edit-prod-precio-bs"
              type="number"
              min="0.01"
              step="0.01"
              value={precioBs}
              onChange={(event) => handlePrecioBsChange(event.target.value)}
              className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body tabular-nums"
            />
          </div>

          <div>
            <label htmlFor="edit-prod-precio" className="mb-1 block text-small font-semibold text-heading">
              Precio ref. (USD BCV)
            </label>
            <input
              id="edit-prod-precio"
              type="number"
              min="0.01"
              step="0.01"
              value={precio}
              onChange={(event) => handlePrecioUsdChange(event.target.value)}
              className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body tabular-nums"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 items-end rounded-sm border border-subtle bg-page p-3">
          <div>
            <label htmlFor="edit-prod-vista-sku" className="mb-1 block text-small font-semibold text-heading">
              Código SKU VISTA (Item_strItemId)
            </label>
            <input
              id="edit-prod-vista-sku"
              type="text"
              maxLength={64}
              value={vistaItemCode}
              onChange={(event) => setVistaItemCode(event.target.value)}
              placeholder="Ej. VST-0101"
              className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body"
            />
          </div>
          <label className="flex cursor-pointer items-center gap-2 pb-2 text-small font-semibold text-heading">
            <input
              type="checkbox"
              checked={esCombo}
              onChange={(event) => setEsCombo(event.target.checked)}
              className="h-4 w-4 accent-[var(--color-primary)]"
            />
            Es combo / usa receta BOM
          </label>
        </div>

        {error && (
          <p role="alert" className="border-l-4 border-danger bg-surface px-3 py-2 text-danger">
            <span aria-hidden="true">⚠ </span>
            {error}
          </p>
        )}

        <div className="flex justify-end gap-3 border-t border-subtle pt-4">
          <button
            type="button"
            onClick={onClose}
            disabled={enviando}
            className="rounded-sm border border-subtle px-4 py-2 font-semibold text-body hover:bg-page"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={enviando}
            className="rounded-sm bg-primary px-4 py-2 font-semibold text-inverse hover:bg-secondary disabled:cursor-wait disabled:opacity-60"
          >
            {enviando ? "Guardando…" : "Guardar cambios"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
