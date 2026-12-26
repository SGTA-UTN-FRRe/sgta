import type { BrowserContext, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { makeSignature } from "better-auth/crypto";

import {
  E2E_AUTH_SECRET,
  E2E_SECONDARY_TUTOR_ID,
  E2E_TUTOR_SESSION_TOKEN,
  E2E_TUTOR_SIGN_OUT_SESSION_TOKEN,
  E2E_FORBIDDEN_SIGN_OUT_SESSION_TOKEN,
} from "./e2e-test-data";
import { collectSeriousAccessibilityViolations } from "./accessibility-helpers";
import { addE2ESessionCookie } from "./session-cookie";
import { expectFocusOutline } from "./keyboard-helpers";

const viewports = [
  { height: 844, name: "Compact", width: 390 },
  { height: 900, name: "Medium", width: 900 },
  { height: 900, name: "Wide", width: 1440 },
] as const;

async function expectNoHorizontalOverflow(page: Page) {
  const pageWidth = await page.evaluate(() => ({
    document: document.documentElement.clientWidth,
    scroll: Math.max(
      document.documentElement.scrollWidth,
      document.body.scrollWidth,
    ),
  }));

  expect(pageWidth.scroll).toBeLessThanOrEqual(pageWidth.document);
}

async function signInTutor(context: BrowserContext, token = E2E_TUTOR_SESSION_TOKEN) {
  const signedSessionToken = `${token}.${await makeSignature(
    token,
    E2E_AUTH_SECRET,
  )}`;

  await addE2ESessionCookie(context, signedSessionToken);
}

test.describe("authenticated Tutor self-service", () => {
  test("proves owner-scoped reads, protected boundaries, and responsive views", async ({
    context,
    page,
  }) => {
    const accessibilityViolations: string[] = [];
    await signInTutor(context);

    const summaryResponse = await page.request.get("/api/tutor/summary");
    expect(summaryResponse.status()).toBe(200);
    const summary = await summaryResponse.json();
    expect(summary).toMatchObject({
      balance: { state: "inFavor" },
      state: "ready",
      tutor: {
        displayName: "Ada",
        subjects: [{ name: "Algorithms" }],
      },
    });
    expect(summary.scholarshipReferences).toEqual([
      expect.objectContaining({ type: "Institutional Scholarship" }),
    ]);
    expect(summary).not.toHaveProperty("cycle");
    expect(summary.balance.signedBalanceMinutes).toBeGreaterThanOrEqual(30);
    expect(JSON.stringify(summary)).not.toContain("Grace");
    expect(JSON.stringify(summary)).not.toContain("Data Structures");
    expect(JSON.stringify(summary)).not.toContain("tutorId");
    expect(JSON.stringify(summary)).not.toMatch(/email|student/i);

    const scheduleResponse = await page.request.get(
      "/api/tutor/schedule?date=2027-01-18",
    );
    expect(scheduleResponse.status()).toBe(200);
    const schedule = await scheduleResponse.json();
    expect(schedule).toMatchObject({
      effectivePlan: { kind: "SPECIAL", name: "Special week 2027" },
      state: "ready",
    });
    expect(schedule.days).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          assignments: [
            expect.objectContaining({
              endMinutes: 720,
              modality: "Presencial",
              startMinutes: 600,
            }),
          ],
          date: "2027-01-18",
        }),
      ]),
    );
    expect(JSON.stringify(schedule)).not.toContain(E2E_SECONDARY_TUTOR_ID);
    expect(JSON.stringify(schedule)).not.toContain("Secondary room");
    expect(JSON.stringify(schedule)).not.toMatch(/email|student/i);

    const hoursResponse = await page.request.get("/api/tutor/hours");
    expect(hoursResponse.status()).toBe(200);
    const hours = await hoursResponse.json();
    expect(hours).toMatchObject({
      balance: { state: "inFavor" },
      historyComplete: true,
      state: "ready",
    });
    expect(hours.movements).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          note: "Seeded meeting movement.",
          signedDurationMinutes: 30,
        }),
      ]),
    );
    expect(JSON.stringify(hours)).not.toContain("Secondary tutor movement");
    expect(JSON.stringify(hours)).not.toContain("actorId");
    expect(JSON.stringify(hours)).not.toMatch(/email|student/i);

    for (const path of [
      `/api/tutor/schedule?tutorId=${E2E_SECONDARY_TUTOR_ID}`,
      "/api/tutor/hours?cycleId=11111111-1111-4111-8111-111111111111",
      "/api/tutor/summary?tutorId=other",
    ]) {
      expect((await page.request.get(path)).status()).toBe(400);
    }
    expect((await page.request.post("/api/tutor/summary")).status()).toBe(405);

    expect((await page.request.get("/api/admin/tutors")).status()).toBe(403);
    expect(
      (
        await page.request.post("/api/admin/tutors", {
          data: { firstName: "Rejected", lastName: "Tutor" },
        })
      ).status(),
    ).toBe(403);

    await page.goto("/admin/tutors");
    await expect(page).toHaveURL(/\/forbidden$/);

    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      await page.goto("/tutor");
      await expect(
        page.getByRole("heading", { level: 1, name: "Mi resumen" }),
      ).toBeVisible();
      await expect(page.getByText("Algorithms", { exact: true })).toBeVisible();
      await expect(page.getByText("+30 min", { exact: true })).toBeVisible();
      const academic = page.getByRole("region", { name: "Información académica" });
      await expect(academic.getByText("Institutional Scholarship", { exact: true })).toBeVisible();
      await expect(page.getByRole("link", { name: "Tutores", exact: true })).toHaveCount(0);
      await expect(page.getByRole("link", { name: "Configuración", exact: true })).toHaveCount(0);
      await expect(
        page
          .getByRole("navigation", { name: "Navegación del tutor" })
          .getByRole("link", { name: "Mi resumen" }),
      ).toHaveAttribute("aria-current", "page");
      await page.getByRole("button", { name: /^Cuenta de / }).click();
      await expect(
        page.getByRole("menu").getByRole("menuitem", { name: "Cerrar sesión" }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("menu")).toBeHidden();
      await expect(
        page.getByRole("button", { name: /registrar|editar|revertir/i }),
      ).toHaveCount(0);
      await expect(page.locator("body")).not.toContainText("Grace");
      await expect(page.locator("body")).not.toContainText("Data Structures");
      await expectNoHorizontalOverflow(page);
      accessibilityViolations.push(
        ...(await collectSeriousAccessibilityViolations(
          page,
          `/tutor at ${viewport.name}`,
        )),
      );
    }

    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      await page.goto("/tutor/schedule?date=2027-01-18");
      await expect(
        page.getByRole("heading", { level: 1, name: "Mi horario" }),
      ).toBeVisible();
      await expect(page.getByText("Plan Especial", { exact: true })).toBeVisible();
      await expect(page.getByText("10:00 a 12:00", { exact: true })).toBeVisible();
      await expect(page.getByText("Presencial", { exact: true })).toBeVisible();
      await expect(
        page.locator('[data-layout="schedule-day-list-week"]'),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: /editar|eliminar|revertir/i }),
      ).toHaveCount(0);
      await expectNoHorizontalOverflow(page);
      accessibilityViolations.push(
        ...(await collectSeriousAccessibilityViolations(
          page,
          `/tutor/schedule at ${viewport.name}`,
        )),
      );
    }

    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      await page.goto("/tutor/hours");
      await expect(
        page.getByRole("heading", { level: 1, name: "Mis horas" }),
      ).toBeVisible();
      await expect(page.getByRole("heading", { level: 2, name: "Saldo actual" })).toBeVisible();
      await expect(page.getByText("A favor", { exact: true })).toBeVisible();
      const movementHistory = page.getByRole(
        viewport.width < 768 ? "list" : "table",
        { name: "Historial de movimientos" },
      );
      await expect(movementHistory).toBeVisible();
      await expect(
        movementHistory
          .getByText("Seeded meeting movement.", { exact: true })
          .filter({ visible: true }),
      ).toBeVisible();
      await expect(
        movementHistory
          .locator("tr, li")
          .filter({ hasText: "Seeded meeting movement.", visible: true })
          .getByText("+30 min", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: /registrar|editar|revertir|eliminar/i }),
      ).toHaveCount(0);
      await expectNoHorizontalOverflow(page);
      accessibilityViolations.push(
        ...(await collectSeriousAccessibilityViolations(
          page,
          `/tutor/hours at ${viewport.name}`,
        )),
      );
    }

    expect(accessibilityViolations, accessibilityViolations.join("\n\n")).toEqual([]);
  });

  test("supports keyboard navigation and reduced motion across Tutor routes", async ({
    context,
    page,
  }) => {
    await signInTutor(context, E2E_TUTOR_SIGN_OUT_SESSION_TOKEN);
    await page.setViewportSize({ height: 844, width: 390 });
    await page.goto("/tutor");

    const skipLink = page.getByRole("link", {
      name: "Saltar al contenido principal",
    });
    await page.keyboard.press("Tab");
    await expect(skipLink).toBeFocused();
    await expectFocusOutline(skipLink);
    const navigation = page.getByRole("navigation", { name: "Navegación del tutor" });
    const account = page.getByRole("button", { name: /^Cuenta de / });
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Tutorías UTN FRRe · SGTA - inicio" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(navigation.getByRole("link", { name: "Mi resumen" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(navigation.getByRole("link", { name: "Mi horario" })).toBeFocused();
    await page.keyboard.press("Enter");

    await expect(
      page.getByRole("heading", { level: 1, name: "Mi horario" }),
    ).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("Fecha de referencia")).toBeFocused();
    const queryButton = page.getByRole("button", { name: "Consultar" });
    for (let tabPresses = 0; tabPresses < 8; tabPresses += 1) {
      if (await queryButton.evaluate((element) => element === document.activeElement)) {
        break;
      }
      await page.keyboard.press("Tab");
    }
    await expect(queryButton).toBeFocused();
    await page.keyboard.press("Enter");
    const scheduleTitle = page.getByRole("heading", {
      level: 1,
      name: "Mi horario",
    });
    await expect(scheduleTitle).toBeFocused();
    await expectFocusOutline(scheduleTitle);

    await page.keyboard.press("Shift+Tab");
    await expect(account).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(navigation.getByRole("link", { name: "Mis horas" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("heading", { level: 1, name: "Mis horas" }),
    ).toBeFocused();

    await page.keyboard.press("Shift+Tab");
    await expect(account).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Shift+Tab");
    const summaryLink = navigation.getByRole("link", { name: "Mi resumen" });
    await expect(summaryLink).toBeFocused();

    await page.emulateMedia({ reducedMotion: "reduce" });
    const transitionDurations = await summaryLink.evaluate((element) =>
      getComputedStyle(element)
        .transitionDuration.split(",")
        .map((duration) => Number.parseFloat(duration)),
    );
    expect(transitionDurations.every((duration) => duration <= 0.001)).toBe(true);

    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(account).toBeFocused();
    await page.keyboard.press("Enter");
    const menu = page.getByRole("menu");
    const signOut = menu.getByRole("menuitem", { name: "Cerrar sesión" });
    await expect(signOut).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(account).toBeFocused();

    await page.keyboard.press("Enter");
    await expect(signOut).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/login$/);
    await page.goto("/tutor");
    await expect(page).toHaveURL(/\/login$/);
    expect((await page.request.get("/api/tutor/summary")).status()).toBe(401);

    await signInTutor(context, E2E_TUTOR_SIGN_OUT_SESSION_TOKEN);
    await page.goto("/tutor/hours");
    await expect(page).toHaveURL(/\/login$/);
  });

  test("signs out from restricted access and revokes the Tutor session", async ({ context, page }) => {
    await signInTutor(context, E2E_FORBIDDEN_SIGN_OUT_SESSION_TOKEN);
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/forbidden$/);
    await page.getByRole("button", { name: "Cerrar sesión" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.goto("/tutor");
    await expect(page).toHaveURL(/\/login$/);
    expect((await page.request.get("/api/tutor/summary")).status()).toBe(401);
  });
});
