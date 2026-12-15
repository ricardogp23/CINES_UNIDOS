import fs from "node:fs";
import path from "node:path";

import { request } from "@playwright/test";

import {
  API_URL,
  AUTH_DIR,
  BASE_URL,
  E2E_USERS,
  STORAGE_PATHS,
  decodeSub,
  loginApi,
  type RoleKey,
} from "./fixtures/auth";
import { ensureRoleUser } from "./fixtures/data";

async function assertServiceUp(url: string, label: string): Promise<void> {
  try {
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`${label} respondió HTTP ${res.status} en ${url}`);
    }
  } catch (err) {
    throw new Error(
      `[E2E global-setup] ${label} no está disponible en ${url}. ` +
        `Asegúrese de tener backend (8000) y frontend (3000) corriendo antes de ejecutar Playwright.\n` +
        `Detalle: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

export default async function globalSetup(): Promise<void> {
  await assertServiceUp(`${API_URL}/health`, "Backend FastAPI");
  await assertServiceUp(`${BASE_URL}/login`, "Frontend Next.js");

  fs.mkdirSync(AUTH_DIR, { recursive: true });

  const apiContext = await request.newContext({ baseURL: API_URL });
  try {
    const gerenteAuth = await loginApi(
      apiContext,
      E2E_USERS.gerente.email,
      E2E_USERS.gerente.password,
    );

    // Garantiza usuarios de prueba para los 3 roles adicionales (idempotente)
    await ensureRoleUser(apiContext, gerenteAuth.access_token, E2E_USERS.supervisor);
    await ensureRoleUser(apiContext, gerenteAuth.access_token, E2E_USERS.tecnico);
    await ensureRoleUser(apiContext, gerenteAuth.access_token, E2E_USERS.acomodador);

    // Genera storageState reutilizable por rol (localStorage cu_token + cu_user)
    const roles: RoleKey[] = ["gerente", "supervisor", "tecnico", "acomodador"];
    for (const role of roles) {
      const creds = E2E_USERS[role];
      const loginData = await loginApi(apiContext, creds.email, creds.password);
      const userId = decodeSub(loginData.access_token);

      const storageState = {
        cookies: [],
        origins: [
          {
            origin: new URL(BASE_URL).origin,
            localStorage: [
              { name: "cu_token", value: loginData.access_token },
              {
                name: "cu_user",
                value: JSON.stringify({
                  id: userId,
                  nombre: loginData.nombre,
                  rol: loginData.rol,
                }),
              },
            ],
          },
        ],
      };

      const targetPath = STORAGE_PATHS[role];
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      fs.writeFileSync(targetPath, JSON.stringify(storageState, null, 2), "utf-8");
    }
  } finally {
    await apiContext.dispose();
  }
}
