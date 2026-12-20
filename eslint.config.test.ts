// @vitest-environment node

import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const eslint = new ESLint({ overrideConfigFile: "eslint.config.mjs" });
const rawInteractiveElements = `
export default function RawElements() {
  return (
    <>
      <button />
      <input />
      <select />
      <textarea />
      <dialog />
    </>
  );
}
`;
const rawElementMessage =
  "Compose a primitive from src/components/ui instead of a raw interactive element.";
const designValueMessage =
  "Use a registered design token instead of an arbitrary color, radius, shadow, font, type-size, tracking, or layering value.";
const arbitraryDesignClasses = [
  "text-[2.75rem]",
  "lg:leading-[1.08]",
  "tracking-[0.12em]",
  "bg-[#fff]",
  "rounded-[3px]",
  "shadow-[0_0_1px]",
  "font-[600]",
  "z-[70]",
  "z-50",
];

describe("raw interactive element restriction", () => {
  it("reports an error on each restricted element in a feature view", async () => {
    const [result] = await eslint.lintText(rawInteractiveElements, {
      filePath: "src/features/example/raw.tsx",
    });

    expect(result.errorCount).toBe(5);
    expect(result.warningCount).toBe(0);
    expect(result.messages.map((message) => message.message)).toEqual(
      Array.from({ length: 5 }, () => rawElementMessage),
    );
  });

  it("allows raw elements inside the UI primitive directory", async () => {
    const [result] = await eslint.lintText(rawInteractiveElements, {
      filePath: "src/components/ui/raw.tsx",
    });

    expect(result.messages).toEqual([]);
  });

  it("allows a page that composes the Button primitive", async () => {
    const [result] = await eslint.lintText(
      `import { Button } from "@/components/ui/button";

export default function ExamplePage() {
  return <Button>Guardar</Button>;
}`,
      { filePath: "src/features/example/page.tsx" },
    );

    expect(result.messages).toEqual([]);
  });
});

