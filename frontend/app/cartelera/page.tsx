"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import {
  CalendarioVenezuelaRange,
  getHoyVenezuelaIso,
} from "@/components/CalendarioVenezuelaRange";
import { CinesLoaderOverlay } from "@/components/CinesLoaderOverlay";
import { Modal } from "@/components/Modal";
import {
  HorizontalMeterPanel,
  InlineAlertBanner,
  MetricSummaryBand,
  PageHeader,
  SegmentedTabs,
  type MetricBandCell,
} from "@/components/ModuloUI";
import { useAuth } from "@/context/AuthContext";
import { useSedeActiva } from "@/context/SedeContext";
import { api, errorMessage } from "@/lib/api";
import {
  CLASIFICACIONES_VE,
  FORMATOS_OFICIALES_VE,
  IDIOMAS_OFICIALES,
  type CarteleraRentabilidadResponse,
  type ClasificacionVE,
  type EstadoPelicula,
  type FormatoOficialVE,
  type FuncionProgramadaRead,
  type IdiomaOficial,
  type PeliculaCartelera,
  type ProgramacionCarteleraResponse,
  type RecomendacionCartelera,
  type Sala,
  type TarifaFormatoVE,
} from "@/types";

type TabCartelera = "formatos" | "decisiones" | "parrilla" | "catalogo";
type FiltroRecomendacion = "todas" | RecomendacionCartelera;

function shiftIso(baseIso: string, deltaDias: number): string {
  const [y, m, d] = baseIso.split("-").map(Number);
  const dt = new Date(y ?? 2026, (m ?? 1) - 1, d ?? 1);
  dt.setDate(dt.getDate() + deltaDias);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

function fmtUsd(val: string | number | null | undefined, digits = 2): string {
  const n = Number(val ?? 0);
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(Number.isFinite(n) ? n : 0);
}

function fmtInt(val: number | string | null | undefined): string {
  const n = Number(val ?? 0);
  return new Intl.NumberFormat("es-VE", { maximumFractionDigits: 0 }).format(
    Number.isFinite(n) ? n : 0,
  );
}

function fmtPct(val: string | number | null | undefined): string {
  const n = Number(val ?? 0);
  return `${(Number.isFinite(n) ? n : 0).toFixed(1)}%`;
}

function formatoBadgeClass(formato: string): string {
  const norm = formato.toLowerCase();
  if (norm.includes("infinity") || norm.includes("atmos")) {
    return "border-primary/35 bg-primary/10 text-primary-ink font-semibold";
  }
  if (norm.includes("premium")) {
    return "border-warning/40 bg-warning/10 text-warning font-semibold";
  }
  if (norm.includes("3d")) {
    return "border-subtle bg-page text-heading font-medium";
  }
  return "border-subtle bg-surface text-muted font-medium";
}

function RecomendacionBadge({ value }: { value: RecomendacionCartelera }) {
  if (value === "mantener_ampliar") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-sm border border-success/35 bg-success/10 px-2 py-0.5 text-small font-semibold text-success">
        <span aria-hidden="true">▲</span>
        <span>Mantener / ampliar</span>
      </span>
    );
  }
  if (value === "evaluar_horario") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-sm border border-warning/40 bg-warning/10 px-2 py-0.5 text-small font-semibold text-warning">
        <span aria-hidden="true">◆</span>
        <span>Evaluar horario</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-sm border border-danger/35 bg-danger/10 px-2 py-0.5 text-small font-semibold text-danger">
      <span aria-hidden="true">▼</span>
      <span>Reducir / retirar</span>
    </span>
  );
}

