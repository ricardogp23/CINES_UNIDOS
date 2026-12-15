import type { APIRequestContext } from "@playwright/test";

import { API_URL, type RoleCredentials } from "./auth";

export interface EmpleadoApi {
  id: number;
  nombre: string;
  email: string;
  rol: string;
  activo: boolean;
}

export interface SalaApi {
  id: number;
  cine_id: number;
  nombre: string;
  capacidad: number;
  activa: boolean;
}

export interface ActivoApi {
  id: number;
  sala_id: number;
  tipo: string;
  modelo: string;
  horas_uso: number;
  proximo_mantenimiento: string | null;
}

export interface ProductoApi {
  id: number;
  nombre: string;
  categoria: string;
  precio: string | number;
  stock_actual: number;
  stock_minimo: number;
}

function authHeaders(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}

export async function ensureRoleUser(
  api: APIRequestContext,
  gerenteToken: string,
  creds: RoleCredentials,
): Promise<EmpleadoApi> {
  const listRes = await api.get(`${API_URL}/v1/empleados?limit=200`, {
    headers: authHeaders(gerenteToken),
  });
  if (!listRes.ok()) {
    throw new Error(`No se pudo listar empleados: HTTP ${listRes.status()}`);
  }
  const listBody = (await listRes.json()) as { items: EmpleadoApi[] };
  const existing = listBody.items.find(
    (e) => e.email.toLowerCase() === creds.email.toLowerCase(),
  );
  if (existing) {
    if (!existing.activo) {
      await api.patch(`${API_URL}/v1/empleados/${existing.id}`, {
        headers: authHeaders(gerenteToken),
        data: { activo: true },
      });
    }
    return existing;
  }

  const createRes = await api.post(`${API_URL}/v1/empleados`, {
    headers: authHeaders(gerenteToken),
    data: {
      nombre: creds.nombre,
      email: creds.email,
      rol: creds.rol,
      password: creds.password,
      activo: true,
    },
  });
  if (!createRes.ok()) {
    throw new Error(
      `No se pudo crear usuario ${creds.email}: HTTP ${createRes.status()} ${await createRes.text()}`,
    );
  }
  return (await createRes.json()) as EmpleadoApi;
}

export async function getPrimeraSalaApi(
  api: APIRequestContext,
  token: string,
): Promise<SalaApi> {
  const res = await api.get(`${API_URL}/v1/salas?limit=50`, {
    headers: authHeaders(token),
  });
  if (!res.ok()) {
    throw new Error(`No se pudieron listar salas: HTTP ${res.status()}`);
  }
  const body = (await res.json()) as { items: SalaApi[] };
  const sala = body.items[0];
  if (!sala) {
    throw new Error("No existen salas registradas en la base de datos E2E.");
  }
  return sala;
}

export async function getActivoApi(
  api: APIRequestContext,
  token: string,
  activoId: number,
): Promise<ActivoApi> {
  const res = await api.get(`${API_URL}/v1/activos/${activoId}`, {
    headers: authHeaders(token),
  });
  if (!res.ok()) {
    throw new Error(`No se pudo obtener activo ${activoId}: HTTP ${res.status()}`);
  }
  return (await res.json()) as ActivoApi;
}

export async function crearEmpleadoUnicoApi(
  api: APIRequestContext,
  gerenteToken: string,
  rol: "acomodador" | "supervisor" | "tecnico" | "gerente",
  prefijo: string,
): Promise<EmpleadoApi> {
  const unique = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const res = await api.post(`${API_URL}/v1/empleados`, {
    headers: authHeaders(gerenteToken),
    data: {
      nombre: `${prefijo} ${unique}`,
      email: `${prefijo.toLowerCase()}.${unique}@cinesunidos.com`,
      rol,
      password: "Password123!",
      activo: true,
    },
  });
  if (!res.ok()) {
    throw new Error(`Error creando empleado único: HTTP ${res.status()} ${await res.text()}`);
  }
  return (await res.json()) as EmpleadoApi;
}

export async function desactivarEmpleadoApi(
  api: APIRequestContext,
  gerenteToken: string,
  empleadoId: number,
): Promise<void> {
  await api.delete(`${API_URL}/v1/empleados/${empleadoId}`, {
    headers: authHeaders(gerenteToken),
  });
}

export async function crearProductoApi(
  api: APIRequestContext,
  gerenteToken: string,
  data: {
    nombre: string;
    categoria: "cotufas" | "bebida" | "combo";
    precio: number;
    stock_actual: number;
    stock_minimo: number;
  },
): Promise<ProductoApi> {
  const res = await api.post(`${API_URL}/v1/productos`, {
    headers: authHeaders(gerenteToken),
    data,
  });
  if (!res.ok()) {
    throw new Error(`Error creando producto: HTTP ${res.status()} ${await res.text()}`);
  }
  return (await res.json()) as ProductoApi;
}

/** Formatea una fecha local para <input type="datetime-local"> (YYYY-MM-DDTHH:mm). */
export function toDateTimeLocal(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}
