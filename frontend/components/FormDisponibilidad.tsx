"use client";

import { useEffect, useState, type FormEvent } from "react";

import { api, errorMessage } from "@/lib/api";
import { ROL_LABEL } from "@/lib/format";
import type { Empleado, Rol, Sala, Sede } from "@/types";

const ROLES_CONSULTABLES: readonly Rol[] = ["acomodador", "supervisor", "tecnico", "gerente"];

export function FormDisponibilidad() {
  const [sedes, setSedes] = useState<Sede[]>([]);
  const [sedeId, setSedeId] = useState("");
  const [salasSede, setSalasSede] = useState<Sala[]>([]);
  const [cargandoSalas, setCargandoSalas] = useState(false);
  const [salaId, setSalaId] = useState("");

  const [fechaInicio, setFechaInicio] = useState("");
  const [fechaFin, setFechaFin] = useState("");
  const [rol, setRol] = useState<Rol | "">("");

  const [resultados, setResultados] = useState<Empleado[] | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getSedes()
      .then((res) => setSedes(res.items))
      .catch(() => {
        // Fallback silencioso
      });
  }, []);

  useEffect(() => {
    if (!sedeId) {
      setSalasSede([]);
      setSalaId("");
      return;
    }
    let active = true;
    setSalaId("");
    setCargandoSalas(true);
    api
      .getSalasSede(Number(sedeId))
      .then((lista) => {
        if (!active) return;
        setSalasSede(lista.filter((s) => s.activa));
      })
      .catch(() => {
        if (!active) return;
        setSalasSede([]);
      })
      .finally(() => {
        if (active) setCargandoSalas(false);
      });
    return () => {
      active = false;
    };
  }, [sedeId]);

  const sedeSeleccionada = sedes.find((s) => String(s.id) === sedeId) ?? null;
  const salaSeleccionada = salasSede.find((s) => String(s.id) === salaId) ?? null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!fechaInicio || !fechaFin) {
      setError("Indique fecha de inicio y fecha de fin.");
      return;
    }

    setCargando(true);
    setError(null);
    try {
      const disponibles = await api.getDisponibles({
        fechaInicio: new Date(fechaInicio).toISOString(),
        fechaFin: new Date(fechaFin).toISOString(),
        rol: rol || undefined,
        cineId: sedeId ? Number(sedeId) : undefined,
      });
      setResultados(disponibles);
    } catch (err) {
      setError(errorMessage(err));
      setResultados(null);
    } finally {
      setCargando(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <form
        onSubmit={handleSubmit}
        noValidate
        className="grid gap-4 rounded-md border border-subtle bg-surface p-5 md:grid-cols-3 lg:grid-cols-6 md:items-end"
      >
        <div>
          <label htmlFor="disp-sede" className="mb-1 block text-small font-semibold text-heading">
            1. Sede
          </label>
          <select
            id="disp-sede"
            value={sedeId}
            onChange={(event) => setSedeId(event.target.value)}
            className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body"
          >
            <option value="">Todas las sedes</option>
            {sedes.map((sede) => (
              <option key={sede.id} value={sede.id}>
                {sede.nombre} ({sede.ciudad})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="disp-sala" className="mb-1 block text-small font-semibold text-heading">
            2. Sala <span className="font-normal">(opcional)</span>
          </label>
          <select
            id="disp-sala"
            value={salaId}
            disabled={!sedeId || cargandoSalas}
            onChange={(event) => setSalaId(event.target.value)}
            className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body disabled:bg-page disabled:opacity-60"
          >
            <option value="">
              {!sedeId
                ? "Seleccione una sede"
                : cargandoSalas
                  ? "Buscando salas…"
                  : "Todas las salas"}
            </option>
            {salasSede.map((sala) => (
              <option key={sala.id} value={sala.id}>
                {sala.nombre}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="disp-inicio" className="mb-1 block text-small font-semibold text-heading">
            Fecha y hora de inicio
          </label>
          <input
            id="disp-inicio"
            type="datetime-local"
            value={fechaInicio}
            onChange={(event) => setFechaInicio(event.target.value)}
            required
            className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body"
          />
        </div>

        <div>
          <label htmlFor="disp-fin" className="mb-1 block text-small font-semibold text-heading">
            Fecha y hora de fin
          </label>
          <input
            id="disp-fin"
            type="datetime-local"
            value={fechaFin}
            onChange={(event) => setFechaFin(event.target.value)}
            required
            className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body"
          />
        </div>

        <div>
          <label htmlFor="disp-rol" className="mb-1 block text-small font-semibold text-heading">
            Rol <span className="font-normal">(opcional)</span>
          </label>
          <select
            id="disp-rol"
            value={rol}
            onChange={(event) => setRol(event.target.value as Rol | "")}
            className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body"
          >
            <option value="">Todos los roles</option>
            {ROLES_CONSULTABLES.map((item) => (
              <option key={item} value={item}>
                {ROL_LABEL[item]}
              </option>
            ))}
          </select>
        </div>

        <div>
          <button
            type="submit"
            disabled={cargando}
            className="w-full rounded-sm bg-primary px-4 py-2 font-semibold text-inverse hover:bg-secondary disabled:cursor-wait disabled:opacity-60"
          >
            {cargando ? "Consultando…" : "Consultar"}
          </button>
        </div>
      </form>

      {error && (
        <p role="alert" className="border-l-4 border-danger bg-surface px-4 py-3 text-danger">
          <span aria-hidden="true">⚠ </span>
          {error}
        </p>
      )}

      {resultados !== null && (
        <section
          aria-label="Personal disponible"
          className="rounded-md border border-subtle bg-surface"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle bg-secondary px-4 py-3 text-inverse">
            <div>
              <h2 className="text-body font-semibold">Empleados disponibles</h2>
              {(sedeSeleccionada || salaSeleccionada) && (
                <p className="text-small text-white/80">
                  {sedeSeleccionada ? `Sede: ${sedeSeleccionada.nombre}` : ""}
                  {salaSeleccionada ? ` · ${salaSeleccionada.nombre}` : ""}
                </p>
              )}
            </div>
            <span className="text-small tabular-nums font-semibold">
              {resultados.length} {resultados.length === 1 ? "disponible" : "disponibles"}
            </span>
          </div>

          {resultados.length === 0 ? (
            <p className="px-4 py-8 text-body">
              No hay empleados activos disponibles para la sede y rango horario consultados.
            </p>
          ) : (
            <ul>
              {resultados.map((emp) => (
                <li
                  key={emp.id}
                  className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle px-4 py-3 last:border-b-0"
                >
                  <div>
                    <p className="font-semibold text-heading">{emp.nombre}</p>
                    <p className="text-small">{emp.email}</p>
                  </div>
                  <span className="rounded-sm border border-success bg-surface px-2.5 py-0.5 text-small font-semibold text-success">
                    <span aria-hidden="true">✓ </span>
                    {ROL_LABEL[emp.rol]}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
