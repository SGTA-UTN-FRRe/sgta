# SGTA — Testing

> Test strategy, layers, data, and how to run the project's checks.

## Strategy

SGTA uses unit/component tests for local behavior, PostgreSQL integration tests
for persistence and transaction boundaries, and Playwright for critical browser
journeys through the built application. Each layer uses deterministic test data;
no suite uses production credentials or writes to production services.
Coverage is diagnostic and has no enforced percentage threshold in
[`vitest.config.ts`](../vitest.config.ts); use it to find
unexamined behavior rather than as a release target.

## Test layers

| Layer | Purpose | Tool and location |
| --- | --- | --- |
| Unit and component | Validate feature logic, UI states, input rules, and authorization helpers without PostgreSQL. | Vitest and Testing Library; co-located under `src/` and selected CLI smoke coverage under `scripts/`. |
| Integration | Verify PostgreSQL schema, migrations, transactions, feature services, and API authorization. | Vitest with `tests/integration/`, one file per domain, and `vitest.integration.config.ts`. |
| E2E | Exercise protected routes and Admin/Tutor workflows through the running Next.js application. | Playwright with `tests/e2e/`. |
| Production build | Check that the deployable Next.js application compiles. | `corepack pnpm build`. |

## Test data and dependencies

Integration and authenticated E2E suites use Testcontainers to start isolated
PostgreSQL databases. Integration tests apply the committed migrations twice to
check rerunnability. Containers use available host ports and are removed after
the suite. Docker is required locally for both boundaries.

Each integration file starts its own container, and files run one at a time.
Add a scenario to the file that owns its domain; `foundation.integration.test.ts`
holds only migration and relational constraint cases. Domain files reset the
database before each test and share seeds through `tests/integration/fixtures.ts`.
Files that call routes or authorization helpers also use
`tests/integration/auth-mocks.ts`.

The [populated-upgrade scenarios](../tests/integration/migration-upgrade.integration.test.ts) each apply migrations up to a past schema, seed synthetic history, then apply the full set twice in a separate disposable database.
The first starts at 0010 and verifies preserved balances, movements, activities, categories, audits, planning records, and reversal through the current hour service.
The second starts at 0016 with an open and a closed cycle. It verifies that every cycle-scoped row keeps its dates and cycle, that scholarship references are backfilled once, and that the current Tutor, coverage, schedule, hour, and Tutor self-service services read the active period while keeping the closed cycle read-only.
Cleanup removes the temporary database and migration folder; operational connections and the shared integration database are untouched.

Fixtures are deterministic and synthetic. The E2E web-server wrapper seeds its
database and sessions, then serves the built application with `next start`.
Unit/component tests do not require PostgreSQL or Docker.

E2E server and browser contexts use the fixed business instant
`2027-01-04T15:00:00.000Z`, a Monday inside the seeded regular plan and before its
seeded special plan, so default schedule and movement dates land on seeded data.
Seeded authentication session expiry continues to use the real wall clock.

Before starting fixtures or containers, the E2E server requires the production
build marker at `.next/BUILD_ID`. The application receives only allowlisted host
environment values plus explicit E2E configuration; host database URLs and
credentials are not passed through.

## Run tests

Install dependencies from the lockfile, then run the local command that mirrors
the required CI checks:

```bash
corepack pnpm install --frozen-lockfile
corepack pnpm verify
```

The command runs template validation, lint, type checking, the migration checks,
unit/component tests, PostgreSQL integration tests, the production build, and browser
tests in sequence. Run the individual package scripts when diagnosing a single gate.

Run template validation independently with `corepack pnpm check:templates`.
The dependency-free Node CLI scans Git-tracked working-tree files for unfilled
FILL/OPTIONAL markers, OPTIONAL drafting lines, template title lines (including HTML comments), and template status. It excludes
`.agents/`, `.claude/`, and paths matching `*.template.*`. Ignored `local-docs/`
and untracked files are outside the scan; binary matches retain Git's default
handling. Git invocation errors fail the check. Local verify and CI Quality
use this same command, with CI running it before dependency installation.

