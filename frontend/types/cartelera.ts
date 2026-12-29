export type FormatoOficialVE =
  | "2D"
  | "3D"
  | "Dolby Atmos"
  | "Infinity Vision"
  | "Infinity Vision Atmos"
  | "Premium";

export const FORMATOS_OFICIALES_VE: readonly FormatoOficialVE[] = [
  "Infinity Vision Atmos",
  "Infinity Vision",
  "Dolby Atmos",
  "Premium",
  "3D",
  "2D",
] as const;

export type IdiomaOficial = "SUB" | "DOB" | "ESP";

export const IDIOMAS_OFICIALES: readonly { value: IdiomaOficial; label: string }[] = [
  { value: "SUB", label: "Subtitulada (SUB)" },
  { value: "DOB", label: "Doblada (DOB)" },
  { value: "ESP", label: "Español original (ESP)" },
] as const;

export type ClasificacionVE = "A" | "B" | "C" | "D";

export const CLASIFICACIONES_VE: readonly { value: ClasificacionVE; label: string }[] = [
  { value: "A", label: "A — Todo público" },
  { value: "B", label: "B — Mayores de 12 años" },
  { value: "C", label: "C — Mayores de 16 años" },
  { value: "D", label: "D — Mayores de 18 años" },
] as const;

export type EstadoPelicula = "estreno" | "en_cartelera" | "preventa" | "retirada";

export type RecomendacionCartelera =
  | "mantener_ampliar"
  | "evaluar_horario"
  | "reducir_retirar";

export interface TarifaFormatoVE {
  id: number;
  formato: string;
  tarifa_referencia_usd: string;
  meta_revpas_usd: string;
  meta_ocupacion_pct: string;
  umbral_baja_ocupacion_pct: string;
  buffer_limpieza_min: number;
  orden: number;
  activo: boolean;
}

export interface TarifaFormatoVEUpdatePayload {
  tarifa_referencia_usd?: number;
  meta_revpas_usd?: number;
  meta_ocupacion_pct?: number;
  umbral_baja_ocupacion_pct?: number;
  buffer_limpieza_min?: number;
  activo?: boolean;
}

export interface PeliculaCartelera {
  id: number;
  codigo_vista?: string | null;
  titulo: string;
  duracion_minutos: number;
  clasificacion_ve: ClasificacionVE | string;
  distribuidora?: string | null;
  genero?: string | null;
  formatos_habilitados: string[];
  idiomas_habilitados: string[];
  fecha_estreno?: string | null;
  estado: EstadoPelicula | string;
  sinopsis_corta?: string | null;
  activa: boolean;
  funciones_totales: number;
}

export interface PeliculaCarteleraPayload {
  titulo: string;
  codigo_vista?: string | null;
  duracion_minutos: number;
  clasificacion_ve: ClasificacionVE;
  distribuidora?: string | null;
  genero?: string | null;
  formatos_habilitados: FormatoOficialVE[];
  idiomas_habilitados: IdiomaOficial[];
  fecha_estreno?: string | null;
  estado: EstadoPelicula;
  sinopsis_corta?: string | null;
}

export interface RentabilidadFormatoItem {
  formato: string;
  funciones: number;
  sedes_count: number;
  capacidad_total: number;
  boletos_vendidos: number;
  ocupacion_pct: string;
  recaudacion_usd: string;
  recaudacion_bs: string;
  ticket_promedio_usd: string;
  ingreso_por_funcion_usd: string;
  revpas_usd: string;
  participacion_pct: string;
  tarifa_referencia_usd?: string | null;
  meta_revpas_usd?: string | null;
  meta_ocupacion_pct?: string | null;
  cumple_meta_revpas?: boolean | null;
}

export interface DecisionPeliculaItem {
  pelicula_titulo: string;
  vista_film_code?: string | null;
  formatos: string[];
  idiomas: string[];
  sedes_count: number;
  funciones: number;
  boletos_vendidos: number;
  capacidad_total: number;
  ocupacion_pct: string;
  recaudacion_usd: string;
  recaudacion_bs: string;
  ticket_promedio_usd: string;
  revpas_usd: string;
  participacion_pct: string;
  recomendacion: RecomendacionCartelera;
  motivo_recomendacion: string;
}

export interface RentabilidadFranjaItem {
  franja: string;
  rango: string;
  funciones: number;
  boletos_vendidos: number;
  ocupacion_pct: string;
  recaudacion_usd: string;
  revpas_usd: string;
}

export interface RentabilidadSedeItem {
  cine_id: number;
  sede_nombre: string;
  ciudad: string;
  funciones: number;
  boletos_vendidos: number;
  ocupacion_pct: string;
  recaudacion_usd: string;
  revpas_usd: string;
  formato_lider?: string | null;
}

export interface CarteleraKpis {
  total_funciones: number;
  total_boletos: number;
  capacidad_total: number;
  ocupacion_promedio_pct: string;
  recaudacion_total_usd: string;
  recaudacion_total_bs: string;
  ticket_promedio_usd: string;
  revpas_promedio_usd: string;
  formato_mas_rentable?: string | null;
  peliculas_baja_ocupacion: number;
}

export interface CarteleraRentabilidadResponse {
  fecha_desde: string;
  fecha_hasta: string;
  cine_id?: number | null;
  umbral_ocupacion_baja: string;
  tasa_bcv: string;
  kpis: CarteleraKpis;
  por_formato: RentabilidadFormatoItem[];
  decisiones_peliculas: DecisionPeliculaItem[];
  por_franja: RentabilidadFranjaItem[];
  ranking_sedes: RentabilidadSedeItem[];
}

export interface FuncionProgramadaRead {
  id: number;
  vista_session_id: string;
  cine_id: number;
  sede_nombre: string;
  sala_id?: number | null;
  sala_nombre: string;
  pelicula_id?: number | null;
  pelicula_titulo: string;
  vista_film_code?: string | null;
  formato: string;
  idioma: string;
  inicio_utc: string;
  fin_utc?: string | null;
  duracion_minutos: number;
  hora_vet: string;
  hora_fin_vet?: string | null;
  fecha_vet: string;
  fecha_iso_vet: string;
  capacidad_sala: number;
  boletos_vendidos: number;
  ocupacion_pct: string;
  recaudacion_usd: string;
  estado: string;
  origen: "vista_pos" | "crm_manual" | string;
  notas_programacion?: string | null;
}

export interface ProgramacionCarteleraResponse {
  fecha: string;
  cine_id?: number | null;
  total: number;
  peliculas_disponibles: string[];
  items: FuncionProgramadaRead[];
}

export interface ProgramarFuncionPayload {
  cine_id: number;
  sala_id: number;
  pelicula_id?: number | null;
  pelicula_titulo: string;
  vista_film_code?: string | null;
  formato: FormatoOficialVE;
  idioma: IdiomaOficial;
  fecha: string;
  hora_inicio_vet: string;
  duracion_minutos?: number;
  notas_programacion?: string | null;
}

export interface ActualizarFuncionPayload {
  sala_id?: number;
  pelicula_id?: number | null;
  pelicula_titulo?: string;
  vista_film_code?: string | null;
  formato?: FormatoOficialVE;
  idioma?: IdiomaOficial;
  fecha?: string;
  hora_inicio_vet?: string;
  duracion_minutos?: number;
  notas_programacion?: string | null;
}
