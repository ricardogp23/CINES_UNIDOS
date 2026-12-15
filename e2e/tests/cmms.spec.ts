import { expect, test, E2E_USERS } from "../fixtures/auth";
import { getActivoApi, getPrimeraSalaApi, toDateTimeLocal } from "../fixtures/data";

test.describe("Flujo 3: CMMS completo (Activos, Preventivas, Asignación y Cierre)", () => {
  test("gerente crea activo y genera preventiva; técnico completa orden y avanza proximo_mantenimiento", async ({
    gerentePage,
    tecnicoPage,
    gerenteToken,
    request,
  }) => {
    const sala = await getPrimeraSalaApi(request, gerenteToken);
    const modelo = `Proyector-E2E-${Date.now()}`;
    const enDosDias = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);

    // 1. Gerente crea activo con próximo mantenimiento en +2 días
    await gerentePage.goto("/activos");
    await expect(gerentePage.getByRole("heading", { name: "Activos de sala (CMMS)" })).toBeVisible();

    await gerentePage.getByRole("button", { name: "+ Crear activo" }).click();
    const modalCrear = gerentePage.getByRole("dialog");
    await expect(modalCrear).toBeVisible();

    await modalCrear.locator("#activo-sala").selectOption(String(sala.id));
    await modalCrear.locator("#activo-tipo").selectOption("proyector");
    await modalCrear.locator("#activo-modelo").fill(modelo);
    await modalCrear.locator("#activo-horas").fill("300");
    await modalCrear.locator("#activo-proximo").fill(toDateTimeLocal(enDosDias));

    const crearActivoResp = gerentePage.waitForResponse(
      (res) => res.url().includes("/backend/v1/activos") && res.request().method() === "POST",
    );
    await modalCrear.getByRole("button", { name: "Crear activo" }).click();
    const activoCreado = (await (await crearActivoResp).json()) as {
      id: number;
      proximo_mantenimiento: string;
    };
    const fechaInicialMs = new Date(activoCreado.proximo_mantenimiento).getTime();

    await expect(modalCrear).toBeHidden();
    const activoCard = gerentePage.locator("li", { hasText: modelo });
    await expect(activoCard).toBeVisible();

    // 2. Ir a /ordenes filtrado por ese activo y generar preventivas
    await activoCard.getByRole("link", { name: "Ver órdenes" }).click();
    await expect(gerentePage).toHaveURL(new RegExp(`/ordenes\\?activo_id=${activoCreado.id}`));

    const genResp = gerentePage.waitForResponse(
      (res) =>
        res.url().includes("/backend/v1/ordenes/generar-preventivas") &&
        res.request().method() === "POST",
    );
    await gerentePage.getByRole("button", { name: "Generar preventivas" }).click();
    expect((await genResp).status()).toBe(201);

    const ordenCard = gerentePage.locator("li", {
      hasText: "Mantenimiento preventivo programado",
    });
    await expect(ordenCard).toBeVisible();

    // 3. Gerente asigna técnico E2E y pasa la orden a en_proceso
    await ordenCard.getByRole("button", { name: "Asignar técnico" }).click();
    const modalAsig = gerentePage.getByRole("dialog");
    await expect(modalAsig).toBeVisible();

    const optTecnico = modalAsig.locator("#select-tecnico option", {
      hasText: E2E_USERS.tecnico.email,
    });
    const tecnicoVal = await optTecnico.getAttribute("value");
    expect(tecnicoVal).toBeTruthy();
    await modalAsig.locator("#select-tecnico").selectOption(tecnicoVal!);

    const asigResp = gerentePage.waitForResponse(
      (res) => res.url().includes("/asignar-tecnico") && res.request().method() === "PUT",
    );
    await modalAsig.getByRole("button", { name: "Asignar técnico" }).click();
    expect((await asigResp).status()).toBe(200);
    await expect(modalAsig).toBeHidden();

    const procResp = gerentePage.waitForResponse(
      (res) => res.url().includes("/estado") && res.request().method() === "PATCH",
    );
    await ordenCard.getByRole("button", { name: "Pasar a en proceso" }).click();
    expect((await procResp).status()).toBe(200);
    await expect(ordenCard.getByText("En proceso")).toBeVisible();

    // 4. Técnico completa la orden desde su sesión
    await tecnicoPage.goto(`/ordenes?activo_id=${activoCreado.id}`);
    const ordenTecnico = tecnicoPage.locator("li", {
      hasText: "Mantenimiento preventivo programado",
    });
    await expect(ordenTecnico).toBeVisible();

    const compResp = tecnicoPage.waitForResponse(
      (res) => res.url().includes("/estado") && res.request().method() === "PATCH",
    );
    await ordenTecnico.getByRole("button", { name: "Completar orden" }).click();
    expect((await compResp).status()).toBe(200);
    await expect(ordenTecnico.getByText("Completada")).toBeVisible();

    // 5. Verificar vía API que proximo_mantenimiento avanzó (+90 días)
    const activoFinal = await getActivoApi(request, gerenteToken, activoCreado.id);
    expect(activoFinal.proximo_mantenimiento).not.toBeNull();
    const fechaFinalMs = new Date(activoFinal.proximo_mantenimiento!).getTime();
    const diffDias = (fechaFinalMs - fechaInicialMs) / (1000 * 60 * 60 * 24);
    expect(diffDias).toBeGreaterThan(80);
  });
});
