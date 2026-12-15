"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";

import { Modal } from "@/components/Modal";
import { api, errorMessage } from "@/lib/api";
import {
  AREA_TURNO_LABEL,
  PLANTILLAS_HORARIO,
  ROL_LABEL,
  type PlantillaHorario,
} from "@/lib/format";
import type { DiaSemana } from "@/lib/printHorario";
import type { AreaTurno, Empleado, Sala, Sede, TurnoCreatePayload } from "@/types";

interface ModalCrearTurnoProps {
  open: boolean;
  empleados: Empleado[];
  salas: Sala[];
  sedes: Sede[];
  diasSemana: DiaSemana[];
  sedeInicialId?: number | null;
  empleadoInicialId?: number | null;
  fechaInicialIso?: string | null;
  onClose: () => void;
  onSaved: (resumen: { creados: number; errores: number; detalleError?: string }) => void;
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

function areaSugeridaPorRol(rol: Empleado["rol"] | undefined): AreaTurno {
  if (rol === "gerente") return "administracion";
  if (rol === "tecnico") return "mantenimiento";
  if (rol === "supervisor") return "supervision";
  return "sala";
}

function construirIsoRango(fechaIso: string, horaInicio: string, horaFin: string): {
  inicioIso: string;
  finIso: string;
} {
  const inicio = new Date(`${fechaIso}T${horaInicio}:00`);
  const fin = new Date(`${fechaIso}T${horaFin}:00`);
  if (fin <= inicio) {
    fin.setDate(fin.getDate() + 1);
  }
  return { inicioIso: inicio.toISOString(), finIso: fin.toISOString() };
}

export function ModalCrearTurno({
  open,
  empleados,
  salas,
  sedes,
  diasSemana,
  sedeInicialId = null,
  empleadoInicialId = null,
  fechaInicialIso = null,
  onClose,
  onSaved,
}: ModalCrearTurnoProps) {
  const [sedeId, setSedeId] = useState("");
  const [area, setArea] = useState<AreaTurno>("administracion");
  const [salasSede, setSalasSede] = useState<Sala[]>([]);
  const [cargandoSalas, setCargandoSalas] = useState(false);
  const [salasSeleccionadas, setSalasSeleccionadas] = useState<number[]>([]);

  const [incluirOtrasSedes, setIncluirOtrasSedes] = useState(false);
  const [empleadoId, setEmpleadoId] = useState("");

  const [horaInicio, setHoraInicio] = useState("09:00");
  const [horaFin, setHoraFin] = useState("17:00");
  const [diasSeleccionados, setDiasSeleccionados] = useState<string[]>([]);
  const [notas, setNotas] = useState("");

  const [disponiblesIds, setDisponiblesIds] = useState<Set<number> | null>(null);
  const [consultandoDisp, setConsultandoDisp] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  // Precargar valores al abrir el modal (desde botón superior o clic directo en celda)
  useEffect(() => {
    if (!open) return;
    setSedeId(sedeInicialId ? String(sedeInicialId) : sedes[0] ? String(sedes[0].id) : "");

    const empPre = empleadoInicialId
      ? empleados.find((e) => e.id === empleadoInicialId)
      : undefined;
    setArea(empPre ? areaSugeridaPorRol(empPre.rol) : "administracion");
    setSalasSeleccionadas([]);
    setEmpleadoId(empleadoInicialId ? String(empleadoInicialId) : "");
    setIncluirOtrasSedes(false);
    setHoraInicio("09:00");
    setHoraFin("17:00");
    setNotas("");
    setError(null);

    if (fechaInicialIso) {
      setDiasSeleccionados([fechaInicialIso]);
    } else if (diasSemana[0]) {
      setDiasSeleccionados([diasSemana[0].iso]);
    } else {
      setDiasSeleccionados([]);
    }
  }, [open, sedeInicialId, empleadoInicialId, fechaInicialIso, sedes, diasSemana, empleados]);

  // Si el empleado precargado pertenece a otra sede, activar automáticamente el toggle
  useEffect(() => {
    if (!open || !empleadoId || !sedeId) return;
    const emp = empleados.find((e) => e.id === Number(empleadoId));
    if (emp && emp.cine_id !== null && emp.cine_id !== undefined && emp.cine_id !== Number(sedeId)) {
      setIncluirOtrasSedes(true);
    }
  }, [open, empleadoId, sedeId, empleados]);

  // Cargar salas de la sede seleccionada
  useEffect(() => {
    if (!sedeId) {
      setSalasSede([]);
      setSalasSeleccionadas([]);
      return;
    }
    let active = true;
    const cineNum = Number(sedeId);
    setSalasSeleccionadas([]);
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

  // Consultar disponibilidad en vivo del primer día seleccionado
  useEffect(() => {
    if (!open || diasSeleccionados.length === 0 || !horaInicio || !horaFin) {
      setDisponiblesIds(null);
      return;
    }
    const fechaRef = diasSeleccionados[0];
    if (!fechaRef) return;
    let active = true;
    const { inicioIso, finIso } = construirIsoRango(fechaRef, horaInicio, horaFin);

    setConsultandoDisp(true);
    api
      .getDisponibles({
        fechaInicio: inicioIso,
        fechaFin: finIso,
      })
      .then((lista) => {
        if (!active) return;
        setDisponiblesIds(new Set(lista.map((e) => e.id)));
      })
      .catch(() => {
        if (active) setDisponiblesIds(null);
      })
      .finally(() => {
        if (active) setConsultandoDisp(false);
      });

    return () => {
      active = false;
    };
  }, [open, diasSeleccionados, horaInicio, horaFin]);

  const empleadosVisibles = useMemo(() => {
    if (!sedeId || incluirOtrasSedes) return empleados;
    const cineNum = Number(sedeId);
    const filtrados = empleados.filter((e) => e.cine_id === cineNum || e.cine_id === null);
    return filtrados.length > 0 ? filtrados : empleados;
  }, [empleados, sedeId, incluirOtrasSedes]);

  function handleEmpleadoChange(nuevoEmpId: string) {
    setEmpleadoId(nuevoEmpId);
    const emp = empleados.find((e) => e.id === Number(nuevoEmpId));
    if (emp) {
      const sugerida = areaSugeridaPorRol(emp.rol);
      setArea(sugerida);
      if (sugerida === "administracion") {
        setSalasSeleccionadas([]);
      }
    }
  }

  function handleAreaChange(nuevaArea: AreaTurno) {
    setArea(nuevaArea);
    if (nuevaArea === "administracion") {
      setSalasSeleccionadas([]);
    }
  }

  function toggleSala(salaIdNum: number) {
    setSalasSeleccionadas((prev) =>
      prev.includes(salaIdNum) ? prev.filter((id) => id !== salaIdNum) : [...prev, salaIdNum],
    );
  }

  function aplicarPlantilla(p: PlantillaHorario) {
    setHoraInicio(p.horaInicio);
    setHoraFin(p.horaFin);
  }

  function toggleDia(iso: string) {
    setDiasSeleccionados((prev) =>
      prev.includes(iso) ? prev.filter((d) => d !== iso) : [...prev, iso].sort(),
    );
  }

  function seleccionarRangoRapido(indices: number[]) {
    const elegidos = indices
      .map((i) => diasSemana[i]?.iso)
      .filter((v): v is string => Boolean(v));
    setDiasSeleccionados(elegidos);
  }

  function handleClose() {
    if (enviando) return;
    setError(null);
    onClose();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sedeId) {
      setError("Seleccione primero la sede.");
      return;
    }
    if (area === "sala" && salasSeleccionadas.length === 0) {
      setError("Para el área Sala seleccione al menos una sala (o elija otra área como Administración de la sede).");
      return;
    }
    if (!empleadoId) {
      setError("Seleccione un empleado activo.");
      return;
    }
    if (diasSeleccionados.length === 0) {
      setError("Seleccione al menos un día de la semana.");
      return;
    }
    if (!horaInicio || !horaFin) {
      setError("Indique hora de inicio y hora de fin.");
      return;
    }

    const cineNum = Number(sedeId);
    const empNum = Number(empleadoId);
    const salaIdsFinal = area === "administracion" ? [] : salasSeleccionadas;

    const payloads: TurnoCreatePayload[] = diasSeleccionados.map((fechaIso) => {
      const { inicioIso, finIso } = construirIsoRango(fechaIso, horaInicio, horaFin);
      return {
        empleado_id: empNum,
        cine_id: cineNum,
        sala_id: salaIdsFinal[0] ?? null,
        sala_ids: salaIdsFinal,
        area,
        notas: notas.trim() || null,
        fecha_inicio: inicioIso,
        fecha_fin: finIso,
      };
    });

    setEnviando(true);
    setError(null);
    try {
      const primero = payloads[0];
      if (payloads.length === 1 && primero) {
        await api.crearTurno(primero);
        onSaved({ creados: 1, errores: 0 });
      } else {
        const res = await api.crearTurnosLote(payloads);
        if (res.creados.length === 0 && res.errores[0]) {
          setError(res.errores[0].motivo);
          return;
        }
        onSaved({
          creados: res.creados.length,
          errores: res.errores.length,
          detalleError: res.errores[0]?.motivo,
        });
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setEnviando(false);
    }
  }

  const esTurnoNocturno = horaFin <= horaInicio;

  return (
    <Modal
      open={open}
      title="Asignar horario de personal"
      description="Asigne personal a toda la sede (Administración) o a una o varias salas simultáneas por día o semana."
      maxWidthClass="max-w-2xl"
      onClose={handleClose}
    >
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        {/* 1. Sede y Área */}
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="turno-sede" className="mb-1 block text-small font-semibold text-heading">
              1. Sede
            </label>
            <select
              id="turno-sede"
              value={sedeId}
              onChange={(event) => setSedeId(event.target.value)}
              required
              className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body"
            >
              <option value="">Seleccione sede</option>
              {sedes.map((sede) => (
                <option key={sede.id} value={sede.id}>
                  {sede.nombre} ({sede.ciudad})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="turno-area" className="mb-1 block text-small font-semibold text-heading">
              2. Área / Puesto
            </label>
            <select
              id="turno-area"
              value={area}
              onChange={(event) => handleAreaChange(event.target.value as AreaTurno)}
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

        {/* 2. Empleado con disponibilidad en vivo */}
        <div>
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="turno-emp" className="text-small font-semibold text-heading">
              3. Empleado activo
              {consultandoDisp && (
                <span className="ml-2 font-normal text-body">(verificando disponibilidad…)</span>
              )}
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-[12px] font-medium text-body">
              <input
                type="checkbox"
                checked={incluirOtrasSedes}
                onChange={(e) => setIncluirOtrasSedes(e.target.checked)}
                className="h-3.5 w-3.5 accent-primary"
              />
              Incluir personal de otras sedes
            </label>
          </div>

          <select
            id="turno-emp"
            value={empleadoId}
            onChange={(event) => handleEmpleadoChange(event.target.value)}
            required
            className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body"
          >
            <option value="">Seleccione un empleado</option>
            {empleadosVisibles.map((emp) => {
              const disp =
                disponiblesIds === null
                  ? ""
                  : disponiblesIds.has(emp.id)
                    ? " · ✓ Disponible"
                    : " · ⚠ Ocupado en franja";
              return (
                <option key={emp.id} value={emp.id}>
                  {emp.nombre} · {ROL_LABEL[emp.rol]}
                  {disp}
                </option>
              );
            })}
          </select>
        </div>

        {/* 3. Cobertura de salas: Toda la sede o selección múltiple */}
        <div className="rounded-md border border-subtle bg-page p-3">
          {area === "administracion" ? (
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-small font-semibold text-heading">
                  Cobertura: Toda la sede (Administración)
                </p>
                <p className="mt-0.5 text-[12px] text-body">
                  Este turno aplica a la administración general de todo el cine, sin restricción a una sala específica.
                </p>
              </div>
              <span className="shrink-0 rounded-sm border border-secondary bg-surface px-2.5 py-1 text-small font-semibold text-secondary-ink">
                Toda la sede
              </span>
            </div>
          ) : (
            <div>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-small font-semibold text-heading">
                  Salas asignadas en este horario{" "}
                  <span className="font-normal text-body">
                    (
                    {salasSeleccionadas.length === 0
                      ? area === "sala"
                        ? "seleccione 1 o más"
                        : "toda la sede"
                      : `${salasSeleccionadas.length} ${salasSeleccionadas.length === 1 ? "sala" : "salas"}`}
                    )
                  </span>
                </span>

                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  <button
                    type="button"
                    disabled={salasSede.length === 0}
                    onClick={() => setSalasSeleccionadas(salasSede.map((s) => s.id))}
                    className="rounded-sm border border-subtle bg-surface px-2 py-0.5 font-semibold text-heading hover:border-secondary disabled:opacity-50"
                  >
                    Todas las salas ({salasSede.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSalasSeleccionadas([])}
                    className="rounded-sm border border-subtle bg-surface px-2 py-0.5 font-semibold text-body hover:border-secondary hover:text-heading"
                  >
                    {area === "sala" ? "Limpiar" : "Toda la sede (sin sala fija)"}
                  </button>
                </div>
              </div>

              {!sedeId ? (
                <p className="text-[12px] text-body">Seleccione primero una sede para ver sus salas.</p>
              ) : cargandoSalas ? (
                <p className="text-[12px] text-body">Cargando salas activas…</p>
              ) : salasSede.length === 0 ? (
                <p className="text-[12px] text-body">Esta sede no tiene salas activas registradas.</p>
              ) : (
                <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto pt-0.5">
                  {salasSede.map((sala) => {
                    const seleccionada = salasSeleccionadas.includes(sala.id);
                    return (
                      <button
                        key={sala.id}
                        type="button"
                        aria-pressed={seleccionada}
                        onClick={() => toggleSala(sala.id)}
                        className={`inline-flex items-center gap-1 rounded-sm border px-2.5 py-1 text-[12px] font-semibold transition-colors ${
                          seleccionada
                            ? "border-primary bg-primary text-inverse"
                            : "border-subtle bg-surface text-heading hover:border-secondary"
                        }`}
                      >
                        <span aria-hidden="true">{seleccionada ? "✓" : "+"}</span>
                        <span>{sala.nombre}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* 4. Plantillas de horario + horas */}
        <div className="rounded-md border border-subtle bg-page p-3">
          <p className="text-small font-semibold text-heading">Plantillas rápidas de turno</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {PLANTILLAS_HORARIO.map((p) => {
              const activa = horaInicio === p.horaInicio && horaFin === p.horaFin;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => aplicarPlantilla(p)}
                  className={`rounded-sm border px-2.5 py-1 text-[12px] font-semibold transition-colors ${
                    activa
                      ? "border-primary bg-primary text-inverse"
                      : "border-subtle bg-surface text-heading hover:border-secondary"
                  }`}
                >
                  {p.nombre} ({p.horaInicio}–{p.horaFin})
                </button>
              );
            })}
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="turno-h-ini" className="mb-1 block text-small font-semibold text-heading">
                Hora inicio
              </label>
              <input
                id="turno-h-ini"
                type="time"
                value={horaInicio}
                onChange={(e) => setHoraInicio(e.target.value)}
                required
                className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="turno-h-fin" className="mb-1 block text-small font-semibold text-heading">
                Hora fin {esTurnoNocturno && <span className="text-[11px] font-normal text-primary">(cierra día sig.)</span>}
              </label>
              <input
                id="turno-h-fin"
                type="time"
                value={horaFin}
                onChange={(e) => setHoraFin(e.target.value)}
                required
                className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body tabular-nums"
              />
            </div>
          </div>
        </div>

        {/* 5. Selector de días de la semana (lote semanal) */}
        <div>
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <span className="text-small font-semibold text-heading">
              Días a programar ({diasSeleccionados.length} {diasSeleccionados.length === 1 ? "día" : "días"})
            </span>
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => seleccionarRangoRapido([0, 1, 2, 3, 4])}
                className="rounded-sm border border-subtle bg-surface px-2 py-0.5 font-semibold text-body hover:border-secondary hover:text-heading"
              >
                Lun–Vie
              </button>
              <button
                type="button"
                onClick={() => seleccionarRangoRapido([2, 3, 4, 5, 6])}
                className="rounded-sm border border-subtle bg-surface px-2 py-0.5 font-semibold text-body hover:border-secondary hover:text-heading"
              >
                Mié–Dom
              </button>
              <button
                type="button"
                onClick={() => seleccionarRangoRapido([4, 5, 6])}
                className="rounded-sm border border-subtle bg-surface px-2 py-0.5 font-semibold text-body hover:border-secondary hover:text-heading"
              >
                Fin de semana
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1.5">
            {diasSemana.map((dia) => {
              const activo = diasSeleccionados.includes(dia.iso);
              return (
                <button
                  key={dia.iso}
                  type="button"
                  aria-pressed={activo}
                  onClick={() => toggleDia(dia.iso)}
                  className={`rounded-sm border px-1.5 py-2 text-center text-[12px] font-semibold transition-colors ${
                    activo
                      ? "border-primary bg-secondary text-inverse"
                      : "border-subtle bg-surface text-body hover:bg-page"
                  }`}
                >
                  {dia.labelCorto}
                </button>
              );
            })}
          </div>
        </div>

        {/* 6. Notas opcionales */}
        <div>
          <label htmlFor="turno-notas" className="mb-1 block text-small font-semibold text-heading">
            Observaciones (opcional)
          </label>
          <input
            id="turno-notas"
            type="text"
            maxLength={255}
            value={notas}
            onChange={(e) => setNotas(e.target.value)}
            placeholder="Ej.: Mantenimiento preventivo proyectores · Guardia gerencial"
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
            {enviando
              ? "Guardando…"
              : diasSeleccionados.length > 1
                ? `Programar ${diasSeleccionados.length} días`
                : "Guardar turno"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
