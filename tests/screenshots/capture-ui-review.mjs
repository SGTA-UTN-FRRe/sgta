// Capture a UI review matrix with Playwright and record what each capture observed.
//
// The project supplies its own Playwright Page and one setup callback per state;
// this module imports nothing from Playwright, so it adds no dependency. Records
// follow the evidence format that check_ui_review.py reads, which other browser
// runners can also write.
//
//   import { captureUiReview, writeObserved } from "./capture_ui_review.mjs";
//   const records = await captureUiReview({ page, expected, view: "signup", root, states });
//   await writeObserved({ file, runId: expected.run_id, records });
//
// Each state is { setup, ready, maxWait? }:
//   setup({ page, state, width, height, scheme }) navigates and triggers the state
//     with the project's existing test setup. It may return a cleanup function,
//     called after the capture: use it to release a response held for loading.
//   ready is the state's observable signal, never a fixed delay, in one of three forms:
//     - a CSS selector string, waited for visible on its first match;
//     - a Playwright Locator, waited for visible as given: it must resolve to exactly
//       one element, so strict mode still rejects duplicated renders;
//     - async (page, { signal }) => void, which resolves when the signal is present
//       and should pass signal to the waits it starts.
// maxWait (milliseconds, default 15000, per call or per state) bounds each cell's
// readiness: when it expires, the wait is aborted and the cell records met: false.
// The helper never passes a timeout to Playwright, so the config's actionTimeout
// still applies. Under @playwright/test, run capture in a dedicated ui-review
// project whose timeout covers every cell times (maxWait + 5000 ms).
// runA11y(page) is optional: it runs in each ready cell after the screenshot and
// before cleanup, and returns { violations: [{ id, impact, help, nodes }] }. Only
// the id, impact, short help and node count are recorded. The helper never imports
// an accessibility engine; the project passes its own, for example:
//   import { AxeBuilder } from "@axe-core/playwright";
//   const runA11y = (page) => new AxeBuilder({ page }).analyze();
// Options: theme({ page, scheme }) switches the product's real theme toggle;
// readScheme(page) reports the scheme the page shows. Without them, the system
// color scheme is emulated and read back through matchMedia.

import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export const DEFAULT_VIEWPORTS = [[390, 844], [768, 1024], [1440, 900]];
const SLUG = /^[a-z0-9][a-z0-9-]*$/;
const TEXT_LIMIT = 200;
const CONTROLS = "a[href], button, input, select, textarea, summary, [role=button], [role=link], [tabindex]";

function short(text) {
  const flat = String(text).replace(/\s+/g, " ").trim();
  return flat.length <= TEXT_LIMIT ? flat : `${flat.slice(0, TEXT_LIMIT - 3)}...`;
}

// Keep only origin and path: query strings and fragments can carry tokens or personal data.
function safeUrl(raw) {
  try {
    const url = new URL(raw);
    return url.protocol === "data:" ? "data: URL" : `${url.origin}${url.pathname}`;
  } catch {
    return "unparsable URL";
  }
}

// Register named handlers so detach() removes exactly what this capture added.
function attachDiagnostics(page) {
  const sink = { consoleErrors: [], pageErrors: [], failed: [] };
  const handlers = {
    console: (message) => {
      if (message.type() === "error") sink.consoleErrors.push(short(message.text()));
    },
    pageerror: (error) => sink.pageErrors.push(short(error?.message ?? error)),
    requestfailed: (request) => {
      const type = request.resourceType();
      if (type === "image" || type === "font") {
        sink.failed.push({ type, url: safeUrl(request.url()), reason: short(request.failure()?.errorText ?? "failed") });
      }
    },
    response: (response) => {
      const type = response.request().resourceType();
      if ((type === "image" || type === "font") && response.status() >= 400) {
        sink.failed.push({ type, url: safeUrl(response.url()), reason: `HTTP ${response.status()}` });
      }
    },
  };
  for (const [event, handler] of Object.entries(handlers)) page.on(event, handler);
  const detach = () => {
    for (const [event, handler] of Object.entries(handlers)) page.off(event, handler);
  };
  return { sink, detach };
}

function isLocator(ready) {
  return ready !== null && typeof ready === "object" && typeof ready.waitFor === "function";
}

