"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { ConfirmModal } from "@/components/ConfirmModal";
import { CuadranteTurnos } from "@/components/CuadranteTurnos";
import { ExportarReporteButtons } from "@/components/ExportarReporteButtons";
import { ModalCrearTurno } from "@/components/ModalCrearTurno";
import { ModalDetalleTurno } from "@/components/ModalDetalleTurno";
import { useAuth } from "@/context/AuthContext";
import { api, errorMessage } from "@/lib/api";
import { AREA_TURNO_LABEL, ROL_LABEL, ROLES_GESTIONAR_TURNOS } from "@/lib/format";
import {
  abrirImpresionCartelera,
  duracionHoras,
  toLocalDateKey,
  type DiaSemana,
} from "@/lib/printHorario";
import type { AreaTurno, Empleado, Rol, Sala, Sede, Turno } from "@/types";

const DIAS_CORTO = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

function inicioSemanaLunes(base: Date): Date {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d;
}

function construirDiasSemana(lunes: Date): DiaSemana[] {
  const fmtCompleto = new Intl.DateTimeFormat("es-VE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  return Array.from({ length: 7 }, (_, i) => {
    const fecha = new Date(lunes.getFullYear(), lunes.getMonth(), lunes.getDate() + i);
    const iso = toLocalDateKey(fecha);
    const dd = String(fecha.getDate()).padStart(2, "0");
    return {
      iso,
      labelCorto: `${DIAS_CORTO[fecha.getDay()]} ${dd}`,
      labelCompleto: fmtCompleto.format(fecha),
      fecha,
    };
  });
}