Build before E2E because the web-server wrapper starts the production build.
Install Playwright Chromium once when it is not available locally:

```bash
corepack pnpm exec playwright install chromium
```

### Migration checks

Three checks cover different migration failures. The first two need neither a
database nor credentials:

| Check | What it detects |
| --- | --- |
| `corepack pnpm db:check` | Inconsistent migration history: conflicting or malformed committed snapshots. |
| `corepack pnpm db:drift` | Pending schema generation: a change in `src/db/schema.ts` without a committed migration. |
| [Populated-upgrade scenario](../tests/integration/migration-upgrade.integration.test.ts) | Migrations that fail or lose data when applied to a populated PostgreSQL database. |

`db:drift` runs the locked generator against a temporary copy of `drizzle/` in
`node_modules/.cache/` and never writes to the committed migrations. It passes only
when the generator exits successfully, reports no schema changes, and leaves the copy
unchanged; any other result fails and prints the generator output. For an
intended change, run `corepack pnpm db:generate` and review the migration.

## End-to-end verification

The browser suite covers public login and protected-route redirects, responsive Admin
pages and navigation, Tutor owner-scoped reads, schedule plan switching, assignment
editing, week copy and image export, and individual and group hour movements, a lost
response, reversal, and credit reset. It runs with one worker in the single
`chromium` project of [`playwright.config.ts`](../playwright.config.ts) because
authenticated journeys share a mutable database. Accessibility scenarios scan
supported Admin and Tutor layouts and representative states.

The E2E server creates its own PostgreSQL container, Better Auth sessions, and
synthetic records. It does not use `TEST_DATABASE_URL` or production Google
credentials.

The copy and export scenario in
[`admin-scheduling-journey.spec.ts`](../tests/e2e/admin-scheduling-journey.spec.ts)
copies the regular plan into one week, changes an assignment of the copy, and
reloads. It verifies that the original plan, hour balances, and movements stay
unchanged, that a week with another special plan is rejected, and that the exported
PNG changes with the edit and is byte-identical after the reload. Anonymous and
Tutor requests for the image are denied.

The hours scenarios in
[`admin-hours-journey.spec.ts`](../tests/e2e/admin-hours-journey.spec.ts) read every
balance again after a reload:

- **Lost response.** The server stores a movement but the browser never receives the
  answer. The dialog says that the result could not be confirmed, and submitting the
  same draft again leaves one movement.
- **Reversal.** Reversing a movement restores the balance and keeps the original in the
  history as reversed.
- **Reset.** A credit reset leaves the positive balances at zero and an existing debt
  unchanged. Reversing each reset movement restores its balance. This scenario runs last
  in its file because it offsets every seeded balance before restoring it.

[`hours.integration.test.ts`](../tests/integration/hours.integration.test.ts) covers what
a browser cannot show reliably: repeated and competing submissions, resets that compete
with a credit or a reversal, denied requests, and rollback when the audit fails.

### Manual demonstrations