function readyLabel(ready) {
  if (typeof ready === "string") return ready;
  if (isLocator(ready)) {
    const text = String(ready);
    return text === "[object Object]" ? "locator" : short(text);
  }
  if (typeof ready === "function") return ready.name || "custom readiness callback";
  return "undeclared";
}

async function waitReady(page, ready, maxWait) {
  const signal = readyLabel(ready);
  const controller = new AbortController();
  let wait;
  if (typeof ready === "string") {
    wait = () => page.locator(ready).first().waitFor({ state: "visible", signal: controller.signal });
  } else if (isLocator(ready)) {
    wait = () => ready.waitFor({ state: "visible", signal: controller.signal });
  } else if (typeof ready === "function") {
    wait = () => ready(page, { signal: controller.signal });
  } else {
    return { signal, met: false, error: "no readiness signal declared" };
  }
  let timer;
  const expired = new Promise((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(false);
    }, maxWait);
  });
  const observed = Promise.resolve()
    .then(wait)
    .then(() => page.evaluate(() => document.fonts.ready.then(() => undefined)))
    .then(() => true);
  observed.catch(() => {}); // after an abort, the late rejection is expected and ignored
  try {
    if (await Promise.race([observed, expired])) return { signal, met: true };
    return { signal, met: false, error: `readiness not observed within maxWait ${maxWait}ms` };
  } catch (error) {
    return { signal, met: false, error: short(error?.message ?? error) };
  } finally {
    clearTimeout(timer);
  }
}

async function scanA11y(runA11y, page) {
  try {
    const result = await runA11y(page);
    const violations = Array.isArray(result?.violations) ? result.violations : [];
    return {
      status: "ran",
      violations: violations.map((violation) => ({
        id: short(violation?.id ?? "unknown"),
        impact: violation?.impact ?? null,
        help: short(violation?.help ?? ""),
        nodes: Array.isArray(violation?.nodes) ? violation.nodes.length : 0,
      })),
    };
  } catch (error) {
    return { status: "error", error: short(error?.message ?? error), violations: [] };
  }
}

async function measure(page, selector) {
  return page.evaluate((controls) => {
    const root = document.documentElement;
    const clientWidth = root.clientWidth;
    const clipped = (element) => {
      for (let node = element.parentElement; node && node !== document.body && node !== root; node = node.parentElement) {
        if (getComputedStyle(node).overflowX !== "visible") return true;
      }
      return false;
    };
    const describe = (element) => {
      const name = (element.getAttribute("aria-label") || element.textContent || element.getAttribute("name") || "").trim();
      return `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ""}${name ? ` "${name.slice(0, 40)}"` : ""}`;
    };
    const outOfBounds = [];
    for (const element of document.querySelectorAll(controls)) {
      const box = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      if (box.width === 0 || box.height === 0 || style.visibility === "hidden" || style.display === "none") continue;
      // Below-fold content scrolls vertically by design; only horizontal escape is suspicious.
      if ((box.left < -1 || box.right > clientWidth + 1) && !clipped(element)) {
        outOfBounds.push({ control: describe(element), left: Math.round(box.left), right: Math.round(box.right) });
      }
    }
    const brokenImages = [...document.images]
      .filter((image) => image.complete && image.naturalWidth === 0 && image.currentSrc)
      .map((image) => image.currentSrc);
    const brokenFonts = [...document.fonts].filter((font) => font.status === "error").map((font) => font.family);
    const unsizedImages = [...document.images]
      .filter((image) => !(image.hasAttribute("width") && image.hasAttribute("height")))
      .map((image) => image.currentSrc || image.src);
    return {
      overflow: { scroll_width: root.scrollWidth, client_width: clientWidth },
      width: window.innerWidth,
      outOfBounds,
      brokenImages,
      brokenFonts,
      unsizedImages,
    };
  }, selector);
}

function cellsFor(expected, view) {
  const entry = expected?.views?.find((candidate) => candidate.view === view);
  if (!entry) throw new Error(`view ${view} is not declared in the expected matrix`);
  if (!SLUG.test(view)) throw new Error(`view ${view} is not a lowercase slug`);
  return { states: entry.states, schemes: entry.schemes, viewports: entry.viewports ?? DEFAULT_VIEWPORTS };
}

