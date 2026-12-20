import { mkdir, readFile, writeFile } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "../e2e/fixtures";
import { prepareCapture } from "./capture";
import { captureUiReview, writeObserved } from "./capture-ui-review.mjs";
import { screenshotRoutes } from "./routes";

const root = "local-docs/tmp/ui-review";
const runId = process.env.UI_REVIEW_RUN_ID ?? "";

// Files left by an earlier run are ignored; a restarted worker continues the current run.
async function readRun(file: string) {
  try {
    const data = JSON.parse(await readFile(`${root}/${file}`, "utf8"));
    return data.run_id === runId ? data : undefined;
  } catch {
    return undefined;
  }
}

for (const route of screenshotRoutes) {
  test(`[${route.slug}] review`, async ({ context, page }) => {
    const entry = {
      view: route.slug,
      states: ["populated"],
      schemes: ["light"],
      // The browser logs the intended 404 response of this page.
      ...(route.slug === "not-found" && { allowed_console_errors: { populated: ["status of 404"] } }),
    };
    const expected = { run_id: runId, views: [...((await readRun("expected.json"))?.views ?? []), entry] };
    await mkdir(root, { recursive: true });
    await writeFile(`${root}/expected.json`, `${JSON.stringify(expected, null, 2)}\n`);

    const records = await captureUiReview({
      page,
      expected,
      view: route.slug,
      root,
      states: { populated: { setup: () => prepareCapture(context, page, route), ready: "h1" } },
      runA11y: (target) => new AxeBuilder({ page: target }).analyze(),
    });
    const previous = (await readRun("observed.json"))?.records ?? [];
    await writeObserved({ file: `${root}/observed.json`, runId, records: [...previous, ...records] });

    // The helper records setup errors instead of throwing them.
    expect(records.filter((record) => !record.ready.met)).toEqual([]);
  });
}
