"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { api } from "@/lib/api";
import { clearSession, decodeJwtPayload, getToken, readSession, saveSession } from "@/lib/session";
import type { CatalogoPermisos, Rol, SessionUser } from "@/types";

interface AuthContextValue {
  user: SessionUser | null;
  permisos: CatalogoPermisos;
  /** false hasta leer localStorage en el cliente (evita parpadeos y redirecciones prematuras). */
  ready: boolean;
  login: (email: string, password: string) => Promise<SessionUser>;
  logout: () => void;
  hasRole: (roles: readonly Rol[]) => boolean;
  hasPermission: (modulo: string, accion: string) => boolean;
  markPasswordChanged: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setUser(readSession()?.user ?? null);
    setReady(true);
  }, []);

  const login = useCallback(async (email: string, password: string): Promise<SessionUser> => {
    const response = await api.login(email.trim(), password);
    const id = Number(decodeJwtPayload(response.access_token)?.sub);
    if (!Number.isInteger(id) || id <= 0) {
      throw new Error("El token recibido no es válido.");
    }
    const sessionUser: SessionUser = {
      id,
      nombre: response.nombre,
      rol: response.rol,
      debe_cambiar_password: Boolean(response.debe_cambiar_password),
      permisos_efectivos: response.permisos_efectivos ?? {},
    };
    saveSession(response.access_token, sessionUser);
    setUser(sessionUser);
    return sessionUser;
  }, []);

  const logout = useCallback(() => {
    clearSession();
    setUser(null);
  }, []);

  const markPasswordChanged = useCallback(() => {
    setUser((prev) => {
      if (!prev) return prev;
      const updated: SessionUser = { ...prev, debe_cambiar_password: false };
      const token = getToken();
      if (token) saveSession(token, updated);
      return updated;
    });
  }, []);

  const hasRole = useCallback(
    (roles: readonly Rol[]) => (user ? roles.includes(user.rol) : false),
    [user],
  );

  const permisos = useMemo<CatalogoPermisos>(
    () => user?.permisos_efectivos ?? {},
    [user],
  );

  const hasPermission = useCallback(
    (modulo: string, accion: string): boolean => {
      if (!user) return false;
      const lista = user.permisos_efectivos?.[modulo];
      if (Array.isArray(lista)) {
        return lista.includes(accion);
      }
      // Fallback por compatibilidad con sesiones previas al despliegue de permisos granulares
      if (modulo === "usuarios" && accion === "admin") {
        return user.rol === "gerente";
      }
      return user.rol === "gerente";
    },
    [user],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      permisos,
      ready,
      login,
      logout,
      hasRole,
      hasPermission,
      markPasswordChanged,
    }),
    [user, permisos, ready, login, logout, hasRole, hasPermission, markPasswordChanged],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth debe usarse dentro de <AuthProvider>.");
  return context;
}
