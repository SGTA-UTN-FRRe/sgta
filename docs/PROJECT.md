# SGTA — Project

> Product purpose, scope, workflows, and business rules.

## Product

SGTA is the operational workspace for the Tutorias area at UTN FRRe. It gives
Admins tools to manage tutoring operations and gives each Tutor a protected,
read-only view of their own current information.

## Problem

Tutoring operations involve people, academic assignments, schedules, and hour
records. SGTA brings these workflows into one role-aware application with
period-aware history and traceable changes.

## Scope

### In scope

- Admin management of Tutors, academic relationships, reference catalogs, schedules, and hour movements.
- Tutor self-service for the owner's summary, effective schedule, balance, and movement history.
- Server-authorized access and audit records for supported administrative changes.

### Out of scope

- Consultation intake and operational reports. Previously stored consultation records are [archived](ARCHITECTURE.md#data-and-persistence).
- Administrative cycle management. Earlier cycles, their memberships, and their records remain as read-only history.
- Attendance tracking or duty-occurrence records.
- Formal scholarship certification.
- Full production operations and data cutover.

## Core workflows

### Admin operations

```text
Admin signs in with an enabled provisioned identity
  -> manages tutors and academic relationships
  -> maintains reference catalogs beside the workflows that use them
  -> maintains regular and special schedule plans
  -> records or reverses explicit hour movements and resets positive balances
  -> compares the planned week with each weekly obligation
  -> reviews the overview
```

### Tutor self-service

```text
Tutor signs in with an enabled identity linked to a Tutor record
  -> views the linked Tutor's balance, subjects, and scholarship references
  -> views the effective schedule and movement-derived hours
```

## Business rules

- Only enabled, provisioned Google identities can use the application; public sign-up is disabled.
- Tutor self-service is read-only and is scoped to the Tutor linked to the signed-in identity.
- Schedule assignments describe planned time. Hour balances change through explicit ledger movements.
- Hour balances derive from credit and debit movements; corrections are represented by reversal movements.
- Hour categories are the reason of a movement and accept credits and debits. Activity origins remain only on movements from earlier releases. Absences are recorded manually as debits under "Inasistencia", without attendance automation. See the [hour service](../src/features/hours/hour-service.ts) and [migration-upgrade coverage](../tests/integration/migration-upgrade.integration.test.ts).
- An Admin can reset the positive balances: one confirmed operation records a debit for the whole balance of each active Tutor who has hours in favor. Debts, zero balances, inactive Tutors, and closed cycles do not change. If a balance changed after the confirmation opened, nothing is recorded. An offset credit can be reversed only after its reset movement is reversed. See `resetHourCredits` in the [hour service](../src/features/hours/hour-service.ts).
- A Tutor may have a weekly obligation, from 0.5 to 168 hours in half-hour steps. Horas compares it with the office time planned from Monday to Sunday of the current week: active in-person and virtual duties of the plan in effect each day, without recoveries. The comparison is informational. It does not record attendance and never changes a balance. See `getHourWorkspace` in the [hour service](../src/features/hours/hour-service.ts).
- Repeating the same submission of movements or of a credit reset records it once. See `hour_operation` in [Architecture](ARCHITECTURE.md#data-and-persistence).
- Scholarship references hold informational types, known required hours, and notes; they do not certify eligibility or award a scholarship. A Tutor may hold several references at once, without a cycle. See the [Tutor catalog service](../src/features/tutors/tutor-service.ts).
- SGTA no longer creates or closes administrative cycles. New schedule plans and hour movements carry no cycle. The active period holds every record without a cycle plus the records of a cycle that is still open; balances, effective schedules, the Admin overview, and Tutor self-service read only that period. See [`isInActivePeriodSql`](../src/db/active-period.ts).
- A closed cycle is a separate, read-only period: its plans and movements leave the active period, stay consultable in the movement history, and reject edits, reactivations, and reversals. Its balance stays in that period; a debt continues only as an explicit movement. See the [hour service](../src/features/hours/hour-service.ts) and the [migration-upgrade coverage](../tests/integration/migration-upgrade.integration.test.ts).
- Tutor eligibility for schedules, hours, and coverage is the Tutor's `ACTIVE` status. Cycle memberships remain as read-only history.
- Careers and subjects are managed from Materias, scholarship references from Tutores, and hour categories from Horas. Inactive catalog values stay visible for history and are not offered for new records.
- "Materias" coverage is derived from canonical Tutor-subject relationships, restricted to active Tutors, subjects, and careers; it is not a separate editable total. See `listSubjectCoverage` in the [Tutor service](../src/features/tutors/tutor-service.ts).

## Functional status

State on 2026-12-24, during
[core product completion](DEVELOPMENT-ROADMAP.md#current-focus).
"Automated" means covered by unit, integration, or browser tests in CI. No area
has been validated in daily use by the Tutorias area.

| Area | Works today | Automated | Missing or unconfirmed |
| --- | --- | --- | --- |
| Access | Google sign-in for provisioned, enabled identities; role-aware redirect from `/`; sign-out in both shells; `/forbidden`. Identities are provisioned with `auth:bootstrap-admin` or the Admin-only `POST /api/admin/users`. Provisioning rejects removing the last enabled Admin and Admins disabling or demoting themselves; disabling an account or changing its role ends its sessions. | Unit, integration, E2E | No Admin screen to grant or remove access; no scoped permissions; no Tutor profile view. |
| Periods | Every workflow runs in the active period without cycle setup. Closed cycles stay readable in Movimientos as separate read-only periods with their own balance. | Unit, integration | No runtime path creates, closes, or reopens a cycle. |
| Tutors and catalogs | Tutor create, edit, enable and disable; academic relationships; an optional weekly obligation; derived subject coverage in Materias; careers with Admin-chosen colors and subjects in Materias, informational scholarship references in Tutores, and hour categories in Horas, each in a catalog sheet beside its workflow; several scholarship references per Tutor. | Unit, integration, E2E | Catalog rules (aliases, subject scope) are not approved. |
| Schedules | Regular and special plans in the active period with assignments, modality, conflict validation, week and day views, coverage, copying a plan into one editable week, and exporting a saved week as a PNG to download or, where the browser allows it, share. | Unit, integration, E2E | One calendar only; no configured opening hours or drag and drop. Past weeks stay active until an Admin archives them. |
| Hours | Signed movement-derived balances with three states, individual and bulk movements that a retry never duplicates, reversals, an Admin-only reset of positive balances, a complete, paged history with server-side filters, and the planned week compared with each weekly obligation. | Unit, integration, E2E | Absences are manual debits; no automation from schedules by design. No delegated hour editing. |
| Admin overview | Current date, pending attention items such as negative balances in the active period, and the next seven days of duties. | Unit, E2E | — |
| Tutor self-service | Owner-scoped summary with every scholarship reference, effective schedule, and active-period hours, read-only and without cycle prerequisites. | Unit, integration, E2E | Not tested with Tutors on their phones. |
| Interface | Every view composes `src/components/ui/` primitives and shared patterns; lint rejects raw controls and arbitrary design values; screenshot review at 390, 768, and 1440px. | Unit, E2E accessibility checks, lint | Light scheme only. No public page besides login. |
| Operations | Presentation deployment on Vercel with Neon; CI Gate on pull requests. | CI | No production environment, backups, restore drill, or maintainer handover. |

## Current limitations

- Scholarship references are maintained, but formal scholarship certification is not implemented.
- The runtime has no production cutover, backup, or operational migration workflow.
- No runtime path creates, closes, or reopens an administrative cycle. A cycle left open stays in the active period.
- A closed cycle's pending negative balances do not carry into the active period; each debt that must continue needs an explicit debit.

## Provenance

SGTA is the internal workspace for the Tutorias area at UTN FRRe.

## Related documentation

- [Architecture](ARCHITECTURE.md)
- [Development](DEVELOPMENT.md)
- [Deployment](DEPLOYMENT.md)
- [Testing](TESTING.md)
- [Design direction](../design/DESIGN.md)
- [UI specification](../design/UI-SPEC.md)
- [Development roadmap](DEVELOPMENT-ROADMAP.md)
