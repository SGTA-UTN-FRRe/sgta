# SGTA — Architecture

> Components, boundaries, data flow, invariants, and trade-offs.

## Summary

SGTA is a server-first Next.js application. App Router routes compose feature
screens and APIs; server-side session and role checks protect persisted
workflows. Feature services use Drizzle to read and write PostgreSQL. Effective
schedules and hour balances are calculated once in shared modules that every
retained consumer reuses.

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
| `src/shared/` and `src/components/ui/` | Product-wide components, including the role application shell in `src/shared/components/app-shell.tsx` and the reference catalog sheet shell; cross-feature calculations in `effective-schedule.ts` and `hour-balance.ts`; low-level UI primitives | Feature-specific rules stay out of shared UI. |
| `src/db/` | PostgreSQL client, Drizzle schema, migrations, the active-period filter, and audit handling | Database access is server-only. |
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
| `/admin`, `/admin/*` | Overview, Tutors and subject coverage, schedules, hours and movement history; reference catalogs open in sheets inside Tutors, subject coverage, and hours. | Enabled Admin. |
| `/tutor`, `/tutor/*` | Active-period summary, schedule, hours. | Enabled Tutor; owner resolved from the signed-in identity. |
| `/api/admin/*` | Users, Tutors and subject coverage, schedules/plans/assignments, hours/movements/reversals/credit resets, and the reference catalogs under `/api/admin/settings/*` (careers, subjects, scholarship references, hour categories). | Server-authorized Admin. |
| `/api/tutor/*` | Summary, schedule, hours. | Server-authorized, owner-scoped Tutor. |
| `/api/auth/*` | Better Auth catch-all handler for sign-in, sessions, and sign-out. | Better Auth and provisioned identity policy. |

## Data and persistence

Careers carry an Admin-selected palette color configured in the Careers catalog
sheet of subject coverage, where career badges show the color and a derived
abbreviation.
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
and `tutor_cycle_membership` remain as history: no runtime path creates or closes
a cycle or writes a membership, and the movement history lists closed cycles as
read-only periods. Tutors hold any number of informational scholarship references in
`tutor_scholarship_reference`, backfilled from earlier memberships.

Hour balances are derived from ledger movements. Credit, debit, and reversal
rows remain in history; the system does not rewrite an original movement to
apply a correction. Audit events retain the supported context for administrative
changes. Activity records remain only as the origin of movements from earlier
releases.

Each submission of hour movements stores one `hour_operation` in the same
transaction as its movements: the Admin, the operation kind, an identifier created
by the client, and a SHA-256 fingerprint of the parsed input. The identifier is
unique per Admin and kind. Repeating a request returns the stored movements and
writes nothing, even after its category or a Tutor became inactive; reusing the
identifier with different input is rejected with `operation_conflict`. A failure
rolls back the operation too, so the same identifier can be sent again. Reversals
and earlier movements carry no operation, because a unique index already allows one
reversal per movement.

Creations and reversals share the transaction-scoped advisory lock
`sgta.hour-ledger`, taken before any row lock. They set `created_at` with
`clock_timestamp()` after they hold it, so the stored order matches the order in
which writes really happened.

A credit reset takes the same lock exclusively, so no hour write runs between its
check and its movements. The request carries the balances the Admin confirmed; the
server reads the positive balances under the lock and rejects the reset with
`balances_changed` when any Tutor or amount differs. A credit stored before an
unreversed reset movement of the same Tutor cannot be reversed.

`tutor.weekly_required_minutes` holds the optional weekly obligation. The Hours read
model returns it beside the minutes planned for the current Argentina week, which it
calculates on each request and never stores. If the schedule cannot be read or
resolved, the planned minutes are null and the balances still load.

The `consultation_import_run`, `consultation_staging`, `consultation`, and
`consultation_duplicate_candidate` tables hold archived records from a retired
consultation import. They remain in the schema and in PostgreSQL to preserve that
history; no application code reads or writes them.

Schedule plans and assignments are stored as source data. Effective schedule
entries are resolved from regular and special plans when requested; loading the
schedule workspace is read-only. Plan writes take one transaction-scoped advisory
lock, then the plan row, then its cycle row when present, so competing writes
cannot leave two active regular plans or overlapping special plans without a cycle
row to lock.

Copying a week creates a special plan valid from Monday to Sunday under that same
lock and in one transaction. It copies the source's weekday assignments, plus its
dated ones inside the target week, and leaves out those of inactive Tutors. The copy
keeps no link to its source, so later edits to either plan do not affect the other.
The operation writes a single `schedule_plan.created` audit event with the source
plan and the counts of copied and skipped assignments.

The Admin-only week image is a PNG rendered on the server with `next/og` from the
saved assignments, never from unsaved screen state, and it is not stored or cached.
[`schedule-week-image-model.ts`](../src/features/schedules/schedule-week-image-model.ts)
limits its content to the week, days, time ranges, display names, career color and
abbreviation, and the virtual modality. Formal names, contacts, balances, and notes
never reach the renderer, which uses the font bundled with Next.js and requests no
external resources.

[`effective-schedule.ts`](../src/shared/effective-schedule.ts) owns effective plan
precedence, assignment-for-date matching, and the planned minutes of a week.
[`hour-balance.ts`](../src/shared/hour-balance.ts) owns signed hour math, balance
and reversal state, and the SQL balance aggregation. Schedules, Hours, the Admin
overview, and Tutor self-service use them instead of their own copies.

## Invariants

- Authentication and role authorization are checked on the server for protected pages and APIs.
- Tutor reads are resolved from the authenticated identity and cannot select another Tutor's data.
- Operational reads use the active period; Tutor eligibility is the Tutor's `ACTIVE` status, not a cycle membership.
- Records of a closed cycle are never edited, reactivated, or reversed; reversals inherit the original movement's cycle.
- Hour balances derive from signed ledger movements, including reversal rows.
- Effective schedules and hour balances come only from the shared calculation modules.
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
