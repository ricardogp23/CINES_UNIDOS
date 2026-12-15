import { expect, test, E2E_USERS } from "../fixtures/auth";

test.describe("Flujo 1: Autenticación y protección de rutas", () => {
  test("login exitoso como gerente redirige a /incidencias y permite logout", async ({ page }) => {
    await page.goto("/login");

    await page.fill("#email", E2E_USERS.gerente.email);
    await page.fill("#password", E2E_USERS.gerente.password);

    const loginResponse = page.waitForResponse(
      (res) => res.url().includes("/backend/v1/auth/login") && res.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Entrar" }).click();
    const res = await loginResponse;
    expect(res.status()).toBe(200);

    await expect(page).toHaveURL(/\/incidencias/);
    await expect(page.getByRole("heading", { name: "Incidencias de sala" })).toBeVisible();
    await expect(page.getByText("Gerente")).toBeVisible();

    await page.getByRole("button", { name: "Cerrar sesión" }).click();
    await expect(page).toHaveURL(/\/login/);
  });

  test("login fallido con contraseña incorrecta muestra mensaje genérico", async ({ page }) => {
    await page.goto("/login");

    await page.fill("#email", E2E_USERS.gerente.email);
    await page.fill("#password", "ClaveIncorrecta999!");

    const loginResponse = page.waitForResponse(
      (res) => res.url().includes("/backend/v1/auth/login") && res.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Entrar" }).click();
    const res = await loginResponse;
    expect(res.status()).toBe(401);

    await expect(page.locator("form").getByRole("alert")).toContainText("Credenciales inválidas");
    await expect(page).toHaveURL(/\/login/);
  });

  test("ruta protegida sin token redirige automáticamente a /login", async ({ page }) => {
    await page.goto("/incidencias");
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole("heading", { name: "Iniciar sesión" })).toBeVisible();
  });
});
