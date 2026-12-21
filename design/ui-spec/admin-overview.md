# View: Admin overview

Global rules, system states, and the route inventory live in [UI-SPEC](../UI-SPEC.md).

- Route: `/admin`. Access: Admin.
- Purpose and success condition: show the current operational context and what deserves attention now, so the Admin decides what to act on without visiting every module; the Admin understands the date context and pending work in seconds.
- Primary action: none by default; each attention item links to its workflow.

## Content order

1. Page header with the Argentina business date (for example `Miércoles, 16 de septiembre de 2026`) in a `time` element. No administrative cycle is required or shown.
2. `Necesita atención`: action-needed items, currently Tutors with a negative balance (Horas). Each item pairs its count with a label and a one-line description, and links to its destination.
3. `Hoy`: today's and upcoming duties in chronological order, with a `Ver horarios` link to Horarios.

The view has no operational summary or recent-activity section: no read model backs them, and the attention items and duties already answer what needs action now.

Data: the Argentina business date, the count of active Tutors with a negative balance in the active period (movements without a cycle and movements of a cycle that is still open; closed cycles stay out), and the duties of active plans in that period for today and the following six days. The negative-balance read model exposes a count only; the Horas attention item links to `/admin/hours` without a filter because Horas has no URL-backed negative-balance filter. Do not load vanity totals merely because they exist; no decorative KPI panels.

## Wireframe

```text
PageHeader
Current date context

Necesita atención
[ Saldo negativo ]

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
| empty-attention | No active Tutor below zero in the active period. `attention.test.ts` builds it in "shows empty attention while preserving available duties". | `No hay acciones pendientes.` is visible. | `No hay acciones pendientes.` with `La operación está al día. Las nuevas tareas aparecerán aquí cuando requieran seguimiento.` | None |
| empty-duties | No active assignment on today or the following six days. No existing fixture. | `Sin guardias próximas` is visible under `Hoy`. | `Sin guardias próximas` with `No hay guardias programadas para los próximos siete días.` | Add assignments in Horarios, linked by `Ver horarios`. |
| error | Either overview read fails. `attention.test.ts` builds each case in "keeps upcoming duties available when the balance read fails" and "keeps balance attention available when the duty read fails". | An alert names the failed section, such as `No se pudieron cargar los saldos de horas`. | A section error depending on the failure scope: hour balances and upcoming duties fail independently, each with its own title, description, and link to the module that can retry the read. A page-level failure shows the system error state with `Reintentar`. | The section link opens the owning module; `Reintentar` reloads the page after a page-level failure. |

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
- [ ] A failed section read does not blank the other section.
- [ ] The view works without any administrative cycle.
- [ ] Wide and Compact hierarchy remain clear.
