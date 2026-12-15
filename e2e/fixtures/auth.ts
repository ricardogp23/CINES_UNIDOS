import path from "node:path";

import { test as base, type APIRequestContext, type Page } from "@playwright/test";

export const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
export const API_URL = process.env.E2E_API_URL ?? "http://localhost:8000";
export const AUTH_DIR = path.resolve(__dirname, "..", ".auth");

export type RoleKey = "gerente" | "supervisor" | "tecnico" | "acomodador";

export interface RoleCredentials {
  nombre: string;
  email: string;
  password: string;
  rol: RoleKey;
}

export const E2E_USERS: Record<RoleKey, RoleCredentials> = {
  gerente: {
    nombre: "Administrador Cines Unidos",
    email: process.env.E2E_ADMIN_EMAIL ?? "admin@cines.local",
    password: process.env.E2E_ADMIN_PASSWORD ?? "Admin123!",
    rol: "gerente",
  },
  supervisor: {
    nombre: "Supervisor E2E",
    email: "supervisor.e2e@cinesunidos.com",
    password: "Password123!",
    rol: "supervisor",
  },
  tecnico: {
    nombre: "Tecnico E2E",
    email: "tecnico.e2e@cinesunidos.com",
    password: "Password123!",
    rol: "tecnico",
  },
  acomodador: {
    nombre: "Acomodador E2E",
    email: "acomodador.e2e@cinesunidos.com",
    password: "Password123!",
    rol: "acomodador",
  },
};

export const STORAGE_PATHS: Record<RoleKey, string> = {
  gerente: path.join(AUTH_DIR, "gerente.json"),
  supervisor: path.join(AUTH_DIR, "supervisor.json"),
  tecnico: path.join(AUTH_DIR, "tecnico.json"),
  acomodador: path.join(AUTH_DIR, "acomodador.json"),
};

export interface LoginApiResponse {
  access_token: string;
  token_type: string;
  rol: RoleKey;
  nombre: string;
}

export function decodeSub(token: string): number {
  const payloadPart = token.split(".")[1];
  if (!payloadPart) throw new Error("JWT malformado");
  const normalized = payloadPart.replace(/-/g, "+").replace(/_/g, "/");
  const json = Buffer.from(normalized, "base64").toString("utf-8");
  const parsed = JSON.parse(json) as { sub?: string };
  const id = Number(parsed.sub);
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error(`Claim sub inválido en JWT: ${parsed.sub}`);
  }
  return id;
}

export async function loginApi(
  api: APIRequestContext,
  email: string,
  password: string,
): Promise<LoginApiResponse> {
  const res = await api.post(`${API_URL}/v1/auth/login`, {
    data: { email, password },
  });
  if (!res.ok()) {
    throw new Error(`Login API falló para ${email}: HTTP ${res.status()} ${await res.text()}`);
  }
  return (await res.json()) as LoginApiResponse;
}

export interface RoleFixtures {
  gerentePage: Page;
  supervisorPage: Page;
  tecnicoPage: Page;
  acomodadorPage: Page;
  gerenteToken: string;
  supervisorToken: string;
  tecnicoToken: string;
  acomodadorToken: string;
}

export const test = base.extend<RoleFixtures>({
  gerenteToken: async ({ request }, use) => {
    const auth = await loginApi(request, E2E_USERS.gerente.email, E2E_USERS.gerente.password);
    await use(auth.access_token);
  },
  supervisorToken: async ({ request }, use) => {
    const auth = await loginApi(request, E2E_USERS.supervisor.email, E2E_USERS.supervisor.password);
    await use(auth.access_token);
  },
  tecnicoToken: async ({ request }, use) => {
    const auth = await loginApi(request, E2E_USERS.tecnico.email, E2E_USERS.tecnico.password);
    await use(auth.access_token);
  },
  acomodadorToken: async ({ request }, use) => {
    const auth = await loginApi(request, E2E_USERS.acomodador.email, E2E_USERS.acomodador.password);
    await use(auth.access_token);
  },

  gerentePage: async ({ browser }, use) => {
    const context = await browser.newContext({ storageState: STORAGE_PATHS.gerente });
    const page = await context.newPage();
    await use(page);
    await context.close();
  },
  supervisorPage: async ({ browser }, use) => {
    const context = await browser.newContext({ storageState: STORAGE_PATHS.supervisor });
    const page = await context.newPage();
    await use(page);
    await context.close();
  },
  tecnicoPage: async ({ browser }, use) => {
    const context = await browser.newContext({ storageState: STORAGE_PATHS.tecnico });
    const page = await context.newPage();
    await use(page);
    await context.close();
  },
  acomodadorPage: async ({ browser }, use) => {
    const context = await browser.newContext({ storageState: STORAGE_PATHS.acomodador });
    const page = await context.newPage();
    await use(page);
    await context.close();
  },
});

export { expect } from "@playwright/test";