export default function TurnosPage() {
  const { user, hasRole } = useAuth();
  const puedeGestionar = hasRole(ROLES_GESTIONAR_TURNOS);

  const [sedes, setSedes] = useState<Sede[]>([]);
  const [salas, setSalas] = useState<Sala[]>([]);
  const [empleados, setEmpleados] = useState<Empleado[]>([]);

  const [sedeId, setSedeId] = useState<number | null>(null);
  const [sedeInicializada, setSedeInicializada] = useState(false);
  const [vista, setVista] = useState<"semana" | "dia">("semana");
  const [semanaLunes, setSemanaLunes] = useState<Date>(() => inicioSemanaLunes(new Date()));
  const [diaActivoIso, setDiaActivoIso] = useState<string>(() => toLocalDateKey(new Date()));

  const [areaFiltro, setAreaFiltro] = useState<AreaTurno | "">("");
  const [rolFiltro, setRolFiltro] = useState<Rol | "">("");
  const [busquedaEmp, setBusquedaEmp] = useState("");
  const [incluirOtrasSedes, setIncluirOtrasSedes] = useState(true);
  const [mostrarCancelados, setMostrarCancelados] = useState(false);

  const [turnos, setTurnos] = useState<Turno[]>([]);
  const [cargando, setCargando] = useState(true);
  const [copiando, setCopiando] = useState(false);
  const [confirmCopiar, setConfirmCopiar] = useState(false);
  const [verMasFiltros, setVerMasFiltros] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const [modalCrear, setModalCrear] = useState<{
    open: boolean;
    empleadoId: number | null;
    fechaIso: string | null;
  }>({ open: false, empleadoId: null, fechaIso: null });
  const [turnoSeleccionado, setTurnoSeleccionado] = useState<Turno | null>(null);

  const diasSemana = useMemo(() => construirDiasSemana(semanaLunes), [semanaLunes]);

  // Mantener diaActivoIso dentro de la semana visible
  useEffect(() => {
    const primerDia = diasSemana[0];
    if (!diasSemana.some((d) => d.iso === diaActivoIso) && primerDia) {
      setDiaActivoIso(primerDia.iso);
    }
  }, [diasSemana, diaActivoIso]);

  // Cargar catálogos iniciales (sedes, salas, empleados activos)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const paramCine = Number(params.get("cine_id"));

    Promise.all([
      api.getSedes().catch(() => ({ items: [] as Sede[] })),
      api.listarSalas().catch(() => ({ items: [] as Sala[] })),
      api.getEmpleados({ activo: true }).catch(() => ({ items: [] as Empleado[] })),
    ]).then(([resSedes, resSalas, resEmpleados]) => {
      setSedes(resSedes.items);
      setSalas(resSalas.items);
      setEmpleados(resEmpleados.items);

      if (Number.isInteger(paramCine) && paramCine > 0) {
        setSedeId(paramCine);
      } else if (resSedes.items[0]) {
        setSedeId(resSedes.items[0].id);
      }
      setSedeInicializada(true);
    });
  }, []);

  const sedePorId = useMemo(() => new Map(sedes.map((s) => [s.id, s])), [sedes]);
  const salaPorId = useMemo(() => new Map(salas.map((s) => [s.id, s.nombre])), [salas]);
  const empleadoPorId = useMemo(() => new Map(empleados.map((e) => [e.id, e])), [empleados]);

  const cargarTurnos = useCallback(async () => {
    const diaInicio = diasSemana[0];
    const diaFin = diasSemana[6];
    if (!user || !sedeInicializada || !diaInicio || !diaFin) return;
    setCargando(true);
    setError(null);
    try {
      const inicioRango = new Date(
        diaInicio.fecha.getFullYear(),
        diaInicio.fecha.getMonth(),
        diaInicio.fecha.getDate(),
        0,
        0,
        0,
      );
      const finRango = new Date(
        diaFin.fecha.getFullYear(),
        diaFin.fecha.getMonth(),
        diaFin.fecha.getDate(),
        23,
        59,
        59,
      );

      const res = await api.getTurnos({
        empleadoId: puedeGestionar ? undefined : user.id,
        cineId: sedeId ?? undefined,
        area: areaFiltro || undefined,
        fechaDesde: inicioRango.toISOString(),
        fechaHasta: finRango.toISOString(),
      });
      setTurnos(res.items);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCargando(false);
    }
  }, [user, sedeInicializada, diasSemana, puedeGestionar, sedeId, areaFiltro]);

  useEffect(() => {
    void cargarTurnos();
  }, [cargarTurnos]);

  const turnosVisibles = useMemo(() => {
    return turnos.filter((t) => {
      if (!mostrarCancelados && t.estado === "cancelado") return false;
      if (rolFiltro) {
        const emp = empleadoPorId.get(t.empleado_id);
        if (emp && emp.rol !== rolFiltro) return false;
      }
      return true;
    });
  }, [turnos, mostrarCancelados, rolFiltro, empleadoPorId]);

  const empleadosConTurnoSemana = useMemo(
    () => new Set(turnosVisibles.map((t) => t.empleado_id)),
    [turnosVisibles],
  );

  const empleadosVisibles = useMemo(() => {
    const q = busquedaEmp.trim().toLowerCase();
    return empleados
      .filter((emp) => {
        if (!puedeGestionar && user && emp.id !== user.id) return false;
        if (rolFiltro && emp.rol !== rolFiltro) return false;
        if (q && !emp.nombre.toLowerCase().includes(q) && !emp.email.toLowerCase().includes(q)) {
          return false;
        }
        if (sedeId !== null && !incluirOtrasSedes) {
          const perteneceSede = emp.cine_id === sedeId || emp.cine_id === null;
          const tieneTurnoAca = empleadosConTurnoSemana.has(emp.id);
          if (!perteneceSede && !tieneTurnoAca) return false;
        }
        return true;
      })
      .sort((a, b) => {
        // Priorizar empleados asignados a la sede actual o con turnos programados
        const aScore = (a.cine_id === sedeId ? 2 : 0) + (empleadosConTurnoSemana.has(a.id) ? 1 : 0);
        const bScore = (b.cine_id === sedeId ? 2 : 0) + (empleadosConTurnoSemana.has(b.id) ? 1 : 0);
        if (bScore !== aScore) return bScore - aScore;
        return a.nombre.localeCompare(b.nombre);
      });
  }, [
    empleados,
    puedeGestionar,
    user,
    rolFiltro,
    busquedaEmp,
    sedeId,
    incluirOtrasSedes,
    empleadosConTurnoSemana,
  ]);

  // KPIs de la semana visible
  const kpis = useMemo(() => {
    const activos = turnosVisibles.filter((t) => t.estado !== "cancelado");
    const horasPorEmp = new Map<number, number>();
    let totalHoras = 0;

    for (const t of activos) {
      const h = duracionHoras(t);
      totalHoras += h;
      horasPorEmp.set(t.empleado_id, (horasPorEmp.get(t.empleado_id) ?? 0) + h);
    }

    let alertasExceso = 0;
    for (const h of horasPorEmp.values()) {
      if (h > 44) alertasExceso += 1;
    }

    return {
      turnosActivos: activos.length,
      personalProgramado: horasPorEmp.size,
      totalHoras,
      alertasExceso,
    };
  }, [turnosVisibles]);

  function moverSemana(deltaDias: number) {
    setSemanaLunes((prev) => {
      const next = new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() + deltaDias);
      return next;
    });
  }

  function irHoy() {
    const hoy = new Date();
    setSemanaLunes(inicioSemanaLunes(hoy));
    setDiaActivoIso(toLocalDateKey(hoy));
  }

  async function handleCopiarSemanaAnterior() {
    const diaInicio = diasSemana[0];
    if (!sedeId || !diaInicio) return;
    const origen = new Date(
      semanaLunes.getFullYear(),
      semanaLunes.getMonth(),
      semanaLunes.getDate() - 7,
    );
    setCopiando(true);
    setError(null);
    try {
      const res = await api.copiarSemanaTurnos({
        cine_id: sedeId,
        semana_origen_inicio: toLocalDateKey(origen),
        semana_destino_inicio: diaInicio.iso,
      });
      if (res.creados === 0 && res.omitidos_solapamiento === 0) {
        setAviso("La semana anterior no tenía turnos registrados para esta sede.");
      } else {
        setAviso(
          `Se copiaron ${res.creados} turnos desde la semana anterior${
            res.omitidos_solapamiento > 0
              ? ` (${res.omitidos_solapamiento} omitidos por solapamiento).`
              : "."
          }`,
        );
      }
      void cargarTurnos();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCopiando(false);
      setConfirmCopiar(false);
    }
  }

  function handleImprimir() {
    abrirImpresionCartelera({
      sede: sedeId ? sedePorId.get(sedeId) ?? null : null,
      dias: diasSemana,
      empleados: empleadosVisibles,
      turnos: turnosVisibles,
      salaPorId,
      generadoPor: user?.nombre ?? "RRHH Cines Unidos",
    });
  }

  const sedeSeleccionada = sedeId ? sedePorId.get(sedeId) ?? null : null;

  return (
    <div className="space-y-5">
      {/* Cabecera ejecutiva RRHH */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-subtle pb-4">
        <div>
          <h1 className="text-h1 text-heading">Cuadrante de horarios</h1>
          <p className="mt-1 max-w-prose text-body">
            {puedeGestionar
              ? "Asigne turnos diarios o semanales por sede y área haciendo clic en cualquier celda del cuadrante."
              : "Consulte sus turnos programados por semana y día."}
          </p>
        </div>

        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <ExportarReporteButtons
            path="/reportes/turnos"
            params={{
              cine_id: sedeId,
              area: areaFiltro || undefined,
              fecha_desde: diasSemana[0] ? `${diasSemana[0].iso}T00:00:00` : undefined,
              fecha_hasta: diasSemana[diasSemana.length - 1]
                ? `${diasSemana[diasSemana.length - 1]!.iso}T23:59:59`
                : undefined,
            }}
            fallbackName="cuadrante_turnos"
            onError={(msg) => setError(msg)}
          />

          <button
            type="button"
            onClick={handleImprimir}
            className="flex-1 rounded-sm border border-subtle bg-surface px-3.5 py-2 text-small font-semibold text-heading transition-colors hover:border-secondary sm:flex-none"
          >
            Imprimir
          </button>

          {puedeGestionar && sedeId !== null && (
            <button
              type="button"
              onClick={() => setConfirmCopiar(true)}
              disabled={copiando}
              className="flex-1 rounded-sm border border-secondary bg-surface px-3.5 py-2 text-small font-semibold text-secondary-ink transition-colors hover:bg-secondary hover:text-inverse disabled:opacity-60 sm:flex-none"
            >
              {copiando ? "Copiando…" : "Copiar semana anterior"}
            </button>
          )}

          {puedeGestionar && (
            <button
              type="button"
              onClick={() =>
                setModalCrear({
                  open: true,
                  empleadoId: null,
                  fechaIso: diaActivoIso,
                })
              }
              className="w-full rounded-sm bg-primary px-4 py-2 text-small font-semibold text-inverse transition-colors hover:bg-secondary sm:w-auto"
            >
              + Asignar horario
            </button>
          )}
        </div>
      </div>

      {/* KPIs ejecutivos de la semana */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-sm border border-subtle bg-surface px-4 py-3">
          <p className="text-small font-semibold text-muted">Turnos en semana</p>
          <p className="mt-1 font-display text-3xl font-bold tabular-nums text-heading">
            {kpis.turnosActivos}
          </p>
        </div>
        <div className="rounded-sm border border-subtle bg-surface px-4 py-3">
          <p className="text-small font-semibold text-muted">Personal programado</p>
          <p className="mt-1 font-display text-3xl font-bold tabular-nums text-heading">
            {kpis.personalProgramado}
            <span className="ml-1 font-sans text-small font-normal text-muted">
              / {empleadosVisibles.length}
            </span>
          </p>
        </div>
        <div className="rounded-sm border border-subtle bg-surface px-4 py-3">
          <p className="text-small font-semibold text-muted">
            Total horas {sedeSeleccionada ? `· ${sedeSeleccionada.nombre}` : ""}
          </p>
          <p className="mt-1 font-display text-3xl font-bold tabular-nums text-secondary-ink">
            {kpis.totalHoras.toFixed(1)} h
          </p>
        </div>
        <div className="rounded-sm border border-subtle bg-surface px-4 py-3">
          <p className="text-small font-semibold text-muted">
            Alertas jornada (&gt;44 h legales)
          </p>
          <p
            className={`mt-1 font-display text-3xl font-bold tabular-nums ${
              kpis.alertasExceso > 0 ? "text-warning" : "text-success"
            }`}
          >
            {kpis.alertasExceso}
          </p>
        </div>
      </div>

      {aviso && (
        <div
          role="status"
          className="flex items-start justify-between gap-4 border-l-4 border-success bg-surface px-4 py-3 text-success"
        >
          <p>
            <span aria-hidden="true">✓ </span>
            {aviso}
          </p>
          <button
            type="button"
            onClick={() => setAviso(null)}
            aria-label="Descartar aviso"
            className="px-1 font-semibold"
          >
            ✕
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-4 border-l-4 border-danger bg-surface px-4 py-3 text-danger"
        >
          <p>
            <span aria-hidden="true">⚠ </span>
            {error}
          </p>
          <button
            type="button"
            onClick={() => void cargarTurnos()}
            className="rounded-sm border border-subtle px-3 py-1 text-small font-semibold text-heading hover:bg-page"
          >
            Reintentar
          </button>
        </div>
      )}

      {/* Barra de control: Sede + Navegador de semana + Vista Semana/Día */}
      <div className="flex flex-col gap-3 rounded-md border border-subtle bg-surface p-3 sm:p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
            <div className="w-full sm:w-auto">
              <label htmlFor="plan-sede" className="mb-1 block text-small font-semibold text-heading">
                Sede
              </label>
              <select
                id="plan-sede"
                value={sedeId ?? ""}
                onChange={(e) => setSedeId(e.target.value ? Number(e.target.value) : null)}
                className="w-full rounded-sm border border-subtle bg-surface px-3 py-2 text-body font-medium sm:min-w-56"
              >
                <option value="">Todas las sedes ({sedes.length})</option>
                {sedes.map((sede) => (
                  <option key={sede.id} value={sede.id}>
                    {sede.nombre} ({sede.ciudad})
                  </option>
                ))}
              </select>
            </div>

            <div className="w-full sm:w-auto">
              <span className="mb-1 block text-small font-semibold text-heading">
                Semana: {diasSemana[0]?.labelCompleto} – {diasSemana[6]?.labelCompleto}
              </span>
              <div className="grid grid-cols-3 overflow-hidden rounded-sm border border-subtle bg-page sm:inline-flex">
                <button
                  type="button"
                  onClick={() => moverSemana(-7)}
                  className="border-r border-subtle px-3 py-2 text-small font-semibold text-heading hover:bg-surface"
                >
                  ← Anterior
                </button>
                <button
                  type="button"
                  onClick={irHoy}
                  className="border-r border-subtle px-3 py-2 text-small font-semibold text-primary hover:bg-surface"
                >
                  Hoy
                </button>
                <button
                  type="button"
                  onClick={() => moverSemana(7)}
                  className="px-3 py-2 text-small font-semibold text-heading hover:bg-surface"
                >
                  Siguiente →
                </button>
              </div>
            </div>
          </div>

          {/* Conmutador Semana / Día */}
          <div className="grid grid-cols-2 overflow-hidden rounded-sm border border-subtle bg-page p-0.5 sm:inline-flex">
            <button
              type="button"
              onClick={() => setVista("semana")}
              className={`rounded-sm px-3.5 py-1.5 text-small font-semibold ${
                vista === "semana" ? "bg-secondary text-inverse" : "text-body hover:text-heading"
              }`}
            >
              Cuadrante semanal
            </button>
            <button
              type="button"
              onClick={() => setVista("dia")}
              className={`rounded-sm px-3.5 py-1.5 text-small font-semibold ${
                vista === "dia" ? "bg-secondary text-inverse" : "text-body hover:text-heading"
              }`}
            >
              Cobertura diaria
            </button>
          </div>
        </div>

        {/* Búsqueda + filtros secundarios colapsables */}
        <div className="space-y-3 border-t border-subtle pt-3">
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="plan-buscar-emp" className="sr-only">
              Buscar empleado por nombre
            </label>
            <input
              id="plan-buscar-emp"
              type="search"
              value={busquedaEmp}
              onChange={(e) => setBusquedaEmp(e.target.value)}
              placeholder="Buscar empleado…"
              className="min-w-52 flex-1 rounded-sm border border-subtle bg-page px-3 py-1.5 text-small text-heading"
            />

            <button
              type="button"
              onClick={() => setVerMasFiltros((prev) => !prev)}
              aria-expanded={verMasFiltros}
              className="rounded-sm border border-subtle bg-surface px-3 py-1.5 text-small font-semibold text-heading transition-colors hover:border-primary"
            >
              {verMasFiltros
                ? "Ocultar filtros"
                : `Más filtros${
                    [areaFiltro, rolFiltro, mostrarCancelados, sedeId !== null && !incluirOtrasSedes].filter(Boolean).length > 0
                      ? ` (${[areaFiltro, rolFiltro, mostrarCancelados, sedeId !== null && !incluirOtrasSedes].filter(Boolean).length})`
                      : ""
                  }`}
            </button>

            {(busquedaEmp || areaFiltro || rolFiltro || mostrarCancelados) && (
              <button
                type="button"
                onClick={() => {
                  setBusquedaEmp("");
                  setAreaFiltro("");
                  setRolFiltro("");
                  setMostrarCancelados(false);
                }}
                className="rounded-sm border border-subtle bg-page px-3 py-1.5 text-small font-semibold text-heading transition-colors hover:bg-surface"
              >
                Limpiar filtros
              </button>
            )}
          </div>

          {verMasFiltros && (
            <div className="flex flex-wrap items-center gap-3 rounded-sm border border-subtle bg-page p-3">
              <div>
                <label htmlFor="plan-area" className="sr-only">
                  Filtrar por área
                </label>
                <select
                  id="plan-area"
                  value={areaFiltro}
                  onChange={(e) => setAreaFiltro(e.target.value as AreaTurno | "")}
                  className="rounded-sm border border-subtle bg-surface px-3 py-1.5 text-small font-medium text-heading"
                >
                  <option value="">Todas las áreas</option>
                  {(Object.keys(AREA_TURNO_LABEL) as AreaTurno[]).map((a) => (
                    <option key={a} value={a}>
                      {AREA_TURNO_LABEL[a]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="plan-rol" className="sr-only">
                  Filtrar por rol
                </label>
                <select
                  id="plan-rol"
                  value={rolFiltro}
                  onChange={(e) => setRolFiltro(e.target.value as Rol | "")}
                  className="rounded-sm border border-subtle bg-surface px-3 py-1.5 text-small font-medium text-heading"
                >
                  <option value="">Todos los roles</option>
                  {(["acomodador", "supervisor", "tecnico", "gerente"] as Rol[]).map((r) => (
                    <option key={r} value={r}>
                      {ROL_LABEL[r]}
                    </option>
                  ))}
                </select>
              </div>

              {sedeId !== null && (
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-small font-medium text-body">
                  <input
                    type="checkbox"
                    checked={incluirOtrasSedes}
                    onChange={(e) => setIncluirOtrasSedes(e.target.checked)}
                    className="h-4 w-4 accent-primary"
                  />
                  Incluir personal de otras sedes
                </label>
              )}

              <label className="inline-flex cursor-pointer items-center gap-1.5 text-small font-medium text-body">
                <input
                  type="checkbox"
                  checked={mostrarCancelados}
                  onChange={(e) => setMostrarCancelados(e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
                Mostrar cancelados
              </label>
            </div>
          )}
        </div>
      </div>

      {/* Cuadrante semanal / Cobertura diaria */}
      {cargando ? (
        <div
          role="status"
          className="rounded-md border border-subtle bg-surface px-6 py-12 text-center text-body"
        >
          Cargando planificación semanal…
        </div>
      ) : (
        <CuadranteTurnos
          vista={vista}
          dias={diasSemana}
          diaActivoIso={diaActivoIso}
          onDiaActivoChange={setDiaActivoIso}
          empleados={empleadosVisibles}
          turnos={turnosVisibles}
          sedeActivaId={sedeId}
          sedePorId={sedePorId}
          salaPorId={salaPorId}
          puedeGestionar={puedeGestionar}
          onClickCelda={(empId, fechaIso) =>
            setModalCrear({ open: true, empleadoId: empId, fechaIso })
          }
          onSelectTurno={setTurnoSeleccionado}
        />
      )}

      {puedeGestionar && (
        <ModalCrearTurno
          open={modalCrear.open}
          empleados={empleados}
          salas={salas}
          sedes={sedes}
          diasSemana={diasSemana}
          sedeInicialId={sedeId}
          empleadoInicialId={modalCrear.empleadoId}
          fechaInicialIso={modalCrear.fechaIso}
          onClose={() => setModalCrear({ open: false, empleadoId: null, fechaIso: null })}
          onSaved={({ creados, errores, detalleError }) => {
            setModalCrear({ open: false, empleadoId: null, fechaIso: null });
            setAviso(
              errores > 0
                ? `Se programaron ${creados} turnos y ${errores} fueron omitidos (${detalleError ?? "conflicto de horario"}).`
                : creados === 1
                  ? "Turno programado correctamente."
                  : `Se programaron ${creados} turnos en la semana correctamente.`,
            );
            void cargarTurnos();
          }}
        />
      )}

      <ModalDetalleTurno
        turno={turnoSeleccionado}
        empleado={turnoSeleccionado ? empleadoPorId.get(turnoSeleccionado.empleado_id) ?? null : null}
        empleados={empleados}
        sedes={sedes}
        salas={salas}
        sedeNombre={
          turnoSeleccionado?.cine_id
            ? sedePorId.get(turnoSeleccionado.cine_id)?.nombre ?? `Sede #${turnoSeleccionado.cine_id}`
            : "Sin sede"
        }
        salaPorId={salaPorId}
        puedeGestionar={puedeGestionar}
        onClose={() => setTurnoSeleccionado(null)}
        onUpdated={(_actualizado, mensaje) => {
          setTurnoSeleccionado(null);
          setAviso(mensaje);
          void cargarTurnos();
        }}
      />

      <ConfirmModal
        open={confirmCopiar}
        title="Copiar turnos de la semana anterior"
        description={`Se replicarán los turnos de la semana previa hacia ${diasSemana[0]?.labelCompleto ?? "la semana actual"} para ${sedeSeleccionada?.nombre ?? "esta sede"}.`}
        impacto="Esta operación crea turnos en lote. Los horarios que solapen con asignaciones existentes serán omitidos automáticamente."
        confirmLabel="Sí, copiar semana"
        variant="primary"
        loading={copiando}
        onConfirm={() => void handleCopiarSemanaAnterior()}
        onCancel={() => setConfirmCopiar(false)}
      />
    </div>
  );
}
