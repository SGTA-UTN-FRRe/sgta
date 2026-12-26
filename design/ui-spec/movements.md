# View: Movimientos

Global rules, system states, and the route inventory live in [UI-SPEC](../UI-SPEC.md).

- Route: `/admin/hours/movements`. Access: Admin.
- Purpose and success condition: inspect persisted hour movements independently of the balance list and correct a confirmed movement without editing its original values; every reversal stays visibly linked to its original.
- Primary action: none; `Revertir movimiento` is a row action. The header has no back action; the `Horas` breadcrumb returns to Horas and, when a Tutor filter is active, to that Tutor's balance row.

## Content order

1. Page header below Horas, with a breadcrumb back to `Horas`.
2. Filters: `Buscar` (`Buscar tutor, categoría o nota`), `Período`, `Tutor`, `Categoría`, `Dirección`, `Origen`, and `Estado`, the result count, and `Limpiar filtros` while a search or filter other than the period is active. The result count is the number of movements that match on the server, not the loaded rows. In Compact, every filter except `Buscar` moves into the shared `Filtros` sheet.
3. Movement list, newest first: Tutor, date, and career; signed duration and direction; category and origin (`Carga manual`, `Reinicio de créditos`, or the activity kind, with the activity date, duration, and recording Admin when present); note (`Sin nota` when absent); period (`Período actual`, or the cycle name with its status) and the Admin actor under the column `Período y actor`; and a reversal status badge (`Confirmado`, `Revertido`, or `Reversión`) with the relationship.
4. Below the list, `Se muestran <n> de <total> movimientos.` and, while older movements remain, `Cargar más movimientos`.

Filters:

- `Período` offers `Período actual` first, then each closed cycle as `<nombre> (Cerrado)`. The active period covers movements without a cycle and movements of a cycle that is still open; a closed period shows only that cycle's movements.
- `Período`, `Tutor`, and `Categoría` are kept in the URL as `cycleId` (only for a closed period), `tutorId`, and `categoryId`; search, `Dirección`, `Origen`, and `Estado` apply only to the current visit.
- `Origen` offers `Carga manual`, `Reinicio de créditos`, and each activity kind. The reversal of a reset movement keeps the origin of its original.
- Every filter runs on the server over the complete history of the selected period. The filters stay enabled and `Buscar` keeps the focus while results load; only a period change disables them. A new read discards the previous one.
- `Tutor` and `Categoría` offer every Tutor and category with movements in the period, regardless of the other filters; a `tutorId` link to a Tutor without movements keeps the option `Tutor seleccionado`.
- Search matches Tutor name, career, category, note, and Admin actor, ignoring case and accents, with at most 100 characters. The period and the origin have their own filter.
- Changing the period reloads the list and resets `Tutor` and `Categoría`. `Limpiar filtros` keeps the selected period and announces `Los filtros se limpiaron y el historial completo volvió a quedar visible.`

Pages:

- The view reads the newest 50 movements that match. `Cargar más movimientos` appends the next 50 and reads `Cargando movimientos…` while pending. When it brings the last page, the focus moves to the count.
- `<n>` counts the loaded rows that match the current filters. `<total>` is always the server's count.
- A failure keeps the list and shows `No se pudieron cargar más movimientos.` with `Reintentar`.
- After a reversal, the original and its reversal stay in the list until the next filter or period change, even when they stop matching; then they do not count in `<n>`. The loaded rows are read again, and if that read fails the list stays and the count line is hidden.

The career appears as text, not as a career badge, because the movement read model carries no career color.

Original and reversal rows stay visibly linked in every responsive layout: the original reads `El movimiento original permanece visible como revertido.` with `Ver reversión vinculada`, and the reversal reads `Esta fila compensa un movimiento anterior y no puede revertirse otra vez.` with `Ver movimiento original`. Each link moves to the linked row in the visible layout. When the linked row is not in the list, the link is replaced by `El movimiento vinculado no aparece con los filtros actuales o todavía no se cargó.`

## Responsive exceptions

- Medium: note, period, and Admin actor move below the Tutor identity; the row action reads `Revertir`.
- Compact: each movement becomes a structured row with Tutor, date, career, and the row action first, followed by labeled duration, category and origin, note, period and actor, and status fields; the original and reversal link stays visible. The row action reads `Revertir`.

## States