/**
 * @typedef {import("@playwright/test").Page} Page
 * @typedef {{ view: string, states: string[], schemes: string[], viewports?: number[][], allowed_console_errors?: Record<string, string[]> }} ReviewView
 * @typedef {{ run_id: string, views: ReviewView[] }} ReviewMatrix
 * @typedef {{ page: Page, state: string, width: number, height: number, scheme: string }} ReviewCell
 * @typedef {string | import("@playwright/test").Locator | ((page: Page, options: { signal: AbortSignal }) => Promise<void>)} ReviewReady
 * @typedef {{ setup: (cell: ReviewCell) => unknown, ready: ReviewReady, maxWait?: number }} ReviewState
 * @param {{
 *   page: Page, expected: ReviewMatrix, view: string, root: string, states: Record<string, ReviewState>,
 *   theme?: (options: { page: Page, scheme: string }) => Promise<void>,
 *   readScheme?: (page: Page) => Promise<string>,
 *   runA11y?: (page: Page) => Promise<unknown>,
 *   maxWait?: number,
 * }} options
 */
export async function captureUiReview({
  page, expected, view, root, states, theme, readScheme, runA11y, maxWait = 15000,
}) {
  const runId = expected?.run_id;
  if (!runId) throw new Error("the expected matrix needs a run_id");
  const matrix = cellsFor(expected, view);
  const { sink, detach } = attachDiagnostics(page); // before any navigation
  const records = [];
  try {
    for (const state of matrix.states) {
      const spec = states[state];
      if (!spec) {
        console.warn(`capture_ui_review: no setup for state ${state}; it stays missing evidence`);
        continue;
      }
      for (const [width, height] of matrix.viewports) {
        for (const scheme of matrix.schemes) {
          sink.consoleErrors.length = 0;
          sink.pageErrors.length = 0;
          sink.failed.length = 0;
          await page.setViewportSize({ width, height });
          await page.emulateMedia({ colorScheme: scheme });
          let cleanup;
          let ready;
          try {
            cleanup = await spec.setup({ page, state, width, height, scheme });
            if (theme) await theme({ page, scheme });
            ready = await waitReady(page, spec.ready, spec.maxWait ?? maxWait);
          } catch (error) {
            ready = { signal: readyLabel(spec.ready), met: false, error: short(error?.message ?? error) };
          }
          const path = `${view}/${state}/${width}-${scheme}.png`;
          const file = join(root, ...path.split("/"));
          await mkdir(dirname(file), { recursive: true });
          const image = await page.screenshot({ path: file, fullPage: true });
          const observed = await measure(page, CONTROLS);
          const shown = readScheme
            ? await readScheme(page)
            : await page.evaluate(() => (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
          const a11y = runA11y && ready.met ? await scanA11y(runA11y, page) : { status: "skipped", violations: [] };
          if (typeof cleanup === "function") await cleanup();
          const failed = [
            ...sink.failed,
            ...observed.brokenImages.map((url) => ({ type: "image", url: safeUrl(url), reason: "not decoded" })),
            ...observed.brokenFonts.map((family) => ({ type: "font", url: short(family), reason: "font failed to load" })),
          ];
          records.push({
            run_id: runId,
            view,
            state,
            viewport: { width, height },
            scheme,
            path,
            sha256: createHash("sha256").update(image).digest("hex"),
            ready,
            observed: { scheme: shown, width: observed.width },
            overflow: observed.overflow,
            failed_resources: failed.filter(
              (item, index) => failed.findIndex((other) => other.type === item.type && other.url === item.url) === index,
            ),
            out_of_bounds: observed.outOfBounds,
            images_without_dimensions: {
              count: observed.unsizedImages.length,
              examples: observed.unsizedImages.slice(0, 10).map(safeUrl),
            },
            page_errors: [...sink.pageErrors],
            browser_errors: [...sink.consoleErrors],
            a11y,
          });
        }
      }
    }
  } finally {
    detach();
  }
  return records;
}

export async function writeObserved({ file, runId, records }) {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify({ run_id: runId, records }, null, 2)}\n`, "utf8");
}
