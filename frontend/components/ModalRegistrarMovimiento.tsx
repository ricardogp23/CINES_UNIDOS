"use client";

import { useEffect, useState, type FormEvent } from "react";

import { Modal } from "@/components/Modal";
import { api, errorMessage } from "@/lib/api";
import { ROL_LABEL, TIPO_MOVIMIENTO_LABEL } from "@/lib/format";
import type { Empleado, Movimiento, Producto, TipoMovimiento } from "@/types";

interface ModalRegistrarMovimientoProps {
  producto: Producto | null;
  empleados: Empleado[];
  usuarioActualId: number;
  onClose: () => void;
  onCreated: (movimiento: Movimiento) => void;
}

const TIPOS: TipoMovimiento[] = ["entrada", "salida", "merma", "consumo_interno"];

export function ModalRegistrarMovimiento({
  producto,
  empleados,
  usuarioActualId,
  onClose,
  onCreated,
}: ModalRegistrarMovimientoProps) {
  const [tipo, setTipo] = useState<TipoMovimiento>("entrada");
  const [cantidad, setCantidad] = useState("1");
  const [empleadoId, setEmpleadoId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (!producto) return;
    setTipo("entrada");
    setCantidad("1");
    setEmpleadoId(String(usuarioActualId));
    setError(null);
  }, [producto, usuarioActualId]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!producto) return;
    if (!empleadoId) {
      setError("Seleccione el empleado responsable.");
      return;
    }

    setEnviando(true);
    setError(null);
    try {
      // Sin validación de stock en frontend: el backend valida atomicidad y devuelve 400.
      const creado = await api.crearMovimiento({
        producto_id: producto.id,
        empleado_id: Number(empleadoId),
        tipo,
        cantidad: Number(cantidad),
      });
      onCreated(creado);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal
      open={producto !== null}
      title={producto ? `Movimiento · ${producto.nombre}` : "Registrar movimiento"}
      description={
        producto
          ? `Stock actual: ${producto.stock_actual.toLocaleString("es-VE")} unidades.`
          : undefined
      }
      onClose={() => {
        if (!enviando) onClose();
      }}
    >
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="mov-tipo" className="mb-1 block text-small font-semibold text-heading">
              Tipo de movimiento
            </label>
            <select
              id="mov-tipo"
              value={tipo}
              onChange={(event) => setTipo(event.target.value as TipoMovimiento)}
              className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body"
            >
              {TIPOS.map((item) => (
                <option key={item} value={item}>
                  {TIPO_MOVIMIENTO_LABEL[item]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="mov-cantidad" className="mb-1 block text-small font-semibold text-heading">
              Cantidad
            </label>
            <input
              id="mov-cantidad"
              type="number"
              step={1}
              value={cantidad}
              onChange={(event) => setCantidad(event.target.value)}
              required
              className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body tabular-nums"
            />
          </div>
        </div>

        <div>
          <label htmlFor="mov-empleado" className="mb-1 block text-small font-semibold text-heading">
            Empleado responsable
          </label>
          <select
            id="mov-empleado"
            value={empleadoId}
            onChange={(event) => setEmpleadoId(event.target.value)}
            required
            className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body"
          >
            <option value="">Seleccione un empleado activo</option>
            {empleados.map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.nombre} · {ROL_LABEL[emp.rol]}
              </option>
            ))}
          </select>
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
            {enviando ? "Registrando…" : "Registrar movimiento"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
