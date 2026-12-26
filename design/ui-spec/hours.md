# View: Horas

Global rules, system states, and the route inventory live in [UI-SPEC](../UI-SPEC.md).

- Route: `/admin/hours`. Access: Admin.
- Purpose and success condition: explain each Tutor's current hour status and register traceable individual or bulk movements, so the Admin knows who owes hours and records a justified change efficiently; every displayed balance can be explained by movement history.
- Primary action: `Registrar movimiento`, which opens the movement dialog with the current draft; `Ajustar` on a row opens it with only that Tutor selected. Secondary: `Categorías`, which opens the hour category catalog sheet, `Reiniciar créditos`, which opens the credit reset dialog, `Ver movimientos` (links to [Movimientos](movements.md)), search, filters, and each row's contextual history. Reversing a confirmed movement happens in [Movimientos](movements.md); Horas shows reversal state read-only.

## Content order

1. Page header with the secondary `Categorías`, `Reiniciar créditos`, and `Ver movimientos`, and `Registrar movimiento`. `Reiniciar créditos` appears only while a balance is above zero, regardless of the filters.
2. Search and filters: `Buscar tutor`, `Estado` (`Todos`, `A favor`, `Sin deuda registrada`, `Debe horas`), `Categoría` (`Todas` or an active category), the result count, and `Limpiar filtros` while a search or filter is active. In Compact, `Estado` and `Categoría` move into the shared `Filtros` sheet.
3. Tutor balance list: Tutor, Saldo, Estado, Semana, and the row actions `Ajustar` and `Ver movimientos`, with the note that explains `Semana` below it.
4. Selected Tutor history, in a sheet.
5. Movement dialog and credit reset dialog.

Balance rows carry the Tutor's formal name as a link to the Tutor registry, the career name as secondary text, the derived balance, and the derived state. The career appears as text, not as a career badge, because the hour read model carries no career color. Search matches the Tutor name and career. Balances and `Categoría` cover the active period: movements without a cycle and movements of a cycle that is still open. `Categoría` keeps Tutors with at least one movement of that category in the active period, however old. Movement history carries date, category, direction, duration, note, origin reference when meaningful, Admin actor, and reversal state, newest first by default. Durations use the shared duration format; source minutes stay intact internally.

## Wireframe

```text
Horas  [Categorías] [Reiniciar créditos] [Ver movimientos] [Registrar movimiento]
Consultar saldos y registrar movimientos de horas.

[Buscar tutor] [Estado] [Categoría]

| Tutor               Saldo          Estado       Semana       Acciones                    |
| Husak, Guillermo    −1 h 30 min    Debe horas   6 h de 8 h   [Ajustar] [Ver movimientos] |

Semana compara las horas planificadas del 14/09/2026 al 20/09/2026 con la obligación semanal. …
```

## Responsive exceptions

- Compact places `Estado` and `Semana` on their own lines below `Saldo`.
- The row actions stack below 1280 px. From 768 px to below 1280 px, `Ver movimientos` shows only its icon and keeps its accessible name.
- Medium: the table with the movement dialog and the history sheet. The header actions sit below the title and wrap until Wide.
- Compact: each row becomes a structured balance item with the balance prominent; history opens as a full-height sheet, and the movement dialog becomes full height with its title and actions fixed while the form scrolls.

## States

