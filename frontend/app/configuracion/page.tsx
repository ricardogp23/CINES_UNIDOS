"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import { ConfirmModal } from "@/components/ConfirmModal";
import { ModalAlmacenForm } from "@/components/ModalAlmacenForm";
import { ModalEditarSede } from "@/components/ModalEditarSede";
import { ModalSalaForm } from "@/components/ModalSalaForm";
import { useAuth } from "@/context/AuthContext";
import { api, errorMessage } from "@/lib/api";
import { formatFecha } from "@/lib/format";
import type { Almacen, Sala, Sede, TipoAlmacen } from "@/types";

type ConfigTab = "sedes" | "salas" | "almacenes" | "transitos";

const TIPO_ALMACEN_LABEL: Record<TipoAlmacen, string> = {
  deposito: "Depósito Principal",
  carameleria: "Barra Caramelería",
  cuarto_frio: "Cuarto Frío",
  transito: "Ubicación de Tránsito",
  virtual: "Contrapartida Sistema",
};

export default function ConfiguracionPage() {
  const { ready, user, hasPermission, hasRole } = useAuth();
  const router = useRouter();
  const puedeAdmin = hasPermission("usuarios", "admin") || hasRole(["sistema"]);
  const esSuperusuario = user?.rol === "sistema";

  const [tab, setTab] = useState<ConfigTab>("sedes");
  const [salas, setSalas] = useState<Sala[]>([]);
  const [sedes, setSedes] = useState<Sede[]>([]);
  const [ubicaciones, setUbicaciones] = useState<Almacen[]>([]);

  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [aprovisionando, setAprovisionando] = useState(false);

  // Filtros Sedes
  const [filtroCiudadSede, setFiltroCiudadSede] = useState("");
  const [filtroEstadoSede, setFiltroEstadoSede] = useState("");
  const [busquedaSede, setBusquedaSede] = useState("");

  // Filtros Salas
  const [filtroSedeId, setFiltroSedeId] = useState<string>("");
  const [filtroEstadoSala, setFiltroEstadoSala] = useState<string>("");
  const [busquedaSala, setBusquedaSala] = useState<string>("");

  // Filtros Almacenes físicos
  const [filtroSedeAlm, setFiltroSedeAlm] = useState<string>("");
  const [filtroTipoAlm, setFiltroTipoAlm] = useState<string>("");
  const [filtroEstadoAlm, setFiltroEstadoAlm] = useState<string>("");
  const [busquedaAlm, setBusquedaAlm] = useState("");

  // Filtros Tránsitos (catálogo maestro)
  const [filtroAlcanceTrn, setFiltroAlcanceTrn] = useState<string>("");
  const [filtroEstadoTrn, setFiltroEstadoTrn] = useState<string>("");
  const [busquedaTrn, setBusquedaTrn] = useState("");

  // Modales Sedes y Salas
  const [modalSalaOpen, setModalSalaOpen] = useState(false);
  const [salaEditar, setSalaEditar] = useState<Sala | null>(null);
  const [salaConfirmToggle, setSalaConfirmToggle] = useState<Sala | null>(null);

  const [modalSedeOpen, setModalSedeOpen] = useState(false);
  const [sedeEditar, setSedeEditar] = useState<Sede | null>(null);
  const [sedeConfirmToggle, setSedeConfirmToggle] = useState<Sede | null>(null);

  // Modales Almacenes / Tránsitos (datos maestros)
  const [modalUbicacionOpen, setModalUbicacionOpen] = useState(false);
  const [modoUbicacion, setModoUbicacion] = useState<"almacen" | "transito">("almacen");
  const [ubicacionEditar, setUbicacionEditar] = useState<Almacen | null>(null);
  const [ubicacionConfirmToggle, setUbicacionConfirmToggle] = useState<Almacen | null>(null);

  useEffect(() => {
    if (!ready) return;
    if (user && !puedeAdmin) {
      router.replace("/sedes");
    }
  }, [ready, user, puedeAdmin, router]);

  const cargarTodo = useCallback(async () => {
    if (!puedeAdmin) return;
    setCargando(true);
    setError(null);
    try {
      const [resSalas, resSedes, resUbicaciones] = await Promise.all([
        api.listarSalas(),
        api.getSedes(),
        api.listarAlmacenes({
          incluirVirtuales: false,
          incluirTransito: true,
          soloActivos: false,
        }),
      ]);
      setSalas(resSalas.items);
      setSedes(resSedes.items);
      setUbicaciones(resUbicaciones);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCargando(false);
    }
  }, [puedeAdmin]);

  useEffect(() => {
    if (!ready || !puedeAdmin) return;
    void cargarTodo();
  }, [ready, puedeAdmin, cargarTodo]);

  const sedeMap = useMemo(() => {
    const map = new Map<number, Sede>();
    for (const s of sedes) map.set(s.id, s);
    return map;
  }, [sedes]);

  const almacenesFisicos = useMemo(
    () => ubicaciones.filter((a) => !a.es_virtual && !a.es_transito),
    [ubicaciones],
  );

  const transitosMaestros = useMemo(
    () => ubicaciones.filter((a) => a.es_transito),
    [ubicaciones],
  );

  // Cobertura de almacenes físicos por sede (DEP, CAR, FRI)
  const coberturaAlmacenesPorSede = useMemo(() => {
    const map = new Map<
      number,
      { deposito: boolean; carameleria: boolean; cuarto_frio: boolean; total: number }
    >();
    for (const s of sedes) {
      map.set(s.id, { deposito: false, carameleria: false, cuarto_frio: false, total: 0 });
    }
    for (const a of almacenesFisicos) {
      if (!a.cine_id || !a.activo) continue;
      const curr = map.get(a.cine_id);
      if (!curr) continue;
      curr.total += 1;
      if (a.tipo === "deposito") curr.deposito = true;
      if (a.tipo === "carameleria") curr.carameleria = true;
      if (a.tipo === "cuarto_frio") curr.cuarto_frio = true;
    }
    return map;
  }, [sedes, almacenesFisicos]);

  const sedesIncompletas = useMemo(() => {
    return sedes.filter((s) => {
      const c = coberturaAlmacenesPorSede.get(s.id);
      return !c || !c.deposito || !c.carameleria || !c.cuarto_frio;
    });
  }, [sedes, coberturaAlmacenesPorSede]);

  // --- Sedes filtradas ---
  const ciudadesUnicas = useMemo(
    () => Array.from(new Set(sedes.map((s) => s.ciudad))).sort((a, b) => a.localeCompare(b)),
    [sedes],
  );

  const sedesFiltradas = useMemo(() => {
    const q = busquedaSede.trim().toLowerCase();
    return sedes.filter((s) => {
      if (filtroCiudadSede && s.ciudad !== filtroCiudadSede) return false;
      if (filtroEstadoSede === "activas" && !s.activo) return false;
      if (filtroEstadoSede === "inactivas" && s.activo) return false;
      if (q) {
        if (
          !s.nombre.toLowerCase().includes(q) &&
          !s.ciudad.toLowerCase().includes(q) &&
          !(s.codigo_externo ?? "").toLowerCase().includes(q) &&
          !(s.direccion ?? "").toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [sedes, filtroCiudadSede, filtroEstadoSede, busquedaSede]);

  // --- Salas filtradas ---
  const salasFiltradas = useMemo(() => {
    const q = busquedaSala.trim().toLowerCase();
    return salas.filter((sala) => {
      if (filtroSedeId && String(sala.cine_id) !== filtroSedeId) return false;
      if (filtroEstadoSala === "activas" && !sala.activa) return false;
      if (filtroEstadoSala === "inactivas" && sala.activa) return false;
      if (q) {
        const sede = sedeMap.get(sala.cine_id);
        const nombreSede = (sala.sede_nombre ?? sede?.nombre ?? "").toLowerCase();
        const ciudadSede = (sala.sede_ciudad ?? sede?.ciudad ?? "").toLowerCase();
        if (
          !sala.nombre.toLowerCase().includes(q) &&
          !nombreSede.includes(q) &&
          !ciudadSede.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [salas, filtroSedeId, filtroEstadoSala, busquedaSala, sedeMap]);

  const kpisSalas = useMemo(() => {
    const activas = salasFiltradas.filter((s) => s.activa);
    const capacidadTotal = activas.reduce((acc, s) => acc + s.capacidad, 0);
    const sedesCubiertas = new Set(salasFiltradas.map((s) => s.cine_id)).size;
    return {
      total: salasFiltradas.length,
      activas: activas.length,
      capacidadTotal,
      sedesCubiertas,
    };
  }, [salasFiltradas]);

  // --- Almacenes físicos filtrados (datos maestros) ---
  const almacenesFiltrados = useMemo(() => {
    const q = busquedaAlm.trim().toLowerCase();
    return almacenesFisicos.filter((a) => {
      if (filtroSedeAlm && String(a.cine_id ?? "") !== filtroSedeAlm) return false;
      if (filtroTipoAlm && a.tipo !== filtroTipoAlm) return false;
      if (filtroEstadoAlm === "activos" && !a.activo) return false;
      if (filtroEstadoAlm === "inactivos" && a.activo) return false;
      if (q) {
        if (
          !a.codigo.toLowerCase().includes(q) &&
          !a.nombre.toLowerCase().includes(q) &&
          !(a.sede_nombre ?? "").toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [almacenesFisicos, filtroSedeAlm, filtroTipoAlm, filtroEstadoAlm, busquedaAlm]);

  // --- Tránsitos filtrados (datos maestros) ---
  const transitosFiltrados = useMemo(() => {
    const q = busquedaTrn.trim().toLowerCase();
    return transitosMaestros.filter((t) => {
      if (filtroAlcanceTrn === "circuito" && t.cine_id !== null) return false;
      if (
        filtroAlcanceTrn &&
        filtroAlcanceTrn !== "circuito" &&
        String(t.cine_id ?? "") !== filtroAlcanceTrn
      ) {
        return false;
      }
      if (filtroEstadoTrn === "activos" && !t.activo) return false;
      if (filtroEstadoTrn === "inactivos" && t.activo) return false;
      if (q) {
        if (
          !t.codigo.toLowerCase().includes(q) &&
          !t.nombre.toLowerCase().includes(q) &&
          !(t.sede_nombre ?? "").toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [transitosMaestros, filtroAlcanceTrn, filtroEstadoTrn, busquedaTrn]);

  if (!ready || !puedeAdmin) {
    return (
      <div className="py-12 text-center text-body text-muted">
        Verificando permisos de administrador…
      </div>
    );
  }

  // --- Handlers ---
  async function handleToggleSala(sala: Sala) {
    setBusyId(sala.id);
    setError(null);
    setAviso(null);
    try {
      const updated = await api.actualizarSala(sala.id, { activa: !sala.activa });
      setSalas((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      setAviso(`Sala "${updated.nombre}" ${updated.activa ? "activada" : "desactivada"} correctamente.`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyId(null);
      setSalaConfirmToggle(null);
    }
  }

  async function handleToggleSede(sede: Sede) {
    setBusyId(sede.id);
    setError(null);
    setAviso(null);
    try {
      const updated = await api.actualizarSede(sede.id, { activo: !sede.activo });
      setSedes((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      setAviso(`Sede "${updated.nombre}" ${updated.activo ? "activada" : "desactivada"} correctamente.`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyId(null);
      setSedeConfirmToggle(null);
    }
  }

  async function handleToggleUbicacion(alm: Almacen) {
    setBusyId(alm.id);
    setError(null);
    setAviso(null);
    try {
      const updated = await api.actualizarAlmacen(alm.id, { activo: !alm.activo });
      setAviso(
        `${updated.es_transito ? "Tránsito" : "Almacén"} ${updated.codigo} (${updated.nombre}) ${
          updated.activo ? "activado" : "desactivado"
        } correctamente.`,
      );
      await cargarTodo();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyId(null);
      setUbicacionConfirmToggle(null);
    }
  }

  async function handleAprovisionarFaltantes() {
    setAprovisionando(true);
    setError(null);
    setAviso(null);
    try {
      const res = await api.aprovisionarAlmacenesFaltantes();
      if (res.almacenes_creados === 0) {
        setAviso(
          `Verificación completa (${res.sedes_evaluadas} sedes): todas las sedes cuentan con Depósito, Caramelería y Cuarto Frío.`,
        );
      } else {
        setAviso(
          `Se aprovisionaron ${res.almacenes_creados} almacén(es) faltantes (${res.codigos_creados.join(", ")}).`,
        );
      }
      await cargarTodo();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setAprovisionando(false);
    }
  }

  const tabs: { id: ConfigTab; label: string; count: number }[] = [
    { id: "sedes", label: "Sedes", count: sedes.length },
    { id: "salas", label: "Salas", count: salas.length },
    { id: "almacenes", label: "Almacenes", count: almacenesFisicos.length },
    { id: "transitos", label: "Tránsitos", count: transitosMaestros.length },
  ];

  return (
    <div className="space-y-6">
      {/* Encabezado ejecutivo */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-subtle pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-h1 text-heading">Configuración del Sistema</h1>
            <span
              className={`rounded-sm border px-2 py-0.5 text-small font-semibold ${
                esSuperusuario
                  ? "border-primary/40 bg-primary/10 text-primary-ink"
                  : "border-subtle bg-page text-muted"
              }`}
            >
              {esSuperusuario ? "Superusuario (rol sistema)" : "Administrador operativo (Gerente)"}
            </span>
          </div>
          <p className="mt-1 max-w-prose text-body text-muted">
            Catálogos maestros para crear, configurar y editar sedes, salas, almacenes físicos y ubicaciones de tránsito del sistema.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {tab === "sedes" && (
            <button
              type="button"
              onClick={() => {
                setSedeEditar(null);
                setModalSedeOpen(true);
              }}
              className="press-tactile btn-primary-dark h-9 rounded-sm bg-primary px-4 text-small font-semibold text-inverse hover:bg-secondary"
            >
              + Nueva sede
            </button>
          )}
          {tab === "salas" && (
            <button
              type="button"
              onClick={() => {
                setSalaEditar(null);
                setModalSalaOpen(true);
              }}
              className="press-tactile btn-primary-dark h-9 rounded-sm bg-primary px-4 text-small font-semibold text-inverse hover:bg-secondary"
            >
              + Crear sala
            </button>
          )}
          {tab === "almacenes" && esSuperusuario && (
            <>
              <button
                type="button"
                disabled={aprovisionando}
                onClick={() => void handleAprovisionarFaltantes()}
                className="press-tactile h-9 rounded-sm border border-subtle bg-surface px-3 text-small font-semibold text-heading hover:border-primary hover:text-primary-ink disabled:opacity-50"
              >
                {aprovisionando ? "Verificando…" : "Verificar / aprovisionar sedes"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setModoUbicacion("almacen");
                  setUbicacionEditar(null);
                  setModalUbicacionOpen(true);
                }}
                className="press-tactile btn-primary-dark h-9 rounded-sm bg-primary px-4 text-small font-semibold text-inverse hover:bg-secondary"
              >
                + Nuevo almacén
              </button>
            </>
          )}
          {tab === "transitos" && esSuperusuario && (
            <button
              type="button"
              onClick={() => {
                setModoUbicacion("transito");
                setUbicacionEditar(null);
                setModalUbicacionOpen(true);
              }}
              className="press-tactile btn-primary-dark h-9 rounded-sm bg-primary px-4 text-small font-semibold text-inverse hover:bg-secondary"
            >
              + Nuevo tránsito
            </button>
          )}
        </div>
      </div>

      {/* Submódulos de Configuración */}
      <div className="flex flex-wrap items-center gap-1 border-b border-subtle">
        {tabs.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`press-tactile flex items-center gap-2 border-b-2 px-4 py-2.5 text-small font-semibold ${
                active
                  ? "border-primary text-primary-ink"
                  : "border-transparent text-muted hover:text-heading"
              }`}
            >
              <span>{t.label}</span>
              <span
                className={`rounded-sm px-1.5 py-0.5 text-small tabular-nums ${
                  active ? "bg-primary/10 text-primary-ink" : "bg-page text-muted"
                }`}
              >
                {t.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Alertas */}
      {aviso && (
        <div
          role="status"
          className="reveal-panel flex items-center justify-between gap-3 rounded-r-sm border-l-4 border-success bg-surface px-4 py-3 text-small font-medium text-success"
        >
          <span>✓ {aviso}</span>
          <button type="button" onClick={() => setAviso(null)} className="text-muted hover:text-heading">
            ✕
          </button>
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="reveal-panel flex items-center justify-between gap-3 rounded-r-sm border-l-4 border-danger bg-surface px-4 py-3 text-small font-medium text-danger"
        >
          <span>⚠ {error}</span>
          <button type="button" onClick={() => setError(null)} className="text-muted hover:text-heading">
            ✕
          </button>
        </div>
      )}

      {/* ================================================================= */}
      {/* SUBMÓDULO 1: SEDES                                                */}
      {/* ================================================================= */}
      {tab === "sedes" && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-md border border-subtle bg-surface px-4 py-3.5">
              <p className="text-small text-muted">Sedes registradas</p>
              <p className="mt-1 text-h2 font-semibold tabular-nums text-heading">{sedes.length}</p>
              <p className="mt-0.5 text-small text-muted">{ciudadesUnicas.length} ciudad(es) del país</p>
            </div>
            <div className="rounded-md border border-subtle bg-surface px-4 py-3.5">
              <p className="text-small text-muted">Sedes activas</p>
              <p className="mt-1 text-h2 font-semibold tabular-nums text-success">
                {sedes.filter((s) => s.activo).length}
              </p>
              <p className="mt-0.5 text-small text-muted">
                {sedes.filter((s) => !s.activo).length} inactiva(s)
              </p>
            </div>
            <div className="rounded-md border border-subtle bg-surface px-4 py-3.5">
              <p className="text-small text-muted">Salas activas totales</p>
              <p className="mt-1 text-h2 font-semibold tabular-nums text-heading">
                {sedes.reduce((acc, s) => acc + s.total_salas, 0)}
              </p>
              <p className="mt-0.5 text-small text-muted">En todo el circuito</p>
            </div>
            <div className="rounded-md border border-subtle bg-surface px-4 py-3.5">
              <p className="text-small text-muted">Cobertura almacenes base</p>
              <p
                className={`mt-1 text-h2 font-semibold tabular-nums ${
                  sedesIncompletas.length === 0 ? "text-success" : "text-warning"
                }`}
              >
                {sedes.length - sedesIncompletas.length} / {sedes.length}
              </p>
              <p className="mt-0.5 text-small text-muted">Depósito + Barra + Cuarto Frío</p>
            </div>
          </div>

          <div className="grid gap-3 rounded-md border border-subtle bg-surface p-4 sm:grid-cols-4">
            <div>
              <label htmlFor="sede-ciudad" className="mb-1 block text-small font-semibold text-heading">
                Ciudad
              </label>
              <select
                id="sede-ciudad"
                value={filtroCiudadSede}
                onChange={(e) => setFiltroCiudadSede(e.target.value)}
                className="login-input-themed h-9 w-full rounded-sm border border-subtle bg-surface px-3 text-small text-heading"
              >
                <option value="">Todas las ciudades</option>
                {ciudadesUnicas.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="sede-estado" className="mb-1 block text-small font-semibold text-heading">
                Estado
              </label>
              <select
                id="sede-estado"
                value={filtroEstadoSede}
                onChange={(e) => setFiltroEstadoSede(e.target.value)}
                className="login-input-themed h-9 w-full rounded-sm border border-subtle bg-surface px-3 text-small text-heading"
              >
                <option value="">Todas</option>
                <option value="activas">Activas</option>
                <option value="inactivas">Inactivas</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="sede-buscar" className="mb-1 block text-small font-semibold text-heading">
                Buscar sede, ciudad o código
              </label>
              <input
                id="sede-buscar"
                type="search"
                value={busquedaSede}
                onChange={(e) => setBusquedaSede(e.target.value)}
                placeholder="Ej. Sambil, Líder, Valencia…"
                className="login-input-themed h-9 w-full rounded-sm border border-subtle bg-surface px-3 text-small text-heading placeholder:text-muted"
              />
            </div>
          </div>

          <div className="overflow-x-auto rounded-md border border-subtle bg-surface">
            <table className="w-full text-left text-small">
              <thead className="sticky top-0 z-10 border-b border-subtle bg-thead text-small font-medium text-thead-text">
                <tr>
                  <th className="px-4 py-3">Sede / Dirección</th>
                  <th className="px-4 py-3">Ciudad</th>
                  <th className="px-4 py-3 text-right">Salas</th>
                  <th className="px-4 py-3 text-center">Almacenes</th>
                  <th className="px-4 py-3 text-center">Estado</th>
                  <th className="px-4 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle">
                {cargando ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-muted">
                      Cargando sedes…
                    </td>
                  </tr>
                ) : sedesFiltradas.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-muted">
                      Sin sedes para los filtros aplicados.
                    </td>
                  </tr>
                ) : (
                  sedesFiltradas.map((s) => {
                    const cob = coberturaAlmacenesPorSede.get(s.id);
                    const completo = Boolean(cob && cob.deposito && cob.carameleria && cob.cuarto_frio);
                    const isBusy = busyId === s.id;
                    return (
                      <tr key={s.id} className="hover:bg-page/60">
                        <td className="px-4 py-3">
                          <p className="font-semibold text-heading">
                            {s.nombre}
                            {s.codigo_externo && (
                              <span className="ml-2 font-mono text-small font-normal text-muted">
                                #{s.codigo_externo}
                              </span>
                            )}
                          </p>
                          {s.direccion && (
                            <p className="max-w-xs truncate text-small text-muted" title={s.direccion}>
                              {s.direccion}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3 text-body">{s.ciudad}</td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums text-heading">
                          {s.total_salas}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <button
                            type="button"
                            onClick={() => {
                              setFiltroSedeAlm(String(s.id));
                              setTab("almacenes");
                            }}
                            title="Ver almacenes configurados en esta sede"
                            className={`press-tactile inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-small font-semibold ${
                              completo
                                ? "border-success/40 bg-success/10 text-success"
                                : "border-warning/40 bg-warning/10 text-warning"
                            }`}
                          >
                            {completo ? "✓" : "⚠"} {cob?.total ?? 0} configurado(s)
                          </button>
                        </td>
                        <td className="px-4 py-3 text-center">
                          <span
                            className={`inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-small font-semibold ${
                              s.activo
                                ? "border-success/40 bg-success/10 text-success"
                                : "border-danger/40 bg-danger/10 text-danger"
                            }`}
                          >
                            {s.activo ? "✓ Activa" : "✕ Inactiva"}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setSedeEditar(s);
                                setModalSedeOpen(true);
                              }}
                              className="press-tactile rounded-sm bg-primary px-2.5 py-1 text-small font-semibold text-inverse hover:bg-secondary disabled:opacity-50"
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setSedeConfirmToggle(s)}
                              className="press-tactile rounded-sm border border-subtle bg-surface px-2.5 py-1 text-small font-semibold text-heading hover:border-primary disabled:opacity-50"
                            >
                              {s.activo ? "Desactivar" : "Activar"}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* SUBMÓDULO 2: SALAS                                                */}
      {/* ================================================================= */}
      {tab === "salas" && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-md border border-subtle bg-surface px-4 py-3.5">
              <p className="text-small text-muted">Salas mostradas</p>
              <p className="mt-1 text-h2 font-semibold tabular-nums text-heading">{kpisSalas.total}</p>
            </div>
            <div className="rounded-md border border-subtle bg-surface px-4 py-3.5">
              <p className="text-small text-muted">Salas activas</p>
              <p className="mt-1 text-h2 font-semibold tabular-nums text-success">{kpisSalas.activas}</p>
            </div>
            <div className="rounded-md border border-subtle bg-surface px-4 py-3.5">
              <p className="text-small text-muted">Capacidad total</p>
              <p className="mt-1 text-h2 font-semibold tabular-nums text-heading">
                {kpisSalas.capacidadTotal.toLocaleString("es-VE")} but.
              </p>
            </div>
            <div className="rounded-md border border-subtle bg-surface px-4 py-3.5">
              <p className="text-small text-muted">Sedes cubiertas</p>
              <p className="mt-1 text-h2 font-semibold tabular-nums text-heading">
                {kpisSalas.sedesCubiertas}
              </p>
            </div>
          </div>

          <div className="grid gap-3 rounded-md border border-subtle bg-surface p-4 sm:grid-cols-4">
            <div>
              <label htmlFor="cfg-sede" className="mb-1 block text-small font-semibold text-heading">
                Filtrar por sede
              </label>
              <select
                id="cfg-sede"
                value={filtroSedeId}
                onChange={(e) => setFiltroSedeId(e.target.value)}
                className="login-input-themed h-9 w-full rounded-sm border border-subtle bg-surface px-3 text-small text-heading"
              >
                <option value="">Todas las sedes ({sedes.length})</option>
                {sedes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre} ({s.ciudad})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="cfg-estado" className="mb-1 block text-small font-semibold text-heading">
                Estado
              </label>
              <select
                id="cfg-estado"
                value={filtroEstadoSala}
                onChange={(e) => setFiltroEstadoSala(e.target.value)}
                className="login-input-themed h-9 w-full rounded-sm border border-subtle bg-surface px-3 text-small text-heading"
              >
                <option value="">Todas</option>
                <option value="activas">Activas</option>
                <option value="inactivas">Inactivas</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="cfg-buscar" className="mb-1 block text-small font-semibold text-heading">
                Buscar sala, sede o ciudad
              </label>
              <input
                id="cfg-buscar"
                type="search"
                value={busquedaSala}
                onChange={(e) => setBusquedaSala(e.target.value)}
                placeholder="Ej. Sala 1, El Marqués, Barquisimeto…"
                className="login-input-themed h-9 w-full rounded-sm border border-subtle bg-surface px-3 text-small text-heading placeholder:text-muted"
              />
            </div>
          </div>

          <div className="overflow-x-auto rounded-md border border-subtle bg-surface">
            <table className="w-full text-left text-small">
              <thead className="sticky top-0 z-10 border-b border-subtle bg-thead text-small font-medium text-thead-text">
                <tr>
                  <th className="px-4 py-3">Sala</th>
                  <th className="px-4 py-3">Sede</th>
                  <th className="px-4 py-3">Ciudad</th>
                  <th className="px-4 py-3 text-right">Capacidad</th>
                  <th className="px-4 py-3 text-center">Estado</th>
                  <th className="px-4 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle">
                {cargando ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-muted">
                      Cargando salas…
                    </td>
                  </tr>
                ) : salasFiltradas.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-muted">
                      No se encontraron salas con los filtros seleccionados.
                    </td>
                  </tr>
                ) : (
                  salasFiltradas.map((sala) => {
                    const sede = sedeMap.get(sala.cine_id);
                    const isBusy = busyId === sala.id;
                    return (
                      <tr key={sala.id} className="hover:bg-page/60">
                        <td className="px-4 py-3 font-semibold text-heading">{sala.nombre}</td>
                        <td className="px-4 py-3 text-body">
                          {sala.sede_nombre ?? sede?.nombre ?? `Sede #${sala.cine_id}`}
                        </td>
                        <td className="px-4 py-3 text-muted">
                          {sala.sede_ciudad ?? sede?.ciudad ?? "—"}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums text-heading">
                          {sala.capacidad} but.
                        </td>
                        <td className="px-4 py-3 text-center">
                          <span
                            className={`inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-small font-semibold ${
                              sala.activa
                                ? "border-success/40 bg-success/10 text-success"
                                : "border-danger/40 bg-danger/10 text-danger"
                            }`}
                          >
                            {sala.activa ? "✓ Activa" : "✕ Inactiva"}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setSalaEditar(sala);
                                setModalSalaOpen(true);
                              }}
                              className="press-tactile rounded-sm bg-primary px-2.5 py-1 text-small font-semibold text-inverse hover:bg-secondary disabled:opacity-50"
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setSalaConfirmToggle(sala)}
                              className="press-tactile rounded-sm border border-subtle bg-surface px-2.5 py-1 text-small font-semibold text-heading hover:border-primary disabled:opacity-50"
                            >
                              {sala.activa ? "Desactivar" : "Activar"}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* SUBMÓDULO 3: CATÁLOGO MAESTRO DE ALMACENES (SIN STOCK NI VALOR)   */}
      {/* ================================================================= */}
      {tab === "almacenes" && (
        <div className="space-y-4">
          <div
            className={`flex flex-wrap items-center justify-between gap-3 rounded-r-sm border-l-4 bg-surface px-4 py-3 text-small ${
              esSuperusuario ? "border-primary" : "border-warning"
            }`}
          >
            <div>
              <p className="font-semibold text-heading">
                {esSuperusuario
                  ? "◆ Catálogo Maestro de Almacenes (Superusuario)"
                  : "ℹ Catálogo Maestro de Almacenes (Solo verificación para Gerente)"}
              </p>
              <p className="mt-0.5 text-muted">
                {esSuperusuario
                  ? "Configure, renombre o active/desactive los almacenes físicos por sede (Depósito Principal, Barra Caramelería y Cuarto Frío)."
                  : "La creación, renombrado o desactivación de almacenes está reservada exclusivamente al Superusuario (rol sistema)."}
              </p>
            </div>
            {sedesIncompletas.length > 0 && (
              <span className="rounded-sm border border-warning/40 bg-warning/10 px-2.5 py-1 text-small font-semibold text-warning">
                ⚠ {sedesIncompletas.length} sede(s) sin esquema 3/3
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-md border border-subtle bg-surface px-4 py-3.5">
              <p className="text-small text-muted">Almacenes configurados</p>
              <p className="mt-1 text-h2 font-semibold tabular-nums text-heading">
                {almacenesFisicos.length}
              </p>
              <p className="mt-0.5 text-small text-muted">Catálogo físico del circuito</p>
            </div>
            <div className="rounded-md border border-subtle bg-surface px-4 py-3.5">
              <p className="text-small text-muted">Almacenes activos</p>
              <p className="mt-1 text-h2 font-semibold tabular-nums text-success">
                {almacenesFisicos.filter((a) => a.activo).length}
              </p>
              <p className="mt-0.5 text-small text-muted">
                {almacenesFisicos.filter((a) => !a.activo).length} inactivo(s)
              </p>
            </div>
            <div className="rounded-md border border-subtle bg-surface px-4 py-3.5">
              <p className="text-small text-muted">Sedes con esquema 3/3</p>
              <p
                className={`mt-1 text-h2 font-semibold tabular-nums ${
                  sedesIncompletas.length === 0 ? "text-success" : "text-warning"
                }`}
              >
                {sedes.length - sedesIncompletas.length} / {sedes.length}
              </p>
              <p className="mt-0.5 text-small text-muted">Depósito · Barra · Cuarto Frío</p>
            </div>
            <div className="rounded-md border border-subtle bg-surface px-4 py-3.5">
              <p className="text-small text-muted">Tipos físicos habilitados</p>
              <p className="mt-1 text-h2 font-semibold tabular-nums text-heading">3</p>
              <p className="mt-0.5 text-small text-muted">DEP · CAR · FRI</p>
            </div>
          </div>

          <div className="grid gap-3 rounded-md border border-subtle bg-surface p-4 sm:grid-cols-5">
            <div>
              <label htmlFor="alm-f-sede" className="mb-1 block text-small font-semibold text-heading">
                Sede
              </label>
              <select
                id="alm-f-sede"
                value={filtroSedeAlm}
                onChange={(e) => setFiltroSedeAlm(e.target.value)}
                className="login-input-themed h-9 w-full rounded-sm border border-subtle bg-surface px-3 text-small text-heading"
              >
                <option value="">Todas las sedes</option>
                {sedes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="alm-f-tipo" className="mb-1 block text-small font-semibold text-heading">
                Tipo
              </label>
              <select
                id="alm-f-tipo"
                value={filtroTipoAlm}
                onChange={(e) => setFiltroTipoAlm(e.target.value)}
                className="login-input-themed h-9 w-full rounded-sm border border-subtle bg-surface px-3 text-small text-heading"
              >
                <option value="">Todos los tipos</option>
                <option value="deposito">Depósito Principal</option>
                <option value="carameleria">Barra Caramelería</option>
                <option value="cuarto_frio">Cuarto Frío</option>
              </select>
            </div>

            <div>
              <label htmlFor="alm-f-estado" className="mb-1 block text-small font-semibold text-heading">
                Estado
              </label>
              <select
                id="alm-f-estado"
                value={filtroEstadoAlm}
                onChange={(e) => setFiltroEstadoAlm(e.target.value)}
                className="login-input-themed h-9 w-full rounded-sm border border-subtle bg-surface px-3 text-small text-heading"
              >
                <option value="">Todos</option>
                <option value="activos">Solo activos</option>
                <option value="inactivos">Solo inactivos</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="alm-f-buscar" className="mb-1 block text-small font-semibold text-heading">
                Buscar código, nombre o sede
              </label>
              <input
                id="alm-f-buscar"
                type="search"
                value={busquedaAlm}
                onChange={(e) => setBusquedaAlm(e.target.value)}
                placeholder="Ej. DEP-1, CAR-3, Sambil…"
                className="login-input-themed h-9 w-full rounded-sm border border-subtle bg-surface px-3 text-small text-heading placeholder:text-muted"
              />
            </div>
          </div>

          <div className="overflow-x-auto rounded-md border border-subtle bg-surface">
            <table className="w-full text-left text-small">
              <thead className="sticky top-0 z-10 border-b border-subtle bg-thead text-small font-medium text-thead-text">
                <tr>
                  <th className="px-4 py-3">Código</th>
                  <th className="px-4 py-3">Nombre del almacén</th>
                  <th className="px-4 py-3">Sede</th>
                  <th className="px-4 py-3">Tipo</th>
                  <th className="px-4 py-3">Fecha de alta</th>
                  <th className="px-4 py-3 text-center">Estado</th>
                  <th className="px-4 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle">
                {cargando ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-muted">
                      Cargando almacenes…
                    </td>
                  </tr>
                ) : almacenesFiltrados.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-muted">
                      Sin almacenes para los filtros seleccionados.
                    </td>
                  </tr>
                ) : (
                  almacenesFiltrados.map((a) => {
                    const isBusy = busyId === a.id;
                    return (
                      <tr key={a.id} className="hover:bg-page/60">
                        <td className="px-4 py-2.5 font-mono text-small font-semibold text-heading">
                          {a.codigo}
                        </td>
                        <td className="px-4 py-2.5 font-semibold text-heading">{a.nombre}</td>
                        <td className="px-4 py-2.5 text-body">{a.sede_nombre ?? "—"}</td>
                        <td className="px-4 py-2.5">
                          <span className="inline-block rounded-sm border border-subtle bg-surface px-2 py-0.5 text-small font-semibold text-heading">
                            {TIPO_ALMACEN_LABEL[a.tipo]}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 tabular-nums text-muted">
                          {formatFecha(a.created_at)}
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          <span
                            className={`inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-small font-semibold ${
                              a.activo
                                ? "border-success/40 bg-success/10 text-success"
                                : "border-danger/40 bg-danger/10 text-danger"
                            }`}
                          >
                            {a.activo ? "✓ Activo" : "✕ Inactivo"}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {!esSuperusuario ? (
                            <span className="text-small text-muted">Solo Superusuario</span>
                          ) : (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  setModoUbicacion("almacen");
                                  setUbicacionEditar(a);
                                  setModalUbicacionOpen(true);
                                }}
                                className="press-tactile rounded-sm bg-primary px-2.5 py-1 text-small font-semibold text-inverse hover:bg-secondary disabled:opacity-50"
                              >
                                Editar
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setUbicacionConfirmToggle(a)}
                                className="press-tactile rounded-sm border border-subtle bg-surface px-2.5 py-1 text-small font-semibold text-heading hover:border-primary disabled:opacity-50"
                              >
                                {a.activo ? "Desactivar" : "Activar"}
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* SUBMÓDULO 4: CATÁLOGO MAESTRO DE TRÁNSITOS (SIN OPERACIÓN/VALOR)  */}
      {/* ================================================================= */}
      {tab === "transitos" && (
        <div className="space-y-4">
          <div
            className={`flex flex-wrap items-center justify-between gap-3 rounded-r-sm border-l-4 bg-surface px-4 py-3 text-small ${
              esSuperusuario ? "border-primary" : "border-warning"
            }`}
          >
            <div>
              <p className="font-semibold text-heading">
                {esSuperusuario
                  ? "◆ Catálogo Maestro de Ubicaciones de Tránsito (Superusuario)"
                  : "ℹ Catálogo Maestro de Ubicaciones de Tránsito (Solo verificación para Gerente)"}
              </p>
              <p className="mt-0.5 text-muted">
                {esSuperusuario
                  ? "Configure, cree o edite las ubicaciones puente de tránsito disponibles en el sistema (alcance nacional o por sede)."
                  : "La creación, edición o desactivación de ubicaciones de tránsito está reservada exclusivamente al Superusuario (rol sistema)."}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-md border border-subtle bg-surface px-4 py-3.5">
              <p className="text-small text-muted">Tránsitos configurados</p>
              <p className="mt-1 text-h2 font-semibold tabular-nums text-heading">
                {transitosMaestros.length}
              </p>
              <p className="mt-0.5 text-small text-muted">Ubicaciones puente registradas</p>
            </div>
            <div className="rounded-md border border-subtle bg-surface px-4 py-3.5">
              <p className="text-small text-muted">Tránsitos activos</p>
              <p className="mt-1 text-h2 font-semibold tabular-nums text-success">
                {transitosMaestros.filter((t) => t.activo).length}
              </p>
              <p className="mt-0.5 text-small text-muted">
                {transitosMaestros.filter((t) => !t.activo).length} inactivo(s)
              </p>
            </div>
            <div className="rounded-md border border-subtle bg-surface px-4 py-3.5">
              <p className="text-small text-muted">Alcance Circuito Nacional</p>
              <p className="mt-1 text-h2 font-semibold tabular-nums text-heading">
                {transitosMaestros.filter((t) => t.cine_id === null).length}
              </p>
              <p className="mt-0.5 text-small text-muted">Compartidos entre todas las sedes</p>
            </div>
            <div className="rounded-md border border-subtle bg-surface px-4 py-3.5">
              <p className="text-small text-muted">Asignados a sede específica</p>
              <p className="mt-1 text-h2 font-semibold tabular-nums text-heading">
                {transitosMaestros.filter((t) => t.cine_id !== null).length}
              </p>
              <p className="mt-0.5 text-small text-muted">Rutas o custodias locales</p>
            </div>
          </div>

          <div className="grid gap-3 rounded-md border border-subtle bg-surface p-4 sm:grid-cols-4">
            <div>
              <label htmlFor="trn-f-alcance" className="mb-1 block text-small font-semibold text-heading">
                Alcance / Sede
              </label>
              <select
                id="trn-f-alcance"
                value={filtroAlcanceTrn}
                onChange={(e) => setFiltroAlcanceTrn(e.target.value)}
                className="login-input-themed h-9 w-full rounded-sm border border-subtle bg-surface px-3 text-small text-heading"
              >
                <option value="">Todos los alcances</option>
                <option value="circuito">Circuito Nacional</option>
                {sedes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="trn-f-estado" className="mb-1 block text-small font-semibold text-heading">
                Estado
              </label>
              <select
                id="trn-f-estado"
                value={filtroEstadoTrn}
                onChange={(e) => setFiltroEstadoTrn(e.target.value)}
                className="login-input-themed h-9 w-full rounded-sm border border-subtle bg-surface px-3 text-small text-heading"
              >
                <option value="">Todos</option>
                <option value="activos">Solo activos</option>
                <option value="inactivos">Solo inactivos</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="trn-f-buscar" className="mb-1 block text-small font-semibold text-heading">
                Buscar código o nombre del tránsito
              </label>
              <input
                id="trn-f-buscar"
                type="search"
                value={busquedaTrn}
                onChange={(e) => setBusquedaTrn(e.target.value)}
                placeholder="Ej. TRN-CIRCUITO, Oriente, Caracas…"
                className="login-input-themed h-9 w-full rounded-sm border border-subtle bg-surface px-3 text-small text-heading placeholder:text-muted"
              />
            </div>
          </div>

          <div className="overflow-x-auto rounded-md border border-subtle bg-surface">
            <table className="w-full text-left text-small">
              <thead className="sticky top-0 z-10 border-b border-subtle bg-thead text-small font-medium text-thead-text">
                <tr>
                  <th className="px-4 py-3">Código</th>
                  <th className="px-4 py-3">Nombre del tránsito</th>
                  <th className="px-4 py-3">Alcance / Sede</th>
                  <th className="px-4 py-3">Tipo</th>
                  <th className="px-4 py-3">Fecha de alta</th>
                  <th className="px-4 py-3 text-center">Estado</th>
                  <th className="px-4 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle">
                {cargando ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-muted">
                      Cargando tránsitos…
                    </td>
                  </tr>
                ) : transitosFiltrados.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-muted">
                      Sin ubicaciones de tránsito para los filtros seleccionados.
                    </td>
                  </tr>
                ) : (
                  transitosFiltrados.map((t) => {
                    const isBusy = busyId === t.id;
                    const esTroncal = t.codigo === "TRN-CIRCUITO";
                    return (
                      <tr key={t.id} className="hover:bg-page/60">
                        <td className="px-4 py-3 font-mono text-small font-semibold text-heading">
                          {t.codigo}
                          {esTroncal && (
                            <span className="ml-2 rounded-sm border border-warning/40 bg-warning/10 px-1.5 py-0.5 font-sans text-small font-semibold text-warning">
                              Troncal
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-semibold text-heading">{t.nombre}</td>
                        <td className="px-4 py-3 text-body">
                          {t.cine_id ? t.sede_nombre ?? `Sede #${t.cine_id}` : "Circuito Nacional"}
                        </td>
                        <td className="px-4 py-3">
                          <span className="inline-block rounded-sm border border-warning/40 bg-warning/10 px-2 py-0.5 text-small font-semibold text-warning">
                            {TIPO_ALMACEN_LABEL[t.tipo]}
                          </span>
                        </td>
                        <td className="px-4 py-3 tabular-nums text-muted">
                          {formatFecha(t.created_at)}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <span
                            className={`inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-small font-semibold ${
                              t.activo
                                ? "border-success/40 bg-success/10 text-success"
                                : "border-danger/40 bg-danger/10 text-danger"
                            }`}
                          >
                            {t.activo ? "✓ Activo" : "✕ Inactivo"}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          {!esSuperusuario ? (
                            <span className="text-small text-muted">Solo Superusuario</span>
                          ) : (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  setModoUbicacion("transito");
                                  setUbicacionEditar(t);
                                  setModalUbicacionOpen(true);
                                }}
                                className="press-tactile rounded-sm bg-primary px-2.5 py-1 text-small font-semibold text-inverse hover:bg-secondary disabled:opacity-50"
                              >
                                Editar
                              </button>
                              {!esTroncal && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => setUbicacionConfirmToggle(t)}
                                  className="press-tactile rounded-sm border border-subtle bg-surface px-2.5 py-1 text-small font-semibold text-heading hover:border-primary disabled:opacity-50"
                                >
                                  {t.activo ? "Desactivar" : "Activar"}
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODALES DE CONFIGURACIÓN MAESTRA                                  */}
      {/* ================================================================= */}

      <ModalSalaForm
        open={modalSalaOpen}
        salaEditar={salaEditar}
        sedes={sedes}
        defaultCineId={filtroSedeId ? Number.parseInt(filtroSedeId, 10) : undefined}
        onClose={() => {
          setModalSalaOpen(false);
          setSalaEditar(null);
        }}
        onSaved={(saved, isEdit) => {
          setAviso(
            isEdit
              ? `Sala "${saved.nombre}" actualizada (${saved.capacidad} butacas).`
              : `Sala "${saved.nombre}" creada correctamente (${saved.capacidad} butacas).`,
          );
          void cargarTodo();
        }}
      />

      <ModalEditarSede
        open={modalSedeOpen}
        sede={sedeEditar}
        onClose={() => {
          setModalSedeOpen(false);
          setSedeEditar(null);
        }}
        onSaved={(saved) => {
          setAviso(`Sede "${saved.nombre}" guardada correctamente.`);
          void cargarTodo();
        }}
      />

      <ModalAlmacenForm
        open={modalUbicacionOpen}
        modo={modoUbicacion}
        almacenEditar={ubicacionEditar}
        sedes={sedes}
        defaultCineId={
          modoUbicacion === "almacen"
            ? filtroSedeAlm
              ? Number(filtroSedeAlm)
              : null
            : filtroAlcanceTrn && filtroAlcanceTrn !== "circuito"
              ? Number(filtroAlcanceTrn)
              : null
        }
        onClose={() => {
          setModalUbicacionOpen(false);
          setUbicacionEditar(null);
        }}
        onSaved={(saved, isEdit) => {
          const etiq = saved.es_transito ? "Tránsito" : "Almacén";
          setAviso(
            isEdit
              ? `${etiq} ${saved.codigo} actualizado a "${saved.nombre}".`
              : `${etiq} ${saved.codigo} ("${saved.nombre}") creado correctamente.`,
          );
          void cargarTodo();
        }}
      />

      {/* Confirmaciones Activar/Desactivar */}
      <ConfirmModal
        open={salaConfirmToggle !== null}
        title={
          salaConfirmToggle?.activa
            ? `Desactivar ${salaConfirmToggle.nombre}`
            : `Activar ${salaConfirmToggle?.nombre ?? ""}`
        }
        description={
          salaConfirmToggle?.activa
            ? "¿Confirma que desea marcar esta sala como inactiva en la operación?"
            : "¿Confirma que desea reactivar esta sala para asignaciones y reportes?"
        }
        impacto={
          salaConfirmToggle?.activa
            ? "La sala dejará de aparecer disponible para nuevos reportes de incidencias y asignaciones."
            : undefined
        }
        confirmLabel={salaConfirmToggle?.activa ? "Sí, desactivar sala" : "Sí, activar sala"}
        variant={salaConfirmToggle?.activa ? "danger" : "primary"}
        loading={salaConfirmToggle !== null && busyId === salaConfirmToggle.id}
        onConfirm={() => {
          if (salaConfirmToggle) void handleToggleSala(salaConfirmToggle);
        }}
        onCancel={() => setSalaConfirmToggle(null)}
      />

      <ConfirmModal
        open={sedeConfirmToggle !== null}
        title={
          sedeConfirmToggle?.activo
            ? `Desactivar sede ${sedeConfirmToggle.nombre}`
            : `Activar sede ${sedeConfirmToggle?.nombre ?? ""}`
        }
        description={
          sedeConfirmToggle?.activo
            ? "¿Confirma que desea desactivar esta sede en el circuito?"
            : "¿Confirma que desea reactivar esta sede?"
        }
        confirmLabel={sedeConfirmToggle?.activo ? "Sí, desactivar sede" : "Sí, activar sede"}
        variant={sedeConfirmToggle?.activo ? "danger" : "primary"}
        loading={sedeConfirmToggle !== null && busyId === sedeConfirmToggle.id}
        onConfirm={() => {
          if (sedeConfirmToggle) void handleToggleSede(sedeConfirmToggle);
        }}
        onCancel={() => setSedeConfirmToggle(null)}
      />

      <ConfirmModal
        open={ubicacionConfirmToggle !== null}
        title={
          ubicacionConfirmToggle?.activo
            ? `Desactivar ${ubicacionConfirmToggle.es_transito ? "tránsito" : "almacén"} ${ubicacionConfirmToggle.codigo}`
            : `Activar ${ubicacionConfirmToggle?.es_transito ? "tránsito" : "almacén"} ${ubicacionConfirmToggle?.codigo ?? ""}`
        }
        description={
          ubicacionConfirmToggle?.activo
            ? `¿Confirma que desea desactivar "${ubicacionConfirmToggle.nombre}" en el catálogo maestro?`
            : `¿Confirma que desea reactivar "${ubicacionConfirmToggle?.nombre ?? ""}"?`
        }
        confirmLabel={
          ubicacionConfirmToggle?.activo ? "Sí, desactivar" : "Sí, activar"
        }
        variant={ubicacionConfirmToggle?.activo ? "danger" : "primary"}
        loading={ubicacionConfirmToggle !== null && busyId === ubicacionConfirmToggle.id}
        onConfirm={() => {
          if (ubicacionConfirmToggle) void handleToggleUbicacion(ubicacionConfirmToggle);
        }}
        onCancel={() => setUbicacionConfirmToggle(null)}
      />
    </div>
  );
}
