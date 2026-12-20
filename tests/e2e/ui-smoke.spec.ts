import { expect, test } from "./fixtures";

import { makeSignature } from "better-auth/crypto";

import { collectSeriousAccessibilityViolations } from "./accessibility-helpers";
import {
  E2E_ADMIN_SESSION_TOKEN,
  E2E_AUTH_SECRET,
  E2E_TUTOR_SESSION_TOKEN,
} from "./e2e-test-data";
import { expectFocusOutline } from "./keyboard-helpers";
import { addE2ESessionCookie } from "./session-cookie";

const requiredSecurityHeaders = {
  "content-security-policy": [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; "),
  "x-frame-options": "DENY",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
} as const;

function expectSecurityHeaders(headers: Record<string, string>) {
  for (const [name, value] of Object.entries(requiredSecurityHeaders)) {
    expect(headers[name]).toBe(value);
  }
  // The HTTPS serving boundary owns HSTS; local HTTP must not send it.
  expect(headers["strict-transport-security"]).toBeUndefined();
}

test.describe("UI smoke journeys", () => {
  test("keeps the design preview out of production", async ({ request }) => {
    const response = await request.get("/design-preview");

    expect(response.status()).toBe(404);
  });

  test("applies security headers to pages and Google sign-in callbacks", async ({
    request,
  }) => {
    const loginResponse = await request.get("/login");
    expect(loginResponse.status()).toBe(200);
    expectSecurityHeaders(loginResponse.headers());

    const adminResponse = await request.get("/admin", { maxRedirects: 0 });
    expect(adminResponse.status()).toBe(307);
    expectSecurityHeaders(adminResponse.headers());

    const signInResponse = await request.post("/api/auth/sign-in/social", {
      data: {
        provider: "google",
        callbackURL: "/",
        errorCallbackURL: "/login",
      },
    });
    expect(signInResponse.status()).toBe(200);
    expectSecurityHeaders(signInResponse.headers());

    const signInResult = (await signInResponse.json()) as {
      url?: string;
    };
    expect(signInResult.url).toBeDefined();

    const authorizationUrl = new URL(signInResult.url!);
    expect(authorizationUrl.hostname).toBe("accounts.google.com");
    expect(authorizationUrl.searchParams.get("redirect_uri")).toBe(
      "http://localhost:3000/api/auth/callback/google",
    );

    const state = authorizationUrl.searchParams.get("state");
    expect(state).toBeTruthy();

    const callbackResponse = await request.get(
      `/api/auth/callback/google?error=access_denied&state=${encodeURIComponent(state!)}`,
      { maxRedirects: 0 },
    );
    expect(callbackResponse.status()).toBe(302);
    expectSecurityHeaders(callbackResponse.headers());
    expect(callbackResponse.headers().location).toBe(
      "/login?error=access_denied",
    );
  });

  test("enforces the content policy without blocking the login page or protected shells", async ({
    context,
    page,
  }) => {
    const policyErrors: string[] = [];
    page.on("console", (message) => {
      if (message.text().includes("Content Security Policy")) {
        policyErrors.push(message.text());
      }
    });

    await page.goto("/login");
    await expect(page.getByRole("button", { name: /Continuar/ })).toBeVisible();

    for (const shell of [
      { route: "/admin", heading: "Inicio", token: E2E_ADMIN_SESSION_TOKEN },
      { route: "/tutor", heading: "Mi resumen", token: E2E_TUTOR_SESSION_TOKEN },
    ]) {
      await addE2ESessionCookie(
        context,
        `${shell.token}.${await makeSignature(shell.token, E2E_AUTH_SECRET)}`,
      );
      await page.goto(shell.route);
      await expect(page).toHaveURL(new RegExp(`${shell.route}$`));
      await expect(
        page.getByRole("heading", { level: 1, name: shell.heading }),
      ).toBeVisible();
      expect(
        await page.evaluate(async () => {
          await document.fonts.ready;
          return [...document.fonts].some((font) => font.status === "loaded");
        }),
      ).toBe(true);
    }
    expect(policyErrors).toEqual([]);

    const blockedDirectives = await page.evaluate(async () => {
      async function violationFrom(parent: HTMLElement, element: HTMLElement) {
        const violation = new Promise<string>((resolve) => {
          document.addEventListener(
            "securitypolicyviolation",
            (event) => resolve(event.effectiveDirective),
            { once: true },
          );
        });
        parent.append(element);
        return violation;
      }

      const base = document.createElement("base");
      base.href = "https://external.example.test/";
      const script = document.createElement("script");
      script.src = "https://external.example.test/script.js";
      const object = document.createElement("object");
      object.data = "/icon.svg";

      return [
        await violationFrom(document.head, base),
        await violationFrom(document.head, script),
        await violationFrom(document.body, object),
      ];
    });
    expect(blockedDirectives).toEqual(["base-uri", "script-src-elem", "object-src"]);
  });

  test("redirects the root route to login", async ({ page }) => {
    await page.goto("/");

    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("renders the institutional login route", async ({ page }) => {
    await page.goto("/login");

    await expect(page.getByRole("main")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("button", { name: /Continuar/ })).toBeVisible();
    const accessibilityViolations = await collectSeriousAccessibilityViolations(
      page,
      "Login default state",
    );
    expect(accessibilityViolations, accessibilityViolations.join("\n\n")).toEqual([]);
  });

  test("renders an accessible missing-page state at supported widths and returns to login", async ({ page }) => {
    const accessibilityViolations: string[] = [];
    for (const width of [390, 900, 1440]) {
      await page.setViewportSize({ height: 900, width });
      const response = await page.goto("/missing-page");
      expect(response?.status()).toBe(404);
      await expect(page.getByRole("heading", { level: 1, name: "No encontramos esa página" })).toBeVisible();

      const home = page.getByRole("link", { name: "Volver al inicio" });
      await page.keyboard.press("Tab");
      await expect(home).toBeFocused();
      await expectFocusOutline(home);
      const pageWidths = await page.evaluate(() => ({
        client: document.documentElement.clientWidth,
        scroll: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
      }));
      expect(pageWidths.scroll).toBeLessThanOrEqual(pageWidths.client);
      accessibilityViolations.push(
        ...(await collectSeriousAccessibilityViolations(page, `Missing page at ${width}px`)),
      );
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(/\/login$/);
    }
    expect(accessibilityViolations, accessibilityViolations.join("\n\n")).toEqual([]);
  });

  test("announces login errors and permission denial at supported widths", async ({
    page,
  }) => {
    const accessibilityViolations: string[] = [];
    for (const width of [390, 900, 1440]) {
      await page.setViewportSize({ height: 900, width });
      await page.goto("/login?error=internal_server_error");

      await expect(page.getByRole("main").getByRole("alert")).toContainText(
        "No se pudo iniciar sesión",
      );
      await page.keyboard.press("Tab");
      const retry = page.getByRole("button", { name: "Reintentar" });
      await expect(retry).toBeFocused();
      await expectFocusOutline(retry);

      const errorWidths = await page.evaluate(() => ({
        client: document.documentElement.clientWidth,
        scroll: Math.max(
          document.documentElement.scrollWidth,
          document.body.scrollWidth,
        ),
      }));
      expect(errorWidths.scroll).toBeLessThanOrEqual(errorWidths.client);
      accessibilityViolations.push(
        ...(await collectSeriousAccessibilityViolations(
          page,
          `Login technical-error state at ${width}px`,
        )),
      );

      await page.goto("/login?error=signup_disabled");
      await expect(page.getByRole("status")).toContainText(
        "Esta cuenta no está habilitada en SGTA",
      );
      await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
      await page.keyboard.press("Tab");
      await expect(
        page.getByRole("button", { name: "Continuar con Google" }),
      ).toBeFocused();

      const deniedWidths = await page.evaluate(() => ({
        client: document.documentElement.clientWidth,
        scroll: Math.max(
          document.documentElement.scrollWidth,
          document.body.scrollWidth,
        ),
      }));
      expect(deniedWidths.scroll).toBeLessThanOrEqual(deniedWidths.client);
      accessibilityViolations.push(
        ...(await collectSeriousAccessibilityViolations(
          page,
          `Login permission-denied state at ${width}px`,
        )),
      );
    }

    expect(accessibilityViolations, accessibilityViolations.join("\n\n")).toEqual([]);
  });

  test("redirects unauthenticated admin routes to login", async ({ page }) => {
    for (const route of [
      "/admin",
      "/admin/tutors",
      "/admin/tutors/subjects",
      "/admin/settings",
      "/admin/hours",
      "/admin/hours/movements",
      "/admin/schedules",
      "/admin/consultations",
      "/admin/reports",
    ]) {
      await page.goto(route);

      await expect(page).toHaveURL(/\/login$/);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    }
  });

  test("redirects unauthenticated tutor routes to login", async ({ page }) => {
    for (const route of ["/tutor", "/tutor/schedule", "/tutor/hours"]) {
      await page.goto(route);

      await expect(page).toHaveURL(/\/login$/);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    }
  });
});
