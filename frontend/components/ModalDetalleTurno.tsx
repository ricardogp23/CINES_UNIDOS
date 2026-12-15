"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";

import { Modal } from "@/components/Modal";
import { api, errorMessage } from "@/lib/api";
import {
  AREA_TURNO_LABEL,
  ESTADO_TURNO_LABEL,
  formatCoberturaTurno,
  formatFecha,
  obtenerSalaIdsTurno,
  PLANTILLAS_HORARIO,
  ROL_LABEL,
} from "@/lib/format";
import { duracionHoras, formatHoraLocal, toLocalDateKey } from "@/lib/printHorario";
import type { AreaTurno, Empleado, EstadoTurno, Sala, Sede, Turno } from "@/types";

interface ModalDetalleTurnoProps {
  turno: Turno | null;
  empleado: Empleado | null;
  empleados: Empleado[];
  sedes: Sede[];
  salas: Sala[];
  sedeNombre: string;
  salaPorId: Map<number, string>;
  puedeGestionar: boolean;
  onClose: () => void;
  onUpdated: (actualizado: Turno, mensaje: string) => void;
}

const AREAS: AreaTurno[] = [
  "administracion",
  "sala",
  "mantenimiento",
  "carameleria",
  "taquilla",
  "lobby",
  "proyeccion",
  "supervision",
];

