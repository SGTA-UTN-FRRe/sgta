# SGTA — Architecture

> Components, boundaries, data flow, invariants, and trade-offs.

## Summary

SGTA is a server-first Next.js application. App Router routes compose feature
screens and APIs; server-side session and role checks protect persisted
workflows. Feature services use Drizzle to read and write PostgreSQL.

```mermaid
flowchart LR
  user([Admin or Tutor]) -->|uses via HTTPS| app[SGTA application<br/>Next.js]
  app -->|reads and writes via SQL| db[(Application records<br/>PostgreSQL)]
  app -->|signs users in via OAuth| oauth[Identity provider<br/>Google]
```

## Component boundaries

| Component | Owns | Boundary |
| --- | --- | --- |
| `src/app/` | Route composition, layouts, metadata, loading, and error states | Keeps feature behavior in `src/features/`. |
| `src/auth/` | Better Auth configuration, identity provisioning, sessions, and server authorization | Client code does not make authorization decisions. |
| `src/features/` | Feature screens, validation, APIs, domain services, and co-located test fixtures | Each workflow stays in its feature vertical. |
| `src/shared/` and `src/components/ui/` | Product-wide components, including the role application shell in `src/shared/components/app-shell.tsx`, and low-level UI primitives | Feature-specific rules stay out of shared UI. |
| `src/db/` | PostgreSQL client, Drizzle schema, migrations, and audit handling | Database access is server-only. |
| `src/config/` | Environment parsing and validation | Validates server settings at the configuration boundary. |
| `scripts/` | Admin bootstrap, template checks, and the schema drift check | Operator writes require an explicit target and command. |
| `drizzle/` | Generated SQL migrations and journal | Committed artifacts consumed by migration tooling. |

## Route surfaces

Current pages and handlers live under [`src/app/`](../src/app/). This grouped
inventory describes implemented surfaces; [UI-SPEC](../design/UI-SPEC.md) owns
intended routes and interaction behavior.

| Surface | Implemented areas | Access |
| --- | --- | --- |
| `/` | Role-aware redirect to login or the appropriate role home. | Session-derived. |
| `/login`, `/forbidden` | Google sign-in and access-denied state. | Public pages. |
| `/admin`, `/admin/*` | Overview, Tutors and subject coverage, schedules, hours and movement history, settings. | Enabled Admin. |
| `/tutor`, `/tutor/*` | Active-period summary, schedule, hours. | Enabled Tutor; owner resolved from the signed-in identity. |
| `/api/admin/*` | Users, Tutors and subject coverage, cycles, schedules/plans/assignments, hours/movements/reversals, settings catalogs. | Server-authorized Admin. |
| `/api/tutor/*` | Summary, schedule, hours. | Server-authorized, owner-scoped Tutor. |
| `/api/auth/*` | Better Auth catch-all handler for sign-in, sessions, and sign-out. | Better Auth and provisioned identity policy. |

## Data and persistence

Careers carry an Admin-selected palette color configured in Settings, where career
badges show the color and a derived abbreviation.
The eight-value `career_color` enum is validated at the API and service boundaries.
New careers without an explicit color receive the least-used color among active careers,
with ties resolved in palette order.
Existing careers are backfilled in normalized-name order, cycling through the palette.
Career color changes follow the existing audit path. Schedule Tutor read models expose
`careerColor` alongside `careerName`.

PostgreSQL is the application persistence boundary. Drizzle schema definitions
live in `src/db/schema.ts`; generated SQL migrations and their journal are
committed under `drizzle/`. Better Auth identity and session records share this
database with period-aware SGTA data.

Administrative cycles are optional. `schedule_plan.cycle_id`, `activity.cycle_id`,
and `hour_movement.cycle_id` are nullable, and new records leave them empty. The
active period is every row without a cycle plus the rows of a cycle that is still
`OPEN`, expressed once in [`isInActivePeriodSql`](../src/db/active-period.ts);
rows of a `CLOSED` cycle form their own read-only period. `administrative_cycle`
and `tutor_cycle_membership` remain as history, and no runtime path writes a
membership. Tutors hold any number of informational scholarship references in
`tutor_scholarship_reference`, backfilled from earlier memberships.

Hour balances are derived from ledger movements. Credit, debit, and reversal
rows remain in history; the system does not rewrite an original movement to
apply a correction. Activity records and audit events retain the supported
context for administrative changes.

The `consultation_import_run`, `consultation_staging`, `consultation`, and
`consultation_duplicate_candidate` tables hold archived records from a retired
consultation import. They remain in the schema and in PostgreSQL to preserve that
history; no application code reads or writes them.

Schedule plans and assignments are stored as source data. Effective schedule
entries are resolved from regular and special plans when requested; loading the
schedule workspace is read-only.

## Invariants

- Authentication and role authorization are checked on the server for protected pages and APIs.
- Tutor reads are resolved from the authenticated identity and cannot select another Tutor's data.
- Operational reads use the active period; Tutor eligibility is the Tutor's `ACTIVE` status, not a cycle membership.
- Records of a closed cycle are never edited, reactivated, or reversed; reversals inherit the original movement's cycle.
- Hour balances derive from signed ledger movements, including reversal rows.
- Server business dates use `getServerNow()` from `src/config/clock.ts` and the
  shared Argentina date helpers in `src/shared/argentina-business-time.ts`.
- Audit metadata is bounded and validated before persistence.

## Trade-offs

### Server-first feature slices

Route handlers and pages keep authorization close to server data access. This
reduces duplicated client-side domain logic; browser interaction still needs
small client components for forms, navigation, and responsive controls.

### Derived hour balances

Balances are calculated from the movement history instead of maintained as an
independent total. This keeps the ledger explainable and makes reversals
traceable, at the cost of deriving the value from persisted movements.

## Related documentation

- [Project scope and business rules](PROJECT.md)
- [Development setup](DEVELOPMENT.md)
- [Deployment](DEPLOYMENT.md)
- [Testing](TESTING.md)
- [Design direction](../design/DESIGN.md)
- [UI specification](../design/UI-SPEC.md)