| State ID | Setup or fixture | Ready when | Differs from System states | Recovery |
| --- | --- | --- | --- | --- |
| populated | Demo seed in `tests/screenshots/demo-data.ts`, opened at the `hours` path in `tests/screenshots/routes.ts`. | The `Saldos de horas` table is visible, or the list with that name in Compact. | The balance list. | None |
| loading | Open `/admin/hours` and hold the server read of balances. `hours-screen.test.tsx` renders it in "keeps the header and filters visible but disabled while balances load". | A `status` named `Cargando saldos` has `aria-busy="true"`. | Stable skeleton rows labeled `Cargando saldos`; `Registrar movimiento` and the filters are disabled. | None |
| empty | An active category and eligible Tutors but no balance with a category, because the active period has no movements. `hours-screen.test.tsx` renders it in "starts empty without movements and moves focus to the heading after the first one". | `Todavía no hay saldos` is visible. | `Todavía no hay saldos` with `Todavía no hay saldos cargados.` and `Registrar movimiento`. | `Registrar movimiento` opens the movement dialog. |
| search-empty | Enter a search that matches no Tutor or career. `hours-screen.test.tsx` renders the state in "exposes loading, empty, search-empty, error, success, and required states". | `No encontramos saldos` is visible. | `No encontramos saldos` with `No hay resultados para la búsqueda actual.` and `Limpiar filtros`. Clearing announces `Se limpiaron la búsqueda y los filtros.` | `Limpiar filtros` restores the full list. |
| error | The server read of balances or history fails. `hours-screen.test.tsx` renders it in "exposes loading, empty, search-empty, error, success, and required states". | An alert reads `No se pudieron cargar las horas`. | A load failure shows `No se pudieron cargar las horas` with `Reintentar para volver a consultar los saldos.` and `Reintentar`. History loads show `No se pudo cargar el historial` with `Reintentar` inside the sheet. A failed submission shows its [outcome](#submission-outcomes) at the top of the dialog form and preserves the input. | `Reintentar` reads again; after a failed submission, submit the preserved form again. |
| success | Submit `Registrar movimientos`. `tests/e2e/admin-hours-journey.spec.ts` does it in "registers group and individual adjustments and reverses them from movement history". | A `status` reads `Movimiento registrado`. | `Movimiento registrado` with `Se registraron movimientos para <n> tutores. Categoría: <nombre>.`; if the refreshed view cannot load, the notice adds that Horas must be reloaded to show the updated balance. After a credit reset, `Créditos reiniciados` with `Se compensaron <duración> de <n> tutores.` | None |
| required-action | No hour category is active. `hours-screen.test.tsx` renders it in "exposes loading, empty, search-empty, error, success, and required states". | `Configurar categorías de horas` is visible. | An inline notice with its resolution action replaces the list: no active category (`Configurar categorías de horas`, `Crear o activar una categoría de horas antes de registrar movimientos.`, and `Configurar categorías`, which opens the `Categorías de horas` sheet), or no eligible Tutor (`No hay tutores elegibles`, `Revisar tutores`, a link to Tutores). The header shows the same action in place of `Registrar movimiento` and `Ver movimientos`, and keeps `Categorías` only beside `Revisar tutores`. Once a category is active, the list replaces the notice without reloading the page. Inside the dialog, `No hay categorías activas disponibles para registrar movimientos.` blocks the submission when the last active category is inactivated, and `No hay tutores elegibles disponibles para registrar movimientos.` replaces an empty Tutor list. | `Configurar categorías` opens the `Categorías de horas` sheet; `Revisar tutores` opens Tutores. |

## Copy

| Element | Copy |
| --- | --- |
| Title | Horas |
| Description | Consultar saldos y registrar movimientos de horas. |
| Primary action | Registrar movimiento |
| Secondary and row action | Ver movimientos |
| Row adjustment | Ajustar |
| Catalog action | Categorías |
| Credit reset action | Reiniciar créditos |
| Required action | `Configurar categorías de horas`; `Configurar categorías` |
| Dialog submit | Registrar movimientos |
| Owes label | Debe horas |
| In favor label | A favor |
| Settled label | Sin deuda registrada |
| Reverse action | Revertir movimiento |
| Empty | Todavía no hay saldos |
| Search empty | No encontramos saldos |
| Error | One of the [submission outcomes](#submission-outcomes) |
| Success | Movimiento registrado; Créditos reiniciados |
| Week with an obligation | `<planificado> de <obligación>`, for example `6 h de 8 h` |
| Week without an obligation | `<planificado>` and, below, `Sin obligación cargada` |
| Week without a readable schedule | No disponible |
| Week note | `Semana compara las horas planificadas del <dd/mm/aaaa> al <dd/mm/aaaa> con la obligación semanal. No indica asistencia ni modifica el saldo.` |
| History empty | Todavía no hay movimientos |
| History footer | El saldo se calcula a partir de los movimientos registrados y no se puede modificar directamente. |

## Pattern: BalanceStatus

Explains a current hour state with the signed duration and the state label together, so the meaning never depends on the sign or a color alone:

```text
−1 h 15 min
Debe horas
```

| Balance | State value | Label | Badge variant | Example |
| --- | --- | --- | --- | --- |
| Above zero | `inFavor` | `A favor` | `success` | `+1 h 30 min` |
| Zero | `settled` | `Sin deuda registrada` | `neutral` | `0 min` |
| Below zero | `owes` | `Debe horas` | `danger` | `−1 h 30 min` |

Zero has no sign and never uses a status color. `Sin deuda registrada` describes only the recorded movements; it says nothing about attendance or scholarship compliance. Horas, its history sheet, and the Tutor views share this pattern.

## Pattern: weekly comparison

`Semana` sets the office time planned for the current week, Monday to Sunday in Argentina, against the weekly obligation of the [Tutor record](tutors.md).

- Each day uses its effective plan: an active special plan on its dates, and the regular plan on the rest. Active in-person and virtual duties count; recoveries do not.
- A Tutor without duties shows `0 min`. When the schedule cannot be read or resolved, every row shows `No disponible` and the balances still load.
- It is plain text, without a status color or a badge: the comparison is information, not a result. It never changes a balance, a movement, or a filter.

## Pattern: BulkTutorSelector

Selects several Tutors for one shared administrative movement: search, select all eligible, deselect exceptions, a visible selected count, a keyboard-operable checkbox list, and a predictable mixed state.

- The selection starts empty, and is empty again after a successful submission. A Tutor is selected only by the row action `Ajustar`, an individual checkbox, or `Seleccionar todos`.
- Without a selection the count reads `Seleccionar al menos un tutor.` and the dialog cannot be submitted.
- Reading the workspace again keeps the selection and drops only the Tutors who are no longer eligible.
- `Buscar tutor` narrows only the visible list by name or career and never changes the selection. While a search is active, the count reads `<n> de <total> tutores seleccionados; la selección incluye los tutores ocultos por la búsqueda.`
- `Seleccionar todos` acts on every eligible Tutor, visible or not, and shows the mixed state when only some are selected.
- Each row shows the formal name and career.

## Dialog: Registrar movimiento

| Field | Type | Required | Rule |
| --- | --- | :---: | --- |
| Dirección | Segmented choice | Yes | `Crédito` or `Débito` |
| Categoría | Select | Yes | Every active category, by name; each one accepts credits and debits. Starts at `Seleccionar categoría`, and is preselected only when exactly one category is active |
| Duración | Segmented choice | Yes | `30 min`, `1 h`, `2 h`, or `Otra`; defaults to `1 h`. `Otra` reveals `Horas` and `Minutos`, filled with the last chosen duration; the total must be positive |
| Fecha | Date | Yes | Any valid date; defaults to today in Argentina |
| Nota | Text | No | Short explanatory note |
| Tutores | BulkTutorSelector | Yes | At least one eligible Tutor |

Selection behavior:

- `Registrar movimiento` keeps the current draft and its selection. `Ajustar` selects only the Tutor of its row and keeps the rest of the draft.
- `Seleccionar todos` selects every eligible Tutor; individual exceptions can be deselected.
- The selected count stays visible.
- Tutors hidden by the dialog search stay selected, and the count says so.
- The category is the reason of the movement. New movements have no activity origin and read `Carga manual` in the history.

The dialog shows an explicit summary before submit:

```text
Registrar movimiento · Crédito · Reunión de equipo · 1 h · 12 tutores · 14/09/2026
```

Success commits one traceable movement per affected Tutor in one atomic transaction; balances update only after the whole transaction succeeds, and the confirmation reports the affected Tutor count.

Failure: bulk creation is atomic. All selected Tutor movements are created inside one database transaction; if any movement cannot be created, none are committed. The dialog never says that nothing was recorded unless the server confirmed it. Every failure keeps the draft and leaves the dialog ready to submit again; the message receives focus when it is out of view.

### Submission outcomes

| Outcome | When | Title | Description |
| --- | --- | --- | --- |
| Rejected | The server answered with a known reason | `No se registró ningún movimiento.` | The reason |
| Unknown | The response was lost, unreadable, or a server error | `No se pudo confirmar el registro.` | `Intentar nuevamente con los mismos datos: si el movimiento ya se guardó, no se duplicará.` |
| Conflict | An earlier attempt was stored and the draft changed before the retry | `El envío anterior ya se registró con otros datos.` | `Revisar los movimientos antes de registrar uno nuevo.` |

- Retrying after an unknown outcome never records the movement twice, also after closing the dialog or editing the draft.
- When a retry fails before the server can look for the earlier attempt, for example because the session expired, the title stays `No se pudo confirmar el registro.` and the description gives the reason.
- After a conflict the balances are read again, the draft stays, and the next submission is a new movement.

Dismissal: `Cancelar`, the close control, and Escape close the dialog and keep the draft for the rest of the visit, so dismissal needs no confirmation; focus returns to the trigger. While the open dialog has edits, reloading or leaving the site asks for the browser's confirmation. Dismissal is disabled while the transaction is submitting.

## Dialog: Reiniciar créditos

Offsets every balance in favor in one confirmed operation. It follows the layout, field, and dismissal rules of the movement dialog; the draft has no reload guard.

1. Description: `Se registrará un débito por el saldo a favor de cada tutor. Las deudas y los saldos en cero no cambian.`
2. `Saldos a favor`: every active Tutor with a balance above zero and the signed balance, including those hidden by the filters of the view.
3. `Categoría` (preselected only when exactly one category is active), `Fecha` (today by default), and `Nota` (optional).
4. `Resumen`: `1 tutor quedará en 0 min. Total a compensar: <duración>.` or `<n> tutores quedarán en 0 min. Total a compensar: <duración>.`
5. `Cancelar` and the destructive `Confirmar reinicio`, which reads `Reiniciando…` while pending.

Outcomes follow the [submission outcomes](#submission-outcomes), with `No se reinició ningún saldo.` in place of `No se registró ningún movimiento.` In addition:

- When a balance changed after the dialog opened, nothing is recorded. The list is read again and the dialog shows `Los saldos cambiaron desde que se abrió esta confirmación.` with `Revisar la lista actualizada y confirmar nuevamente.`
- When that read fails, the description is the reload notice of the success state instead.
- When the updated list is empty, it reads `No hay saldos a favor para reiniciar.` and the confirmation is disabled.

After success the action disappears with the last balance in favor, so the focus moves to the page title; after a dismissal it returns to the action. Movimientos shows each debit with the origin `Reinicio de créditos`, and reversing one restores that Tutor's balance.

## Sheet: contextual history

`Ver movimientos` on a row opens a right sheet titled with the Tutor's formal name and described as `Movimientos del período actual. El saldo se calcula a partir de los movimientos confirmados.` It shows:

1. `Saldo` with the BalanceStatus pattern.
2. `Movimientos` with the total record count and the Tutor's newest 50 movements, newest first: date and category; direction, signed duration, and origin (`Carga manual`, `Reinicio de créditos`, or the activity kind of a movement from an earlier release); a status badge (`Confirmado`, `Revertido`, or `Reversión`); note (`Sin nota` when absent) and actor; the registered activity origin and date when present; and, for reversed movements, `El movimiento original se conserva sin editar y se muestra como revertido.`
3. A footer with the history footer copy, `Se muestran los 50 movimientos más recientes.` when the Tutor has more, and a `Ver movimientos` link to Movimientos filtered by Tutor in the active period.

Loading shows `Cargando movimientos…`; empty shows `Todavía no hay movimientos` with `Todavía no hay movimientos para este tutor en el período actual.`

## Sheet: Categorías de horas

`Categorías` in the header, and `Configurar categorías` in the missing-category notice, open a right sheet titled `Categorías de horas`, described as `Configurar las categorías disponibles para registrar movimientos de horas. Las categorías inactivas se conservan para consultar el historial.`, that manages the hour category catalog. It follows the shell, content order, data, form and row, state, copy, responsive, and accessibility rules of the [catalog sheets](subjects.md#catalog-sheets) in Materias; `hour-category-sheet.test.tsx` covers its states.

- Field: `Nombre de categoría`. Columns `Categoría`, `Estado`.
- Actions and names: `Agregar categoría de horas`; the edit form is named `Editar categoría <nombre>`; row actions `Editar categoría <nombre>` and `Activar categoría <nombre>` or `Inactivar categoría <nombre>`.
- Empty: `Todavía no hay categorías de horas registradas.`
- Save errors include `Ya existe una categoría de horas con ese nombre.`
- Success: `La categoría de horas se creó correctamente.`, `La categoría de horas se actualizó correctamente.`, `La categoría de horas se activó correctamente.`, `La categoría de horas se inactivó y se conservaron sus movimientos.`
- After any successful mutation, Horas reads its workspace again, so the `Categoría` filter and the movement dialog offer the updated active categories.

## Movement reversal

Confirmed movement values are never edited in place. `Revertir movimiento` lives in [Movimientos](movements.md), where it opens the confirmation dialog that explains that the original movement remains visible, the reversal is traceable, and the balance is recalculated. Horas shows the reversal state in the contextual history and links there through `Ver movimientos`.

## Accessibility

- The balance is accompanied by `A favor`, `Sin deuda registrada`, or `Debe horas`.
- Dialog fields have visible labels.
- Tutor checkboxes expose the full Tutor name.
- The select-all mixed state is announced.
- The error summary moves focus only when needed.
- The row actions are named `Ajustar horas de <Tutor>` and `Ver movimientos de <Tutor>`; the history link repeats the second name.
- The history sheet is named by the Tutor, contains focus, closes with Escape, and returns focus to its trigger.
- The reversal confirmation in Movimientos is a named modal with focus return.

## Acceptance criteria

- [ ] A balance is never directly editable.
- [ ] Every balance is explainable from movement history.
- [ ] The weekly comparison never reads as attendance or as part of the balance.
- [ ] Nobody is affected by a movement without having been selected.
- [ ] Bulk select all and deselect exceptions are efficient and accessible.
- [ ] The transaction summary is explicit before submit.
- [ ] Confirmed movements are corrected through traceable reversal, never value overwrite.
- [ ] A credit reset shows every affected Tutor and amount before it is confirmed.
- [ ] Compact and Wide flows are complete.
