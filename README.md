# SGTA · Sistema de Gestión de Tutorías

[![CI](https://github.com/SGTA-UTN-FRRe/sgta/actions/workflows/ci.yml/badge.svg)](https://github.com/SGTA-UTN-FRRe/sgta/actions/workflows/ci.yml)

> A workspace for the Tutorías team at UTN FRRe to manage schedules and tutor hours.

The presentation deployment requires a Google account enabled by an administrator.
See [Screenshots](#screenshots) for a preview.

SGTA supports Admin workflows for tutors, academic relationships and their
reference catalogs, schedules, and hour movements. Tutors get a protected,
read-only view of their own summary, schedule, and hours. Formal scholarship
certification and full production operations are not part of the current runtime.

**Status:** development is focused on the first calendar workflow: preparing,
changing, and sharing one week of schedules on the simplified core workspace. See
[Functional status](docs/PROJECT.md#functional-status) for what works today and the
[Development roadmap](docs/DEVELOPMENT-ROADMAP.md#current-focus) for the current focus.

## Key capabilities

- **Admin operations:** manage Tutors, academic relationships, schedule plans, and hour movements, with each reference catalog managed beside the workflow that uses it.
- **Tutor self-service:** view owner-scoped schedule, balance, and movement history.
- **Operational visibility:** review pending attention, schedule coverage, hour balances, movements, and activities.

## Screenshots

![Login page limiting access to enabled users, with Google sign-in as the only action](docs/screenshots/login.png)

![Admin overview showing negative balances and upcoming duties](docs/screenshots/admin-overview.png)

![Weekly schedule matrix with tutors color-coded by career and slots covered by one tutor marked](docs/screenshots/schedules.png)

![Hour balances by tutor, with status labels for tutors who are up to date or owe hours](docs/screenshots/hours.png)

![Tutor summary with the signed-in tutor's balance, next duty, subjects, career, and scholarship references](docs/screenshots/tutor-summary.png)

Regenerate with `corepack pnpm screenshots` after a production build.

## Engineering highlights

- **Server-side access control:** Better Auth identities are explicitly provisioned; protected routes and APIs enforce roles on the server.
- **Movement-derived balances:** hour totals derive from the signed movement ledger, and corrections remain traceable as reversal rows.
- **Bounded audit events:** administrative changes record validated metadata and actor context through the append-only audit boundary.
- **Isolated data checks:** PostgreSQL integration and authenticated browser suites use disposable Testcontainers databases and deterministic fixtures.

## Architecture

```text
Browser
  -> Next.js App Router and server authorization
       -> feature screens and services
            -> Drizzle / PostgreSQL
```

Routes compose feature-owned behavior. Authentication and persistence stay on
the server; see [Architecture](docs/ARCHITECTURE.md) for component and data
boundaries.

## Technology stack

- **Runtime:** Node.js 22 LTS (`>=22.0.0 <25`), Corepack, and pnpm 11.24.0.
- **Application:** Next.js 16 App Router, React 19, and TypeScript 5.
- **Interface:** Tailwind CSS 4 and local UI primitives.
- **Persistence and identity:** PostgreSQL, Drizzle ORM, and Better Auth with Google OAuth.
- **Verification:** Vitest, Testing Library, Testcontainers, and Playwright.

## Repository structure

| Path | Responsibility |
| --- | --- |
| `src/app/` | App Router routes, layouts, loading, and error boundaries. |
| `src/features/` | Admin, Tutor, scheduling, and hours workflows. |
| `src/auth/` and `src/db/` | Server-side identity, authorization, persistence, schema, and audit boundaries. |
| `tests/` | Unit/component, PostgreSQL integration, and Playwright browser scenarios. |
| `docs/` | Current product, architecture, development, deployment, and testing evidence. |
| `design/` | Approved visual direction and interface behavior specifications. |

## Local development

Prerequisites: Node.js 22 LTS and pnpm 11 through Corepack. A PostgreSQL
connection is needed for persisted application flows; Docker is needed for the
integration and authenticated E2E suites.

```bash
corepack pnpm install --frozen-lockfile
cp .env.example .env.local
```

Configure local server values in `.env.local`, then create the schema and first
Admin and start the application:

```bash
corepack pnpm db:migrate
corepack pnpm auth:bootstrap-admin -- --email=admin@example.com --name="SGTA Admin"
corepack pnpm dev
```

Open [http://localhost:3000](http://localhost:3000). See
[Development](docs/DEVELOPMENT.md) for environment and database details.

## Quality

```bash
corepack pnpm verify
```

The same checks run in CI, where `CI Gate` aggregates their results and must pass before merge.
See [Testing](docs/TESTING.md) for commands and boundaries.

## Documentation

- [Project scope and business rules](docs/PROJECT.md)
- [Architecture and data boundaries](docs/ARCHITECTURE.md)
- [Local setup and database workflow](docs/DEVELOPMENT.md)
- [Presentation deployment](docs/DEPLOYMENT.md)
- [Testing and CI](docs/TESTING.md)
- [Approved design direction](design/DESIGN.md)
- [Approved UI specification](design/UI-SPEC.md)
- [Development roadmap](docs/DEVELOPMENT-ROADMAP.md)
- [Agent instructions](AGENTS.md)
- [Agent tooling](docs/DEVELOPMENT.md#agent-tooling)

## License

[MIT](LICENSE)