| State ID | Setup or fixture | Ready when | Differs from System states | Recovery |
| --- | --- | --- | --- | --- |
| populated | Demo seed in `tests/screenshots/demo-data.ts`, opened at the `movements` path in `tests/screenshots/routes.ts`. | The `Historial de movimientos` table is visible, or the list with that name in Compact. | Filters and the movement list. | None |
| loading | Select a closed period, or change a filter, and hold the movements request. `movement-history-screen.test.tsx` holds it in "disables filters inside the Compact portal while a closed period is loading". | A `status` named `Cargando movimientos` has `aria-busy="true"`. | A list skeleton that preserves the columns, labeled `Cargando movimientos`; the filters are disabled only while a period loads. | None |
| empty | The selected period has no movements and no filter is active. `movement-history-screen.test.tsx` renders it in "exposes loading, empty, and error states without requiring a cycle". | `Todavía no hay movimientos` is visible. | `Todavía no hay movimientos` with `Los movimientos registrados en el período seleccionado aparecerán aquí.` | Select another period, or register a movement in Horas. |
| search-empty | Apply a filter that matches no movement. `movement-history-screen.test.tsx` triggers it in "preserves a tutor deep link when that tutor has no movements". | `No encontramos movimientos` is visible. | `No encontramos movimientos` with `Probar con otro filtro o limpiar la búsqueda actual.` and `Limpiar filtros`. | `Limpiar filtros` restores the full list. |
| error | The server read of periods or movements fails. `movement-history-screen.test.tsx` renders it in "exposes loading, empty, and error states without requiring a cycle". | An alert reads `No se pudo cargar el historial`. | A load failure shows `No se pudo cargar el historial` with `Reintentar para volver a consultar los movimientos.` and `Reintentar`. When reading a period or a filter fails, the previous list stays without its count or `Cargar más movimientos`, and `No se pudo actualizar el historial` offers `Reintentar`. A failed reversal shows its [outcome](#reversal-outcomes) at the top of the confirmation and keeps the selected movement and confirmation context available for retry. | `Reintentar` reads again; after a failed reversal, confirm it again. |
| success | Confirm a reversal. `tests/e2e/admin-hours-journey.spec.ts` does it in "registers group and individual adjustments and reverses them from movement history". | A `status` reads `Reversión registrada`. | `Reversión registrada` with `El movimiento fue revertido. El original permanece visible y la compensación quedó registrada.`; the reversal and its link to the original appear immediately. | None |

## Copy

| Element | Copy |
| --- | --- |
| Title | Movimientos |
| Primary action | None |
| Description | Consultar movimientos de horas y revertir movimientos confirmados. |
| Load more | Cargar más movimientos; Cargando movimientos… while pending |
| Count | Se muestran <n> de <total> movimientos. |
| Load more error | No se pudieron cargar más movimientos. |
| Reverse action | Revertir movimiento; Revertir below Wide |
| Confirmation submit | Confirmar reversión; Registrando reversión… while pending |
| Confirmation cancel | Cancelar |
| Empty | Todavía no hay movimientos |
| Search empty | No encontramos movimientos |
| Error | One of the [reversal outcomes](#reversal-outcomes) |
| Success | Reversión registrada |

## Reversal

- `Revertir movimiento` is available only for a confirmed movement outside a closed cycle. Movements of a closed period stay readable, offer no reversal, and read `El período está cerrado; este movimiento permanece disponible sólo para consulta.`
- A credit that a credit reset already offset cannot be reversed while the reset movement stands: the confirmation shows `No se registró la reversión.` with `Este crédito ya se compensó en un reinicio. Revertir primero el movimiento de reinicio.` Reversing the reset movement restores the credit.
- The confirmation is a named modal titled `Revertir movimiento` with `Se agregará un movimiento opuesto y el original permanecerá visible como revertido.` It summarizes `Tutor`, `Movimiento` (date and category), `Saldo que compensa`, and `Origen`, and states `El saldo de horas se actualizará con la reversión. El movimiento original seguirá en el historial.`
- While the reversal is submitting, confirmation and dismissal are disabled and other reversal actions cannot start.
- Already reversed rows and reversal rows expose their relationship but offer no second reversal and no edit or delete control.

### Reversal outcomes

| Outcome | When | Copy |
| --- | --- | --- |
| Rejected | The server answered with a known reason | `No se registró la reversión.` followed by the reason |
| Unknown | The response was lost, unreadable, or a server error | `No se pudo confirmar la reversión. Intentar nuevamente: si ya se guardó, no se duplicará.` |
| Already reversed | A reversal of the movement is already stored | `El movimiento ya tiene una reversión registrada.` |

- When a retry after an unknown outcome fails before the server can look for the earlier attempt, for example because the session expired, the copy is `No se pudo confirmar la reversión.` followed by the reason.
- After `El movimiento ya tiene una reversión registrada.` the loaded rows are read again, so the stored reversal appears.

## Accessibility

- The reversal modal is an alert dialog that supports visible dismissal, Escape, focus entry on `Cancelar`, focus containment, and focus return to the triggering action. After a successful reversal removes that action, focus moves to the page heading.
- Each row action is named `Revertir movimiento de <Tutor> del <fecha>` at every width.
- Origin and reversal meaning is expressed with text and relationships, not color alone.
