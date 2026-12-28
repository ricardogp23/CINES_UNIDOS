"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

import { Modal } from "@/components/Modal";
import { useSedeActiva } from "@/context/SedeContext";
import { api, errorMessage } from "@/lib/api";
import { TIPO_ACTIVO_LABEL } from "@/lib/format";
import type {
  Activo,
  Empleado,
  EquipoAfectadoItem,
  Incidencia,
  IncidenciaEstadoConfig,
  PrioridadIncidencia,
  Sala,
  Sede,
} from "@/types";

interface ReportarIncidenciaModalProps {
  open: boolean;
  salas: Sala[];
  estadosConfig: IncidenciaEstadoConfig[];
  empleadoId: number;
  onClose: () => void;
  onCreated: (incidencia: Incidencia) => void;
}

const PRIORIDADES: { value: PrioridadIncidencia; label: string }[] = [
  { value: "baja", label: "Baja" },
  { value: "media", label: "Media" },
  { value: "alta", label: "Alta" },
];

export function ReportarIncidenciaModal({
  open,
  salas,
  estadosConfig,
  empleadoId,
  onClose,
  onCreated,
}: ReportarIncidenciaModalProps) {
  const { sedeActivaId } = useSedeActiva();

  const [sedes, setSedes] = useState<Sede[]>([]);
  const [empleados, setEmpleados] = useState<Empleado[]>([]);
  const [cargandoSedes, setCargandoSedes] = useState(false);
  const [errorSedes, setErrorSedes] = useState<string | null>(null);
  const [sedeId, setSedeId] = useState("");
  const [salasSede, setSalasSede] = useState<Sala[]>([]);
  const [cargandoSalas, setCargandoSalas] = useState(false);

  const [salaId, setSalaId] = useState("");
  const [activosSala, setActivosSala] = useState<Activo[]>([]);
  const [cargandoActivos, setCargandoActivos] = useState(false);
  const [equiposSeleccionados, setEquiposSeleccionados] = useState<
    Record<number, { selected: boolean; serialNota: string }>
  >({});

  const [asunto, setAsunto] = useState("");
  const [estadoInicial, setEstadoInicial] = useState("abierta");
  const [prioridad, setPrioridad] = useState<PrioridadIncidencia>("media");
  const [responsableId, setResponsableId] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{
    asunto?: string;
    sede?: string;
    sala?: string;
    desc?: string;
  }>({});
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const cargarCatalogos = useCallback(async () => {
    setCargandoSedes(true);
    setErrorSedes(null);
    try {
      const [resSedes, resEmps] = await Promise.all([
        api.getSedes(),
        api
          .getEmpleados({ activo: true })
          .catch(() => ({ items: [] as Empleado[], total: 0, limit: 200, offset: 0 })),
      ]);
      setSedes(resSedes.items);
      setEmpleados(resEmps.items);
    } catch (err) {
      setErrorSedes(errorMessage(err));
    } finally {
      setCargandoSedes(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    if (sedes.length === 0) {
      void cargarCatalogos();
    }
    if (!sedeId && sedeActivaId) {
      setSedeId(String(sedeActivaId));
    }
    if (estadosConfig.length > 0 && !estadosConfig.some((e) => e.codigo === estadoInicial)) {
      const firstOpen = estadosConfig.find((e) => !e.es_cierre) ?? estadosConfig[0];
      if (firstOpen) setEstadoInicial(firstOpen.codigo);
    }
  }, [open, sedes.length, sedeActivaId, sedeId, estadosConfig, estadoInicial, cargarCatalogos]);

  // Cargar salas de la sede seleccionada
  useEffect(() => {
    if (!sedeId) {
      setSalasSede([]);
      setSalaId("");
      setActivosSala([]);
      setEquiposSeleccionados({});
      return;
    }
    let active = true;
    const cineNum = Number(sedeId);
    setSalaId("");
    setActivosSala([]);
    setEquiposSeleccionados({});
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

  // Cargar equipos/activos reales de la sala seleccionada (paridad con productos de factura en Venelectronics)
  useEffect(() => {
    if (!salaId) {
      setActivosSala([]);
      setEquiposSeleccionados({});
      return;
    }
    let active = true;
    setCargandoActivos(true);
    setEquiposSeleccionados({});
    api
      .getActivos({ salaId: Number(salaId) })
      .then((res) => {
        if (!active) return;
        setActivosSala(res.items);
      })
      .catch(() => {
        if (!active) return;
        setActivosSala([]);
      })
      .finally(() => {
        if (active) setCargandoActivos(false);
      });

    return () => {
      active = false;
    };
  }, [salaId]);

  const tieneBorrador =
    asunto.trim().length > 0 || descripcion.trim().length > 0 || salaId !== "";

  function toggleEquipo(activo: Activo) {
    setEquiposSeleccionados((prev) => {
      const curr = prev[activo.id];
      const nextSelected = !curr?.selected;
      return {
        ...prev,
        [activo.id]: {
          selected: nextSelected,
          serialNota: curr?.serialNota ?? "",
        },
      };
    });
  }

  function reset() {
    setSedeId(sedeActivaId ? String(sedeActivaId) : "");
    setSalasSede([]);
    setSalaId("");
    setActivosSala([]);
    setEquiposSeleccionados({});
    setAsunto("");
    setEstadoInicial(estadosConfig.find((e) => !e.es_cierre)?.codigo ?? "abierta");
    setPrioridad("media");
    setResponsableId("");
    setDescripcion("");
    setFieldErrors({});
    setError(null);
  }

  function handleClose() {
    if (enviando) return;
    reset();
    onClose();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors: { asunto?: string; sede?: string; sala?: string; desc?: string } = {};
    if (asunto.trim().length < 3) nextErrors.asunto = "Indique un asunto breve (mínimo 3 caracteres).";
    if (!sedeId) nextErrors.sede = "Seleccione la sede.";
    if (!salaId) nextErrors.sala = "Seleccione la sala afectada.";
    if (descripcion.trim().length < 3) nextErrors.desc = "Describa la falla o diagnóstico inicial (mínimo 3 caracteres).";

    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setError("Revise los campos marcados antes de crear la incidencia.");
      return;
    }

    const equiposPayload: EquipoAfectadoItem[] = activosSala
      .filter((a) => equiposSeleccionados[a.id]?.selected)
      .map((a) => ({
        activo_id: a.id,
        tipo: TIPO_ACTIVO_LABEL[a.tipo] ?? a.tipo,
        modelo: a.modelo,
        serial_nota: equiposSeleccionados[a.id]?.serialNota.trim() || null,
      }));

    setEnviando(true);
    setError(null);
    try {
      const creada = await api.reportarIncidencia({
        sala_id: Number(salaId),
        empleado_reporta_id: empleadoId,
        asunto: asunto.trim(),
        estado: estadoInicial,
        prioridad,
        responsable_id: responsableId ? Number(responsableId) : null,
        equipos_afectados: equiposPayload,
        descripcion: descripcion.trim(),
      });
      reset();
      onCreated(creada);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setEnviando(false);
    }
  }

  const totalEquiposSel = Object.values(equiposSeleccionados).filter((v) => v.selected).length;

  return (
    <Modal
      open={open}
      title="Registrar nueva incidencia operativa"
      description="Seleccione la sede y sala, marque los equipos afectados si aplica, y defina la clasificación inicial del caso."
      maxWidthClass="max-w-3xl"
      closeOnBackdrop={!tieneBorrador && !enviando}
      onClose={handleClose}
    >
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
        {errorSedes && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-r-sm border-l-4 border-danger bg-page px-3 py-2 text-small text-danger"
          >
            <span>No se pudieron cargar las sedes: {errorSedes}</span>
            <button
              type="button"
              onClick={() => void cargarCatalogos()}
              className="shrink-0 rounded-sm border border-subtle bg-surface px-2.5 py-1 font-semibold text-heading hover:bg-page"
            >
              Reintentar
            </button>
          </div>
        )}

        {/* PASO 1: SEDE Y SALA */}
        <div className="space-y-3">
          <p className="text-small font-semibold text-heading">1. Ubicación del incidente (Sede y Sala)</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="inc-sede" className="mb-1 block text-small font-medium text-muted">
                Sede *
              </label>
              <select
                id="inc-sede"
                value={sedeId}
                onChange={(event) => {
                  setSedeId(event.target.value);
                  setFieldErrors((prev) => ({ ...prev, sede: undefined }));
                }}
                aria-invalid={Boolean(fieldErrors.sede)}
                disabled={cargandoSedes}
                required
                className={`h-9 w-full rounded-sm border bg-page px-3 text-small text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60 ${
                  fieldErrors.sede ? "border-danger" : "border-subtle"
                }`}
              >
                <option value="">{cargandoSedes ? "Cargando sedes…" : "Seleccione una sede"}</option>
                {sedes.map((sede) => (
                  <option key={sede.id} value={sede.id}>
                    {sede.nombre} ({sede.ciudad})
                  </option>
                ))}
              </select>
              {fieldErrors.sede && <p className="mt-1 text-small text-danger">{fieldErrors.sede}</p>}
            </div>

            <div>
              <label htmlFor="inc-sala" className="mb-1 block text-small font-medium text-muted">
                Sala afectada *
              </label>
              <select
                id="inc-sala"
                value={salaId}
                onChange={(event) => {
                  setSalaId(event.target.value);
                  setFieldErrors((prev) => ({ ...prev, sala: undefined }));
                }}
                aria-invalid={Boolean(fieldErrors.sala)}
                disabled={!sedeId || cargandoSalas}
                required
                className={`h-9 w-full rounded-sm border bg-page px-3 text-small text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60 disabled:opacity-60 ${
                  fieldErrors.sala ? "border-danger" : "border-subtle"
                }`}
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
                    {sala.nombre} · {sala.capacidad} but.
                  </option>
                ))}
              </select>
              {fieldErrors.sala && <p className="mt-1 text-small text-danger">{fieldErrors.sala}</p>}
            </div>
          </div>
        </div>

        {/* PASO 2: EQUIPOS DE SALA AFECTADOS (igual a selección de equipos en Venelectronics) */}
        {salaId && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-small font-semibold text-heading">
                2. Equipos de la sala afectados <span className="font-normal text-muted">(opcional · genera OT automática)</span>
              </p>
              <span className="text-small tabular-nums text-muted">
                {totalEquiposSel} seleccionados
              </span>
            </div>

            {cargandoActivos ? (
              <p className="rounded-sm border border-subtle bg-page px-3 py-2.5 text-small text-muted">
                Cargando equipos técnicos de la sala…
              </p>
            ) : activosSala.length === 0 ? (
              <p className="rounded-sm border border-subtle bg-page px-3 py-2.5 text-small text-muted">
                Esta sala no tiene equipos técnicos registrados en CMMS. Puede registrar el caso como incidencia operativa general.
              </p>
            ) : (
              <div className="divide-y divide-subtle overflow-hidden rounded-md border border-subtle">
                {activosSala.map((activo) => {
                  const st = equiposSeleccionados[activo.id] ?? { selected: false, serialNota: "" };
                  return (
                    <div
                      key={activo.id}
                      className={`p-3 transition-colors ${
                        st.selected ? "bg-primary/10" : "bg-surface hover:bg-page"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleEquipo(activo)}
                        className="flex w-full items-start gap-3 text-left"
                      >
                        <span
                          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-sm border text-small font-semibold ${
                            st.selected
                              ? "border-primary bg-primary text-inverse"
                              : "border-subtle bg-page text-transparent"
                          }`}
                          aria-hidden="true"
                        >
                          ✓
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-heading">{activo.modelo}</span>
                            <span className="rounded-sm border border-subtle bg-page px-1.5 py-0.5 text-small font-medium text-muted">
                              {TIPO_ACTIVO_LABEL[activo.tipo] ?? activo.tipo}
                            </span>
                          </div>
                          <p className="mt-0.5 text-small tabular-nums text-muted">
                            ID #{activo.id} · {activo.horas_uso.toLocaleString("es-VE")} h de uso
                          </p>
                        </div>
                      </button>

                      {st.selected && (
                        <div className="mt-2.5 pl-8">
                          <label className="mb-1 block text-small font-medium text-muted">
                            Serial físico / Nota de diagnóstico del equipo (opcional)
                          </label>
                          <input
                            type="text"
                            value={st.serialNota}
                            onChange={(e) =>
                              setEquiposSeleccionados((prev) => ({
                                ...prev,
                                [activo.id]: {
                                  selected: true,
                                  serialNota: e.target.value,
                                },
                              }))
                            }
                            placeholder="Ej.: Lámpara con parpadeo / Código error E-14…"
                            className="h-8 w-full rounded-sm border border-subtle bg-surface px-2.5 text-small text-heading placeholder:text-muted focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* PASO 3: CLASIFICACIÓN Y COMENTARIO */}
        <div className="space-y-3 border-t border-subtle pt-4">
          <p className="text-small font-semibold text-heading">3. Clasificación interna y diagnóstico de ingreso</p>

          <div>
            <label htmlFor="inc-asunto" className="mb-1 block text-small font-medium text-muted">
              Asunto del caso *
            </label>
            <input
              id="inc-asunto"
              type="text"
              value={asunto}
              onChange={(event) => {
                setAsunto(event.target.value);
                setFieldErrors((prev) => ({ ...prev, asunto: undefined }));
              }}
              aria-invalid={Boolean(fieldErrors.asunto)}
              maxLength={180}
              required
              placeholder="Ej.: Falla de encendido en proyector principal Sala 3"
              className={`h-9 w-full rounded-sm border bg-page px-3 text-small text-heading placeholder:text-muted focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60 ${
                fieldErrors.asunto ? "border-danger" : "border-subtle"
              }`}
            />
            {fieldErrors.asunto && <p className="mt-1 text-small text-danger">{fieldErrors.asunto}</p>}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="inc-estado" className="mb-1 block text-small font-medium text-muted">
                Estatus inicial
              </label>
              <select
                id="inc-estado"
                value={estadoInicial}
                onChange={(e) => setEstadoInicial(e.target.value)}
                className="h-9 w-full rounded-sm border border-subtle bg-page px-3 text-small text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              >
                {estadosConfig.length > 0 ? (
                  estadosConfig.map((est) => (
                    <option key={est.id} value={est.codigo}>
                      {est.nombre}
                    </option>
                  ))
                ) : (
                  <option value="abierta">Abierta</option>
                )}
              </select>
            </div>

            <div>
              <label htmlFor="inc-prioridad" className="mb-1 block text-small font-medium text-muted">
                Prioridad
              </label>
              <select
                id="inc-prioridad"
                value={prioridad}
                onChange={(event) => setPrioridad(event.target.value as PrioridadIncidencia)}
                className="h-9 w-full rounded-sm border border-subtle bg-page px-3 text-small text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              >
                {PRIORIDADES.map((p) => (
                  <option key={p.value} value={p.value}>
                    Prioridad {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="inc-responsable" className="mb-1 block text-small font-medium text-muted">
                Responsable asignado
              </label>
              <select
                id="inc-responsable"
                value={responsableId}
                onChange={(event) => setResponsableId(event.target.value)}
                className="h-9 w-full rounded-sm border border-subtle bg-page px-3 text-small text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
              >
                <option value="">Sin asignar</option>
                {empleados.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.nombre} ({emp.rol})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="inc-desc" className="mb-1 block text-small font-medium text-muted">
              Comentario / Diagnóstico de recepción *
            </label>
            <textarea
              id="inc-desc"
              value={descripcion}
              onChange={(event) => {
                setDescripcion(event.target.value);
                setFieldErrors((prev) => ({ ...prev, desc: undefined }));
              }}
              aria-invalid={Boolean(fieldErrors.desc)}
              rows={3}
              maxLength={2000}
              required
              placeholder="Describe los síntomas reportados, condiciones de sala, impacto en funciones y acciones tomadas…"
              className={`w-full resize-y rounded-sm border bg-page px-3 py-2 text-small text-heading placeholder:text-muted focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60 ${
                fieldErrors.desc ? "border-danger" : "border-subtle"
              }`}
            />
            {fieldErrors.desc && <p className="mt-1 text-small text-danger">{fieldErrors.desc}</p>}
          </div>
        </div>

        {error && (
          <p role="alert" className="rounded-r-sm border-l-4 border-danger bg-page px-3 py-2 text-small text-danger">
            ! {error}
          </p>
        )}

        <div className="flex justify-end gap-3 border-t border-subtle pt-4">
          <button
            type="button"
            onClick={handleClose}
            disabled={enviando}
            className="rounded-sm border border-subtle px-4 py-2 text-small font-semibold text-body transition-colors hover:bg-page"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={enviando}
            className="rounded-sm bg-primary px-4 py-2 text-small font-semibold text-inverse transition-colors hover:bg-secondary disabled:cursor-wait disabled:opacity-60"
          >
            {enviando ? "Registrando…" : "✓ Crear incidencia"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