function EstadoFuncionBadge({ estado }: { estado: string }) {
  if (estado === "cancelada") {
    return (
      <span className="inline-flex items-center gap-1 rounded-sm border border-danger/35 bg-danger/10 px-2 py-0.5 text-small font-semibold text-danger">
        <span aria-hidden="true">✕</span>
        <span>Cancelada</span>
      </span>
    );
  }
  if (estado === "en_curso") {
    return (
      <span className="inline-flex items-center gap-1 rounded-sm border border-primary/35 bg-primary/10 px-2 py-0.5 text-small font-semibold text-primary-ink">
        <span aria-hidden="true">●</span>
        <span>En curso</span>
      </span>
    );
  }
  if (estado === "finalizada") {
    return (
      <span className="inline-flex items-center gap-1 rounded-sm border border-subtle bg-page px-2 py-0.5 text-small font-medium text-muted">
        <span aria-hidden="true">✓</span>
        <span>Finalizada</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-sm border border-success/35 bg-success/10 px-2 py-0.5 text-small font-semibold text-success">
      <span aria-hidden="true">●</span>
      <span>Programada</span>
    </span>
  );
}

function EstadoPeliculaBadge({ estado }: { estado: string }) {
  if (estado === "estreno") {
    return (
      <span className="inline-flex items-center gap-1 rounded-sm border border-primary/35 bg-primary/10 px-2 py-0.5 text-small font-semibold text-primary-ink">
        <span aria-hidden="true">▲</span>
        <span>Estreno</span>
      </span>
    );
  }
  if (estado === "preventa") {
    return (
      <span className="inline-flex items-center gap-1 rounded-sm border border-warning/40 bg-warning/10 px-2 py-0.5 text-small font-semibold text-warning">
        <span aria-hidden="true">◆</span>
        <span>Preventa</span>
      </span>
    );
  }
  if (estado === "retirada") {
    return (
      <span className="inline-flex items-center gap-1 rounded-sm border border-subtle bg-page px-2 py-0.5 text-small font-medium text-muted">
        <span>Retirada</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-sm border border-success/35 bg-success/10 px-2 py-0.5 text-small font-semibold text-success">
      <span aria-hidden="true">●</span>
      <span>En cartelera</span>
    </span>
  );
}

export default function CarteleraPage() {
  const { hasPermission } = useAuth();
  const { sedes, sedeActivaId, sedeActiva, sedeBloqueada } = useSedeActiva();

  const puedeVer = hasPermission("cartelera", "ver");
  const puedeProgramar = hasPermission("cartelera", "programar");
  const puedeExportar = hasPermission("cartelera", "exportar");

  const hoyIso = useMemo(() => getHoyVenezuelaIso(), []);
  const [tab, setTab] = useState<TabCartelera>("formatos");
  const [fechaDesde, setFechaDesde] = useState<string>(() => shiftIso(getHoyVenezuelaIso(), -13));
  const [fechaHasta, setFechaHasta] = useState<string>(() => getHoyVenezuelaIso());
  const [fechaParrilla, setFechaParrilla] = useState<string>(() => getHoyVenezuelaIso());
  const [formatoFiltro, setFormatoFiltro] = useState<string>("");
  const [estadoParrilla, setEstadoParrilla] = useState<string>("");
  const [salaParrillaId, setSalaParrillaId] = useState<number | "">("");
  const [salasFiltroSede, setSalasFiltroSede] = useState<Sala[]>([]);
  const [umbralBaja, setUmbralBaja] = useState<number>(25);
  const [filtroRecomendacion, setFiltroRecomendacion] = useState<FiltroRecomendacion>("todas");
  const [busquedaParrilla, setBusquedaParrilla] = useState<string>("");
  const [busquedaCatalogo, setBusquedaCatalogo] = useState<string>("");
  const [estadoCatalogo, setEstadoCatalogo] = useState<string>("");

  const [rentabilidad, setRentabilidad] = useState<CarteleraRentabilidadResponse | null>(null);
  const [programacion, setProgramacion] = useState<ProgramacionCarteleraResponse | null>(null);
  const [peliculas, setPeliculas] = useState<PeliculaCartelera[]>([]);
  const [tarifasFormatos, setTarifasFormatos] = useState<TarifaFormatoVE[]>([]);

  const [cargando, setCargando] = useState<boolean>(true);
  const [exportando, setExportando] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [accionFilaId, setAccionFilaId] = useState<number | null>(null);

  // Modal Programar / Editar función
  const [modalFuncionOpen, setModalFuncionOpen] = useState<boolean>(false);
  const [editandoFuncion, setEditandoFuncion] = useState<FuncionProgramadaRead | null>(null);
  const [salasModal, setSalasModal] = useState<Sala[]>([]);
  const [cargandoSalas, setCargandoSalas] = useState<boolean>(false);
  const [formCineId, setFormCineId] = useState<number | "">("");
  const [formSalaId, setFormSalaId] = useState<number | "">("");
  const [formPeliculaId, setFormPeliculaId] = useState<number | "">("");
  const [formPelicula, setFormPelicula] = useState<string>("");
  const [formFormato, setFormFormato] = useState<FormatoOficialVE>("Infinity Vision Atmos");
  const [formIdioma, setFormIdioma] = useState<IdiomaOficial>("SUB");
  const [formFecha, setFormFecha] = useState<string>(() => getHoyVenezuelaIso());
  const [formHora, setFormHora] = useState<string>("18:30");
  const [formDuracion, setFormDuracion] = useState<number>(130);
  const [formNotas, setFormNotas] = useState<string>("");
  const [guardandoFuncion, setGuardandoFuncion] = useState<boolean>(false);
  const [errorModalFuncion, setErrorModalFuncion] = useState<string | null>(null);

  // Modal Catálogo de películas
  const [modalPeliculaOpen, setModalPeliculaOpen] = useState<boolean>(false);
  const [editandoPelicula, setEditandoPelicula] = useState<PeliculaCartelera | null>(null);
  const [pelTitulo, setPelTitulo] = useState<string>("");
  const [pelCodigo, setPelCodigo] = useState<string>("");
  const [pelDuracion, setPelDuracion] = useState<number>(130);
  const [pelClasif, setPelClasif] = useState<ClasificacionVE>("B");
  const [pelDistribuidora, setPelDistribuidora] = useState<string>("");
  const [pelGenero, setPelGenero] = useState<string>("");
  const [pelEstado, setPelEstado] = useState<EstadoPelicula>("estreno");
  const [pelFormatos, setPelFormatos] = useState<FormatoOficialVE[]>(["Infinity Vision", "2D"]);
  const [pelIdiomas, setPelIdiomas] = useState<IdiomaOficial[]>(["SUB", "DOB"]);
  const [pelEstreno, setPelEstreno] = useState<string>("");
  const [guardandoPelicula, setGuardandoPelicula] = useState<boolean>(false);
  const [errorModalPelicula, setErrorModalPelicula] = useState<string | null>(null);

  // Modal Configuración de Metas por Formato VE
  const [modalMetasOpen, setModalMetasOpen] = useState<boolean>(false);
  const [draftTarifas, setDraftTarifas] = useState<
    Record<
      string,
      {
        tarifa_referencia_usd: string;
        meta_revpas_usd: string;
        meta_ocupacion_pct: string;
        buffer_limpieza_min: string;
      }
    >
  >({});
  const [guardandoMetas, setGuardandoMetas] = useState<boolean>(false);
  const [errorModalMetas, setErrorModalMetas] = useState<string | null>(null);

  const cargarRentabilidad = useCallback(async () => {
    if (!puedeVer) return;
    setCargando(true);
    setError(null);
    try {
      const data = await api.obtenerRentabilidadCartelera({
        fechaDesde,
        fechaHasta,
        cineId: sedeActivaId,
        formato: formatoFiltro || undefined,
        umbralOcupacionBaja: umbralBaja,
      });
      setRentabilidad(data);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCargando(false);
    }
  }, [puedeVer, fechaDesde, fechaHasta, sedeActivaId, formatoFiltro, umbralBaja]);

  const cargarProgramacion = useCallback(async () => {
    if (!puedeVer) return;
    setCargando(true);
    setError(null);
    try {
      const data = await api.obtenerProgramacionCartelera({
        fecha: fechaParrilla,
        cineId: sedeActivaId,
        salaId: salaParrillaId ? Number(salaParrillaId) : undefined,
        formato: formatoFiltro || undefined,
        estado: estadoParrilla || undefined,
        pelicula: busquedaParrilla.trim() || undefined,
        limit: 300,
      });
      setProgramacion(data);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCargando(false);
    }
  }, [
    puedeVer,
    fechaParrilla,
    sedeActivaId,
    salaParrillaId,
    formatoFiltro,
    estadoParrilla,
    busquedaParrilla,
  ]);

  const cargarCatalogo = useCallback(async () => {
    if (!puedeVer) return;
    try {
      const [pels, cfgs] = await Promise.all([
        api.listarPeliculasCartelera({
          estado: estadoCatalogo || undefined,
          q: busquedaCatalogo.trim() || undefined,
          soloActivas: true,
        }),
        api.listarTarifasFormatosVE(),
      ]);
      setPeliculas(pels);
      setTarifasFormatos(cfgs);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [puedeVer, estadoCatalogo, busquedaCatalogo]);

  useEffect(() => {
    void cargarCatalogo();
  }, [cargarCatalogo]);

  useEffect(() => {
    if (tab === "parrilla") {
      void cargarProgramacion();
    } else if (tab === "formatos" || tab === "decisiones") {
      void cargarRentabilidad();
    }
  }, [tab, cargarRentabilidad, cargarProgramacion]);

  // Cargar salas de la sede activa para el filtro de Parrilla
  useEffect(() => {
    if (!sedeActivaId) {
      setSalasFiltroSede([]);
      setSalaParrillaId("");
      return;
    }
    let alive = true;
    api
      .listarSalas({ cineId: sedeActivaId, activa: true })
      .then((res) => {
        if (!alive) return;
        setSalasFiltroSede(res.items);
        setSalaParrillaId((prev) =>
          res.items.some((s) => s.id === Number(prev)) ? prev : "",
        );
      })
      .catch(() => {
        if (alive) setSalasFiltroSede([]);
      });
    return () => {
      alive = false;
    };
  }, [sedeActivaId]);

  // Cargar salas para el modal de programación/edición
  useEffect(() => {
    if (!modalFuncionOpen) return;
    const cineTarget = Number(formCineId);
    if (!Number.isInteger(cineTarget) || cineTarget <= 0) {
      setSalasModal([]);
      setFormSalaId("");
      return;
    }
    let activo = true;
    setCargandoSalas(true);
    api
      .listarSalas({ cineId: cineTarget, activa: true })
      .then((res) => {
        if (!activo) return;
        setSalasModal(res.items);
        setFormSalaId((prev) =>
          res.items.some((s) => s.id === Number(prev)) ? prev : (res.items[0]?.id ?? ""),
        );
      })
      .catch(() => {
        if (activo) setSalasModal([]);
      })
      .finally(() => {
        if (activo) setCargandoSalas(false);
      });
    return () => {
      activo = false;
    };
  }, [modalFuncionOpen, formCineId]);

  function abrirModalProgramar() {
    setEditandoFuncion(null);
    setErrorModalFuncion(null);
    const defaultCine = sedeActivaId ?? sedes[0]?.id ?? "";
    setFormCineId(defaultCine);
    setFormPeliculaId("");
    setFormPelicula("");
    setFormFormato("Infinity Vision Atmos");
    setFormIdioma("SUB");
    setFormFecha(tab === "parrilla" ? fechaParrilla : hoyIso);
    setFormHora("18:30");
    setFormDuracion(130);
    setFormNotas("");
    setModalFuncionOpen(true);
  }

  function abrirModalEditarFuncion(fn: FuncionProgramadaRead) {
    setEditandoFuncion(fn);
    setErrorModalFuncion(null);
    setFormCineId(fn.cine_id);
    setFormSalaId(fn.sala_id ?? "");
    setFormPeliculaId(fn.pelicula_id ?? "");
    setFormPelicula(fn.pelicula_titulo);
    const fmtVal = FORMATOS_OFICIALES_VE.includes(fn.formato as FormatoOficialVE)
      ? (fn.formato as FormatoOficialVE)
      : "2D";
    const langVal = (["SUB", "DOB", "ESP"].includes(fn.idioma)
      ? fn.idioma
      : "SUB") as IdiomaOficial;
    setFormFormato(fmtVal);
    setFormIdioma(langVal);
    setFormFecha(fn.fecha_iso_vet);
    setFormHora(fn.hora_vet);
    setFormDuracion(fn.duracion_minutos || 130);
    setFormNotas(fn.notas_programacion ?? "");
    setModalFuncionOpen(true);
  }

  function onSeleccionarPeliculaCatalogo(idStr: string) {
    if (!idStr) {
      setFormPeliculaId("");
      return;
    }
    const idNum = Number(idStr);
    const pel = peliculas.find((p) => p.id === idNum);
    setFormPeliculaId(idNum);
    if (pel) {
      setFormPelicula(pel.titulo);
      setFormDuracion(pel.duracion_minutos || 130);
      const firstFmt = pel.formatos_habilitados.find((f) =>
        FORMATOS_OFICIALES_VE.includes(f as FormatoOficialVE),
      );
      if (firstFmt) setFormFormato(firstFmt as FormatoOficialVE);
      const firstLang = pel.idiomas_habilitados.find((l) =>
        ["SUB", "DOB", "ESP"].includes(l),
      );
      if (firstLang) setFormIdioma(firstLang as IdiomaOficial);
    }
  }

  async function handleGuardarFuncion(e: React.FormEvent) {
    e.preventDefault();
    setErrorModalFuncion(null);
    if (!formCineId || !formSalaId) {
      setErrorModalFuncion("Selecciona una sede y una sala operativa.");
      return;
    }
    if (formPelicula.trim().length < 2) {
      setErrorModalFuncion("Indica el título de la película.");
      return;
    }
    setGuardandoFuncion(true);
    try {
      if (editandoFuncion) {
        const actualizada = await api.actualizarFuncionCartelera(editandoFuncion.id, {
          sala_id: Number(formSalaId),
          pelicula_id: formPeliculaId ? Number(formPeliculaId) : null,
          pelicula_titulo: formPelicula.trim(),
          formato: formFormato,
          idioma: formIdioma,
          fecha: formFecha,
          hora_inicio_vet: formHora,
          duracion_minutos: formDuracion,
          notas_programacion: formNotas.trim() || null,
        });
        setModalFuncionOpen(false);
        setFechaParrilla(formFecha);
        setAviso(
          `Función actualizada: ${actualizada.pelicula_titulo} (${actualizada.formato} · ${actualizada.idioma}) el ${actualizada.fecha_vet} ${actualizada.hora_vet}–${actualizada.hora_fin_vet ?? ""} VET.`,
        );
      } else {
        const creada = await api.programarFuncionCartelera({
          cine_id: Number(formCineId),
          sala_id: Number(formSalaId),
          pelicula_id: formPeliculaId ? Number(formPeliculaId) : null,
          pelicula_titulo: formPelicula.trim(),
          formato: formFormato,
          idioma: formIdioma,
          fecha: formFecha,
          hora_inicio_vet: formHora,
          duracion_minutos: formDuracion,
          notas_programacion: formNotas.trim() || null,
        });
        setModalFuncionOpen(false);
        setFechaParrilla(formFecha);
        setTab("parrilla");
        setAviso(
          `Función programada: ${creada.pelicula_titulo} (${creada.formato} · ${creada.idioma}) el ${creada.fecha_vet} ${creada.hora_vet}–${creada.hora_fin_vet ?? ""} VET.`,
        );
      }
      await Promise.all([cargarProgramacion(), cargarRentabilidad(), cargarCatalogo()]);
    } catch (err) {
      setErrorModalFuncion(errorMessage(err));
    } finally {
      setGuardandoFuncion(false);
    }
  }

  async function handleToggleEstado(fn: FuncionProgramadaRead) {
    const siguiente: "programada" | "cancelada" =
      fn.estado === "cancelada" ? "programada" : "cancelada";
    setAccionFilaId(fn.id);
    setError(null);
    try {
      await api.cambiarEstadoFuncionCartelera(fn.id, siguiente);
      setAviso(
        siguiente === "cancelada"
          ? `Función cancelada: ${fn.pelicula_titulo} (${fn.hora_vet} VET).`
          : `Función reactivada: ${fn.pelicula_titulo} (${fn.hora_vet} VET).`,
      );
      await Promise.all([cargarProgramacion(), cargarRentabilidad()]);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setAccionFilaId(null);
    }
  }

  async function handleEliminarFuncion(fn: FuncionProgramadaRead) {
    setAccionFilaId(fn.id);
    setError(null);
    try {
      await api.eliminarFuncionCartelera(fn.id);
      setAviso(`Función eliminada de la parrilla: ${fn.pelicula_titulo} (${fn.hora_vet} VET).`);
      await Promise.all([cargarProgramacion(), cargarRentabilidad(), cargarCatalogo()]);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setAccionFilaId(null);
    }
  }

  function abrirModalNuevaPelicula() {
    setEditandoPelicula(null);
    setErrorModalPelicula(null);
    setPelTitulo("");
    setPelCodigo("");
    setPelDuracion(130);
    setPelClasif("B");
    setPelDistribuidora("");
    setPelGenero("");
    setPelEstado("estreno");
    setPelFormatos(["Infinity Vision", "2D"]);
    setPelIdiomas(["SUB", "DOB"]);
    setPelEstreno(hoyIso);
    setModalPeliculaOpen(true);
  }

  function abrirModalEditarPelicula(pel: PeliculaCartelera) {
    setEditandoPelicula(pel);
    setErrorModalPelicula(null);
    setPelTitulo(pel.titulo);
    setPelCodigo(pel.codigo_vista ?? "");
    setPelDuracion(pel.duracion_minutos);
    setPelClasif((["A", "B", "C", "D"].includes(pel.clasificacion_ve) ? pel.clasificacion_ve : "B") as ClasificacionVE);
    setPelDistribuidora(pel.distribuidora ?? "");
    setPelGenero(pel.genero ?? "");
    setPelEstado(
      (["estreno", "en_cartelera", "preventa", "retirada"].includes(pel.estado)
        ? pel.estado
        : "en_cartelera") as EstadoPelicula,
    );
    const fmts = pel.formatos_habilitados.filter((f) =>
      FORMATOS_OFICIALES_VE.includes(f as FormatoOficialVE),
    ) as FormatoOficialVE[];
    setPelFormatos(fmts.length > 0 ? fmts : ["2D"]);
    const langs = pel.idiomas_habilitados.filter((l) =>
      ["SUB", "DOB", "ESP"].includes(l),
    ) as IdiomaOficial[];
    setPelIdiomas(langs.length > 0 ? langs : ["SUB"]);
    setPelEstreno(pel.fecha_estreno ?? "");
    setModalPeliculaOpen(true);
  }

  async function handleGuardarPelicula(e: React.FormEvent) {
    e.preventDefault();
    setErrorModalPelicula(null);
    if (pelFormatos.length === 0) {
      setErrorModalPelicula("Selecciona al menos un formato oficial VE.");
      return;
    }
    if (pelIdiomas.length === 0) {
      setErrorModalPelicula("Selecciona al menos un idioma.");
      return;
    }
    setGuardandoPelicula(true);
    try {
      const payload = {
        titulo: pelTitulo.trim(),
        codigo_vista: pelCodigo.trim() || null,
        duracion_minutos: pelDuracion,
        clasificacion_ve: pelClasif,
        distribuidora: pelDistribuidora.trim() || null,
        genero: pelGenero.trim() || null,
        formatos_habilitados: pelFormatos,
        idiomas_habilitados: pelIdiomas,
        fecha_estreno: pelEstreno || null,
        estado: pelEstado,
      };
      if (editandoPelicula) {
        await api.actualizarPeliculaCartelera(editandoPelicula.id, payload);
        setAviso(`Catálogo actualizado: «${payload.titulo}» (${payload.duracion_minutos} min).`);
      } else {
        await api.crearPeliculaCartelera(payload);
        setAviso(`Película registrada en catálogo maestro: «${payload.titulo}».`);
      }
      setModalPeliculaOpen(false);
      await cargarCatalogo();
    } catch (err) {
      setErrorModalPelicula(errorMessage(err));
    } finally {
      setGuardandoPelicula(false);
    }
  }

  function abrirModalMetas() {
    setErrorModalMetas(null);
    const next: typeof draftTarifas = {};
    for (const t of tarifasFormatos) {
      next[t.formato] = {
        tarifa_referencia_usd: String(Number(t.tarifa_referencia_usd).toFixed(2)),
        meta_revpas_usd: String(Number(t.meta_revpas_usd).toFixed(2)),
        meta_ocupacion_pct: String(Number(t.meta_ocupacion_pct).toFixed(1)),
        buffer_limpieza_min: String(t.buffer_limpieza_min),
      };
    }
    setDraftTarifas(next);
    setModalMetasOpen(true);
  }

  async function handleGuardarMetas(e: React.FormEvent) {
    e.preventDefault();
    setErrorModalMetas(null);
    setGuardandoMetas(true);
    try {
      for (const [formato, vals] of Object.entries(draftTarifas)) {
        await api.actualizarTarifaFormatoVE(formato, {
          tarifa_referencia_usd: Number(vals.tarifa_referencia_usd),
          meta_revpas_usd: Number(vals.meta_revpas_usd),
          meta_ocupacion_pct: Number(vals.meta_ocupacion_pct),
          buffer_limpieza_min: Number(vals.buffer_limpieza_min),
        });
      }
      setModalMetasOpen(false);
      setAviso("Metas de RevPAS, tarifas referencia y tiempos de aseo actualizados en base de datos.");
      await Promise.all([cargarCatalogo(), cargarRentabilidad()]);
    } catch (err) {
      setErrorModalMetas(errorMessage(err));
    } finally {
      setGuardandoMetas(false);
    }
  }

  async function handleExportExcel() {
    setExportando(true);
    setError(null);
    try {
      await api.descargarExcelCartelera({
        fechaDesde,
        fechaHasta,
        cineId: sedeActivaId,
        formato: formatoFiltro || undefined,
      });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setExportando(false);
    }
  }

  const decisionesFiltradas = useMemo(() => {
    const rows = rentabilidad?.decisiones_peliculas ?? [];
    if (filtroRecomendacion === "todas") return rows;
    return rows.filter((d) => d.recomendacion === filtroRecomendacion);
  }, [rentabilidad, filtroRecomendacion]);

  const titulosSugeridos = useMemo(() => {
    const set = new Set<string>();
    for (const p of peliculas) set.add(p.titulo);
    for (const d of rentabilidad?.decisiones_peliculas ?? []) set.add(d.pelicula_titulo);
    for (const t of programacion?.peliculas_disponibles ?? []) set.add(t);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [peliculas, rentabilidad, programacion]);

  const kpiCells: MetricBandCell[] = useMemo(() => {
    const k = rentabilidad?.kpis;
    return [
      {
        label: "RevPAS promedio",
        value: k ? fmtUsd(k.revpas_promedio_usd) : "$0.00",
        subLeft: k?.formato_mas_rentable ? `Líder: ${k.formato_mas_rentable}` : "Por butaca ofrecida",
        subRight: "USD / butaca",
        tone: "primary",
      },
      {
        label: "Ocupación promedio",
        value: k ? fmtPct(k.ocupacion_promedio_pct) : "0.0%",
        subLeft: k ? `${fmtInt(k.total_boletos)} de ${fmtInt(k.capacidad_total)} butacas` : "Sin funciones",
        subRight: k ? `${fmtInt(k.total_funciones)} func.` : "0 func.",
        tone:
          Number(k?.ocupacion_promedio_pct ?? 0) >= 50
            ? "success"
            : Number(k?.ocupacion_promedio_pct ?? 0) >= 25
              ? "default"
              : "warning",
      },
      {
        label: "Recaudación taquilla",
        value: k ? fmtUsd(k.recaudacion_total_usd) : "$0.00",
        subLeft: k ? `Ticket promedio ${fmtUsd(k.ticket_promedio_usd)}` : "Sin datos",
        subRight: rentabilidad ? `BCV ${Number(rentabilidad.tasa_bcv).toFixed(2)}` : undefined,
      },
      {
        label: "Alertas de rotación",
        value: k ? fmtInt(k.peliculas_baja_ocupacion) : "0",
        subLeft: `Títulos bajo ${umbralBaja}% ocupación`,
        subRight: `${peliculas.length} en catálogo`,
        tone: (k?.peliculas_baja_ocupacion ?? 0) > 0 ? "warning" : "success",
      },
    ];
  }, [rentabilidad, umbralBaja, peliculas.length]);

  const franjaRows = useMemo(() => {
    const franjas = rentabilidad?.por_franja ?? [];
    const maxRec = Math.max(...franjas.map((f) => Number(f.recaudacion_usd) || 0), 1);
    return franjas.map((f) => ({
      id: f.franja,
      label: `${f.franja} (${f.rango})`,
      value: Number(f.recaudacion_usd) || 0,
      max: maxRec,
      valueText: fmtUsd(f.recaudacion_usd, 0),
      deltaText: `${fmtPct(f.ocupacion_pct)} · RevPAS ${fmtUsd(f.revpas_usd)}`,
      deltaTone:
        Number(f.ocupacion_pct) >= 55
          ? ("success" as const)
          : Number(f.ocupacion_pct) >= 30
            ? ("muted" as const)
            : ("warning" as const),
      tone: Number(f.ocupacion_pct) >= 55 ? ("primary" as const) : ("heading" as const),
    }));
  }, [rentabilidad]);

  if (!puedeVer) {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Cartelera y Formatos"
          subtitle="Rentabilidad por formato oficial Venezuela (RevPAS) y programación de funciones."
        />
        <InlineAlertBanner message="Tu perfil no tiene permisos asignados para consultar Cartelera y Formatos." />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <CinesLoaderOverlay
        visible={cargando && !rentabilidad && !programacion}
        label="Calculando RevPAS, metas por formato oficial VE y programación de salas…"
      />

      <PageHeader
        title="Cartelera y Formatos"
        subtitle={
          sedeActiva
            ? `Rentabilidad por formato oficial VE y programación en ${sedeActiva.nombre} (${sedeActiva.ciudad}).`
            : "Rentabilidad consolidada por formato oficial Cines Unidos Venezuela (RevPAS, metas y programación anti-choques)."
        }
        actions={
          <>
            {puedeProgramar && (
              <button
                type="button"
                onClick={abrirModalMetas}
                className="press-tactile inline-flex h-10 items-center gap-2 rounded-sm border border-subtle bg-surface px-3 text-control font-semibold text-heading transition-all duration-150 hover:border-primary hover:text-primary-ink active:scale-[0.98]"
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <line x1="4" y1="21" x2="4" y2="14" />
                  <line x1="4" y1="10" x2="4" y2="3" />
                  <line x1="12" y1="21" x2="12" y2="12" />
                  <line x1="12" y1="8" x2="12" y2="3" />
                  <line x1="20" y1="21" x2="20" y2="16" />
                  <line x1="20" y1="12" x2="20" y2="3" />
                </svg>
                <span>Metas por formato</span>
              </button>
            )}
            {puedeExportar && (
              <button
                type="button"
                disabled={exportando}
                onClick={handleExportExcel}
                className="press-tactile inline-flex h-10 items-center gap-2 rounded-sm border border-subtle bg-surface px-3 text-control font-semibold text-heading transition-all duration-150 hover:border-primary hover:text-primary-ink active:scale-[0.98] disabled:opacity-60"
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  className="text-success"
                >
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                  <line x1="8" y1="13" x2="16" y2="13" />
                  <line x1="8" y1="17" x2="16" y2="17" />
                </svg>
                <span>{exportando ? "Exportando…" : "Exportar Excel"}</span>
              </button>
            )}
            {puedeProgramar && (
              <button
                type="button"
                onClick={abrirModalProgramar}
                className="press-tactile inline-flex h-10 items-center gap-2 rounded-sm bg-primary px-4 text-control font-semibold text-inverse transition-all duration-150 hover:bg-primary-hover active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
                <span>Programar función</span>
              </button>
            )}
          </>
        }
      />

      {error && <InlineAlertBanner message={error} />}

      {aviso && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-md border border-success/35 bg-success/10 px-4 py-2.5 text-control font-medium text-success"
        >
          <span>{aviso}</span>
          <button
            type="button"
            onClick={() => setAviso(null)}
            className="text-small font-semibold underline underline-offset-2"
          >
            Ocultar
          </button>
        </div>
      )}

      <MetricSummaryBand
        items={kpiCells}
        variant="compact"
        ariaLabel="Indicadores de rentabilidad de cartelera"
      />

      {/* Navegación y filtros */}
      <div className="flex flex-col gap-3 rounded-lg border border-subtle bg-surface p-3.5 xl:flex-row xl:items-center xl:justify-between">
        <SegmentedTabs<TabCartelera>
          ariaLabel="Vistas de Cartelera y Formatos"
          value={tab}
          onChange={setTab}
          items={[
            {
              id: "formatos",
              label: "Rentabilidad",
              count: rentabilidad?.por_formato.length,
            },
            {
              id: "decisiones",
              label: "Decisiones",
              count: rentabilidad?.decisiones_peliculas.length,
            },
            {
              id: "parrilla",
              label: "Parrilla diaria",
              count: programacion?.total,
            },
            {
              id: "catalogo",
              label: "Catálogo de películas",
              count: peliculas.length,
            },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2">
          {tab === "parrilla" && (
            <>
              <div className="inline-flex overflow-hidden rounded-sm border border-subtle bg-page">
                <button
                  type="button"
                  onClick={() => setFechaParrilla(shiftIso(fechaParrilla, -1))}
                  className="px-2.5 py-1.5 text-small font-medium text-heading hover:bg-surface"
                  title="Día anterior"
                >
                  ‹
                </button>
                <button
                  type="button"
                  onClick={() => setFechaParrilla(hoyIso)}
                  className="border-x border-subtle px-2.5 py-1.5 text-small font-semibold text-heading hover:bg-surface"
                >
                  Hoy
                </button>
                <button
                  type="button"
                  onClick={() => setFechaParrilla(shiftIso(fechaParrilla, 1))}
                  className="px-2.5 py-1.5 text-small font-medium text-heading hover:bg-surface"
                  title="Día siguiente"
                >
                  ›
                </button>
              </div>
              <input
                type="date"
                aria-label="Fecha de parrilla"
                value={fechaParrilla}
                onChange={(e) => setFechaParrilla(e.target.value)}
                className="h-9 rounded-sm border border-subtle bg-page px-2.5 text-control text-heading focus:border-primary focus:outline-none"
              />
              {salasFiltroSede.length > 0 && (
                <select
                  aria-label="Filtrar por sala"
                  value={salaParrillaId}
                  onChange={(e) =>
                    setSalaParrillaId(e.target.value ? Number(e.target.value) : "")
                  }
                  className="h-9 rounded-sm border border-subtle bg-page px-2.5 text-control font-medium text-heading focus:border-primary focus:outline-none"
                >
                  <option value="">Todas las salas</option>
                  {salasFiltroSede.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.nombre}
                    </option>
                  ))}
                </select>
              )}
              <select
                aria-label="Filtrar por estado"
                value={estadoParrilla}
                onChange={(e) => setEstadoParrilla(e.target.value)}
                className="h-9 rounded-sm border border-subtle bg-page px-2.5 text-control font-medium text-heading focus:border-primary focus:outline-none"
              >
                <option value="">Todos los estados</option>
                <option value="programada">Programadas</option>
                <option value="finalizada">Finalizadas</option>
                <option value="cancelada">Canceladas</option>
              </select>
              <input
                type="search"
                value={busquedaParrilla}
                onChange={(e) => setBusquedaParrilla(e.target.value)}
                placeholder="Buscar título…"
                aria-label="Buscar película en parrilla"
                className="h-9 w-40 rounded-sm border border-subtle bg-page px-3 text-control text-heading placeholder:text-muted focus:border-primary focus:outline-none"
              />
            </>
          )}

          {(tab === "formatos" || tab === "decisiones") && (
            <CalendarioVenezuelaRange
              fechaDesde={fechaDesde}
              fechaHasta={fechaHasta}
              onChange={(d: string, h: string) => {
                setFechaDesde(d);
                setFechaHasta(h);
              }}
            />
          )}

          {tab !== "catalogo" && (
            <select
              aria-label="Filtrar por formato oficial VE"
              value={formatoFiltro}
              onChange={(e) => setFormatoFiltro(e.target.value)}
              className="h-9 rounded-sm border border-subtle bg-page px-2.5 text-control font-medium text-heading focus:border-primary focus:outline-none"
            >
              <option value="">Todos los formatos VE</option>
              {FORMATOS_OFICIALES_VE.map((fmt) => (
                <option key={fmt} value={fmt}>
                  {fmt}
                </option>
              ))}
            </select>
          )}

          {tab === "decisiones" && (
            <select
              aria-label="Umbral de baja ocupación"
              value={umbralBaja}
              onChange={(e) => setUmbralBaja(Number(e.target.value))}
              className="h-9 rounded-sm border border-subtle bg-page px-2.5 text-control font-medium text-heading focus:border-primary focus:outline-none"
            >
              <option value={20}>Alerta &lt; 20% ocup.</option>
              <option value={25}>Alerta &lt; 25% ocup.</option>
              <option value={35}>Alerta &lt; 35% ocup.</option>
            </select>
          )}

          {tab === "catalogo" && (
            <>
              <input
                type="search"
                value={busquedaCatalogo}
                onChange={(e) => setBusquedaCatalogo(e.target.value)}
                placeholder="Buscar película…"
                aria-label="Buscar en catálogo de películas"
                className="h-9 w-48 rounded-sm border border-subtle bg-page px-3 text-control text-heading placeholder:text-muted focus:border-primary focus:outline-none"
              />
              <select
                aria-label="Estado en catálogo"
                value={estadoCatalogo}
                onChange={(e) => setEstadoCatalogo(e.target.value)}
                className="h-9 rounded-sm border border-subtle bg-page px-2.5 text-control font-medium text-heading focus:border-primary focus:outline-none"
              >
                <option value="">Todos los estados</option>
                <option value="estreno">Estreno</option>
                <option value="en_cartelera">En cartelera</option>
                <option value="preventa">Preventa</option>
                <option value="retirada">Retirada</option>
              </select>
              {puedeProgramar && (
                <button
                  type="button"
                  onClick={abrirModalNuevaPelicula}
                  className="press-tactile h-9 rounded-sm border border-primary bg-primary/10 px-3 text-small font-semibold text-primary-ink hover:bg-primary hover:text-inverse"
                >
                  + Nueva película
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* TAB 1: Rentabilidad por Formato */}
      {tab === "formatos" && (
        <div className="grid gap-5 lg:grid-cols-12">
          <section className="overflow-hidden rounded-lg border border-subtle bg-surface lg:col-span-7">
            <div className="flex items-baseline justify-between gap-3 border-b border-subtle px-5 py-4">
              <div>
                <h2 className="text-section font-semibold text-heading">
                  Desempeño por formato oficial Cines Unidos VE
                </h2>
                <p className="mt-0.5 text-small text-muted">
                  RevPAS real frente a la meta configurada en base de datos (`tarifas_formatos_ve`).
                </p>
              </div>
              <span className="font-mono text-small tabular-nums text-muted">
                {fechaDesde} → {fechaHasta}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-control">
                <thead className="sticky top-0 z-10 bg-secondary text-small font-semibold text-inverse">
                  <tr>
                    <th className="px-4 py-3">Formato VE</th>
                    <th className="px-3 py-3 text-right">Func.</th>
                    <th className="px-3 py-3 text-right">Ocup.</th>
                    <th className="px-3 py-3 text-right">Ticket</th>
                    <th className="px-3 py-3 text-right">RevPAS / Meta</th>
                    <th className="px-4 py-3 text-right">Recaudación</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-subtle">
                  {(rentabilidad?.por_formato ?? []).length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-10 text-center text-body text-muted">
                        Sin funciones registradas para el rango y filtro seleccionados.
                      </td>
                    </tr>
                  ) : (
                    (rentabilidad?.por_formato ?? []).map((row) => (
                      <tr
                        key={row.formato}
                        className="transition-colors hover:bg-page/60"
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <span
                              className={`inline-flex rounded-sm border px-2 py-0.5 text-small ${formatoBadgeClass(row.formato)}`}
                            >
                              {row.formato}
                            </span>
                            <span className="font-mono text-small tabular-nums text-muted">
                              {fmtPct(row.participacion_pct)}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-heading">
                          {fmtInt(row.funciones)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-medium tabular-nums text-heading">
                          {fmtPct(row.ocupacion_pct)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-body">
                          {fmtUsd(row.ticket_promedio_usd)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums">
                          <div className="flex items-center justify-end gap-1.5">
                            <span className="font-semibold text-primary-ink">
                              {fmtUsd(row.revpas_usd)}
                            </span>
                            {row.cumple_meta_revpas === true && (
                              <span
                                title={`Supera meta ${fmtUsd(row.meta_revpas_usd)}`}
                                className="rounded-sm bg-success/10 px-1.5 py-0.5 text-[11px] font-semibold text-success"
                              >
                                ▲
                              </span>
                            )}
                            {row.cumple_meta_revpas === false && (
                              <span
                                title={`Bajo meta ${fmtUsd(row.meta_revpas_usd)}`}
                                className="rounded-sm bg-warning/10 px-1.5 py-0.5 text-[11px] font-semibold text-warning"
                              >
                                ◆
                              </span>
                            )}
                          </div>
                          {row.meta_revpas_usd && (
                            <p className="text-[11px] text-muted">
                              Meta {fmtUsd(row.meta_revpas_usd)}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-heading">
                          {fmtUsd(row.recaudacion_usd)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <div className="space-y-5 lg:col-span-5">
            <HorizontalMeterPanel
              title="Rentabilidad por franja horaria (VET)"
              subtitle="Distribución de recaudación y ocupación según horario de inicio"
              percentage={Number(rentabilidad?.kpis.ocupacion_promedio_pct ?? 0)}
              detail="ocupación global"
              tone="primary"
              rows={franjaRows}
            />

            {(rentabilidad?.ranking_sedes ?? []).length > 1 && (
              <section className="overflow-hidden rounded-lg border border-subtle bg-surface">
                <div className="border-b border-subtle px-5 py-3.5">
                  <h2 className="text-section font-semibold text-heading">
                    Top complejos por RevPAS
                  </h2>
                  <p className="mt-0.5 text-small text-muted">
                    Sedes con mayor rendimiento por butaca en el período
                  </p>
                </div>
                <ul className="divide-y divide-subtle">
                  {(rentabilidad?.ranking_sedes ?? []).slice(0, 6).map((sede, idx) => (
                    <li
                      key={sede.cine_id}
                      className="flex items-center justify-between gap-3 px-5 py-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-small font-semibold text-muted">
                            {String(idx + 1).padStart(2, "0")}
                          </span>
                          <span className="truncate font-medium text-heading">
                            {sede.sede_nombre}
                          </span>
                          <span className="truncate text-small text-muted">{sede.ciudad}</span>
                        </div>
                        <p className="mt-0.5 pl-6 text-small text-muted">
                          {fmtInt(sede.funciones)} func. · {fmtPct(sede.ocupacion_pct)} ocup.
                          {sede.formato_lider ? ` · Líder: ${sede.formato_lider}` : ""}
                        </p>
                      </div>
                      <div className="shrink-0 text-right font-mono tabular-nums">
                        <p className="text-control font-semibold text-primary-ink">
                          {fmtUsd(sede.revpas_usd)}
                        </p>
                        <p className="text-small text-muted">{fmtUsd(sede.recaudacion_usd, 0)}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: Decisiones de Cartelera */}
      {tab === "decisiones" && (
        <section className="overflow-hidden rounded-lg border border-subtle bg-surface">
          <div className="flex flex-col gap-3 border-b border-subtle px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-section font-semibold text-heading">
                Motor de decisiones de cartelera por película
              </h2>
              <p className="mt-0.5 text-small text-muted">
                Clasificación semanal de títulos según ocupación real, boletos y RevPAS frente al umbral ({umbralBaja}%).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "todas", label: "Todas" },
                  { id: "mantener_ampliar", label: "Mantener / ampliar" },
                  { id: "evaluar_horario", label: "Evaluar horario" },
                  { id: "reducir_retirar", label: "Reducir / retirar" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFiltroRecomendacion(opt.id)}
                  className={`rounded-sm border px-2.5 py-1.5 text-small font-medium transition-colors ${
                    filtroRecomendacion === opt.id
                      ? "border-primary bg-primary/10 font-semibold text-primary-ink"
                      : "border-subtle bg-page text-muted hover:text-heading"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-control">
              <thead className="sticky top-0 z-10 bg-secondary text-small font-semibold text-inverse">
                <tr>
                  <th className="px-4 py-3">Película y Formatos VE</th>
                  <th className="px-3 py-3 text-right">Func.</th>
                  <th className="px-3 py-3 text-right">Boletos</th>
                  <th className="px-3 py-3 text-right">Ocupación</th>
                  <th className="px-3 py-3 text-right">RevPAS</th>
                  <th className="px-3 py-3 text-right">Recaudación</th>
                  <th className="px-4 py-3">Recomendación</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle">
                {decisionesFiltradas.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-body text-muted">
                      No hay títulos que coincidan con este criterio en el rango seleccionado.
                    </td>
                  </tr>
                ) : (
                  decisionesFiltradas.map((item) => (
                    <tr
                      key={`${item.pelicula_titulo}-${item.vista_film_code ?? ""}`}
                      className="transition-colors hover:bg-page/60"
                    >
                      <td className="px-4 py-3">
                        <p className="font-semibold text-heading">{item.pelicula_titulo}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          {item.formatos.map((f) => (
                            <span
                              key={f}
                              className={`inline-flex rounded-sm border px-1.5 py-0.5 text-[11px] ${formatoBadgeClass(f)}`}
                            >
                              {f}
                            </span>
                          ))}
                          <span className="font-mono text-[11px] text-muted">
                            {item.idiomas.join(" / ")} · {item.sedes_count}{" "}
                            {item.sedes_count === 1 ? "sede" : "sedes"}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-heading">
                        {fmtInt(item.funciones)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-body">
                        {fmtInt(item.boletos_vendidos)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-heading">
                        {fmtPct(item.ocupacion_pct)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-primary-ink">
                        {fmtUsd(item.revpas_usd)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-heading">
                        {fmtUsd(item.recaudacion_usd)}
                      </td>
                      <td className="px-4 py-3">
                        <RecomendacionBadge value={item.recomendacion} />
                        <p className="mt-1 max-w-xs text-small text-muted">
                          {item.motivo_recomendacion}
                        </p>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 3: Parrilla de Funciones */}
      {tab === "parrilla" && (
        <section className="overflow-hidden rounded-lg border border-subtle bg-surface">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-subtle px-5 py-4">
            <div>
              <h2 className="text-section font-semibold text-heading">
                Parrilla diaria de funciones · {fechaParrilla}
              </h2>
              <p className="mt-0.5 text-small text-muted">
                Horarios VET (UTC-4) con control automático de aseo entre funciones y cero choques con Eventos B2B.
              </p>
            </div>
            <span className="font-mono text-small font-medium tabular-nums text-muted">
              {fmtInt(programacion?.total ?? 0)} funciones
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-control">
              <thead className="sticky top-0 z-10 bg-secondary text-small font-semibold text-inverse">
                <tr>
                  <th className="px-4 py-3">Horario VET</th>
                  <th className="px-3 py-3">Sede / Sala</th>
                  <th className="px-3 py-3">Película</th>
                  <th className="px-3 py-3">Formato · Idioma</th>
                  <th className="px-3 py-3 text-right">Ocupación</th>
                  <th className="px-3 py-3">Estado</th>
                  {puedeProgramar && <th className="px-4 py-3 text-right">Acciones</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle">
                {(programacion?.items ?? []).length === 0 ? (
                  <tr>
                    <td
                      colSpan={puedeProgramar ? 7 : 6}
                      className="px-5 py-10 text-center text-body text-muted"
                    >
                      Sin funciones programadas para el {fechaParrilla}.
                      {puedeProgramar ? " Usa «Programar función» para agregar la primera." : ""}
                    </td>
                  </tr>
                ) : (
                  (programacion?.items ?? []).map((fn) => (
                    <tr
                      key={fn.id}
                      className={`transition-colors hover:bg-page/60 ${
                        fn.estado === "cancelada" ? "opacity-65" : ""
                      }`}
                    >
                      <td className="whitespace-nowrap px-4 py-3 font-mono tabular-nums">
                        <p className="font-semibold text-heading">
                          {fn.hora_vet}
                          {fn.hora_fin_vet ? `–${fn.hora_fin_vet}` : ""}
                        </p>
                        <p className="text-[11px] text-muted">{fn.duracion_minutos} min</p>
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-medium text-heading">{fn.sede_nombre}</p>
                        <p className="text-small text-muted">{fn.sala_nombre}</p>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-heading">{fn.pelicula_titulo}</span>
                          {fn.origen === "crm_manual" && (
                            <span className="rounded-sm border border-primary/35 bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-primary-ink">
                              CRM
                            </span>
                          )}
                        </div>
                        {fn.notas_programacion && (
                          <p className="mt-0.5 max-w-xs truncate text-small text-muted" title={fn.notas_programacion}>
                            {fn.notas_programacion}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`inline-flex rounded-sm border px-2 py-0.5 text-small ${formatoBadgeClass(fn.formato)}`}
                          >
                            {fn.formato}
                          </span>
                          <span className="rounded-sm border border-subtle bg-page px-1.5 py-0.5 font-mono text-[11px] font-medium text-muted">
                            {fn.idioma}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums">
                        <p className="font-semibold text-heading">{fmtPct(fn.ocupacion_pct)}</p>
                        <p className="text-small text-muted">
                          {fmtInt(fn.boletos_vendidos)} / {fmtInt(fn.capacidad_sala)}
                        </p>
                      </td>
                      <td className="px-3 py-3">
                        <EstadoFuncionBadge estado={fn.estado} />
                      </td>
                      {puedeProgramar && (
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          {fn.estado !== "finalizada" ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={accionFilaId === fn.id}
                                onClick={() => abrirModalEditarFuncion(fn)}
                                className="rounded-sm border border-subtle bg-surface px-2 py-1 text-small font-semibold text-heading hover:border-primary hover:text-primary-ink disabled:opacity-50"
                              >
                                Editar
                              </button>
                              <button
                                type="button"
                                disabled={accionFilaId === fn.id}
                                onClick={() => handleToggleEstado(fn)}
                                className="rounded-sm border border-subtle bg-surface px-2 py-1 text-small font-semibold text-heading hover:border-primary hover:text-primary-ink disabled:opacity-50"
                              >
                                {accionFilaId === fn.id
                                  ? "…"
                                  : fn.estado === "cancelada"
                                    ? "Reactivar"
                                    : "Cancelar"}
                              </button>
                              {fn.origen === "crm_manual" && fn.boletos_vendidos === 0 && (
                                <button
                                  type="button"
                                  disabled={accionFilaId === fn.id}
                                  onClick={() => handleEliminarFuncion(fn)}
                                  className="rounded-sm border border-danger/35 bg-danger/10 px-2 py-1 text-small font-semibold text-danger hover:bg-danger hover:text-inverse disabled:opacity-50"
                                >
                                  Eliminar
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-small text-muted">—</span>
                          )}
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 4: Catálogo Maestro de Películas */}
      {tab === "catalogo" && (
        <section className="overflow-hidden rounded-lg border border-subtle bg-surface">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-subtle px-5 py-4">
            <div>
              <h2 className="text-section font-semibold text-heading">
                Catálogo maestro de películas (`peliculas_cartelera`)
              </h2>
              <p className="mt-0.5 text-small text-muted">
                Duración oficial, clasificación Venezuela y formatos autorizados que alimentan la programación sin duplicar títulos.
              </p>
            </div>
            <span className="font-mono text-small tabular-nums text-muted">
              {peliculas.length} títulos
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-control">
              <thead className="sticky top-0 z-10 bg-secondary text-small font-semibold text-inverse">
                <tr>
                  <th className="px-4 py-3">Título / Código VISTA</th>
                  <th className="px-3 py-3">Clasif.</th>
                  <th className="px-3 py-3 text-right">Duración</th>
                  <th className="px-3 py-3">Formatos VE · Idiomas</th>
                  <th className="px-3 py-3">Estado</th>
                  <th className="px-3 py-3 text-right">Funciones</th>
                  {puedeProgramar && <th className="px-4 py-3 text-right">Acción</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle">
                {peliculas.length === 0 ? (
                  <tr>
                    <td
                      colSpan={puedeProgramar ? 7 : 6}
                      className="px-5 py-10 text-center text-body text-muted"
                    >
                      Sin películas coincidentes en el catálogo.
                    </td>
                  </tr>
                ) : (
                  peliculas.map((pel) => (
                    <tr key={pel.id} className="transition-colors hover:bg-page/60">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-heading">{pel.titulo}</p>
                        <p className="font-mono text-[11px] text-muted">
                          {pel.codigo_vista ?? "Sin código VISTA"}
                          {pel.distribuidora ? ` · ${pel.distribuidora}` : ""}
                          {pel.genero ? ` · ${pel.genero}` : ""}
                        </p>
                      </td>
                      <td className="px-3 py-3">
                        <span className="inline-flex h-7 w-7 items-center justify-center rounded-sm border border-subtle bg-page font-mono text-small font-semibold text-heading">
                          {pel.clasificacion_ve}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-heading">
                        {pel.duracion_minutos} min
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap items-center gap-1">
                          {pel.formatos_habilitados.map((f) => (
                            <span
                              key={f}
                              className={`inline-flex rounded-sm border px-1.5 py-0.5 text-[11px] ${formatoBadgeClass(f)}`}
                            >
                              {f}
                            </span>
                          ))}
                          <span className="font-mono text-[11px] text-muted">
                            {pel.idiomas_habilitados.join(" / ")}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <EstadoPeliculaBadge estado={pel.estado} />
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-heading">
                        {fmtInt(pel.funciones_totales)}
                      </td>
                      {puedeProgramar && (
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => abrirModalEditarPelicula(pel)}
                            className="rounded-sm border border-subtle bg-surface px-2.5 py-1 text-small font-semibold text-heading hover:border-primary hover:text-primary-ink"
                          >
                            Editar
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Modal: Programar / Editar Función */}
      <Modal
        open={modalFuncionOpen}
        onClose={() => setModalFuncionOpen(false)}
        title={editandoFuncion ? `Editar función #${editandoFuncion.id}` : "Programar nueva función"}
        description="Valida automáticamente sala activa, margen de limpieza/aseo entre funciones y cero choques con Eventos B2B."
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleGuardarFuncion} className="space-y-4">
          {errorModalFuncion && <InlineAlertBanner message={errorModalFuncion} />}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-small font-semibold text-heading">Sede</label>
              <select
                required
                disabled={sedeBloqueada || Boolean(editandoFuncion)}
                value={formCineId}
                onChange={(e) => setFormCineId(e.target.value ? Number(e.target.value) : "")}
                className="mt-1 h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control text-heading focus:border-primary focus:outline-none disabled:opacity-70"
              >
                <option value="">Seleccionar sede…</option>
                {sedes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre} ({s.ciudad})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-small font-semibold text-heading">Sala operativa</label>
              <select
                required
                disabled={cargandoSalas || salasModal.length === 0}
                value={formSalaId}
                onChange={(e) => setFormSalaId(e.target.value ? Number(e.target.value) : "")}
                className="mt-1 h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control text-heading focus:border-primary focus:outline-none disabled:opacity-70"
              >
                {cargandoSalas ? (
                  <option value="">Cargando salas…</option>
                ) : salasModal.length === 0 ? (
                  <option value="">Sin salas activas</option>
                ) : (
                  salasModal.map((sala) => (
                    <option key={sala.id} value={sala.id}>
                      {sala.nombre} ({sala.capacidad} butacas)
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-small font-semibold text-heading">
                Seleccionar del catálogo maestro
              </label>
              <select
                value={formPeliculaId}
                onChange={(e) => onSeleccionarPeliculaCatalogo(e.target.value)}
                className="mt-1 h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control text-heading focus:border-primary focus:outline-none"
              >
                <option value="">— Escribir título manualmente —</option>
                {peliculas.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.titulo} ({p.duracion_minutos} min · {p.clasificacion_ve})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-small font-semibold text-heading">
                Título de la película
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={200}
                list="cartelera-titulos-sugeridos"
                value={formPelicula}
                onChange={(e) => {
                  setFormPelicula(e.target.value);
                  setFormPeliculaId("");
                }}
                placeholder="Ej. Avengers: Doomsday"
                className="mt-1 h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control text-heading focus:border-primary focus:outline-none"
              />
              <datalist id="cartelera-titulos-sugeridos">
                {titulosSugeridos.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-small font-semibold text-heading">
                Formato oficial VE
              </label>
              <select
                value={formFormato}
                onChange={(e) => setFormFormato(e.target.value as FormatoOficialVE)}
                className="mt-1 h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control text-heading focus:border-primary focus:outline-none"
              >
                {FORMATOS_OFICIALES_VE.map((fmt) => (
                  <option key={fmt} value={fmt}>
                    {fmt}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-small font-semibold text-heading">Idioma</label>
              <select
                value={formIdioma}
                onChange={(e) => setFormIdioma(e.target.value as IdiomaOficial)}
                className="mt-1 h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control text-heading focus:border-primary focus:outline-none"
              >
                {IDIOMAS_OFICIALES.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-small font-semibold text-heading">Fecha</label>
              <input
                type="date"
                required
                value={formFecha}
                onChange={(e) => setFormFecha(e.target.value)}
                className="mt-1 h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control text-heading focus:border-primary focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-small font-semibold text-heading">
                Hora inicio (VET)
              </label>
              <input
                type="time"
                required
                value={formHora}
                onChange={(e) => setFormHora(e.target.value)}
                className="mt-1 h-10 w-full rounded-sm border border-subtle bg-page px-3 font-mono text-control text-heading focus:border-primary focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-small font-semibold text-heading">
                Duración (min)
              </label>
              <input
                type="number"
                required
                min={45}
                max={260}
                value={formDuracion}
                onChange={(e) => setFormDuracion(Number(e.target.value))}
                className="mt-1 h-10 w-full rounded-sm border border-subtle bg-page px-3 font-mono text-control text-heading focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-small font-semibold text-heading">
              Notas de programación (opcional)
            </label>
            <input
              type="text"
              maxLength={280}
              value={formNotas}
              onChange={(e) => setFormNotas(e.target.value)}
              placeholder="Ej. Función especial de estreno, trailers extendidos o acceso preferencial"
              className="mt-1 h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control text-heading focus:border-primary focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-subtle pt-4">
            <button
              type="button"
              onClick={() => setModalFuncionOpen(false)}
              className="h-10 rounded-sm border border-subtle bg-surface px-4 text-control font-semibold text-heading hover:bg-page"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardandoFuncion}
              className="press-tactile h-10 rounded-sm bg-primary px-4 text-control font-semibold text-inverse transition-all duration-150 hover:bg-primary-hover active:scale-[0.98] disabled:opacity-60"
            >
              {guardandoFuncion
                ? "Validando y guardando…"
                : editandoFuncion
                  ? "Guardar cambios"
                  : "Confirmar programación"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Nueva / Editar Película */}
      <Modal
        open={modalPeliculaOpen}
        onClose={() => setModalPeliculaOpen(false)}
        title={editandoPelicula ? `Editar película: ${editandoPelicula.titulo}` : "Registrar película en catálogo"}
        description="Metadatos oficiales guardados en peliculas_cartelera para estandarizar programación y reportes."
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleGuardarPelicula} className="space-y-4">
          {errorModalPelicula && <InlineAlertBanner message={errorModalPelicula} />}

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="block text-small font-semibold text-heading">Título oficial</label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={200}
                value={pelTitulo}
                onChange={(e) => setPelTitulo(e.target.value)}
                className="mt-1 h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control text-heading focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-small font-semibold text-heading">Código VISTA</label>
              <input
                type="text"
                maxLength={64}
                placeholder="Ej. F-AVGD"
                value={pelCodigo}
                onChange={(e) => setPelCodigo(e.target.value)}
                className="mt-1 h-10 w-full rounded-sm border border-subtle bg-page px-3 font-mono text-control uppercase text-heading focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-small font-semibold text-heading">Duración (min)</label>
              <input
                type="number"
                required
                min={45}
                max={260}
                value={pelDuracion}
                onChange={(e) => setPelDuracion(Number(e.target.value))}
                className="mt-1 h-10 w-full rounded-sm border border-subtle bg-page px-3 font-mono text-control text-heading focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-small font-semibold text-heading">Clasificación VE</label>
              <select
                value={pelClasif}
                onChange={(e) => setPelClasif(e.target.value as ClasificacionVE)}
                className="mt-1 h-10 w-full rounded-sm border border-subtle bg-page px-2.5 text-control text-heading focus:border-primary focus:outline-none"
              >
                {CLASIFICACIONES_VE.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-small font-semibold text-heading">Estado</label>
              <select
                value={pelEstado}
                onChange={(e) => setPelEstado(e.target.value as EstadoPelicula)}
                className="mt-1 h-10 w-full rounded-sm border border-subtle bg-page px-2.5 text-control text-heading focus:border-primary focus:outline-none"
              >
                <option value="estreno">Estreno</option>
                <option value="en_cartelera">En cartelera</option>
                <option value="preventa">Preventa</option>
                <option value="retirada">Retirada</option>
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-small font-semibold text-heading">Distribuidora</label>
              <input
                type="text"
                maxLength={120}
                placeholder="Warner, Disney, Sony…"
                value={pelDistribuidora}
                onChange={(e) => setPelDistribuidora(e.target.value)}
                className="mt-1 h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control text-heading focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-small font-semibold text-heading">Género</label>
              <input
                type="text"
                maxLength={80}
                placeholder="Acción, Drama…"
                value={pelGenero}
                onChange={(e) => setPelGenero(e.target.value)}
                className="mt-1 h-10 w-full rounded-sm border border-subtle bg-page px-3 text-control text-heading focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-small font-semibold text-heading">Fecha estreno</label>
              <input
                type="date"
                value={pelEstreno}
                onChange={(e) => setPelEstreno(e.target.value)}
                className="mt-1 h-10 w-full rounded-sm border border-subtle bg-page px-2.5 text-control text-heading focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          <div>
            <p className="text-small font-semibold text-heading">Formatos oficiales VE habilitados</p>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {FORMATOS_OFICIALES_VE.map((fmt) => {
                const checked = pelFormatos.includes(fmt);
                return (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() =>
                      setPelFormatos((prev) =>
                        checked ? prev.filter((x) => x !== fmt) : [...prev, fmt],
                      )
                    }
                    className={`rounded-sm border px-2.5 py-1 text-small font-medium transition-colors ${
                      checked
                        ? "border-primary bg-primary/10 font-semibold text-primary-ink"
                        : "border-subtle bg-page text-muted hover:text-heading"
                    }`}
                  >
                    {checked ? "✓ " : ""}
                    {fmt}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="text-small font-semibold text-heading">Idiomas autorizados</p>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {IDIOMAS_OFICIALES.map((opt) => {
                const checked = pelIdiomas.includes(opt.value);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() =>
                      setPelIdiomas((prev) =>
                        checked ? prev.filter((x) => x !== opt.value) : [...prev, opt.value],
                      )
                    }
                    className={`rounded-sm border px-2.5 py-1 text-small font-medium transition-colors ${
                      checked
                        ? "border-primary bg-primary/10 font-semibold text-primary-ink"
                        : "border-subtle bg-page text-muted hover:text-heading"
                    }`}
                  >
                    {checked ? "✓ " : ""}
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-subtle pt-4">
            <button
              type="button"
              onClick={() => setModalPeliculaOpen(false)}
              className="h-10 rounded-sm border border-subtle bg-surface px-4 text-control font-semibold text-heading hover:bg-page"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardandoPelicula}
              className="press-tactile h-10 rounded-sm bg-primary px-4 text-control font-semibold text-inverse transition-all duration-150 hover:bg-primary-hover active:scale-[0.98] disabled:opacity-60"
            >
              {guardandoPelicula ? "Guardando…" : "Guardar en catálogo"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Metas de RevPAS y Aseo por Formato VE */}
      <Modal
        open={modalMetasOpen}
        onClose={() => setModalMetasOpen(false)}
        title="Metas de RevPAS y tiempos de aseo por formato VE"
        description="Valores maestros persistidos en tarifas_formatos_ve usados para evaluar rentabilidad y prevenir solapamientos."
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleGuardarMetas} className="space-y-4">
          {errorModalMetas && <InlineAlertBanner message={errorModalMetas} />}

          <div className="overflow-x-auto rounded-md border border-subtle">
            <table className="w-full border-collapse text-left text-small">
              <thead className="bg-secondary font-semibold text-inverse">
                <tr>
                  <th className="px-3 py-2.5">Formato VE</th>
                  <th className="px-2 py-2.5 text-right">Tarifa Ref. ($)</th>
                  <th className="px-2 py-2.5 text-right">Meta RevPAS ($)</th>
                  <th className="px-2 py-2.5 text-right">Meta Ocup. (%)</th>
                  <th className="px-3 py-2.5 text-right">Aseo (min)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle bg-surface">
                {tarifasFormatos.map((t) => {
                  const d = draftTarifas[t.formato];
                  if (!d) return null;
                  return (
                    <tr key={t.formato}>
                      <td className="px-3 py-2.5 font-semibold text-heading">{t.formato}</td>
                      <td className="px-2 py-2 text-right">
                        <input
                          type="number"
                          step="0.05"
                          min="0"
                          value={d.tarifa_referencia_usd}
                          onChange={(e) =>
                            setDraftTarifas((prev) => ({
                              ...prev,
                              [t.formato]: { ...prev[t.formato]!, tarifa_referencia_usd: e.target.value },
                            }))
                          }
                          className="h-8 w-20 rounded-sm border border-subtle bg-page px-2 text-right font-mono text-heading"
                        />
                      </td>
                      <td className="px-2 py-2 text-right">
                        <input
                          type="number"
                          step="0.05"
                          min="0"
                          value={d.meta_revpas_usd}
                          onChange={(e) =>
                            setDraftTarifas((prev) => ({
                              ...prev,
                              [t.formato]: { ...prev[t.formato]!, meta_revpas_usd: e.target.value },
                            }))
                          }
                          className="h-8 w-20 rounded-sm border border-subtle bg-page px-2 text-right font-mono text-heading"
                        />
                      </td>
                      <td className="px-2 py-2 text-right">
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          max="100"
                          value={d.meta_ocupacion_pct}
                          onChange={(e) =>
                            setDraftTarifas((prev) => ({
                              ...prev,
                              [t.formato]: { ...prev[t.formato]!, meta_ocupacion_pct: e.target.value },
                            }))
                          }
                          className="h-8 w-20 rounded-sm border border-subtle bg-page px-2 text-right font-mono text-heading"
                        />
                      </td>
                      <td className="px-3 py-2 text-right">
                        <input
                          type="number"
                          min="0"
                          max="90"
                          value={d.buffer_limpieza_min}
                          onChange={(e) =>
                            setDraftTarifas((prev) => ({
                              ...prev,
                              [t.formato]: { ...prev[t.formato]!, buffer_limpieza_min: e.target.value },
                            }))
                          }
                          className="h-8 w-16 rounded-sm border border-subtle bg-page px-2 text-right font-mono text-heading"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-subtle pt-4">
            <button
              type="button"
              onClick={() => setModalMetasOpen(false)}
              className="h-10 rounded-sm border border-subtle bg-surface px-4 text-control font-semibold text-heading hover:bg-page"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardandoMetas}
              className="press-tactile h-10 rounded-sm bg-primary px-4 text-control font-semibold text-inverse transition-all duration-150 hover:bg-primary-hover active:scale-[0.98] disabled:opacity-60"
            >
              {guardandoMetas ? "Guardando metas…" : "Guardar configuración"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
