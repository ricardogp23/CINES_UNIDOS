"use client";

import { useEffect, useState, type FormEvent } from "react";

import { Modal } from "@/components/Modal";
import { api, errorMessage } from "@/lib/api";
import { TIPO_ACTIVO_LABEL } from "@/lib/format";
import type { Activo, Sala, Sede, TipoActivo } from "@/types";

interface ModalCrearActivoProps {
  open: boolean;
  salas: Sala[];
  onClose: () => void;
  onCreated: (activo: Activo) => void;
}

const TIPOS: TipoActivo[] = ["proyector", "sonido", "refrigeracion"];

export function ModalCrearActivo({ open, salas, onClose, onCreated }: ModalCrearActivoProps) {
  const [sedes, setSedes] = useState<Sede[]>([]);
  const [sedeId, setSedeId] = useState("");
  const [salasSede, setSalasSede] = useState<Sala[]>([]);
  const [cargandoSalas, setCargandoSalas] = useState(false);

  const [salaId, setSalaId] = useState("");
  const [tipo, setTipo] = useState<TipoActivo>("proyector");
  const [modelo, setModelo] = useState("");
  const [horasUso, setHorasUso] = useState("0");
  const [proximoMtto, setProximoMtto] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (!open || sedes.length > 0) return;
    api
      .getSedes()
      .then((res) => setSedes(res.items))
      .catch(() => {
        // Fallback silencioso
      });
  }, [open, sedes.length]);

  useEffect(() => {
    if (!sedeId) {
      setSalasSede([]);
      setSalaId("");
      return;
    }
    let active = true;
    const cineNum = Number(sedeId);
    setSalaId("");
    setCargandoSalas(true);
    api
      .getSalasSede(cineNum)
      .then((lista) => {
        if (!active) return;
        setSalasSede(lista.filter((s) => s.activa));
      })
      .catch(() => {
        if (!active) return;
        setSalasSede(salas.filter((s) => s.cine_id === cineNum && s.activa));
      })
      .finally(() => {
        if (active) setCargandoSalas(false);
      });

    return () => {
      active = false;
    };
  }, [sedeId, salas]);

  function reset() {
    setSedeId("");
    setSalasSede([]);
    setSalaId("");
    setTipo("proyector");
    setModelo("");
    setHorasUso("0");
    setProximoMtto("");
    setError(null);
  }

  function handleClose() {
    if (enviando) return;
    reset();
    onClose();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sedeId) {
      setError("Seleccione primero la sede.");
      return;
    }
    if (!salaId) {
      setError("Seleccione la sala donde opera el activo.");
      return;
    }
    if (!modelo.trim()) {
      setError("Indique el modelo del equipo.");
      return;
    }
    const horasNum = Number(horasUso);
    if (!Number.isInteger(horasNum) || horasNum < 0) {
      setError("Las horas de uso deben ser un entero mayor o igual a 0.");
      return;
    }

    setEnviando(true);
    setError(null);
    try {
      const creado = await api.crearActivo({
        sala_id: Number(salaId),
        tipo,
        modelo: modelo.trim(),
        horas_uso: horasNum,
        proximo_mantenimiento: proximoMtto ? new Date(proximoMtto).toISOString() : null,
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
      title="Crear activo"
      description="Seleccione la sede y la sala del equipo técnico para el seguimiento de mantenimiento preventivo."
      onClose={handleClose}
    >
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="activo-sede" className="mb-1 block text-small font-semibold text-heading">
              1. Sede
            </label>
            <select
              id="activo-sede"
              value={sedeId}
              onChange={(event) => setSedeId(event.target.value)}
              required
              className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body"
            >
              <option value="">Seleccione una sede</option>
              {sedes.map((sede) => (
                <option key={sede.id} value={sede.id}>
                  {sede.nombre} ({sede.ciudad})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="activo-sala" className="mb-1 block text-small font-semibold text-heading">
              2. Sala
            </label>
            <select
              id="activo-sala"
              value={salaId}
              onChange={(event) => setSalaId(event.target.value)}
              disabled={!sedeId || cargandoSalas}
              required
              className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body disabled:bg-page disabled:opacity-60"
            >
              <option value="">
                {!sedeId
                  ? "Primero seleccione sede"
                  : cargandoSalas
                    ? "Buscando salas…"
                    : salasSede.length === 0
                      ? "Sin salas activas"
                      : "Seleccione una sala"}
              </option>
              {salasSede.map((sala) => (
                <option key={sala.id} value={sala.id}>
                  {sala.nombre}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="activo-tipo" className="mb-1 block text-small font-semibold text-heading">
              Tipo
            </label>
            <select
              id="activo-tipo"
              value={tipo}
              onChange={(event) => setTipo(event.target.value as TipoActivo)}
              className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body"
            >
              {TIPOS.map((item) => (
                <option key={item} value={item}>
                  {TIPO_ACTIVO_LABEL[item]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="activo-modelo" className="mb-1 block text-small font-semibold text-heading">
              Modelo
            </label>
            <input
              id="activo-modelo"
              type="text"
              value={modelo}
              onChange={(event) => setModelo(event.target.value)}
              maxLength={120}
              required
              placeholder="Ej.: Barco SP4K-25B"
              className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="activo-horas" className="mb-1 block text-small font-semibold text-heading">
              Horas de uso iniciales
            </label>
            <input
              id="activo-horas"
              type="number"
              min={0}
              step={1}
              value={horasUso}
              onChange={(event) => setHorasUso(event.target.value)}
              className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body tabular-nums"
            />
          </div>

          <div>
            <label htmlFor="activo-proximo" className="mb-1 block text-small font-semibold text-heading">
              Próximo mantenimiento <span className="font-normal">(opcional)</span>
            </label>
            <input
              id="activo-proximo"
              type="datetime-local"
              value={proximoMtto}
              onChange={(event) => setProximoMtto(event.target.value)}
              className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body"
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
            {enviando ? "Guardando…" : "Crear activo"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
