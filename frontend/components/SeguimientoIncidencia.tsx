"use client";

import { useRef, useState, type FormEvent, type ReactNode } from "react";

import { resolverEstadoMeta } from "@/lib/incidenciaStatus";
import type {
  IncidenciaBitacoraEvento,
  IncidenciaEstadoConfig,
  TipoSeguimientoIncidencia,
} from "@/types";

interface SeguimientoIncidenciaProps {
  eventos: IncidenciaBitacoraEvento[];
  estadosConfig: IncidenciaEstadoConfig[];
  enviando: boolean;
  onAgregar: (mensaje: string, tipo: TipoSeguimientoIncidencia) => Promise<boolean>;
}

const OPCIONES_GESTION: readonly {
  value: TipoSeguimientoIncidencia;
  label: string;
  placeholder: string;
}[] = [
  {
    value: "nota",
    label: "Nota interna",
    placeholder:
      "Ej. Técnico en sala revisando fuente del proyector; se espera confirmación de repuesto...",
  },
  {
    value: "llamada",
    label: "Llamada telefónica",
    placeholder:
      "Ej. Se llamó al gerente de sede para confirmar disponibilidad de la sala antes de la función...",
  },
  {
    value: "whatsapp",
    label: "WhatsApp",
    placeholder:
      "Ej. Se envió reporte fotográfico por WhatsApp a mantenimiento central para validar garantía...",
  },
  {
    value: "correo",
    label: "Correo electrónico",
    placeholder:
      "Ej. Se remitió orden de servicio y diagnóstico por correo al proveedor técnico...",
  },
  {
    value: "visita",
    label: "Reunión / Visita",
    placeholder:
      "Ej. Visita técnica en sala completada; pruebas de proyección y audio sin novedad...",
  },
];

