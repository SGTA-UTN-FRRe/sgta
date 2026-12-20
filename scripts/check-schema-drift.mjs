import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative } from "node:path";

// Same dialect and paths as drizzle.config.ts, passed as flags so no environment is loaded.
const DIALECT = "postgresql";
const SCHEMA = "./src/db/schema.ts";
const MIGRATIONS = "drizzle";

const root = process.cwd();
const generator = join(
  dirname(createRequire(import.meta.url).resolve("drizzle-kit")),
  "bin.cjs",
);

const toPosix = (path) => path.replaceAll("\\", "/");

function readFiles(directory) {
  return new Map(
    readdirSync(directory, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const path = join(entry.parentPath, entry.name);
        return [toPosix(relative(directory, path)), readFileSync(path)];
      }),
  );
}

function describeChanges(before, after) {
  const changes = [];
  for (const [path, content] of after) {
    const previous = before.get(path);
    if (!previous) {
      changes.push(`added: ${path}`);
      if (path.endsWith(".sql")) changes.push(content.toString("utf8"));
    } else if (!previous.equals(content)) {
      changes.push(`changed: ${path}`);
    }
  }
  for (const path of before.keys()) {
    if (!after.has(path)) changes.push(`removed: ${path}`);
  }
  return changes;
}

function checkDrift(copy) {
  const migrations = join(root, MIGRATIONS);
  cpSync(migrations, copy, { recursive: true });

  const result = spawnSync(
    process.execPath,
    [
      generator,
      "generate",
      `--dialect=${DIALECT}`,
      `--schema=${SCHEMA}`,
      // The generator mishandles absolute Windows paths.
      `--out=${toPosix(relative(root, copy))}`,
    ],
    { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  const changes = describeChanges(readFiles(migrations), readFiles(copy));

  // The generator exits 0 on module errors and unanswered prompts, so its status is not enough.
  if (result.status === 0 && output.includes("No schema changes") && changes.length === 0) {
    return true;
  }

  console.error("Schema drift check failed: the committed migrations do not match the schema.");
  console.error(`Generator exit status: ${result.status ?? result.error?.message ?? result.signal}`);
  console.error(output.trim() || "The generator printed no output.");
  if (changes.length > 0) {
    console.error(`Generated migration differences:\n${changes.join("\n")}`);
  }
  console.error("For an intended schema change, run `corepack pnpm db:generate` and review the result.");
  return false;
}

const cache = join(root, "node_modules", ".cache");
mkdirSync(cache, { recursive: true });
const copy = mkdtempSync(join(cache, "schema-drift-"));
let matches = false;
try {
  matches = checkDrift(copy);
} finally {
  rmSync(copy, { recursive: true, force: true });
}

if (matches) {
  console.log("Schema drift check passed.");
} else {
  process.exitCode = 1;
}
