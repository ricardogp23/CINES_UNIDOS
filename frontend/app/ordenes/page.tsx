"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { ConfirmModal } from "@/components/ConfirmModal";
import { ExportarReporteButtons } from "@/components/ExportarReporteButtons";
import { FiltrosOrdenes } from "@/components/FiltrosOrdenes";
import { ModalAsignarTecnico } from "@/components/ModalAsignarTecnico";
import { OrdenCard } from "@/components/OrdenCard";
import { useAuth } from "@/context/AuthContext";
import { useSedeActiva } from "@/context/SedeContext";
import { api, errorMessage } from "@/lib/api";
import {
  ESTADO_ORDEN_LABEL,
  ROLES_GENERAR_PREVENTIVAS,
  ROLES_GESTIONAR_ORDEN,
  TIPO_ACTIVO_LABEL,
} from "@/lib/format";
import type { Activo, Empleado, EstadoOrdenTrabajo, OrdenTrabajo, Sala } from "@/types";

interface Aviso {
  tipo: "success" | "critical";
  texto: string;
}

export default function OrdenesPage() {
  const { user, hasRole } = useAuth();
  const { sedes, sedeActivaId } = useSedeActiva();
  const puedeGestionar = hasRole(ROLES_GESTIONAR_ORDEN);
  const puedeGenerarPreventivas = hasRole(ROLES_GENERAR_PREVENTIVAS);
  const esTecnico = user?.rol === "tecnico";

  const [salas, setSalas] = useState<Sala[]>([]);
  const [activos, setActivos] = useState<Activo[]>([]);
  const [tecnicos, setTecnicos] = useState<Empleado[]>([]);

  const [estado, setEstado] = useState<EstadoOrdenTrabajo | null>(null);
  const [activoId, setActivoId] = useState<number | null>(null);
  const [filtroInicializado, setFiltroInicializado] = useState(false);

  const [ordenes, setOrdenes] = useState<OrdenTrabajo[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pendienteId, setPendienteId] = useState<number | null>(null);
  const [generando, setGenerando] = useState(false);
  const [ordenParaAsignar, setOrdenParaAsignar] = useState<OrdenTrabajo | null>(null);
  const [ordenParaCancelar, setOrdenParaCancelar] = useState<OrdenTrabajo | null>(null);
  const [confirmPreventivas, setConfirmPreventivas] = useState(false);
  const [aviso, setAviso] = useState<Aviso | null>(null);

  useEffect(() => {
    if (!filtroInicializado) {
      const params = new URLSearchParams(window.location.search);
      const rawActivo = params.get("activo_id");
      if (rawActivo) {
        const parsed = Number(rawActivo);
        if (Number.isInteger(parsed) && parsed > 0) {
          setActivoId(parsed);
        }
      }
      setFiltroInicializado(true);
    }
  }, [filtroInicializado]);

  useEffect(() => {
    Promise.all([
      api.listarSalas().catch(() => ({ items: [] as Sala[] })),
      api.getActivos().catch(() => ({ items: [] as Activo[] })),
      api.getTecnicos().catch(() => ({ items: [] as Empleado[] })),
    ]).then(([resSalas, resActivos, resTecnicos]) => {
      setSalas(resSalas.items);
      setActivos(resActivos.items);
      setTecnicos(resTecnicos.items);
    });
  }, []);

  const sedePorId = useMemo(() => new Map(sedes.map((s) => [s.id, s.nombre])), [sedes]);

  const { salaPorId, sedePorSalaId } = useMemo(() => {
    const mapaSala = new Map<number, string>();
    const mapaSede = new Map<number, string>();
    for (const sala of salas) {
      const sede = sala.sede_nombre ?? sedePorId.get(sala.cine_id);
      mapaSala.set(sala.id, sede ? `${sede} · ${sala.nombre}` : sala.nombre);
      if (sede) mapaSede.set(sala.id, sede);
    }
    return { salaPorId: mapaSala, sedePorSalaId: mapaSede };
  }, [salas, sedePorId]);

  const activoPorId = useMemo(() => new Map(activos.map((a) => [a.id, a])), [activos]);
  const tecnicoPorId = useMemo(() => new Map(tecnicos.map((t) => [t.id, t.nombre])), [tecnicos]);

  const activosSedeActiva = useMemo(() => {
    if (!sedeActivaId) return activos;
    const salaIds = new Set(salas.filter((s) => s.cine_id === sedeActivaId).map((s) => s.id));
    return activos.filter((a) => salaIds.has(a.sala_id));
  }, [activos, salas, sedeActivaId]);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const res = await api.getOrdenes({
        estado: estado ?? undefined,
        activoId: activoId ?? undefined,
      });
      setOrdenes(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCargando(false);
    }
  }, [estado, activoId]);

  useEffect(() => {
    if (!filtroInicializado) return;
    void cargar();
  }, [filtroInicializado, cargar]);

  const ordenesVisibles = useMemo(() => {
    if (!sedeActivaId || activoId !== null) return ordenes;
    const activosSet = new Set(activosSedeActiva.map((a) => a.id));
    return ordenes.filter((o) => activosSet.has(o.activo_id));
  }, [ordenes, sedeActivaId, activoId, activosSedeActiva]);

  function etiquetaActivo(id: number): string {
    const activo = activoPorId.get(id);
    if (!activo) return `Equipo #${id}`;
    const sala = salaPorId.get(activo.sala_id) ?? `Sala #${activo.sala_id}`;
    return `${sala} · ${TIPO_ACTIVO_LABEL[activo.tipo]}`;
  }

  function handleAsignada(actualizada: OrdenTrabajo) {
    setOrdenParaAsignar(null);
    setAviso({
      tipo: "success",
      texto: `Técnico asignado a la orden #${actualizada.id} (estado «${ESTADO_ORDEN_LABEL[actualizada.estado]}»).`,
    });
    void cargar();
  }

  async function ejecutarCambioEstado(orden: OrdenTrabajo, nuevoEstado: EstadoOrdenTrabajo) {
    setPendienteId(orden.id);
    setAviso(null);
    try {
      const actualizada = await api.cambiarEstadoOrden(orden.id, { estado: nuevoEstado });
      const saleDelFiltro = estado !== null && actualizada.estado !== estado;
      setOrdenes((actuales) =>
        saleDelFiltro
          ? actuales.filter((item) => item.id !== actualizada.id)
          : actuales.map((item) => (item.id === actualizada.id ? actualizada : item)),
      );
      if (saleDelFiltro) setTotal((t) => (t === null ? t : Math.max(t - 1, 0)));
      setAviso({
        tipo: "success",
        texto: `Orden #${actualizada.id} actualizada a «${ESTADO_ORDEN_LABEL[actualizada.estado]}».`,
      });
    } catch (err) {
      setAviso({ tipo: "critical", texto: errorMessage(err) });
    } finally {
      setPendienteId(null);
      setOrdenParaCancelar(null);
    }
  }

  function handleCambiarEstado(orden: OrdenTrabajo, nuevoEstado: EstadoOrdenTrabajo) {
    if (nuevoEstado === "cancelada") {
      setOrdenParaCancelar(orden);
      return;
    }
    void ejecutarCambioEstado(orden, nuevoEstado);
  }

  async function ejecutarGenerarPreventivas() {
    setGenerando(true);
    setAviso(null);
    try {
      const res = await api.generarPreventivas();
      setAviso({
        tipo: "success",
        texto: `Preventivas ejecutadas: ${res.ordenes_creadas} creadas, ${res.activos_omitidos} omitidas (ya tenían orden pendiente).`,
      });
      void cargar();
    } catch (err) {
      setAviso({ tipo: "critical", texto: errorMessage(err) });
    } finally {
      setGenerando(false);
      setConfirmPreventivas(false);
    }
  }

  function limpiarFiltros() {
    setEstado(null);
    setActivoId(null);
  }

  const totalMostrado = cargando
    ? null
    : sedeActivaId && activoId === null
      ? ordenesVisibles.length
      : total;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-subtle pb-4">
        <div>
          <h1 className="text-h1 text-heading">Órdenes de mantenimiento</h1>
          <p className="mt-1 max-w-prose text-body">
            Asignación de técnicos, seguimiento correctivo y generación de mantenimiento preventivo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ExportarReporteButtons
            path="/reportes/ordenes"
            params={{
              estado,
              activo_id: activoId,
              tecnico_id: esTecnico ? user?.id : undefined,
            }}
            fallbackName="ordenes_mantenimiento"
            onError={(msg) => setError(msg)}
          />
          {puedeGenerarPreventivas && (
            <button
              type="button"
              disabled={generando}
              onClick={() => setConfirmPreventivas(true)}
              className="rounded-sm bg-primary px-4 py-2 text-small font-semibold text-inverse transition-colors hover:bg-secondary disabled:cursor-wait disabled:opacity-60"
            >
              {generando ? "Generando…" : "Generar preventivas"}
            </button>
          )}
        </div>
      </div>

      {aviso && (
        <div
          role={aviso.tipo === "critical" ? "alert" : "status"}
          className={`flex items-start justify-between gap-4 rounded-r-sm border-l-4 bg-surface px-4 py-3 ${
            aviso.tipo === "success" ? "border-success text-success" : "border-danger text-danger"
          }`}
        >
          <p>
            <span aria-hidden="true">{aviso.tipo === "success" ? "✓ " : "⚠ "}</span>
            {aviso.texto}
          </p>
          <button type="button" onClick={() => setAviso(null)} aria-label="Descartar aviso" className="px-1">
            ✕
          </button>
        </div>
      )}

      <FiltrosOrdenes
        estado={estado}
        activoId={activoId}
        activos={activosSedeActiva}
        salaPorId={salaPorId}
        sedePorSalaId={sedePorSalaId}
        total={totalMostrado}
        onEstadoChange={setEstado}
        onActivoChange={setActivoId}
        onLimpiar={limpiarFiltros}
      />

      <section aria-label="Listado de órdenes de mantenimiento" className="rounded-md border border-subtle bg-surface">
        {cargando && (
          <p className="px-4 py-8 text-body" role="status" aria-live="polite">
            Cargando órdenes…
          </p>
        )}

        {!cargando && error && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-4 rounded-r-sm border-l-4 border-danger px-4 py-4">
            <p className="text-danger">
              <span aria-hidden="true">⚠ </span>
              {error}
            </p>
            <button
              type="button"
              onClick={() => void cargar()}
              className="rounded-sm border border-subtle px-3 py-1.5 text-small font-semibold text-heading hover:bg-page"
            >
              Reintentar
            </button>
          </div>
        )}

        {!cargando && !error && ordenesVisibles.length === 0 && (
          <div className="px-4 py-10">
            <p className="font-semibold text-heading">Sin órdenes de mantenimiento para este filtro.</p>
            <p className="mt-1 text-body">
              {estado || activoId
                ? "Pruebe con otro estado o equipo de sala."
                : "No existen órdenes registradas en el circuito."}
            </p>
            {(estado || activoId) && (
              <button
                type="button"
                onClick={limpiarFiltros}
                className="mt-3 rounded-sm border border-subtle bg-surface px-3 py-1.5 text-small font-semibold text-heading hover:bg-page"
              >
                Limpiar filtros
              </button>
            )}
          </div>
        )}

        {!cargando && !error && ordenesVisibles.length > 0 && (
          <ul>
            {ordenesVisibles.map((orden) => (
              <OrdenCard
                key={orden.id}
                orden={orden}
                activoEtiqueta={etiquetaActivo(orden.activo_id)}
                tecnicoNombre={orden.tecnico_id ? tecnicoPorId.get(orden.tecnico_id) ?? null : null}
                puedeGestionar={puedeGestionar}
                esTecnico={esTecnico}
                usuarioId={user?.id ?? 0}
                enProceso={pendienteId === orden.id}
                onAbrirAsignar={setOrdenParaAsignar}
                onCambiarEstado={handleCambiarEstado}
              />
            ))}
          </ul>
        )}
      </section>

      <ModalAsignarTecnico
        orden={ordenParaAsignar}
        tecnicos={tecnicos}
        onClose={() => setOrdenParaAsignar(null)}
        onAssigned={handleAsignada}
      />

      <ConfirmModal
        open={ordenParaCancelar !== null}
        title={ordenParaCancelar ? `Cancelar orden #${ordenParaCancelar.id}` : "Cancelar orden"}
        description={
          ordenParaCancelar
            ? `¿Confirma que desea cancelar la orden de ${etiquetaActivo(ordenParaCancelar.activo_id)}?`
            : ""
        }
        impacto="Una orden cancelada sale del flujo de ejecución técnico y no podrá reabrirse."
        confirmLabel="Sí, cancelar orden"
        variant="danger"
        loading={ordenParaCancelar !== null && pendienteId === ordenParaCancelar.id}
        onConfirm={() => {
          if (ordenParaCancelar) void ejecutarCambioEstado(ordenParaCancelar, "cancelada");
        }}
        onCancel={() => setOrdenParaCancelar(null)}
      />

      <ConfirmModal
        open={confirmPreventivas}
        title="Generar órdenes preventivas"
        description="Se evaluarán todos los equipos de sala con mantenimiento vencido o próximo y se crearán órdenes preventivas en lote."
        impacto="Los equipos que ya tengan una orden abierta serán omitidos automáticamente."
        confirmLabel="Generar preventivas"
        variant="primary"
        loading={generando}
        onConfirm={() => void ejecutarGenerarPreventivas()}
        onCancel={() => setConfirmPreventivas(false)}
      />
    </div>
  );
}
