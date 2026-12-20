// @vitest-environment node

import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, expect, it } from "vitest";

const cli = fileURLToPath(new URL("./check-schema-drift.mjs", import.meta.url));
const modules = fileURLToPath(new URL("../node_modules", import.meta.url));
const generator = join(modules, "drizzle-kit", "bin.cjs");
const imports = 'import { pgTable, text } from "drizzle-orm/pg-core";\n';
const member = 'export const member = pgTable("member", { name: text("name") });\n';

let workspace: string;

// Fixtures live outside the repository, so NODE_PATH lets their schemas resolve drizzle-orm.
// No database setting is passed: the check must work without credentials.
function run(cwd: string, ...arguments_: string[]) {
  const { PATH, SystemRoot, TEMP, TMP } = process.env;
  const result = spawnSync(process.execPath, arguments_, {
    cwd,
    encoding: "utf8",
    env: { NODE_ENV: "test", NODE_PATH: modules, PATH, SystemRoot, TEMP, TMP },
    stdio: ["ignore", "pipe", "pipe"],
  });
  expect(result.error).toBeUndefined();
  return result;
}

function writeSchema(project: string, content: string) {
  mkdirSync(join(project, "src", "db"), { recursive: true });
  writeFileSync(join(project, "src", "db", "schema.ts"), content);
}

function readMigrations(project: string) {
  const directory = join(project, "drizzle");
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()
    .map((path) => [path, readFileSync(path, "utf8")]);
}

/** Checks a schema against the migration of the baseline `member` table. */
function checkSchema(name: string, schema: string) {
  const project = join(workspace, name);
  cpSync(join(workspace, "baseline"), project, { recursive: true });
  writeSchema(project, schema);
  const before = readMigrations(project);

  const result = run(project, cli);

  expect(readMigrations(project)).toEqual(before);
  expect(readFileSync(join(project, "src", "db", "schema.ts"), "utf8")).toBe(schema);
  expect(readdirSync(join(project, "node_modules", ".cache"))).toEqual([]);
  return result;
}

beforeAll(() => {
  workspace = mkdtempSync(join(tmpdir(), "sgta-schema-drift-"));
  const baseline = join(workspace, "baseline");
  writeSchema(baseline, imports + member);
  const result = run(
    baseline,
    generator,
    "generate",
    "--dialect=postgresql",
    "--schema=./src/db/schema.ts",
    "--out=drizzle",
  );
  expect(readMigrations(baseline), result.stdout + result.stderr).toHaveLength(3);
});

afterAll(() => {
  rmSync(workspace, { recursive: true, force: true });
});

it("accepts a schema that matches the committed migrations", () => {
  const result = checkSchema("unchanged", imports + member);

  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain("Schema drift check passed.");
});

it("rejects an added table and prints the missing migration", () => {
  const result = checkSchema(
    "added-table",
    `${imports}${member}export const team = pgTable("team", { name: text("name") });\n`,
  );

  expect(result.status).toBe(1);
  expect(result.stderr).toMatch(/added: 0001_\w+\.sql/);
  expect(result.stderr).toContain('CREATE TABLE "team"');
  expect(result.stderr).toContain("changed: meta/_journal.json");
});

it("rejects a table rename that needs an interactive answer", () => {
  const result = checkSchema("renamed-table", imports + member.replace('"member"', '"person"'));

  expect(result.status).toBe(1);
  expect(result.stderr).toContain("Interactive prompts require a TTY terminal");
});

it("rejects a schema with an unresolved import", () => {
  const result = checkSchema(
    "unresolved-import",
    `${imports}import { label } from "./missing-module";\n${member}export const name = label;\n`,
  );

  expect(result.status).toBe(1);
  expect(result.stderr).toContain("missing-module");
});