These walkthroughs need Docker, port 3000, and only the synthetic
[screenshot seed](#screenshots). Build and start the disposable demo server:

```bash
corepack pnpm install --frozen-lockfile
corepack pnpm build
corepack pnpm exec tsx tests/screenshots/web-server.ts
```

Google sign-in is not available on this server. When it reports `Ready`, open
<http://localhost:3000/login> and run this in the browser console to use the seeded
Admin session. The value is signed with the test-only secret, works only on this
server, and expires one hour after the server starts:

```js
document.cookie = "better-auth.session_token=demo-admin-session-token.6dyYKkCHxTG1Cu3ydWFQfcnedGaWlMpdAicMRK9I0Ms=";
```

Stop the server with `Ctrl+C`. Its database is discarded, so the next start begins
from the same seed.

#### Weekly calendar

1. **Copy.** Open <http://localhost:3000/admin/schedules>. With `Horario regular 2026`
   selected, choose `Copiar semana` and confirm the suggested week,
   `Semana del 21/09/2026`. The copy becomes the selected plan.
2. **Edit.** Open Lucía's Monday assignment, set `Fin` to `10:30` and `Modalidad` to
   `Virtual`, and choose `Guardar asignación`.
3. **Reload.** The page returns to the regular plan, which is the one in effect on
   the server's fixed date; Lucía's Monday assignment there still ends at 12:00.
   Select `Semana del 21/09/2026` to see the saved change.
4. **Export.** Choose `Exportar imagen`, then `Descargar`. The file
   `horario-2026-09-21.png` shows Lucía on `LUN 21/09` at `08:00–10:30` with
   `ISI · Virtual`.

#### Hour adjustments

The balances below are those of a freshly started server.

1. **Adjust one Tutor.** Open <http://localhost:3000/admin/hours> and choose `Ajustar`
   on the row of Acosta, Martín. Keep `Crédito` and `1 h`, select the category
   `Guardia de tutoría`, and choose `Registrar movimientos`. The balance changes from
   `0 min` to `+1 h`.
2. **Adjust a group.** Choose `Registrar movimiento`. Select `Débito`, the category
   `Guardia de tutoría`, `30 min`, and the Tutors Quiroga, Tomás and Romero, Valentina.
   Check the summary and choose `Registrar movimientos`. The balances change to `−4 h`
   and `−2 h 30 min`.
3. **Reverse.** Choose `Ver movimientos` in the header. On the `+1 h` movement of
   Acosta, Martín, choose `Revertir movimiento` and `Confirmar reversión`. The original
   stays in the history as `Revertido`, and Horas shows `0 min` again.
4. **Reset.** In Horas, choose `Reiniciar créditos` and the category
   `Guardia de tutoría`. The dialog lists five Tutors and `Total a compensar: 16 h 30 min.`
   After `Confirmar reinicio` those five read `0 min`, the two debts keep their amount,
   and the action disappears.
5. **Compare the week.** `Semana` reads `8 h de 10 h` for Acosta, Martín and
   `Sin obligación cargada` for Medina, Florencia. In Tutores, edit Acosta, Martín, set
   `Horas semanales obligatorias (opcional)` to `8`, and choose `Guardar cambios`. Horas
   now reads `8 h de 8 h`, and the balance is still `0 min`.

### Reliability

Browser specs import `test` from [`tests/e2e/fixtures.ts`](../tests/e2e/fixtures.ts).
The fixture waits for `html[data-hydrated="true"]` after `page.goto` and
`page.reload` return an HTML response. The root layout's
[`HydrationMarker`](../src/shared/hydration-marker.tsx) sets this attribute in a
client effect. After a click or keyboard action triggers a full-document
navigation, assert the destination URL or heading and call `waitForHydration`
before interacting with the new document.

Timeouts are shared budgets rather than per-test or per-wait overrides:

| Configuration | Budget |
| --- | --- |
| `playwright.config.ts` | Test: 60 s; assertion: 15 s; action: 10 s; navigation: 30 s; web-server startup: 120 s; global run: 10 min. |
| `playwright.screenshots.config.ts` | Review capture test: 120 s; other budgets come from `playwright.config.ts`. |
| `vitest.config.ts` | Unit/component test: 15 s; at most half the logical cores run test workers, so CPU-bound cold starts (jsdom, ESLint, `drizzle-kit`) stay within budget. |
| `vitest.integration.config.ts` | Integration test: 60 s; hook: 120 s. |
| `src/test/setup.ts` | Testing Library async utilities: 5 s. |

Playwright retries a failed test once in CI and does not retry locally. Vitest
does not retry tests. CI rejects focused browser tests and retains traces from
failed attempts. A browser test that passes only on retry is reported as flaky:
the workflow adds a warning annotation and a job-summary entry without failing
the job. Treat that warning as a defect and fix its cause with `write-tests`.

ESLint requires the hydration fixture's `test` import in browser tests and blocks
fixed-duration waits, `test.setTimeout`, `timeout` options on `expect` assertions, and
focused `test.only` or `describe.only` calls. Component and script tests cannot set a
third timeout argument on `it` or `test`, or override `waitFor` and
`waitForElementToBeRemoved` timeouts. Fix the cause when a test reaches its
budget; do not raise a local timeout to hide the failure.

## CI and quality gates

`.github/workflows/ci.yml` runs for pull requests targeting `main` and on manual
dispatch. It does not rerun after merge because the `Protect main` ruleset
requires branches to be up to date with `main` before their required `CI Gate`
check can permit a merge. Only pull-request runs cancel an earlier run for the
same concurrency group.

| Gate | Checks |
| --- | --- |
| `Quality` | Template validation, ESLint, strict TypeScript validation, migration history, and pending schema generation. |
| `Tests` | Unit and component suite. |
| `Integration` | Isolated PostgreSQL/Testcontainers suite. |
| `E2E` | The only production build, followed by Playwright against it. A failed build fails this gate. |
| `CI Gate` | Aggregate result that fails if any required upstream job fails, is cancelled, or is skipped. |

The workflow has no separate `Contract` or `Docker` gate. Docker is an execution
prerequisite for database-backed suites. The repository's final aggregate check
is `CI Gate`. The [workflow](../.github/workflows/ci.yml) uploads
`playwright-report/` and `test-results/` as `e2e-artifacts` on any non-cancelled
E2E run, with seven-day retention. Its JSON report supplies flaky-test warning
annotations and job-summary entries; Playwright retains traces on failure.

## Screenshots

Screenshot commands use a separate synthetic Spanish demo seed in a disposable
PostgreSQL database. The application and browser share the fixed instant
`2026-09-16T15:00:00.000Z` (12:00 in Argentina); record IDs and displayed timestamps
are deterministic. Demo accounts use `@example.test` addresses. Authentication
sessions expire relative to the real clock so captures remain usable later.

Build first with `corepack pnpm build`. Docker and Playwright Chromium are required,
as for E2E. Both commands reuse the E2E production server lifecycle, migration
checks, environment allowlist, hydration fixture, and execution budgets:

```bash
corepack pnpm screenshots:review
corepack pnpm screenshots
```

`screenshots:review` captures all 12 views in
[`tests/screenshots/routes.ts`](../tests/screenshots/routes.ts) at 390×844,
768×1024, and 1440×900 in light mode with reduced motion. It writes 36 full-page
PNGs to `local-docs/tmp/ui-review/<slug>/populated/<width>-light.png`, with the
declared matrix in `expected.json` and the recorded results, including an axe
accessibility scan, in `observed.json`. The command fails when a view does not
become ready. Select a view with `corepack pnpm screenshots:review --grep schedules`.

Page overflow, console errors, broken resources, and accessibility violations are
recorded without failing the command. To reject them, run the checker from the
optional `build-ui` skill, then open the captures for visual review:

```bash
python .agents/skills/build-ui/scripts/check_ui_review.py --expected local-docs/tmp/ui-review/expected.json --observed local-docs/tmp/ui-review/observed.json --root local-docs/tmp/ui-review
```

`screenshots` writes five 1440×900 viewport images to `docs/screenshots/`:
`login.png`, `admin-overview.png`, `schedules.png`, `hours.png`, and
`tutor-summary.png`. These images are committed and displayed in README; regenerate
them when a listed view changes. No pixel comparison runs in CI because
font rasterization differs between machines. On the same machine, compare SHA-256
hashes from consecutive review runs to check reproducibility.

Before repeating a database-backed command, allow its disposable containers to
finish shutting down. On Windows, Playwright stops the server process tree and
Testcontainers completes cleanup asynchronously. Starting another run during
that cleanup can reuse a retiring Ryuk container and lose the new database.
With no other Testcontainers run active, `docker ps --filter
label=org.testcontainers.ryuk=true` shows whether that cleanup is still pending.

## Related documentation

- [Development setup](DEVELOPMENT.md)
- [Deployment](DEPLOYMENT.md)
- [Architecture](ARCHITECTURE.md)
