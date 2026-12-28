"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { useAuth } from "@/context/AuthContext";
import { api } from "@/lib/api";
import type { Sede } from "@/types";

const STORAGE_KEY = "cu_sede_activa";

interface SedeContextValue {
  sedes: Sede[];
  sedeActivaId: number | null;
  sedeActiva: Sede | null;
  /** true cuando el usuario tiene acceso Corporativo (puede ver todas las sedes y cambiar de sede). */
  esCorporativo: boolean;
  /** true cuando el usuario está asignado a una sede fija y no puede cambiarla. */
  sedeBloqueada: boolean;
  cargandoSedes: boolean;
  setSedeActivaId: (id: number | null) => void;
  recargarSedes: () => Promise<void>;
}

const SedeContext = createContext<SedeContextValue | null>(null);

export function SedeProvider({ children }: { children: ReactNode }) {
  const { user, ready } = useAuth();
  const [sedes, setSedes] = useState<Sede[]>([]);
  const [selectedCorporativoId, setSelectedCorporativoId] = useState<number | null>(null);
  const [cargandoSedes, setCargandoSedes] = useState(false);

  const sedeAsignadaId = user?.cine_id ?? null;
  const esCorporativo = sedeAsignadaId === null;
  const sedeBloqueada = !esCorporativo;

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = Number(saved);
        if (Number.isInteger(parsed) && parsed > 0) {
          setSelectedCorporativoId(parsed);
        }
      }
    } catch {
      // storage no disponible
    }
  }, []);

  const recargarSedes = useCallback(async () => {
    if (!user) {
      setSedes([]);
      return;
    }
    setCargandoSedes(true);
    try {
      const res = await api.getSedes();
      setSedes(res.items);
    } catch {
      // Mantiene la última lista conocida
    } finally {
      setCargandoSedes(false);
    }
  }, [user]);

  useEffect(() => {
    if (!ready) return;
    if (!user) {
      setSedes([]);
      return;
    }
    void recargarSedes();
  }, [ready, user, recargarSedes]);

  const setSedeActivaId = useCallback(
    (id: number | null) => {
      // Si el usuario tiene sede fija asignada, ignorar cualquier intento de cambio de sede
      if (sedeAsignadaId !== null) return;
      setSelectedCorporativoId(id);
      try {
        if (id === null) {
          window.localStorage.removeItem(STORAGE_KEY);
        } else {
          window.localStorage.setItem(STORAGE_KEY, String(id));
        }
      } catch {
        // storage no disponible
      }
    },
    [sedeAsignadaId],
  );

  const sedeActivaId = sedeAsignadaId !== null ? sedeAsignadaId : selectedCorporativoId;

  const sedeActiva = useMemo(
    () => (sedeActivaId ? sedes.find((s) => s.id === sedeActivaId) ?? null : null),
    [sedes, sedeActivaId],
  );

  const value = useMemo(
    () => ({
      sedes,
      sedeActivaId,
      sedeActiva,
      esCorporativo,
      sedeBloqueada,
      cargandoSedes,
      setSedeActivaId,
      recargarSedes,
    }),
    [
      sedes,
      sedeActivaId,
      sedeActiva,
      esCorporativo,
      sedeBloqueada,
      cargandoSedes,
      setSedeActivaId,
      recargarSedes,
    ],
  );

  return <SedeContext.Provider value={value}>{children}</SedeContext.Provider>;
}

export function useSedeActiva(): SedeContextValue {
  const ctx = useContext(SedeContext);
  if (!ctx) {
    throw new Error("useSedeActiva debe usarse dentro de <SedeProvider>");
  }
  return ctx;
}
