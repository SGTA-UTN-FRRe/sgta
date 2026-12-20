# SGTA — Development

> Local setup, environment, and developer workflow.

## Requirements

| Tool | Version | Source |
| --- | --- | --- |
| Node.js | `>=22.0.0 <25` (Node.js 22 LTS) | `package.json` |
| Corepack and pnpm | pnpm `11.24.0` | `package.json` `packageManager` field |
| PostgreSQL | Required for persisted application and auth flows | `DATABASE_URL` in `.env.example` |
| Docker | Required for Testcontainers integration and authenticated E2E suites | `vitest.integration.config.ts`, `tests/e2e/web-server.ts` |

## Setup

```bash
corepack pnpm install --frozen-lockfile
cp .env.example .env.local
```

Edit `.env.local` with local values before migrating the database or using
protected flows. Keep secrets in that ignored file; never commit them.

## Local environment

| Variable | Required locally | Default | Purpose |
| --- | :---: | --- | --- |
| `NODE_ENV` | No | `development` | Runtime mode; `production` requires the database, Better Auth, and Google OAuth settings. |
| `DATABASE_URL` | For database-backed flows | None | PostgreSQL connection for the application and operator commands. |
| `BETTER_AUTH_URL` | For sign-in | `http://localhost:3000` in `.env.example` | Base URL for Better Auth. |
| `BETTER_AUTH_SECRET` | For sign-in | None | Server-only signing/encryption secret; use at least 32 characters. |
| `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` | For real Google sign-in | None | Configure both values together. |
| `GOOGLE_HOSTED_DOMAIN` | No | None | Optional Google Workspace domain restriction. |
| `GOOGLE_SHEETS_SPREADSHEET_ID` | No | None | Source spreadsheet for read-only consultation imports. |
| `GOOGLE_SHEETS_RANGE` | No | None | Source range, including the header row. |
| `GOOGLE_SHEETS_SERVICE_ACCOUNT_EMAIL` | No | None | Service account with read access to the source. |
| `GOOGLE_SHEETS_PRIVATE_KEY` | No | None | Server-only key for that service account. |
| `GOOGLE_SHEETS_HEADER_MAP` | No | None | JSON mapping to the exact source column headers. |
| `TEST_DATABASE_URL` | No | None | Optional manual test target; integration and E2E suites create isolated databases. |

Set the five `GOOGLE_SHEETS_*` variables together; leave all of them empty to disable imports.

Do not expose server settings through `NEXT_PUBLIC_*`. The public login shell
can be inspected without production credentials; protected flows require a
database and valid authentication configuration.

## Run locally

Create the local schema and first Admin, then start the application:

```bash
corepack pnpm db:check
corepack pnpm db:migrate
corepack pnpm auth:bootstrap-admin -- --email=admin@example.com --name="SGTA Admin"
corepack pnpm dev
```

Open [http://localhost:3000](http://localhost:3000). An anonymous visit redirects to `/login`, which shows `Continuar con Google`. The bootstrap command
creates or updates one enabled Admin; it is an operator command, not public
sign-up.

## Design preview

While running `corepack pnpm dev`, open `/design-preview` to inspect the design
tokens, primitives, application shell, and shared product patterns. The interactive
examples cover career visibility, search and filters, responsive tables, field
feedback, confirmation and pending states, and route loading and errors.
The route returns 404 in a production build.

## UI lint rules

Raw `button`, `input`, `select`, `textarea`, and `dialog` elements in TSX views
trigger ESLint errors. Compose primitives from `src/components/ui/` instead.
The primitive directory and `*.test.ts` and `*.test.tsx` files are exempt from
these UI restrictions.

Arbitrary color, radius, shadow, font, type-size, line-height, tracking, and
layering utilities also trigger errors outside `src/components/ui/`. Use
registered design tokens instead. Arbitrary layout values such as
`grid-cols-[1fr_auto]`, `min-w-[40rem]`, and `w-[40rem]`, along with state
variants such as `data-[state=open]:`, remain allowed.

Raw color literals in JSX `style` attributes also trigger errors outside
`src/components/ui/`; use `var(--...)` with a registered token.

## Commands

Run `corepack pnpm verify` before reporting runtime work as done; it mirrors `CI Gate` and exits with status 0 when every check passes.

The complete command list is maintained in [AGENTS.md](../AGENTS.md#commands).
Test boundaries and CI behavior are documented in [Testing](TESTING.md).

| Operator command | Notes |
| --- | --- |
| `corepack pnpm auth:bootstrap-admin` | Creates or updates one enabled Admin; supply `-- --email=admin@example.com --name="SGTA Admin"` and the intended database connection. |
| `corepack pnpm data:import` | Dry-run by default; writes require `--apply --yes` and an enabled Admin in the target database. |
| `corepack pnpm data:verify` | Read-only reconciliation; `--expected=<path>` supplies private aggregate expectations. |

## Agent tooling

Skills are optional personal tooling; build and test commands do not require them.
Use the [engineering playbook skills](https://github.com/acevedo-daniel/engineering-playbook/tree/main/.agents/skills).
Follow its [installation instructions](https://github.com/acevedo-daniel/engineering-playbook#install-and-sync)
at user scope: `~/.agents/skills/` for Codex and `~/.claude/skills/` for Claude Code.
Project-local copies in `.agents/skills/` and `.claude/skills/` also work; Git ignores both.
The playbook owns installation and workflow procedures; refresh skills as it evolves.

## Database workflow

Use the committed migrations to bring a database to the current schema. For a
schema change, generate a migration with `corepack pnpm db:generate`, review the
generated SQL, and run `corepack pnpm db:check` before applying it with
`corepack pnpm db:migrate`. `corepack pnpm db:drift` fails when `src/db/schema.ts` has changes without a committed migration. Migration commands that write require a valid
`DATABASE_URL`; generated migrations are not edited by hand.

The initial-data importer defaults to dry-run. Inspect its diagnostics with
`corepack pnpm data:import` or `corepack pnpm data:import --dry-run` before writing
with `corepack pnpm data:import --apply --yes`. Writes require an explicit database
connection and an enabled Admin. Keep private registry input and aggregate
expectations outside tracked files. `corepack pnpm data:verify --expected=<path>`
compares a loaded package with the private expectations in a read-only transaction.

## Related documentation

- [Project scope](PROJECT.md)
- [Architecture](ARCHITECTURE.md)
- [Deployment](DEPLOYMENT.md)
- [Testing](TESTING.md)
