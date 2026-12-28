import type { Rol, SessionUser } from "@/types";

/**
 * Persistencia de sesión del MVP.
 *
 * ADVERTENCIA (producción): localStorage es accesible desde cualquier script
 * de la página, por lo que un XSS puede robar el token. En producción el JWT
 * debe viajar en una cookie `httpOnly; Secure; SameSite=Strict` emitida por el
 * backend, y el frontend no debe poder leerlo.
 */

const TOKEN_KEY = "cu_token";
const USER_KEY = "cu_user";

const ROLES: readonly Rol[] = ["acomodador", "supervisor", "tecnico", "gerente", "sistema"];

interface JwtPayload {
  sub?: string;
  rol?: string;
  exp?: number;
}

export function decodeJwtPayload(token: string): JwtPayload | null {
  const part = token.split(".")[1];
  if (!part) return null;
  try {
    const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const parsed: unknown = JSON.parse(atob(padded));
    return parsed !== null && typeof parsed === "object" ? (parsed as JwtPayload) : null;
  } catch {
    return null;
  }
}

function isRol(value: unknown): value is Rol {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

function isExpired(token: string): boolean {
  const payload = decodeJwtPayload(token);
  if (!payload?.exp) return true;
  return payload.exp * 1000 <= Date.now();
}

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function saveSession(token: string, user: SessionUser): void {
  window.localStorage.setItem(TOKEN_KEY, token);
  window.localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(TOKEN_KEY);
  window.localStorage.removeItem(USER_KEY);
}

/** Devuelve la sesión válida o null (limpia la sesión si está corrupta o expirada). */
export function readSession(): { token: string; user: SessionUser } | null {
  const token = getToken();
  const rawUser = typeof window === "undefined" ? null : window.localStorage.getItem(USER_KEY);
  if (!token || !rawUser || isExpired(token)) {
    clearSession();
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(rawUser);
    if (
      parsed !== null &&
      typeof parsed === "object" &&
      typeof (parsed as SessionUser).id === "number" &&
      typeof (parsed as SessionUser).nombre === "string" &&
      isRol((parsed as SessionUser).rol)
    ) {
      const raw = parsed as SessionUser;
      const cineId =
        typeof raw.cine_id === "number" && Number.isInteger(raw.cine_id) && raw.cine_id > 0
          ? raw.cine_id
          : null;
      return {
        token,
        user: {
          ...raw,
          cine_id: cineId,
          cine_nombre: typeof raw.cine_nombre === "string" ? raw.cine_nombre : null,
        },
      };
    }
  } catch {
    // sesión corrupta: se limpia abajo
  }
  clearSession();
  return null;
}
