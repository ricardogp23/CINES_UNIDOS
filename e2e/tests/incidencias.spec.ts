import { expect, test } from "../fixtures/auth";
import { getPrimeraSalaApi } from "../fixtures/data";

test.describe("Flujo 2: Incidencias y RBAC (Acomodador vs Supervisor)", () => {
  test("acomodador reporta incidencia sin botón de cambio de estado; supervisor la lleva a cerrada", async ({
    acomodadorPage,
    supervisorPage,
    gerenteToken,
    request,
  }) => {
    const sala = await getPrimeraSalaApi(request, gerenteToken);
    const descripcion = `Falla de iluminación pasillo E2E-${Date.now()}`;

    // 1. Acomodador reporta incidencia
    await acomodadorPage.goto("/incidencias");
    await expect(acomodadorPage.getByRole("heading", { name: "Incidencias de sala" })).toBeVisible();

    await acomodadorPage.getByRole("button", { name: "+ Reportar incidencia" }).click();
    const modal = acomodadorPage.getByRole("dialog");
    await expect(modal).toBeVisible();

    await modal.locator("#inc-sala").selectOption(String(sala.id));
    await modal.locator("#inc-desc").fill(descripcion);

    const postResp = acomodadorPage.waitForResponse(
      (res) => res.url().includes("/backend/v1/incidencias") && res.request().method() === "POST",
    );
    await modal.getByRole("button", { name: "Registrar incidencia" }).click();
    expect((await postResp).status()).toBe(201);

    await expect(modal).toBeHidden();

    // Verifica que aparece en la lista y que el acomodador NO ve botón de cambiar estado
    const cardAcomodador = acomodadorPage.locator("li", { hasText: descripcion });
    await expect(cardAcomodador).toBeVisible();
    await expect(cardAcomodador.getByRole("button", { name: "Tomar incidencia" })).toHaveCount(0);

    // 2. Supervisor cambia estado: abierta -> en_proceso -> cerrada
    await supervisorPage.goto("/incidencias");
    const cardSupervisor = supervisorPage.locator("li", { hasText: descripcion });
    await expect(cardSupervisor).toBeVisible();

    const patch1 = supervisorPage.waitForResponse(
      (res) => res.url().includes("/backend/v1/incidencias/") && res.request().method() === "PATCH",
    );
    await cardSupervisor.getByRole("button", { name: "Tomar incidencia" }).click();
    expect((await patch1).status()).toBe(200);
    await expect(cardSupervisor.getByText("En proceso")).toBeVisible();

    const patch2 = supervisorPage.waitForResponse(
      (res) => res.url().includes("/backend/v1/incidencias/") && res.request().method() === "PATCH",
    );
    await cardSupervisor.getByRole("button", { name: "Cerrar incidencia" }).click();
    expect((await patch2).status()).toBe(200);
    await expect(cardSupervisor.getByText("Cerrada")).toBeVisible();
  });
});
