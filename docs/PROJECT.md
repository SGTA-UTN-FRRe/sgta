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

- Admin management of Tutors, academic relationships, cycles, schedules, and hour movements.
- Tutor self-service for the owner's summary, effective schedule, balance, and movement history.
- Server-authorized access and audit records for supported administrative changes.

### Out of scope

- Consultation intake and operational reports. Previously stored consultation records are [archived](ARCHITECTURE.md#data-and-persistence).
- Attendance tracking or duty-occurrence records.
- Formal scholarship certification.
- Full production operations and data cutover.

## Core workflows

### Admin operations

```text
Admin signs in with an enabled provisioned identity
  -> manages tutors and academic relationships
  -> maintains regular and special schedule plans
  -> records or reverses explicit hour movements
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
- Hour categories classify explicit movements. Categories linked to activities or recovery accept credits and create the corresponding activity origin; absences are recorded manually as debits under "Inasistencia", without attendance automation. See the [hour service](../src/features/hours/hour-service.ts) and [migration-upgrade coverage](../tests/integration/migration-upgrade.integration.test.ts).
- Scholarship references hold informational types, known required hours, and notes; they do not certify eligibility or award a scholarship. A Tutor may hold several references at once, without a cycle. See the [Tutor catalog service](../src/features/tutors/tutor-service.ts).
- Administrative cycles are optional. New schedule plans, hour movements, and activities carry no cycle. The active period holds every record without a cycle plus the records of a cycle that is still open; balances, effective schedules, the Admin overview, and Tutor self-service read only that period. See [`isInActivePeriodSql`](../src/db/active-period.ts).
- A closed cycle is a separate, read-only period: its plans and movements leave the active period, stay consultable in the movement history, and reject edits, reactivations, and reversals. Its balance stays in that period; a debt continues only as an explicit movement. See the [hour service](../src/features/hours/hour-service.ts) and the [migration-upgrade coverage](../tests/integration/migration-upgrade.integration.test.ts).
- Tutor eligibility for schedules, hours, and coverage is the Tutor's `ACTIVE` status. Cycle memberships remain as read-only history.
- "Materias" coverage is derived from canonical Tutor-subject relationships, restricted to active Tutors, subjects, and careers; it is not a separate editable total. See `listSubjectCoverage` in the [Tutor service](../src/features/tutors/tutor-service.ts).

## Functional status

State on 2026-12-21, during the simplification work in the
[roadmap](DEVELOPMENT-ROADMAP.md#current-focus).
"Automated" means covered by unit, integration, or browser tests in CI. No area
has been validated in daily use by the Tutorias area.

| Area | Works today | Automated | Missing or unconfirmed |
| --- | --- | --- | --- |
| Access | Google sign-in for provisioned, enabled identities; role-aware redirect from `/`; sign-out in both shells; `/forbidden`. Identities are provisioned with `auth:bootstrap-admin` or the Admin-only `POST /api/admin/users`. Provisioning rejects removing the last enabled Admin and Admins disabling or demoting themselves; disabling an account or changing its role ends its sessions. | Unit, integration, E2E | No Admin screen to grant or remove access; no scoped permissions; no Tutor profile view. |
| Cycles | Optional. Create a cycle and close the open one from Configuración; a closed cycle becomes a read-only period that keeps its history and balance. Every workflow runs without any cycle. | Unit, integration, E2E | No reopening. Pending negative balances do not carry into the next period automatically. |
| Tutors and catalogs | Tutor create, edit, enable and disable; academic relationships; derived subject coverage in Materias; careers with Admin-chosen colors, subjects, hour categories, and informational scholarship references in Configuración; several scholarship references per Tutor. | Unit, integration, E2E | Catalog rules (aliases, subject scope) are not approved. |
| Schedules | Regular and special plans in the active period with assignments, modality, conflict validation, week and day views, and coverage. | Unit, integration, E2E | One calendar only; no weekly changes over a base plan, configured opening hours, exports, or drag and drop. |
| Hours | Movement-derived balances, individual and bulk movements, reversals, and movement history with filters. | Unit, integration, E2E | Absences are manual debits; no automation from schedules by design. |
| Admin overview | Current date, pending attention items such as negative balances in the active period, and the next seven days of duties. | Unit, E2E | — |
| Tutor self-service | Owner-scoped summary with every scholarship reference, effective schedule, and active-period hours, read-only and without cycle prerequisites. | Unit, integration, E2E | Not tested with Tutors on their phones. |
| Interface | Every view composes `src/components/ui/` primitives and shared patterns; lint rejects raw controls and arbitrary design values; screenshot review at 390, 768, and 1440px. | Unit, E2E accessibility checks, lint | Light scheme only. No public page besides login. |
| Operations | Presentation deployment on Vercel with Neon; CI Gate on pull requests. | CI | No production environment, backups, restore drill, or maintainer handover. |

## Current limitations

- Scholarship references are maintained, but formal scholarship certification is not implemented.
- The runtime has no production cutover, backup, or operational migration workflow.
- Closing a cycle does not carry pending negative balances into the active period; record each debt that must continue as an explicit debit after closing.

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