describe("arbitrary design value restriction", () => {
  it("reports errors in JSX className strings, cn arguments, and template literals", async () => {
    const sources = [
      `export function ClassNames() {\n  return <>${arbitraryDesignClasses
        .map((className) => `<div className="${className}" />`)
        .join("\n")}\n  </>;\n}`,
      `declare function cn(...classes: string[]): string;\nexport function classes() {\n  return cn(${arbitraryDesignClasses
        .map((className) => `"${className}"`)
        .join(", ")});\n}`,
      `export function classes() {\n  return [${arbitraryDesignClasses
        .map((className) => `\`${className}\``)
        .join(", ")}];\n}`,
    ];

    for (const source of sources) {
      const [result] = await eslint.lintText(source, {
        filePath: "src/features/example/design-values.tsx",
      });
      const designErrors = result.messages.filter(
        (message) => message.message === designValueMessage,
      );

      expect(designErrors).toHaveLength(arbitraryDesignClasses.length);
      expect(designErrors.map((message) => message.severity)).toEqual(
        Array.from({ length: arbitraryDesignClasses.length }, () => 2),
      );
    }
  });

  it("allows state variants, layout values, registered tokens, and primitives", async () => {
    const allowedClasses = [
      "data-[state=open]:bg-muted",
      "grid-cols-[1fr_auto]",
      "min-w-[40rem]",
      "z-overlay",
      "tracking-eyebrow",
    ];
    const source = `<div className="${allowedClasses.join(" ")}" />`;
    const [featureResult] = await eslint.lintText(source, {
      filePath: "src/features/example/example.tsx",
    });
    const [primitiveResult] = await eslint.lintText(
      `<div className="${arbitraryDesignClasses.join(" ")}" />`,
      { filePath: "src/components/ui/example.tsx" },
    );
    const [testResult] = await eslint.lintText(
      `<div className="${arbitraryDesignClasses.join(" ")}" />`,
      { filePath: "src/features/example/example.test.tsx" },
    );

    expect(featureResult.messages).toEqual([]);
    expect(primitiveResult.messages).toEqual([]);
    expect(testResult.messages).toEqual([]);
  });
});

describe("inline style raw color restriction", () => {
  const inlineStyleColorMessage =
    "Use a CSS custom property token (var(--...)) instead of a raw color value.";
  const rawColorValues = [
    "#fff",
    "#112233",
    "#112233cc",
    "rgb(255, 0, 0)",
    "rgba(255, 0, 0, 0.5)",
    "hsl(120, 100%, 50%)",
    "hsla(120, 100%, 50%, 0.5)",
    "oklch(0.6 0.2 250)",
  ];

  it.each(rawColorValues)("reports raw color literal %s in JSX style", async (color) => {
    const [result] = await eslint.lintText(
      `export function RawColor() {\n  return <div style={{ color: "${color}" }} />;\n}\n`,
      { filePath: "src/features/example/inline-styles.tsx" },
    );

    expect(result.errorCount).toBe(1);
    expect(result.warningCount).toBe(0);
    expect(result.messages[0].message).toBe(inlineStyleColorMessage);
    expect(result.messages[0].severity).toBe(2);
  });

  it("allows CSS custom property tokens and layout styles, and exempts primitives and tests", async () => {
    const allowedSource = `export function AllowedStyles() {\n  return <div style={{ color: "var(--primary)", height: "12rem", top: 16 }} />;\n}\n`;
    const exemptSource = `export function ExemptStyles() {\n  return <div style={{ color: "#fff", backgroundColor: "oklch(0.6 0.2 250)" }} />;\n}\n`;
    const [featureResult] = await eslint.lintText(allowedSource, {
      filePath: "src/features/example/inline-styles.tsx",
    });
    const [primitiveResult] = await eslint.lintText(exemptSource, {
      filePath: "src/components/ui/example.tsx",
    });
    const [testResult] = await eslint.lintText(exemptSource, {
      filePath: "src/features/example/example.test.tsx",
    });

    expect(featureResult.messages).toEqual([]);
    expect(primitiveResult.messages).toEqual([]);
    expect(testResult.messages).toEqual([]);
  });
});

describe("browser assertion timeout restriction", () => {
  const assertionTimeoutMessage = "Assertion budgets live in playwright.config.ts.";
  const lintSpec = async (source: string) => {
    const [result] = await eslint.lintText(
      `import { expect } from "@playwright/test";
import { test } from "./fixtures";

test("example", async ({ page }) => {
  const plan = page.getByRole("button");
  ${source}
});
`,
      { filePath: "tests/e2e/example.spec.ts" },
    );
    return result.messages.map((message) => message.message);
  };

  it.each([
    'await expect(plan).toHaveAttribute("aria-pressed", "true", { timeout: 15_000 });',
    'await expect(plan).toBeVisible({ "timeout": 15_000 });',
    "await expect(plan).not.toBeVisible({ timeout: 15_000 });",
    "await expect.soft(plan).toBeVisible({ timeout: 15_000 });",
    "await expect.soft(plan).not.toBeVisible({ timeout: 15_000 });",
    "await expect.poll(() => plan.count(), { timeout: 15_000 }).toBe(1);",
    "await expect(async () => plan.click()).toPass({ timeout: 15_000 });",
    "await expect.configure({ timeout: 15_000 })(plan).toBeVisible();",
  ])("reports %s", async (source) => {
    expect(await lintSpec(source)).toEqual([assertionTimeoutMessage]);
  });

  it.each([
    'await expect(plan).toHaveAttribute("aria-pressed", "true");',
    "await expect(plan).toBeVisible({ visible: false });",
    "await expect(plan).not.toBeVisible();",
  ])("allows %s", async (source) => {
    expect(await lintSpec(source)).toEqual([]);
  });
});
