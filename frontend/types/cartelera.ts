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

export type RecomendacionCartelera =
  | "mantener_ampliar"
  | "evaluar_horario"
  | "reducir_retirar";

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
  pelicula_titulo: string;
  vista_film_code?: string | null;
  formato: string;
  idioma: string;
  inicio_utc: string;
  fin_utc?: string | null;
  hora_vet: string;
  fecha_vet: string;
  capacidad_sala: number;
  boletos_vendidos: number;
  ocupacion_pct: string;
  recaudacion_usd: string;
  estado: string;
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
  pelicula_titulo: string;
  vista_film_code?: string | null;
  formato: FormatoOficialVE;
  idioma: IdiomaOficial;
  fecha: string;
  hora_inicio_vet: string;
  duracion_minutos?: number;
}
