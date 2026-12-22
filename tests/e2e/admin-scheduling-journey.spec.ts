import type { BrowserContext, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { makeSignature } from "better-auth/crypto";

import {
  E2E_ADMIN_SESSION_TOKEN,
  E2E_AUTH_SECRET,
} from "./e2e-test-data";
import { activateWithKeyboard, expectAccessibleOverlay, focusWithKeyboard, selectWithKeyboard } from "./keyboard-helpers";
import { addE2ESessionCookie } from "./session-cookie";

const scheduleDate = "2027-01-18";

async function signInAdmin(context: BrowserContext) {
  const signedSessionToken = `${E2E_ADMIN_SESSION_TOKEN}.${await makeSignature(
    E2E_ADMIN_SESSION_TOKEN,
    E2E_AUTH_SECRET,
  )}`;

  await addE2ESessionCookie(context, signedSessionToken);
}

async function readHourRecords(page: Page) {
  const records: string[][] = [];

  for (const [path, title] of [["/admin/hours", "Horas"], ["/admin/hours/movements", "Movimientos"]] as const) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    const rows = page.getByRole("table").getByRole("row");
    await expect(rows.filter({ hasText: "Lovelace, Ada" }).first()).toBeVisible();
    records.push(await rows.allInnerTexts());
  }

  return records;
}

