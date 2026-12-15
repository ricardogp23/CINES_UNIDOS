"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { ActivoCard } from "@/components/ActivoCard";
import { ExportarReporteButtons } from "@/components/ExportarReporteButtons";
import { FiltrosActivos } from "@/components/FiltrosActivos";
import { ModalCrearActivo } from "@/components/ModalCrearActivo";
import { useAuth } from "@/context/AuthContext";
import { useSedeActiva } from "@/context/SedeContext";
import { api, errorMessage } from "@/lib/api";
import { ROLES_CREAR_ACTIVO } from "@/lib/format";
import type { Activo, Sala, TipoActivo } from "@/types";

export default function ActivosPage() {
  const { hasRole } = useAuth();
  const { sedes, sedeActivaId } = useSedeActiva();
  const puedeCrearActivo = hasRole(ROLES_CREAR_ACTIVO);

  const [salas, setSalas] = useState<Sala[]>([]);
  const [tipo, setTipo] = useState<TipoActivo | null>(null);
  const [salaId, setSalaId] = useState<number | null>(null);
  const [activos, setActivos] = useState<Activo[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalAbierto, setModalAbierto] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  const sedePorId = useMemo(() => new Map(sedes.map((s) => [s.id, s.nombre])), [sedes]);

  const salasVisibles = useMemo(
    () => (sedeActivaId ? salas.filter((s) => s.cine_id === sedeActivaId) : salas),
    [salas, sedeActivaId],
  );

  const salaPorId = useMemo(() => {
    const mapa = new Map<number, string>();
    for (const sala of salas) {
      const sede = sala.sede_nombre ?? sedePorId.get(sala.cine_id);
      mapa.set(sala.id, sede ? `${sede} · ${sala.nombre}` : sala.nombre);
    }
    return mapa;
  }, [salas, sedePorId]);

  const salaIdsSedeActiva = useMemo(() => {
    if (!sedeActivaId) return null;
    return new Set(salas.filter((s) => s.cine_id === sedeActivaId).map((s) => s.id));
  }, [salas, sedeActivaId]);

  useEffect(() => {
    api
      .listarSalas()
      .then((res) => setSalas(res.items))
      .catch(() => setSalas([]));
  }, []);

  useEffect(() => {
    if (salaId && salaIdsSedeActiva && !salaIdsSedeActiva.has(salaId)) {
      setSalaId(null);
    }
  }, [salaId, salaIdsSedeActiva]);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const res = await api.getActivos({
        salaId: salaId ?? undefined,
        tipo: tipo ?? undefined,
      });
      setActivos(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCargando(false);
    }
  }, [salaId, tipo]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const activosVisibles = useMemo(() => {
    if (!salaIdsSedeActiva || salaId !== null) return activos;
    return activos.filter((a) => salaIdsSedeActiva.has(a.sala_id));
  }, [activos, salaIdsSedeActiva, salaId]);

  function handleCreado(creado: Activo) {
    setModalAbierto(false);
    setAviso(`Equipo #${creado.id} (${creado.modelo}) registrado correctamente.`);
    void cargar();
  }

  function limpiarFiltros() {
    setTipo(null);
    setSalaId(null);
  }

  const totalMostrado = cargando
    ? null
    : sedeActivaId && salaId === null
      ? activosVisibles.length
      : total;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-subtle pb-4">
        <div>
          <h1 className="text-h1 text-heading">Equipos de sala</h1>
          <p className="mt-1 max-w-prose text-body">
            Control de proyectores, sonido y refrigeración con alertas de mantenimiento preventivo por sede y sala.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ExportarReporteButtons
            path="/reportes/activos"
            params={{
              cine_id: sedeActivaId,
              sala_id: salaId,
              tipo,
            }}
            fallbackName="equipos_sala"
            onError={(msg) => setError(msg)}
          />
          {puedeCrearActivo && (
            <button
              type="button"
              onClick={() => setModalAbierto(true)}
              className="rounded-sm bg-primary px-4 py-2 text-small font-semibold text-inverse transition-colors hover:bg-secondary"
            >
              + Registrar equipo
            </button>
          )}
        </div>
      </div>

      {aviso && (
        <div
          role="status"
          className="flex items-start justify-between gap-4 rounded-r-sm border-l-4 border-success bg-surface px-4 py-3 text-success"
        >
          <p>
            <span aria-hidden="true">✓ </span>
            {aviso}
          </p>
          <button type="button" onClick={() => setAviso(null)} aria-label="Descartar aviso" className="px-1">
            ✕
          </button>
        </div>
      )}

      <FiltrosActivos
        tipo={tipo}
        salaId={salaId}
        salas={salasVisibles}
        sedes={sedes}
        total={totalMostrado}
        onTipoChange={setTipo}
        onSalaChange={setSalaId}
        onLimpiar={limpiarFiltros}
      />

      <section aria-label="Listado de equipos" className="rounded-md border border-subtle bg-surface">
        {cargando && (
          <p className="px-4 py-8 text-body" role="status" aria-live="polite">
            Cargando equipos de sala…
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

        {!cargando && !error && activosVisibles.length === 0 && (
          <div className="px-4 py-10">
            <p className="font-semibold text-heading">Sin equipos para este filtro.</p>
            <p className="mt-1 text-body">
              {tipo || salaId ? "Pruebe con otro tipo o sala." : "Aún no hay equipos registrados."}
            </p>
            {(tipo || salaId) && (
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

        {!cargando && !error && activosVisibles.length > 0 && (
          <ul>
            {activosVisibles.map((activo) => (
              <ActivoCard
                key={activo.id}
                activo={activo}
                salaNombre={salaPorId.get(activo.sala_id) ?? `Sala #${activo.sala_id}`}
              />
            ))}
          </ul>
        )}
      </section>

      {puedeCrearActivo && (
        <ModalCrearActivo
          open={modalAbierto}
          salas={salas}
          onClose={() => setModalAbierto(false)}
          onCreated={handleCreado}
        />
      )}
    </div>
  );
}