export function ModalDetalleTurno({
  turno,
  empleado,
  empleados,
  sedes,
  salas,
  sedeNombre,
  salaPorId,
  puedeGestionar,
  onClose,
  onUpdated,
}: ModalDetalleTurnoProps) {
  const [modoEditar, setModoEditar] = useState(false);
  const [empleadoId, setEmpleadoId] = useState("");
  const [cineId, setCineId] = useState("");
  const [area, setArea] = useState<AreaTurno>("administracion");
  const [salasSeleccionadas, setSalasSeleccionadas] = useState<number[]>([]);
  const [fecha, setFecha] = useState("");
  const [horaInicio, setHoraInicio] = useState("");
  const [horaFin, setHoraFin] = useState("");
  const [notas, setNotas] = useState("");

  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!turno) {
      setModoEditar(false);
      setError(null);
      return;
    }
    setModoEditar(false);
    setError(null);
    setEmpleadoId(String(turno.empleado_id));
    setCineId(turno.cine_id ? String(turno.cine_id) : "");
    setArea(turno.area);
    setSalasSeleccionadas(obtenerSalaIdsTurno(turno));
    setFecha(toLocalDateKey(turno.fecha_inicio));
    setHoraInicio(formatHoraLocal(turno.fecha_inicio));
    setHoraFin(formatHoraLocal(turno.fecha_fin));
    setNotas(turno.notas ?? "");
  }, [turno]);

  const esEditable =
    turno !== null && (turno.estado === "programado" || turno.estado === "en_curso");

  const salasDeSede = useMemo(
    () => salas.filter((s) => s.activa && (!cineId || s.cine_id === Number(cineId))),
    [salas, cineId],
  );

  const cobertura = turno ? formatCoberturaTurno(turno, salaPorId) : null;

  function toggleSala(salaIdNum: number) {
    setSalasSeleccionadas((prev) =>
      prev.includes(salaIdNum) ? prev.filter((id) => id !== salaIdNum) : [...prev, salaIdNum],
    );
  }

  async function handleCambiarEstado(nuevoEstado: EstadoTurno) {
    if (!turno) return;
    setEnviando(true);
    setError(null);
    try {
      const actualizado = await api.cambiarEstadoTurno(turno.id, nuevoEstado);
      onUpdated(
        actualizado,
        `Turno #${actualizado.id} actualizado a «${ESTADO_TURNO_LABEL[nuevoEstado]}».`,
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setEnviando(false);
    }
  }

  async function handleGuardarEdicion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!turno) return;
    if (!cineId && salasSeleccionadas.length === 0) {
      setError("Indique al menos la sede o seleccione salas.");
      return;
    }
    if (area === "sala" && salasSeleccionadas.length === 0) {
      setError("Seleccione al menos una sala para el área Sala.");
      return;
    }

    const inicio = new Date(`${fecha}T${horaInicio}:00`);
    const fin = new Date(`${fecha}T${horaFin}:00`);
    if (fin <= inicio) fin.setDate(fin.getDate() + 1);

    const salaIdsFinal = area === "administracion" ? [] : salasSeleccionadas;

    setEnviando(true);
    setError(null);
    try {
      const actualizado = await api.actualizarTurno(turno.id, {
        empleado_id: Number(empleadoId),
        cine_id: cineId ? Number(cineId) : null,
        sala_id: salaIdsFinal[0] ?? null,
        sala_ids: salaIdsFinal,
        area,
        notas: notas.trim() || null,
        fecha_inicio: inicio.toISOString(),
        fecha_fin: fin.toISOString(),
      });
      onUpdated(actualizado, `Turno #${actualizado.id} reprogramado correctamente.`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal
      open={turno !== null}
      title={turno ? (modoEditar ? `Editar turno #${turno.id}` : `Turno #${turno.id}`) : "Detalle del turno"}
      description={
        turno
          ? `${empleado ? empleado.nombre : `Empleado #${turno.empleado_id}`} · ${AREA_TURNO_LABEL[turno.area]}`
          : undefined
      }
      maxWidthClass="max-w-2xl"
      onClose={() => {
        if (!enviando) {
          setError(null);
          onClose();
        }
      }}
    >
      {turno && !modoEditar && (
        <div className="flex flex-col gap-4">
          <dl className="grid gap-3 rounded-md border border-subtle bg-page p-4 text-body sm:grid-cols-2">
            <div>
              <dt className="text-[11px] font-bold uppercase tracking-wide text-body">Empleado</dt>
              <dd className="font-semibold text-heading">
                {empleado ? empleado.nombre : `Empleado #${turno.empleado_id}`}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-bold uppercase tracking-wide text-body">Rol</dt>
              <dd>{empleado ? ROL_LABEL[empleado.rol] : "sin dato"}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-bold uppercase tracking-wide text-body">Sede</dt>
              <dd className="font-medium text-heading">{sedeNombre}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-bold uppercase tracking-wide text-body">Área / Puesto</dt>
              <dd className="font-medium text-heading">{AREA_TURNO_LABEL[turno.area]}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-[11px] font-bold uppercase tracking-wide text-body">
                Cobertura / Salas asignadas
              </dt>
              <dd className="mt-1">
                {cobertura && cobertura.salas.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {cobertura.salas.map((nombreSala) => (
                      <span
                        key={nombreSala}
                        className="rounded-sm border border-subtle bg-surface px-2 py-0.5 text-small font-semibold text-heading"
                      >
                        {nombreSala}
                      </span>
                    ))}
                  </div>
                ) : (
                  <span className="inline-block rounded-sm border border-secondary bg-surface px-2.5 py-0.5 text-small font-semibold text-secondary-ink">
                    Toda la sede (sin sala fija)
                  </span>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-bold uppercase tracking-wide text-body">Inicio</dt>
              <dd className="tabular-nums font-semibold text-heading">{formatFecha(turno.fecha_inicio)}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-bold uppercase tracking-wide text-body">Fin</dt>
              <dd className="tabular-nums font-semibold text-heading">{formatFecha(turno.fecha_fin)}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-bold uppercase tracking-wide text-body">Duración</dt>
              <dd className="tabular-nums font-semibold text-heading">
                {duracionHoras(turno).toFixed(1)} horas
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-bold uppercase tracking-wide text-body">Estado</dt>
              <dd className="font-semibold text-heading">{ESTADO_TURNO_LABEL[turno.estado]}</dd>
            </div>
            {turno.notas && (
              <div className="sm:col-span-2">
                <dt className="text-[11px] font-bold uppercase tracking-wide text-body">Observaciones</dt>
                <dd className="text-heading">{turno.notas}</dd>
              </div>
            )}
          </dl>

          {error && (
            <p role="alert" className="border-l-4 border-danger bg-surface px-3 py-2 text-danger">
              <span aria-hidden="true">⚠ </span>
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-subtle pt-4">
            <div className="flex flex-wrap gap-2">
              {puedeGestionar && esEditable && (
                <button
                  type="button"
                  onClick={() => setModoEditar(true)}
                  disabled={enviando}
                  className="rounded-sm bg-primary px-3.5 py-2 text-small font-semibold text-inverse hover:bg-secondary"
                >
                  Editar horario
                </button>
              )}

              {puedeGestionar && turno.estado === "programado" && (
                <button
                  type="button"
                  onClick={() => void handleCambiarEstado("en_curso")}
                  disabled={enviando}
                  className="rounded-sm border border-secondary px-3.5 py-2 text-small font-semibold text-secondary-ink hover:bg-secondary hover:text-inverse"
                >
                  Iniciar turno
                </button>
              )}

              {puedeGestionar && turno.estado === "en_curso" && (
                <button
                  type="button"
                  onClick={() => void handleCambiarEstado("finalizado")}
                  disabled={enviando}
                  className="rounded-sm border border-success px-3.5 py-2 text-small font-semibold text-success hover:bg-success hover:text-inverse"
                >
                  Finalizar turno
                </button>
              )}

              {puedeGestionar && esEditable && (
                <button
                  type="button"
                  onClick={() => void handleCambiarEstado("cancelado")}
                  disabled={enviando}
                  className="rounded-sm border border-danger px-3.5 py-2 text-small font-semibold text-danger hover:bg-danger hover:text-inverse"
                >
                  Cancelar turno
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              disabled={enviando}
              className="rounded-sm border border-subtle px-4 py-2 text-small font-semibold text-body hover:bg-page"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}

      {turno && modoEditar && (
        <form onSubmit={handleGuardarEdicion} noValidate className="flex flex-col gap-4">
          <div>
            <label htmlFor="edit-turno-emp" className="mb-1 block text-small font-semibold text-heading">
              Empleado
            </label>
            <select
              id="edit-turno-emp"
              value={empleadoId}
              onChange={(e) => setEmpleadoId(e.target.value)}
              className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body"
            >
              {empleados.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.nombre} · {ROL_LABEL[emp.rol]}
                </option>
              ))}
            </select>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="edit-turno-sede" className="mb-1 block text-small font-semibold text-heading">
                Sede
              </label>
              <select
                id="edit-turno-sede"
                value={cineId}
                onChange={(e) => {
                  setCineId(e.target.value);
                  setSalasSeleccionadas([]);
                }}
                className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body"
              >
                <option value="">Sin sede</option>
                {sedes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="edit-turno-area" className="mb-1 block text-small font-semibold text-heading">
                Área / Puesto
              </label>
              <select
                id="edit-turno-area"
                value={area}
                onChange={(e) => {
                  const nueva = e.target.value as AreaTurno;
                  setArea(nueva);
                  if (nueva === "administracion") setSalasSeleccionadas([]);
                }}
                className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body"
              >
                {AREAS.map((a) => (
                  <option key={a} value={a}>
                    {AREA_TURNO_LABEL[a]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Selector multi-sala en edición */}
          <div className="rounded-md border border-subtle bg-page p-3">
            {area === "administracion" ? (
              <p className="text-small font-medium text-heading">
                Cobertura: <strong>Toda la sede</strong> (administración general del complejo).
              </p>
            ) : (
              <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-small font-semibold text-heading">
                    Salas asignadas ({salasSeleccionadas.length || "toda la sede"})
                  </span>
                  <div className="flex gap-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setSalasSeleccionadas(salasDeSede.map((s) => s.id))}
                      className="rounded-sm border border-subtle bg-surface px-2 py-0.5 font-semibold text-heading hover:border-secondary"
                    >
                      Todas
                    </button>
                    <button
                      type="button"
                      onClick={() => setSalasSeleccionadas([])}
                      className="rounded-sm border border-subtle bg-surface px-2 py-0.5 font-semibold text-body hover:border-secondary"
                    >
                      Toda la sede
                    </button>
                  </div>
                </div>
                <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
                  {salasDeSede.map((s) => {
                    const sel = salasSeleccionadas.includes(s.id);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        aria-pressed={sel}
                        onClick={() => toggleSala(s.id)}
                        className={`rounded-sm border px-2 py-1 text-[12px] font-semibold ${
                          sel
                            ? "border-primary bg-primary text-inverse"
                            : "border-subtle bg-surface text-heading hover:border-secondary"
                        }`}
                      >
                        {sel ? "✓ " : "+ "}
                        {s.nombre}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {PLANTILLAS_HORARIO.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setHoraInicio(p.horaInicio);
                  setHoraFin(p.horaFin);
                }}
                className="rounded-sm border border-subtle bg-page px-2 py-1 text-[11px] font-semibold text-heading hover:border-primary"
              >
                {p.nombre} ({p.horaInicio}–{p.horaFin})
              </button>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="edit-turno-fecha" className="mb-1 block text-small font-semibold text-heading">
                Día
              </label>
              <input
                id="edit-turno-fecha"
                type="date"
                value={fecha}
                onChange={(e) => setFecha(e.target.value)}
                required
                className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body"
              />
            </div>
            <div>
              <label htmlFor="edit-turno-hi" className="mb-1 block text-small font-semibold text-heading">
                Hora inicio
              </label>
              <input
                id="edit-turno-hi"
                type="time"
                value={horaInicio}
                onChange={(e) => setHoraInicio(e.target.value)}
                required
                className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="edit-turno-hf" className="mb-1 block text-small font-semibold text-heading">
                Hora fin
              </label>
              <input
                id="edit-turno-hf"
                type="time"
                value={horaFin}
                onChange={(e) => setHoraFin(e.target.value)}
                required
                className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body tabular-nums"
              />
            </div>
          </div>

          <div>
            <label htmlFor="edit-turno-notas" className="mb-1 block text-small font-semibold text-heading">
              Observaciones
            </label>
            <input
              id="edit-turno-notas"
              type="text"
              maxLength={255}
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
              className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body"
            />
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
              onClick={() => setModoEditar(false)}
              disabled={enviando}
              className="rounded-sm border border-subtle px-4 py-2 text-small font-semibold text-body hover:bg-page"
            >
              Volver
            </button>
            <button
              type="submit"
              disabled={enviando}
              className="rounded-sm bg-primary px-4 py-2 text-small font-semibold text-inverse hover:bg-secondary disabled:cursor-wait disabled:opacity-60"
            >
              {enviando ? "Guardando…" : "Guardar cambios"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