const iconBase = {
  width: 16,
  height: 16,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

function getEventoMeta(tipo: string): {
  label: string;
  iconColor: string;
  icon: ReactNode;
} {
  switch (tipo) {
    case "creacion":
      return {
        label: "Creación",
        iconColor: "text-success",
        icon: (
          <svg {...iconBase}>
            <circle cx="12" cy="12" r="9" />
            <path d="m9 12 2 2 4-4" />
          </svg>
        ),
      };
    case "llamada":
      return {
        label: "Llamada",
        iconColor: "text-primary-ink",
        icon: (
          <svg {...iconBase}>
            <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" />
          </svg>
        ),
      };
    case "whatsapp":
      return {
        label: "WhatsApp",
        iconColor: "text-success",
        icon: (
          <svg {...iconBase}>
            <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
          </svg>
        ),
      };
    case "correo":
      return {
        label: "Correo electrónico",
        iconColor: "text-heading",
        icon: (
          <svg {...iconBase}>
            <rect x="2" y="4" width="20" height="16" rx="2" />
            <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
          </svg>
        ),
      };
    case "visita":
      return {
        label: "Reunión / Visita",
        iconColor: "text-warning",
        icon: (
          <svg {...iconBase}>
            <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
            <circle cx="12" cy="10" r="3" />
          </svg>
        ),
      };
    case "cambio_estado":
      return {
        label: "Cambio Estado",
        iconColor: "text-success",
        icon: (
          <svg {...iconBase}>
            <path d="m17 2 4 4-4 4" />
            <path d="M3 6h18" />
            <path d="m7 22-4-4 4-4" />
            <path d="M21 18H3" />
          </svg>
        ),
      };
    case "cierre":
      return {
        label: "Cierre",
        iconColor: "text-success",
        icon: (
          <svg {...iconBase}>
            <circle cx="12" cy="12" r="9" />
            <path d="m9 12 2 2 4-4" />
          </svg>
        ),
      };
    case "prioridad":
      return {
        label: "Cambio Prioridad",
        iconColor: "text-warning",
        icon: (
          <svg {...iconBase}>
            <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
            <line x1="4" y1="22" x2="4" y2="15" />
          </svg>
        ),
      };
    case "asignacion":
      return {
        label: "Asignación",
        iconColor: "text-heading",
        icon: (
          <svg {...iconBase}>
            <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="4" />
            <path d="m16 11 2 2 4-4" />
          </svg>
        ),
      };
    case "orden_creada":
      return {
        label: "Orden CMMS",
        iconColor: "text-warning",
        icon: (
          <svg {...iconBase}>
            <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z" />
          </svg>
        ),
      };
    case "equipos":
      return {
        label: "Equipos",
        iconColor: "text-muted",
        icon: (
          <svg {...iconBase}>
            <rect x="2" y="4" width="20" height="16" rx="2" />
            <path d="M7 4v16" />
            <path d="M17 4v16" />
          </svg>
        ),
      };
    case "nota":
    default:
      return {
        label: "Nota interna",
        iconColor: "text-muted",
        icon: (
          <svg {...iconBase}>
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <polyline points="14 2 14 8 20 8" />
            <line x1="16" y1="13" x2="8" y2="13" />
            <line x1="16" y1="17" x2="8" y2="17" />
          </svg>
        ),
      };
  }
}

function formatFechaSeguimiento(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("es-VE", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

export function SeguimientoIncidencia({
  eventos,
  estadosConfig,
  enviando,
  onAgregar,
}: SeguimientoIncidenciaProps) {
  const [tipoGestion, setTipoGestion] = useState<TipoSeguimientoIncidencia>("nota");
  const [mensaje, setMensaje] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  const opcionActual =
    OPCIONES_GESTION.find((o) => o.value === tipoGestion) ?? OPCIONES_GESTION[0]!;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const texto = mensaje.trim();
    if (texto.length < 2 || enviando) return;
    const ok = await onAgregar(texto, tipoGestion);
    if (ok) {
      setMensaje("");
      window.setTimeout(() => {
        endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }, 60);
    }
  }

  return (
    <section
      aria-label="Seguimiento operativo de la incidencia"
      className="flex flex-col overflow-hidden rounded-md border border-subtle bg-surface"
    >
      {/* Cabecera */}
      <div className="flex items-center justify-between gap-3 px-5 pb-3 pt-5">
        <h2 className="text-section font-semibold text-heading">
          Seguimiento Operativo ({eventos.length})
        </h2>
        <span className="text-small text-muted">Historial cronológico</span>
      </div>

      {/* Lista cronológica con tarjetas individuales */}
      <div className="sidebar-scroll max-h-[440px] space-y-3 overflow-y-auto px-5 pb-4 pt-1">
        {eventos.length === 0 ? (
          <div className="rounded-md border border-subtle bg-page/60 px-4 py-8 text-center text-small text-muted">
            Sin gestiones registradas todavía.
          </div>
        ) : (
          eventos.map((evento) => {
            const meta = getEventoMeta(evento.tipo_evento);
            const hayTransicion =
              Boolean(evento.estado_anterior) &&
              Boolean(evento.estado_nuevo) &&
              evento.estado_anterior !== evento.estado_nuevo;

            const estadoAntLabel = evento.estado_anterior
              ? resolverEstadoMeta(evento.estado_anterior, estadosConfig).nombre
              : "";
            const estadoNuevoLabel = evento.estado_nuevo
              ? resolverEstadoMeta(evento.estado_nuevo, estadosConfig).nombre
              : "";

            return (
              <article
                key={evento.id}
                className="reveal-panel rounded-md border border-subtle bg-surface p-4 dark:bg-page/70"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span className={`shrink-0 ${meta.iconColor}`}>{meta.icon}</span>
                    <span className="text-body font-semibold text-heading">{meta.label}</span>
                  </div>
                  <time
                    dateTime={evento.created_at}
                    className="shrink-0 text-small tabular-nums text-muted"
                  >
                    {formatFechaSeguimiento(evento.created_at)}
                  </time>
                </div>

                <p className="mt-2 whitespace-pre-line text-body leading-relaxed text-body">
                  {evento.mensaje}
                </p>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-small text-muted">Por: {evento.autor_nombre}</span>
                  {hayTransicion && (
                    <span className="rounded-sm border border-subtle bg-page px-2.5 py-0.5 text-[11px] font-semibold text-muted dark:bg-surface">
                      {estadoAntLabel} → {estadoNuevoLabel}
                    </span>
                  )}
                </div>
              </article>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      {/* Formulario "Registrar nueva gestión" */}
      <form
        onSubmit={handleSubmit}
        className="border-t border-subtle bg-surface px-5 pb-5 pt-4"
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <label
            htmlFor="seguimiento-mensaje"
            className="text-body font-semibold text-heading"
          >
            Registrar nueva gestión
          </label>
          <select
            id="seguimiento-tipo"
            aria-label="Tipo de gestión"
            value={tipoGestion}
            onChange={(e) => setTipoGestion(e.target.value as TipoSeguimientoIncidencia)}
            className="login-input-themed h-9 min-w-[180px] rounded-sm border border-subtle bg-surface px-3 text-body text-heading focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
          >
            {OPCIONES_GESTION.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <textarea
          id="seguimiento-mensaje"
          rows={3}
          value={mensaje}
          onChange={(e) => setMensaje(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && mensaje.trim().length >= 2) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
          maxLength={2000}
          placeholder={opcionActual.placeholder}
          className="login-input-themed w-full resize-y rounded-sm border border-subtle bg-surface px-3.5 py-2.5 text-body text-heading placeholder:text-muted focus:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ink/60"
        />

        <button
          type="submit"
          disabled={enviando || mensaje.trim().length < 2}
          className="press-tactile btn-primary-dark mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-sm bg-primary px-4 text-body font-semibold text-inverse hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <line x1="22" y1="2" x2="11" y2="13" />
            <polygon points="22 2 15 22 11 13 2 9 22 2" />
          </svg>
          <span>{enviando ? "Agregando…" : "Agregar Seguimiento"}</span>
        </button>
      </form>
    </section>
  );
}
