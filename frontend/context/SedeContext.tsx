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
  cargandoSedes: boolean;
  setSedeActivaId: (id: number | null) => void;
  recargarSedes: () => Promise<void>;
}

const SedeContext = createContext<SedeContextValue | null>(null);

export function SedeProvider({ children }: { children: ReactNode }) {
  const { user, ready } = useAuth();
  const [sedes, setSedes] = useState<Sede[]>([]);
  const [sedeActivaId, setSedeActivaIdState] = useState<number | null>(null);
  const [cargandoSedes, setCargandoSedes] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = Number(saved);
        if (Number.isInteger(parsed) && parsed > 0) {
          setSedeActivaIdState(parsed);
        }
      }
    } catch {
      // storage no disponible
    }
  }, []);

  const recargarSedes = useCallback(async () => {
    if (!user) return;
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
    if (!ready || !user) return;
    void recargarSedes();
  }, [ready, user, recargarSedes]);

  const setSedeActivaId = useCallback((id: number | null) => {
    setSedeActivaIdState(id);
    try {
      if (id === null) {
        window.localStorage.removeItem(STORAGE_KEY);
      } else {
        window.localStorage.setItem(STORAGE_KEY, String(id));
      }
    } catch {
      // storage no disponible
    }
  }, []);

  const sedeActiva = useMemo(
    () => (sedeActivaId ? sedes.find((s) => s.id === sedeActivaId) ?? null : null),
    [sedes, sedeActivaId],
  );

  const value = useMemo(
    () => ({
      sedes,
      sedeActivaId,
      sedeActiva,
      cargandoSedes,
      setSedeActivaId,
      recargarSedes,
    }),
    [sedes, sedeActivaId, sedeActiva, cargandoSedes, setSedeActivaId, recargarSedes],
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
