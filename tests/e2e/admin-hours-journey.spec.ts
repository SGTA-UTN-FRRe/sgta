import type { Locator } from "@playwright/test";
import { expect, test, waitForHydration } from "./fixtures";
import { makeSignature } from "better-auth/crypto";

import {
  E2E_ADMIN_SESSION_TOKEN,
  E2E_AUTH_SECRET,
  E2E_MANUAL_CATEGORY_ID,
  E2E_MEETING_CATEGORY_ID,
  E2E_PRIMARY_TUTOR_ID,
  E2E_SCHEDULE_TUTOR_ID,
  E2E_SECONDARY_TUTOR_ID,
} from "./e2e-test-data";
import { collectSeriousAccessibilityViolations } from "./accessibility-helpers";
import { addE2ESessionCookie } from "./session-cookie";
import {
  activateWithKeyboard,
  expectAccessibleOverlay,
  focusWithKeyboard,
  selectWithKeyboard,
  setCheckboxWithKeyboard,
} from "./keyboard-helpers";

/** The first cell after the Tutor is `Saldo`; `Semana` also shows durations. */
const balanceCell = (row: Locator) => row.getByRole("cell").first();

test.describe("authenticated Admin hour operations", () => {
  test("registers group and individual adjustments and reverses them from movement history", async ({
    context,
    page,
  }) => {
    const accessibilityViolations: string[] = [];
    const signedSessionToken = `${E2E_ADMIN_SESSION_TOKEN}.${await makeSignature(
      E2E_ADMIN_SESSION_TOKEN,
      E2E_AUTH_SECRET,
    )}`;

    await addE2ESessionCookie(context, signedSessionToken);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin/hours");
    await expect(
      page.getByRole("heading", { level: 1, name: "Horas" }),
    ).toBeVisible();
    await expect(
      page.getByRole("list", { name: "Saldos de horas" }).getByRole("listitem").filter({ hasText: "Lovelace, Ada" }),
    ).toBeVisible();

    await expectAccessibleOverlay(page, {
      trigger: page.getByRole("button", { name: "Registrar movimiento" }),
      overlay: page.getByRole("dialog", { name: "Registrar movimiento" }),
    });
    await activateWithKeyboard(page, page.getByRole("button", { name: "Registrar movimiento" }));
    const movementDialog = page.getByRole("dialog", {
      name: "Registrar movimiento",
    });
    // Wait for the fade-in so axe measures contrast against the opaque dialog.
    await expect(movementDialog).toHaveCSS("opacity", "1");
    accessibilityViolations.push(
      ...(await collectSeriousAccessibilityViolations(
        page,
        "Hour movement dialog at Compact",
      )),
    );
    const selectAll = movementDialog.getByRole("checkbox", {
      name: "Seleccionar todos",
    });
    const tutorCheckbox = (name: string) => movementDialog.getByRole("checkbox", { name: `Seleccionar a ${name}` });
    const submitMovement = movementDialog.getByRole("button", { name: "Registrar movimientos" });

    await expect(selectAll).not.toBeChecked();
    await expect(movementDialog.getByText("Seleccionar al menos un tutor.")).toBeVisible();
    await expect(submitMovement).toBeDisabled();
    await setCheckboxWithKeyboard(page, selectAll, true);
    await setCheckboxWithKeyboard(page, tutorCheckbox("Curie, Marie"), false);
    await expect(selectAll).not.toBeChecked();
    await expect(tutorCheckbox("Lovelace, Ada")).toBeChecked();
    await expect(tutorCheckbox("Hopper, Grace")).toBeChecked();
    await expect(tutorCheckbox("Curie, Marie")).not.toBeChecked();

    await focusWithKeyboard(page, movementDialog.getByRole("radio", { name: "1 h", exact: true }));
    await page.keyboard.press("ArrowRight");
    await expect(movementDialog.getByRole("radio", { name: "2 h", exact: true })).toBeFocused();
    const otherDuration = movementDialog.getByRole("radio", { name: "Otra" });
    await page.keyboard.press("ArrowRight");
    await expect(otherDuration).toBeFocused();
    await page.keyboard.press("Space");
    await expect(otherDuration).toBeChecked();
    await movementDialog.getByLabel("Horas").fill("1");
    await movementDialog.getByLabel("Minutos").fill("30");

    await selectWithKeyboard(page, movementDialog.getByLabel("Categoría"), E2E_MEETING_CATEGORY_ID);
    await page.setViewportSize({ width: 390, height: 640 });
    await movementDialog.getByLabel("Nota").fill("E2E meeting credit");
    await expect(movementDialog.getByRole("heading", { name: "Registrar movimiento" })).toBeInViewport();
    await page.route("**/api/admin/hours/movements", (route) => route.fulfill({
      status: 409, json: { error: "inactive_category" },
    }));
    await movementDialog.getByRole("button", { name: "Registrar movimientos" }).click();
    await expect(movementDialog.getByRole("alert")).toContainText("No se registró ningún movimiento.");
    await expect(movementDialog.getByRole("alert")).toBeInViewport();
    await expect(movementDialog.getByRole("heading", { name: "Registrar movimiento" })).toBeInViewport();
    await expect(movementDialog.getByRole("button", { name: "Registrar movimientos" })).toBeInViewport();
    await expect(movementDialog.getByLabel("Nota")).toHaveValue("E2E meeting credit");
    await page.unroute("**/api/admin/hours/movements");
    await page.setViewportSize({ width: 390, height: 844 });
    await activateWithKeyboard(
      page,
      movementDialog.getByRole("button", { name: "Registrar movimientos" }),
    );

    await expect(
      page.getByRole("status").filter({ hasText: "Movimiento registrado" }),
    ).toContainText("Se registraron movimientos para 2 tutores. Categoría: Meeting credit.");
    await expect(
      page.getByRole("list", { name: "Saldos de horas" }).getByRole("listitem").filter({ hasText: "Lovelace, Ada" }),
    ).toContainText("2 h");

    const balanceTable = page.getByRole("table", { name: "Saldos de horas" });
    const balanceOf = (name: string) => balanceTable.getByRole("row").filter({ hasText: name });

    await page.setViewportSize({ width: 820, height: 900 });
    await expect(balanceOf("Lovelace, Ada")).toContainText("2 h");

    await page.setViewportSize({ width: 1024, height: 900 });
    await expect.poll(() => balanceTable.evaluate((table) => {
      const container = table.parentElement;
      return container ? container.scrollWidth - container.clientWidth : null;
    })).toBe(0);

    await page.setViewportSize({ width: 1280, height: 900 });
    const primaryBalance = balanceOf("Lovelace, Ada");
    await expect(primaryBalance).toContainText("2 h");

    const adjustSecondary = balanceOf("Hopper, Grace").getByRole("button", { name: "Ajustar horas de Hopper, Grace" });
    await activateWithKeyboard(page, adjustSecondary);
    await expect(movementDialog.getByText("1 de 3 tutores seleccionados.", { exact: true })).toBeVisible();
    await expect(tutorCheckbox("Hopper, Grace")).toBeChecked();
    await movementDialog.getByRole("radio", { name: "Débito" }).click();
    await movementDialog.getByLabel("Categoría").selectOption(E2E_MANUAL_CATEGORY_ID);
    await movementDialog.getByLabel("Nota").fill("E2E individual adjustment");
    await submitMovement.click();
    await expect(page.getByRole("status").filter({ hasText: "Movimiento registrado" }))
      .toContainText("Se registraron movimientos para 1 tutor. Categoría: Manual credit.");
    await expect(adjustSecondary).toBeFocused();
    await expect(balanceCell(balanceOf("Hopper, Grace"))).toHaveText("+1 h 30 min");
    await expect(balanceCell(balanceOf("Curie, Marie"))).toHaveText("0 min");
    await expectAccessibleOverlay(page, {
      trigger: primaryBalance.getByRole("button", { name: "Ver movimientos de Lovelace, Ada" }),
      overlay: page.getByRole("dialog", { name: "Lovelace, Ada" }),
    });
    await activateWithKeyboard(
      page,
      primaryBalance.getByRole("button", { name: "Ver movimientos de Lovelace, Ada" }),
    );

    const contextualHistory = page.getByRole("dialog", {
      name: "Lovelace, Ada",
    });
    await expect(contextualHistory.getByText("E2E meeting credit")).toBeVisible();
    await expect(
      contextualHistory.getByText("Seeded meeting movement."),
    ).toBeVisible();
    await activateWithKeyboard(
      page,
      contextualHistory.getByRole("link", { name: "Ver movimientos de Lovelace, Ada" }),
    );

    await expect(page).toHaveURL(
      new RegExp(
        `/admin/hours/movements\\?tutorId=${E2E_PRIMARY_TUTOR_ID}`,
      ),
    );
    await expect(
      page.getByRole("heading", { level: 1, name: "Movimientos" }),
    ).toBeVisible();
    await waitForHydration(page);
    await expect(page.getByLabel("Tutor", { exact: true })).toHaveValue(
      E2E_PRIMARY_TUTOR_ID,
    );

    const reversalButton = page.getByRole("button", {
      name: "Revertir movimiento de Lovelace, Ada del 04/01/2027",
    });
    const originalRow = reversalButton.locator("xpath=ancestor::tr");
    const originalMovementId = await originalRow.getAttribute("data-movement-id");
    expect(originalMovementId).not.toBeNull();
    await expect(originalRow).toHaveAttribute("data-reversal-state", "CONFIRMED");
    await expectAccessibleOverlay(page, {
      trigger: reversalButton,
      overlay: page.getByRole("alertdialog", { name: "Revertir movimiento" }),
    });
    await activateWithKeyboard(page, reversalButton);

    const reversalDialog = page.getByRole("alertdialog", {
      name: "Revertir movimiento",
    });
    await expect(
      reversalDialog.getByText(/el original permanecerá visible como revertido/i),
    ).toBeVisible();
    await page.route("**/api/admin/hours/movements/*/reverse", (route) => route.fulfill({
      status: 500, json: { error: "internal_server_error" },
    }));
    await reversalDialog.getByRole("button", { name: "Confirmar reversión" }).click();
    await expect(reversalDialog.getByRole("alert")).toContainText(
      "No se pudo confirmar la reversión. Intentar nuevamente: si ya se guardó, no se duplicará.",
    );
    await expect(reversalDialog.getByText("Lovelace, Ada", { exact: true })).toBeVisible();
    await page.unroute("**/api/admin/hours/movements/*/reverse");
    await activateWithKeyboard(
      page,
      reversalDialog.getByRole("button", { name: "Confirmar reversión" }),
    );

    await expect(
      page.getByRole("status").filter({ hasText: "Reversión registrada" }),
    ).toBeVisible();
    const reversedRow = page.locator(
      `tr[data-movement-id="${originalMovementId}"]`,
    );
    await expect(reversedRow).toHaveAttribute("data-reversal-state", "REVERSED");
    await expect(reversedRow.getByText("+1 h 30 min")).toBeVisible();
    await expect(
      reversedRow.getByRole("link", { name: "Ver reversión vinculada" }),
    ).toBeVisible();

    const reversalRow = page
      .locator('tr[data-reversal-state="REVERSAL"]')
      .filter({ hasText: "Lovelace, Ada" });
    await expect(reversalRow).toHaveCount(1);
    await expect(reversalRow.getByText("−1 h 30 min")).toBeVisible();
    await expect(
      reversalRow.getByRole("link", { name: "Ver movimiento original" }),
    ).toBeVisible();
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const history = page.getByRole(width === 390 ? "list" : "table", { name: "Historial de movimientos" });
      const original = history.locator(`[data-movement-id="${originalMovementId}"]`);
      const link = original.getByRole("link", { name: "Ver reversión vinculada" });
      await expect(link).toBeVisible();
      const target = await link.getAttribute("href");
      await expect(history.locator(`[id="${target!.slice(1)}"]`)).toContainText("−1 h 30 min");
      await expect(original).toContainText("+1 h 30 min");
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await expectAccessibleOverlay(page, {
      trigger: page.getByRole("button", { name: /^Filtros/ }),
      overlay: page.getByRole("dialog", { name: "Filtros" }),
    });

    // Restores every balance, because later journeys read the same database.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByLabel("Tutor", { exact: true }).selectOption(E2E_SECONDARY_TUTOR_ID);
    for (const note of ["E2E individual adjustment", "E2E meeting credit"]) {
      const row = page.getByRole("table", { name: "Historial de movimientos" })
        .locator('tr[data-reversal-state="CONFIRMED"]').filter({ hasText: note });
      await row.getByRole("button", { name: /^Revertir movimiento/ }).click();
      await reversalDialog.getByRole("button", { name: "Confirmar reversión" }).click();
      await expect(reversalDialog).toBeHidden();
      await expect(row).toHaveCount(0);
    }
    await page.goto("/admin/hours");
    await expect(balanceCell(balanceOf("Lovelace, Ada"))).toHaveText("+30 min");
    await expect(balanceCell(balanceOf("Hopper, Grace"))).toHaveText("+1 h");
    await expect(balanceCell(balanceOf("Curie, Marie"))).toHaveText("0 min");
    expect(accessibilityViolations, accessibilityViolations.join("\n\n")).toEqual([]);
  });

  test("recovers one adjustment after its response is lost and reverses it", async ({ context, page }) => {
    const note = "E2E lost response";
    const signature = await makeSignature(E2E_ADMIN_SESSION_TOKEN, E2E_AUTH_SECRET);
    await addE2ESessionCookie(context, `${E2E_ADMIN_SESSION_TOKEN}.${signature}`);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin/hours");
    const balance = page.getByRole("table", { name: "Saldos de horas" }).getByRole("row").filter({ hasText: "Curie, Marie" });
    await expect(balanceCell(balance)).toHaveText("0 min");

    await balance.getByRole("button", { name: "Ajustar horas de Curie, Marie" }).click();
    const movementDialog = page.getByRole("dialog", { name: "Registrar movimiento" });
    await movementDialog.getByLabel("Categoría").selectOption(E2E_MANUAL_CATEGORY_ID);
    await movementDialog.getByLabel("Nota").fill(note);
    // The server stores the movement, but its response never reaches the browser.
    await page.route("**/api/admin/hours/movements", async (route) => {
      await route.fetch();
      await route.abort();
    }, { times: 1 });
    await movementDialog.getByRole("button", { name: "Registrar movimientos" }).click();
    await expect(movementDialog.getByRole("alert")).toContainText("No se pudo confirmar el registro.");
    await expect(movementDialog.getByRole("alert")).toContainText(
      "Intentar nuevamente con los mismos datos: si el movimiento ya se guardó, no se duplicará.",
    );
    await movementDialog.getByRole("button", { name: "Registrar movimientos" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Movimiento registrado" })).toBeVisible();
    await expect(balance).toContainText("+1 h");
    await page.reload();
    await expect(balance).toContainText("+1 h");

    await page.goto(`/admin/hours/movements?tutorId=${E2E_SCHEDULE_TUTOR_ID}`);
    const rows = page.getByRole("table", { name: "Historial de movimientos" }).locator("tr[data-movement-id]").filter({ hasText: note });
    await expect(rows).toHaveCount(1);
    await rows.getByRole("button", { name: /^Revertir movimiento/ }).click();
    await page.getByRole("alertdialog", { name: "Revertir movimiento" }).getByRole("button", { name: "Confirmar reversión" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Reversión registrada" })).toBeVisible();
    await page.reload();
    await expect(rows).toHaveCount(2);
    await expect(rows.getByRole("link", { name: "Ver reversión vinculada" })).toBeVisible();
    await expect(rows.getByRole("link", { name: "Ver movimiento original" })).toBeVisible();

    await page.goto("/admin/hours");
    await expect(balanceCell(balance)).toHaveText("0 min");
    await expect(balance).toContainText("Sin deuda registrada");
  });

  // Last on purpose: it offsets the seeded balances and then restores them for later journeys.
  test("resets positive balances and restores them by reversing the reset", async ({ context, page }) => {
    const debtNote = "E2E debt kept by the reset";
    const signature = await makeSignature(E2E_ADMIN_SESSION_TOKEN, E2E_AUTH_SECRET);
    await addE2ESessionCookie(context, `${E2E_ADMIN_SESSION_TOKEN}.${signature}`);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin/hours");
    const balanceOf = (name: string) =>
      page.getByRole("table", { name: "Saldos de horas" }).getByRole("row").filter({ hasText: name });
    const expectBalances = async (ada: string, grace: string, marie: string) => {
      await expect(balanceCell(balanceOf("Lovelace, Ada"))).toHaveText(ada);
      await expect(balanceCell(balanceOf("Hopper, Grace"))).toHaveText(grace);
      await expect(balanceCell(balanceOf("Curie, Marie"))).toHaveText(marie);
    };

    await balanceOf("Curie, Marie").getByRole("button", { name: "Ajustar horas de Curie, Marie" }).click();
    const movementDialog = page.getByRole("dialog", { name: "Registrar movimiento" });
    await movementDialog.getByRole("radio", { name: "Débito" }).click();
    await movementDialog.getByLabel("Categoría").selectOption(E2E_MANUAL_CATEGORY_ID);
    await movementDialog.getByLabel("Nota").fill(debtNote);
    await movementDialog.getByRole("button", { name: "Registrar movimientos" }).click();
    await expect(movementDialog).toBeHidden();
    await expectBalances("+30 min", "+1 h", "−1 h");

    const resetTrigger = page.getByRole("button", { name: "Reiniciar créditos" });
    const resetDialog = page.getByRole("dialog", { name: "Reiniciar créditos" });
    await expectAccessibleOverlay(page, { trigger: resetTrigger, overlay: resetDialog });
    await activateWithKeyboard(page, resetTrigger);
    await expect(resetDialog.getByRole("listitem")).toHaveText([/Hopper, Grace\s*\+1 h/, /Lovelace, Ada\s*\+30 min/]);
    await expect(resetDialog.getByText("2 tutores quedarán en 0 min. Total a compensar: 1 h 30 min.")).toBeVisible();
    await expect(resetDialog).toHaveCSS("opacity", "1");
    expect(await collectSeriousAccessibilityViolations(page, "Credit reset dialog")).toEqual([]);
    await selectWithKeyboard(page, resetDialog.getByLabel("Categoría"), E2E_MANUAL_CATEGORY_ID);
    await activateWithKeyboard(page, resetDialog.getByRole("button", { name: "Confirmar reinicio" }));
    await expect(page.getByRole("status").filter({ hasText: "Créditos reiniciados" }))
      .toContainText("Se compensaron 1 h 30 min de 2 tutores.");
    await expect(page.getByRole("heading", { level: 1, name: "Horas" })).toBeFocused();
    await expect(resetTrigger).toHaveCount(0);
    await expectBalances("0 min", "0 min", "−1 h");
    await page.reload();
    await expectBalances("0 min", "0 min", "−1 h");

    await page.goto("/admin/hours/movements");
    await page.getByLabel("Origen").selectOption({ label: "Reinicio de créditos" });
    const history = page.getByRole("table", { name: "Historial de movimientos" });
    const rows = history.locator("tr[data-movement-id]");
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText("Reinicio de créditos");
    const reversalDialog = page.getByRole("alertdialog", { name: "Revertir movimiento" });
    for (const name of ["Lovelace, Ada", "Hopper, Grace"]) {
      await history.getByRole("button", { name: `Revertir movimiento de ${name}` }).click();
      await reversalDialog.getByRole("button", { name: "Confirmar reversión" }).click();
      await expect(reversalDialog).toBeHidden();
    }
    await expect(rows).toHaveCount(4);
    await page.getByLabel("Origen").selectOption({ label: "Carga manual" });
    await rows.filter({ hasText: debtNote }).getByRole("button", { name: /^Revertir movimiento/ }).click();
    await reversalDialog.getByRole("button", { name: "Confirmar reversión" }).click();
    await expect(reversalDialog).toBeHidden();

    await page.goto("/admin/hours");
    await expectBalances("+30 min", "+1 h", "0 min");
  });
});
