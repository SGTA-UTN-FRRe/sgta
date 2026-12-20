# View: Admin overview

Global rules, system states, and the route inventory live in [UI-SPEC](../UI-SPEC.md).

- Route: `/admin`. Access: Admin.
- Purpose and success condition: show the current operational context and what deserves attention now, so the Admin decides what to act on without visiting every module; the Admin understands the cycle context and pending work in seconds.
- Primary action: none by default; each attention item links to its workflow.

## Content order

1. Page header with the current cycle and date context.
2. `Necesita atención`: action-needed items for Tutors with a negative balance (Horas) and consultations pending review (Consultas). Each item pairs its count with a label and a one-line description, and links to its destination.
3. `Hoy`: today's and upcoming duties in chronological order, with a `Ver horarios` link to Horarios.

The view has no operational summary or recent-activity section: no read model backs them, and the attention items and duties already answer what needs action now.

Data: the current open cycle, the count of active Tutors with a negative balance, the count of consultations pending review, the consultation source health, and upcoming duties. The negative-balance read model exposes a count only; the Horas attention item links to `/admin/hours` without a filter because Horas has no URL-backed negative-balance filter. The consultations item links to `/admin/consultations?status=PENDING_REVIEW`. Do not load vanity totals merely because they exist; no decorative KPI panels.

## Wireframe

```text
PageHeader
Current cycle context

Necesita atención
[ Saldo negativo ] [ Consultas por revisar ]

Hoy
duty table (Wide, Medium) or priority list (Compact)
```

## Responsive exceptions

- Medium: attention items wrap; `Hoy` stays a full-width table.
- Compact: attention items become stacked rows; `Hoy` becomes a priority list that stays chronological, with the Tutor as the row identity.

## States

| State ID | Setup or fixture | Ready when | Differs from System states | Recovery |
| --- | --- | --- | --- | --- |
| populated | Demo seed in `tests/screenshots/demo-data.ts`, opened at `/admin` with the Admin session. | The `Necesita atención` list and the `Guardias próximas` table (list in Compact) are visible. | Context, attention items, and today. | None |
| loading | Navigate to `/admin` and hold the server response. `src/app/admin/loading.test.tsx` renders the route skeleton. | A `status` named `Cargando sección` has `aria-busy="true"`. | Structural skeletons, not a spinner-only page. | None |
| empty-attention | An open cycle with no active Tutor below zero, no consultation pending review, and a healthy latest import. `attention.test.ts` builds it in "shows empty attention while preserving available duties". | `No hay acciones pendientes.` is visible. | `No hay acciones pendientes.` with a short description that the cycle is up to date. | None |
| empty-duties | An open cycle with no active assignment on the upcoming dates. No existing fixture. | `Sin guardias próximas` is visible under `Hoy`. | `Sin guardias próximas` with a description that no duties are scheduled for the coming days of the cycle. | Add assignments in Horarios, linked by `Ver horarios`. |
| error | One of the four overview reads fails, such as hour balances. `attention.test.ts` builds it in "isolates failed reads and preserves available consultation attention". | An alert names the failed section, such as `No se pudieron cargar los saldos de horas`. | A section error depending on the failure scope: hour balances, consultation queue, consultation source status, and upcoming duties fail independently, each with its own title, description, and link to the module that can retry the read. A page-level failure shows the system error state with `Reintentar`. | The section link opens the owning module; `Reintentar` reloads the page after a page-level failure. |
| degraded | The latest consultation import run is `FAILED`, or `PARTIAL` with error rows. `tests/e2e/admin-consultations-journey.spec.ts` opens `/admin` after a failed import. | `Importación de consultas con incidencias` is visible and the screen has `data-state="degraded"`. | A consultation source failure degrades only the external-dependent section; hour and schedule information stays usable. | `Revisar consultas` opens Consultas, where the import can run again. |
| required-action | No administrative cycle is open. `attention.test.ts` builds it in "requires a cycle without fabricating attention or duties". | `Abrir un ciclo para comenzar a operar.` is visible. | Without an open cycle, the header shows `Ciclo requerido`, the attention section explains the prerequisite and links to Configuración, and `Hoy` is hidden. | `Configurar ciclo` opens Configuración to open a cycle. |

## Copy

| Element | Copy |
| --- | --- |
| Title | Inicio |
| Primary action | None |
| Attention section | Necesita atención |
| Today section | Hoy |
| Today description | Guardias de hoy y próximamente, en orden cronológico. |
| Today link | Ver horarios |
| Duty table | Label `Guardias próximas`; columns `Tutor`, `Día`, `Horario`, `Modalidad`; row action `Ver horarios` with accessible name `Ver horarios de <Tutor>`, linking to Horarios at the duty date |
| Attention link | `Ver detalle` |
| Empty | No hay acciones pendientes. |
| Error | System error state with `Reintentar`, or the section error with a link to the owning module |
| Success | None |

## Accessibility

- Attention items are links or buttons with meaningful names.
- Section headings form a logical hierarchy.
- Counts are paired with labels.
- Row actions in the duty list name their Tutor.
- Status does not rely on color.

## Acceptance criteria

- [ ] No invented KPI panels.
- [ ] Every attention item has a destination.
- [ ] An external failure does not blank internal operational data.
- [ ] The required open-cycle state is explicit.
- [ ] Wide and Compact hierarchy remain clear.
