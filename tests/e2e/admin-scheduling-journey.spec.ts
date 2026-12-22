import { readFile } from "node:fs/promises";

import type { BrowserContext, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { makeSignature } from "better-auth/crypto";

import {
  E2E_ADMIN_SESSION_TOKEN,
  E2E_AUTH_SECRET,
  E2E_TUTOR_SESSION_TOKEN,
} from "./e2e-test-data";
import { activateWithKeyboard, expectAccessibleOverlay, focusWithKeyboard, selectWithKeyboard } from "./keyboard-helpers";
import { addE2ESessionCookie } from "./session-cookie";

const scheduleDate = "2027-01-18";

async function signIn(context: BrowserContext, token: string) {
  const signedSessionToken = `${token}.${await makeSignature(token, E2E_AUTH_SECRET)}`;

  await addE2ESessionCookie(context, signedSessionToken);
}

const signInAdmin = (context: BrowserContext) => signIn(context, E2E_ADMIN_SESSION_TOKEN);

/** Opens the export dialog, waits for its preview, and returns the image that it requested. */
async function previewWeekImage(page: Page) {
  const dialog = page.getByRole("dialog", { name: "Exportar semana" });
  const [response] = await Promise.all([
    page.waitForResponse((candidate) => candidate.url().includes("/image?week=")),
    activateWithKeyboard(page, page.getByRole("button", { name: "Exportar imagen", exact: true })),
  ]);
  await expect(dialog.getByRole("img", { name: "Horario del 01/02/2027 al 07/02/2027" })).toBeVisible();

  return { dialog, image: await response.body(), url: response.url() };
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

  test("copies, edits, and exports a week without changing the original", async ({ browser, context, page }) => {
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

    await test.step("copy the plan", async () => {
      await copyDialog.getByLabel("Semana del").fill("2027-02-01");
      await activateWithKeyboard(page, submitCopy);
      await expect(copyDialog).toBeHidden();
      await expect(
        page.getByRole("region", { name: "Notificaciones" }).getByText("La semana se copió correctamente."),
      ).toBeVisible();
      await expect(copyTrigger).toBeFocused();
      await expect(copiedPlan).toHaveAttribute("aria-pressed", "true");
    });

    const original = await test.step("preview the copy before the change", async () => {
      const exported = await previewWeekImage(page);
      // A one-week plan has no week to choose.
      await expect(exported.dialog.getByLabel("Semana del")).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(exported.dialog).toBeHidden();
      return exported.image;
    });

    await test.step("change one assignment of the copy", async () => {
      await activateWithKeyboard(page, originalDuty);
      const editor = page.getByRole("dialog", { name: "Editar asignación" });
      await editor.getByLabel("Fin").fill("09:30");
      await activateWithKeyboard(page, editor.getByRole("button", { name: "Guardar asignación" }));
      await expect(editor).toBeHidden();
      await expect(changedDuty).toBeVisible();
      // While a notification is open, Tab returns from it to the previous control, so the toolbar
      // above the edited assignment is out of reach.
      await expect(
        page.getByRole("region", { name: "Notificaciones" }).getByText("Cambios guardados"),
      ).toHaveCount(0);
    });

    const revised = await test.step("preview the saved change", async () => {
      const exported = await previewWeekImage(page);
      expect(exported.image.equals(original)).toBe(false);
      await page.keyboard.press("Escape");
      await expect(exported.dialog).toBeHidden();
      return exported.image;
    });

    await test.step("export the same image after a reload", async () => {
      await page.reload();
      await expect(copiedPlan).toHaveAttribute("aria-pressed", "true");
      const { dialog, image, url } = await previewWeekImage(page);
      expect(image.equals(revised)).toBe(true);

      const [download] = await Promise.all([
        page.waitForEvent("download"),
        activateWithKeyboard(page, dialog.getByRole("link", { name: "Descargar" })),
      ]);
      expect(download.suggestedFilename()).toBe("horario-2027-02-01.png");
      const file = await readFile(await download.path());
      expect(file.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
      expect(file.equals(revised)).toBe(true);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();

      for (const [token, status] of [[null, 401], [E2E_TUTOR_SESSION_TOKEN, 403]] as const) {
        const otherContext = await browser.newContext();
        if (token) {
          await signIn(otherContext, token);
        }
        expect((await otherContext.request.get(url)).status()).toBe(status);
        await otherContext.close();
      }
    });

    await test.step("reopen both plans", async () => {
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
