"use client";

import { useEffect, useState } from "react";

interface Escena {
  src: string;
  titulo: string;
  descripcion: string;
}

const ESCENAS: readonly Escena[] = [
  {
    src: "/login-bg/lobby-hd.jpg",
    titulo: "Lobby y Taquilla",
    descripcion: "Operación diaria de sedes, autoservicio y atención al público.",
  },
  {
    src: "/login-bg/sala-hd.jpg",
    titulo: "Salas VIP y Proyección",
    descripcion: "Seguimiento técnico de salas, confort, audio e incidencias.",
  },
  {
    src: "/login-bg/pasillo-salas-hd.jpg",
    titulo: "Acceso a Salas",
    descripcion: "Control de sedes, horarios de funciones y experiencia del circuito.",
  },
  {
    src: "/login-bg/carameleria-hd.jpg",
    titulo: "Caramelería e Inventario",
    descripcion: "Gestión de combos, stock por almacén y facturación POS.",
  },
  {
    src: "/login-bg/lounge-hd.jpg",
    titulo: "Experiencia del Circuito",
    descripcion: "Monitoreo ejecutivo de las 20 sedes activas a nivel nacional.",
  },
];

export function LoginHero() {
  const [activa, setActiva] = useState(0);
  const [pausado, setPausado] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [tabVisible, setTabVisible] = useState(true);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(media.matches);
    const onMotionChange = (event: MediaQueryListEvent) => setReducedMotion(event.matches);
    media.addEventListener("change", onMotionChange);

    const onVisibilityChange = () => setTabVisible(!document.hidden);
    setTabVisible(!document.hidden);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      media.removeEventListener("change", onMotionChange);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  useEffect(() => {
    if (reducedMotion || pausado || !tabVisible) return;

    const timer = window.setInterval(() => {
      setActiva((prev) => (prev + 1) % ESCENAS.length);
    }, 6500);
    return () => window.clearInterval(timer);
  }, [reducedMotion, pausado, tabVisible]);

  const escenaActual = ESCENAS[activa] ?? ESCENAS[0]!;

  return (
    <section
      aria-label="Galería de instalaciones Cines Unidos"
      className="hidden h-full bg-surface p-4 dark:bg-page lg:block lg:w-1/2"
    >
      <div className="relative h-full w-full overflow-hidden rounded-lg bg-shell-deep dark:ring-1 dark:ring-inset dark:ring-white/10">
        {ESCENAS.map((escena, index) => {
          const isCurrent = index === activa;
          return (
            <div
              key={escena.src}
              aria-hidden={!isCurrent}
              data-active={isCurrent}
              className="hero-scene absolute inset-0"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={escena.src}
                alt={escena.titulo}
                loading={index === 0 ? "eager" : "lazy"}
                decoding="async"
                className="h-full w-full object-cover object-center"
              />
            </div>
          );
        })}

        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/80 via-black/30 to-transparent"
        />

        <div className="absolute inset-x-0 bottom-0 z-10 flex items-end justify-between gap-4 px-6 pb-6">
          <div>
            <p className="text-h2 font-semibold text-inverse">{escenaActual.titulo}</p>
            <p className="mt-1 text-small text-shell-muted">{escenaActual.descripcion}</p>
          </div>

          <div className="flex items-center gap-1" role="group" aria-label="Controles de galería">
            <button
              type="button"
              onClick={() => setPausado((p) => !p)}
              aria-label={pausado ? "Reanudar galería" : "Pausar galería"}
              className="press-tactile mr-1 flex h-7 w-7 items-center justify-center rounded-sm border border-white/25 bg-black/40 text-small text-inverse hover:bg-black/70"
            >
              {pausado ? "▶" : "❚❚"}
            </button>
            {ESCENAS.map((escena, index) => {
              const isCurrent = index === activa;
              return (
                <button
                  key={escena.src}
                  type="button"
                  onClick={() => setActiva(index)}
                  aria-label={`Ver ${escena.titulo}`}
                  aria-pressed={isCurrent}
                  className="press-tactile flex h-7 w-7 items-center justify-center rounded-sm hover:bg-white/15"
                >
                  <span
                    aria-hidden="true"
                    data-active={isCurrent}
                    className="hero-dot-pill block h-1.5 w-5 rounded-sm bg-inverse"
                  />
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
