"use client";

import { useEffect, useState, type FormEvent } from "react";

import { Modal } from "@/components/Modal";
import { api, errorMessage } from "@/lib/api";
import { CATEGORIA_LABEL } from "@/lib/format";
import type { CategoriaProducto, Producto, Sede } from "@/types";

interface ModalCrearProductoProps {
  open: boolean;
  sedes?: Sede[];
  cineIdInicial?: number | null;
  tasaBcvUsd?: number | null;
  onClose: () => void;
  onCreated: (producto: Producto) => void;
}

const CATEGORIAS: CategoriaProducto[] = [
  "combo",
  "cotufas",
  "bebida",
  "golosina",
  "salado",
  "comida",
];

export function ModalCrearProducto({
  open,
  sedes = [],
  cineIdInicial = null,
  tasaBcvUsd = null,
  onClose,
  onCreated,
}: ModalCrearProductoProps) {
  const [cineId, setCineId] = useState<string>(cineIdInicial ? String(cineIdInicial) : "");
  const [nombre, setNombre] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [categoria, setCategoria] = useState<CategoriaProducto>("cotufas");
  const [precioBs, setPrecioBs] = useState("");
  const [precio, setPrecio] = useState("");
  const [stockActual, setStockActual] = useState("0");
  const [stockMinimo, setStockMinimo] = useState("10");
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (open) {
      setCineId(cineIdInicial ? String(cineIdInicial) : "");
    }
  }, [open, cineIdInicial]);

  function reset() {
    setCineId(cineIdInicial ? String(cineIdInicial) : "");
    setNombre("");
    setDescripcion("");
    setCategoria("cotufas");
    setPrecioBs("");
    setPrecio("");
    setStockActual("0");
    setStockMinimo("10");
    setError(null);
  }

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

  function handleClose() {
    if (enviando) return;
    reset();
    onClose();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const precioBsNum = precioBs.trim() ? Number(precioBs) : null;
    const precioNum =
      precio.trim() && Number.isFinite(Number(precio))
        ? Number(precio)
        : precioBsNum && tasaBcvUsd && tasaBcvUsd > 0
          ? Number((precioBsNum / tasaBcvUsd).toFixed(2))
          : NaN;
    const actualNum = Number(stockActual);
    const minNum = Number(stockMinimo);

    if (!nombre.trim()) {
      setError("Indique el nombre del producto.");
      return;
    }
    if (!Number.isFinite(precioNum) || precioNum <= 0) {
      setError("Indique un precio válido en Bs. o USD mayor a 0.");
      return;
    }

    setEnviando(true);
    setError(null);
    try {
      const creado = await api.crearProducto({
        cine_id: cineId ? Number(cineId) : null,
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
        stock_actual: actualNum,
        stock_minimo: minNum,
      });
      reset();
      onCreated(creado);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal
      open={open}
      title="Crear producto"
      description="Alta de producto en el catálogo de caramelería por sede."
      onClose={handleClose}
    >
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="prod-sede" className="mb-1 block text-small font-semibold text-heading">
              Sede
            </label>
            <select
              id="prod-sede"
              value={cineId}
              onChange={(event) => setCineId(event.target.value)}
              className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body"
            >
              <option value="">General (sin sede fija)</option>
              {sedes.map((sede) => (
                <option key={sede.id} value={sede.id}>
                  {sede.nombre} ({sede.ciudad})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="prod-cat" className="mb-1 block text-small font-semibold text-heading">
              Categoría
            </label>
            <select
              id="prod-cat"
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
        </div>

        <div>
          <label htmlFor="prod-nombre" className="mb-1 block text-small font-semibold text-heading">
            Nombre
          </label>
          <input
            id="prod-nombre"
            type="text"
            value={nombre}
            onChange={(event) => setNombre(event.target.value)}
            maxLength={120}
            required
            placeholder="Ej.: Combo 2 Clásico"
            className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body"
          />
        </div>

        <div>
          <label htmlFor="prod-descripcion" className="mb-1 block text-small font-semibold text-heading">
            Descripción (opcional)
          </label>
          <input
            id="prod-descripcion"
            type="text"
            value={descripcion}
            onChange={(event) => setDescripcion(event.target.value)}
            maxLength={300}
            placeholder="Ej.: 1 Cotufa Grande + 2 Bebidas Medianas"
            className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="prod-precio-bs" className="mb-1 block text-small font-semibold text-heading">
              Precio oficial (Bs.)
            </label>
            <input
              id="prod-precio-bs"
              type="number"
              min="0.01"
              step="0.01"
              value={precioBs}
              onChange={(event) => handlePrecioBsChange(event.target.value)}
              placeholder="Ej.: 7500.00"
              className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body tabular-nums"
            />
          </div>

          <div>
            <label htmlFor="prod-precio" className="mb-1 block text-small font-semibold text-heading">
              Precio ref. (USD BCV)
            </label>
            <input
              id="prod-precio"
              type="number"
              min="0.01"
              step="0.01"
              value={precio}
              onChange={(event) => handlePrecioUsdChange(event.target.value)}
              required
              placeholder="8.50"
              className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body tabular-nums"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="prod-stock-actual" className="mb-1 block text-small font-semibold text-heading">
              Stock inicial
            </label>
            <input
              id="prod-stock-actual"
              type="number"
              min={0}
              step={1}
              value={stockActual}
              onChange={(event) => setStockActual(event.target.value)}
              className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body tabular-nums"
            />
          </div>

          <div>
            <label htmlFor="prod-stock-min" className="mb-1 block text-small font-semibold text-heading">
              Stock mínimo
            </label>
            <input
              id="prod-stock-min"
              type="number"
              min={0}
              step={1}
              value={stockMinimo}
              onChange={(event) => setStockMinimo(event.target.value)}
              className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body tabular-nums"
            />
          </div>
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
            onClick={handleClose}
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
            {enviando ? "Guardando…" : "Crear producto"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
