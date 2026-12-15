import { expect, test } from "../fixtures/auth";

test.describe("Flujo 5: Caramelería, movimientos atómicos y RBAC", () => {
  test("gerente gestiona producto y movimientos; acomodador solo lectura", async ({
    gerentePage,
    acomodadorPage,
  }) => {
    const nombreProd = `Cotufas-E2E-${Date.now()}`;

    // 1. Gerente crea producto con stock_actual=100, stock_minimo=20
    await gerentePage.goto("/productos");
    await expect(
      gerentePage.getByRole("heading", { name: "Caramelería e inventario" }),
    ).toBeVisible();

    await gerentePage.getByRole("button", { name: "+ Crear producto" }).click();
    const modalCrear = gerentePage.getByRole("dialog");
    await expect(modalCrear).toBeVisible();

    await modalCrear.locator("#prod-nombre").fill(nombreProd);
    await modalCrear.locator("#prod-cat").selectOption("cotufas");
    await modalCrear.locator("#prod-precio").fill("9.50");
    await modalCrear.locator("#prod-stock-actual").fill("100");
    await modalCrear.locator("#prod-stock-min").fill("20");

    const postProd = gerentePage.waitForResponse(
      (res) => res.url().includes("/backend/v1/productos") && res.request().method() === "POST",
    );
    await modalCrear.getByRole("button", { name: "Crear producto" }).click();
    expect((await postProd).status()).toBe(201);
    await expect(modalCrear).toBeHidden();

    const prodCard = gerentePage.locator("li", { hasText: nombreProd });
    await expect(prodCard).toBeVisible();
    await expect(prodCard).toContainText("100");

    // 2. Registrar salida de 30 -> stock debe quedar en 70
    await prodCard.getByRole("button", { name: "Registrar movimiento" }).click();
    const modalMov = gerentePage.getByRole("dialog");
    await expect(modalMov).toBeVisible();

    await modalMov.locator("#mov-tipo").selectOption("salida");
    await modalMov.locator("#mov-cantidad").fill("30");

    const postSalida = gerentePage.waitForResponse(
      (res) => res.url().includes("/backend/v1/movimientos") && res.request().method() === "POST",
    );
    await modalMov.getByRole("button", { name: "Registrar movimiento" }).click();
    expect((await postSalida).status()).toBe(201);
    await expect(modalMov).toBeHidden();
    await expect(prodCard).toContainText("70");

    // 3. Intentar merma de 80 -> error 400 en modal sin cerrarlo
    await prodCard.getByRole("button", { name: "Registrar movimiento" }).click();
    await expect(modalMov).toBeVisible();

    await modalMov.locator("#mov-tipo").selectOption("merma");
    await modalMov.locator("#mov-cantidad").fill("80");

    const postMerma = gerentePage.waitForResponse(
      (res) => res.url().includes("/backend/v1/movimientos") && res.request().method() === "POST",
    );
    await modalMov.getByRole("button", { name: "Registrar movimiento" }).click();
    expect((await postMerma).status()).toBe(400);

    await expect(modalMov).toBeVisible();
    await expect(modalMov.getByRole("alert")).toContainText("Stock insuficiente");

    // 4. Registrar consumo_interno de 5 -> stock 65 y verificar en /movimientos
    await modalMov.locator("#mov-tipo").selectOption("consumo_interno");
    await modalMov.locator("#mov-cantidad").fill("5");

    const postConsumo = gerentePage.waitForResponse(
      (res) => res.url().includes("/backend/v1/movimientos") && res.request().method() === "POST",
    );
    await modalMov.getByRole("button", { name: "Registrar movimiento" }).click();
    expect((await postConsumo).status()).toBe(201);
    await expect(modalMov).toBeHidden();
    await expect(prodCard).toContainText("65");

    await prodCard.getByRole("link", { name: "Ver movimientos" }).click();
    await expect(gerentePage).toHaveURL(/\/movimientos\?producto_id=/);
    await expect(gerentePage.locator("tr", { hasText: "Consumo interno" }).first()).toBeVisible();
    await expect(gerentePage.locator("tr", { hasText: "-5" }).first()).toBeVisible();

    // 5. Acomodador en /productos NO ve botones de crear ni editar
    await acomodadorPage.goto("/productos");
    await expect(
      acomodadorPage.getByRole("heading", { name: "Caramelería e inventario" }),
    ).toBeVisible();
    await expect(acomodadorPage.getByRole("button", { name: "+ Crear producto" })).toHaveCount(0);

    const cardAcomodador = acomodadorPage.locator("li", { hasText: nombreProd });
    await expect(cardAcomodador).toBeVisible();
    await expect(cardAcomodador.getByRole("button", { name: "Editar" })).toHaveCount(0);
    await expect(cardAcomodador.getByRole("button", { name: "Registrar movimiento" })).toHaveCount(0);
  });
});
