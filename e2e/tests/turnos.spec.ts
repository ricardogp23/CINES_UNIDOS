import { expect, test } from "../fixtures/auth";
import {
  crearEmpleadoUnicoApi,
  desactivarEmpleadoApi,
  getPrimeraSalaApi,
} from "../fixtures/data";

test.describe("Flujo 4: Turnos, anti-solapamiento y disponibilidad", () => {
  test("supervisor crea turno, recibe 400 al solapar, crea contiguo y valida disponibilidad", async ({
    supervisorPage,
    gerenteToken,
    request,
  }) => {
    const sala = await getPrimeraSalaApi(request, gerenteToken);
    const empleado = await crearEmpleadoUnicoApi(request, gerenteToken, "acomodador", "TurnoEmp");

    try {
      await supervisorPage.goto("/turnos");
      await expect(
        supervisorPage.getByRole("heading", { name: "Calendario de turnos" }),
      ).toBeVisible();

      // 1. Crear primer turno: 2026-12-15 08:00 -> 12:00
      await supervisorPage.getByRole("button", { name: "+ Crear turno" }).click();
      const modal = supervisorPage.getByRole("dialog");
      await expect(modal).toBeVisible();

      await modal.locator("#turno-emp").selectOption(String(empleado.id));
      await modal.locator("#turno-sala").selectOption(String(sala.id));
      await modal.locator("#turno-inicio").fill("2026-12-15T08:00");
      await modal.locator("#turno-fin").fill("2026-12-15T12:00");

      const post1 = supervisorPage.waitForResponse(
        (res) => res.url().includes("/backend/v1/turnos") && res.request().method() === "POST",
      );
      await modal.getByRole("button", { name: "Crear turno" }).click();
      expect((await post1).status()).toBe(201);
      await expect(modal).toBeHidden();

      // 2. Intentar turno solapado: 11:00 -> 15:00 -> error 400 y modal NO se cierra
      await supervisorPage.getByRole("button", { name: "+ Crear turno" }).click();
      await expect(modal).toBeVisible();

      await modal.locator("#turno-emp").selectOption(String(empleado.id));
      await modal.locator("#turno-sala").selectOption(String(sala.id));
      await modal.locator("#turno-inicio").fill("2026-12-15T11:00");
      await modal.locator("#turno-fin").fill("2026-12-15T15:00");

      const postSolapado = supervisorPage.waitForResponse(
        (res) => res.url().includes("/backend/v1/turnos") && res.request().method() === "POST",
      );
      await modal.getByRole("button", { name: "Crear turno" }).click();
      expect((await postSolapado).status()).toBe(400);

      await expect(modal).toBeVisible();
      await expect(modal.getByRole("alert")).toContainText("Conflicto de horario");

      // 3. Corregir a turno contiguo: 12:00 -> 16:00 -> funciona (201)
      await modal.locator("#turno-inicio").fill("2026-12-15T12:00");
      await modal.locator("#turno-fin").fill("2026-12-15T16:00");

      const postContiguo = supervisorPage.waitForResponse(
        (res) => res.url().includes("/backend/v1/turnos") && res.request().method() === "POST",
      );
      await modal.getByRole("button", { name: "Crear turno" }).click();
      expect((await postContiguo).status()).toBe(201);
      await expect(modal).toBeHidden();

      // 4. Consultar /disponibilidad en 10:00 -> 14:00 -> el empleado NO debe aparecer
      await supervisorPage.goto("/disponibilidad");
      await expect(
        supervisorPage.getByRole("heading", { name: "Disponibilidad de personal" }),
      ).toBeVisible();

      await supervisorPage.locator("#disp-inicio").fill("2026-12-15T10:00");
      await supervisorPage.locator("#disp-fin").fill("2026-12-15T14:00");
      await supervisorPage.locator("#disp-rol").selectOption("acomodador");

      const dispResp = supervisorPage.waitForResponse(
        (res) =>
          res.url().includes("/backend/v1/empleados/disponibles") &&
          res.request().method() === "GET",
      );
      await supervisorPage.getByRole("button", { name: "Consultar" }).click();
      expect((await dispResp).status()).toBe(200);

      const seccionDisponibles = supervisorPage.getByRole("region", {
        name: "Personal disponible",
      });
      await expect(seccionDisponibles).toBeVisible();
      await expect(seccionDisponibles.getByText(empleado.nombre)).toHaveCount(0);
    } finally {
      await desactivarEmpleadoApi(request, gerenteToken, empleado.id);
    }
  });
});