test.describe("authenticated Admin schedule planning", () => {
  test("switches plans and edits a schedule assignment", async ({
    context,
    page,
  }) => {
    await signInAdmin(context);

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(
      `/admin/schedules?date=${scheduleDate}`,
    );
    await expect(
      page.getByRole("heading", { level: 1, name: "Horarios" }),
    ).toBeVisible();

    await expectAccessibleOverlay(page, {
      trigger: page.getByRole("button", { name: "Nuevo plan", exact: true }),
      overlay: page.getByRole("dialog", { name: "Crear plan de horario" }),
    });

    await expectAccessibleOverlay(page, {
      trigger: page.getByRole("button", { name: "Archivo de planes", exact: true }),
      overlay: page.getByRole("dialog", { name: "Archivo de planes" }),
    });
    await expectAccessibleOverlay(page, {
      trigger: page.getByRole("button", { name: "Archivar plan", exact: true }),
      overlay: page.getByRole("alertdialog", { name: "¿Archivar este plan?" }),
    });

    const planSelector = page.getByRole("group", { name: "Planes de horario" });
    const specialPlan = planSelector.getByRole("button", {
      name: /Special week 2027/,
    });
    await expect(specialPlan).toHaveAttribute("aria-pressed", "true");

    await activateWithKeyboard(
      page,
      planSelector.getByRole("button", { name: /Regular 2027/ }),
    );
    await expect(
      planSelector.getByRole("button", { name: /Regular 2027/ }),
    ).toHaveAttribute("aria-pressed", "true");

    await activateWithKeyboard(page, specialPlan);
    await expect(specialPlan).toHaveAttribute("aria-pressed", "true");

    await expectAccessibleOverlay(page, {
      trigger: page.getByRole("table", { name: "Matriz semanal" }).getByRole("button", {
        name: "Curie, Marie, Computer Science, lunes, 10:00 a 12:00",
      }).first(),
      overlay: page.getByRole("dialog", { name: "Editar asignación" }),
    });
    await activateWithKeyboard(
      page,
      page
        .getByRole("table", { name: "Matriz semanal" })
        .getByRole("button", {
          name: "Curie, Marie, Computer Science, lunes, 10:00 a 12:00",
        })
        .first(),
    );
    const assignmentDialog = page.getByRole("dialog", {
      name: "Editar asignación",
    });
    await selectWithKeyboard(
      page,
      assignmentDialog.getByLabel("Modalidad"),
      "VIRTUAL",
    );
    await activateWithKeyboard(
      page,
      assignmentDialog.getByRole("button", { name: "Guardar asignación" }),
    );
    await expect(
      page
        .getByRole("region", { name: "Notificaciones" })
        .getByText("Cambios guardados"),
    ).toBeVisible();
    await expect(assignmentDialog).not.toBeVisible();
  });

  test("copies a plan into an editable week without changing the original", async ({ context, page }) => {
    await signInAdmin(context);
    await page.setViewportSize({ width: 1280, height: 900 });
    const hourRecords = await readHourRecords(page);

    await page.goto("/admin/schedules?date=2027-02-01");
    const planSelector = page.getByRole("group", { name: "Planes de horario" });
    const regularPlan = planSelector.getByRole("button", { name: /Regular 2027/ });
    const copiedPlan = planSelector.getByRole("button", { name: /Semana del 01\/02\/2027/ });
    const matrix = page.getByRole("table", { name: "Matriz semanal" });
    const originalDuty = matrix.getByRole("button", { name: /Lovelace, Ada, .*lunes, 08:00 a 09:00/ }).first();
    const changedDuty = matrix.getByRole("button", { name: /Lovelace, Ada, .*lunes, 08:00 a 09:30/ }).first();
    const copyTrigger = page.getByRole("button", { name: "Copiar semana", exact: true });
    const copyDialog = page.getByRole("dialog", { name: "Copiar semana" });
    const submitCopy = copyDialog.getByRole("button", { name: "Copiar semana" });

    await activateWithKeyboard(page, regularPlan);
    await expect(regularPlan).toHaveAttribute("aria-pressed", "true");
    await expectAccessibleOverlay(page, { trigger: copyTrigger, overlay: copyDialog });

    await test.step("reject a week that already has a special plan", async () => {
      await activateWithKeyboard(page, copyTrigger);
      await copyDialog.getByLabel("Semana del").fill("2027-01-20");
      await expect(copyDialog).toContainText("La semana va del lunes 18/01/2027 al domingo 24/01/2027.");
      await activateWithKeyboard(page, submitCopy);
      await expect(copyDialog.getByRole("alert")).toHaveText(
        "La vigencia del plan especial se superpone con otro plan especial activo.",
      );
      await expect(copyDialog.getByLabel("Semana del")).toHaveValue("2027-01-20");
    });

    await test.step("copy the plan and change one assignment", async () => {
      await copyDialog.getByLabel("Semana del").fill("2027-02-01");
      await activateWithKeyboard(page, submitCopy);
      await expect(copyDialog).toBeHidden();
      await expect(
        page.getByRole("region", { name: "Notificaciones" }).getByText("La semana se copió correctamente."),
      ).toBeVisible();
      await expect(copyTrigger).toBeFocused();
      await expect(copiedPlan).toHaveAttribute("aria-pressed", "true");

      await activateWithKeyboard(page, originalDuty);
      const editor = page.getByRole("dialog", { name: "Editar asignación" });
      await editor.getByLabel("Fin").fill("09:30");
      await activateWithKeyboard(page, editor.getByRole("button", { name: "Guardar asignación" }));
      await expect(editor).toBeHidden();
      await expect(changedDuty).toBeVisible();
    });

    await test.step("reopen both plans", async () => {
      await page.reload();
      // The copy is the effective plan of its week; select it again from the original.
      await activateWithKeyboard(page, regularPlan);
      await expect(originalDuty).toBeVisible();
      await expect(changedDuty).toHaveCount(0);
      await activateWithKeyboard(page, copiedPlan);
      await expect(copiedPlan).toHaveAttribute("aria-pressed", "true");
      await expect(changedDuty).toBeVisible();
      await activateWithKeyboard(page, regularPlan);
      await expect(originalDuty).toBeVisible();
    });

    expect(await readHourRecords(page)).toEqual(hourRecords);
  });

  test("keeps Compact assignment keyboard focus above the action footer", async ({ context, page }) => {
    await signInAdmin(context);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/admin/schedules?date=${scheduleDate}`);
    await expectAccessibleOverlay(page, {
      trigger: page.getByRole("button", { name: "Agregar asignación", exact: true }),
      overlay: page.getByRole("dialog", { name: "Nueva asignación" }),
    });
    await activateWithKeyboard(page, page.getByRole("button", { name: "Agregar asignación", exact: true }));
    const editor = page.getByRole("dialog", { name: "Nueva asignación" });
    const modality = editor.getByLabel("Modalidad");
    await focusWithKeyboard(page, modality);
    const unobscured = await modality.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      const hit = document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2);
      return hit !== null && element.contains(hit);
    });
    expect(unobscured).toBe(true);
  });
});
