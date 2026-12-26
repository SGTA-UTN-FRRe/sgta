# View: Mis horas

Global rules, system states, and the route inventory live in [UI-SPEC](../UI-SPEC.md).

- Route: `/tutor/hours`. Access: Tutor, own information only.
- Purpose and success condition: explain the current balance with the Tutor's personal movement history; the balance is explainable from the displayed history.
- Primary action: none; no mutation control exists. `Reintentar`, `Actualizar`, and `Volver a consultar` only read the information again.

## Content order

1. Page header with `Saldo de horas y movimientos del período actual.`
2. Balance panel: `Saldo actual` as BalanceStatus (see [Horas](hours.md)), the signed duration with `A favor`, `Sin deuda registrada`, or `Debe horas`. The balance covers the active period: movements without a cycle and movements of a cycle that is still open; movements of a closed cycle are not shown or counted.
3. `Historial de movimientos` with `Movimientos del período actual, ordenados del más reciente al más antiguo.`, then the movements, newest first. Each movement shows its category, its direction (`Crédito` or `Débito`) with its long date, its signed duration (for example `+1 h 30 min`), and its note (`Sin nota` when absent).
4. When the history contains reversals, an `Estado` column marks the original with `Movimiento revertido` and the compensation with `Reversión registrada`, each with a link to the other movement (`Ver reversión vinculada` or `Ver movimiento original`) while that movement is displayed. Movements without a reversal show no status.

## Wireframe

Compact first:

```text
Mis horas
Saldo de horas y movimientos del período actual.

Saldo actual
+2 h 30 min
(A favor)

(clock) Historial de movimientos
Movimientos del período actual, ordenados del más reciente al más antiguo.

Recuperación de horas
Crédito · Martes, 15 de septiembre de 2026
Duración
+1 h 30 min
Nota
Recuperación de guardia
```

## Responsive exceptions

- Compact (below 768px): the history is a priority list; each movement shows its category, direction, and date, then labeled `Duración`, `Nota`, and, with reversals, `Estado`.
- Medium (from 768px): the history becomes a table with `Movimiento y fecha` (the note under the date), `Duración`, and, with reversals, `Estado`.
- Wide (from 1280px): the note moves to its own `Nota` column.

## States

| State ID | Setup or fixture | Ready when | Differs from System states | Recovery |
| --- | --- | --- | --- | --- |
| populated | Demo seed in `tests/screenshots/demo-data.ts`, opened at the `tutor-hours` path in `tests/screenshots/routes.ts`. | The `Historial de movimientos` table is visible, or the list with that name in Compact. | Balance panel and history. | None |
| loading | Activate `Reintentar`, `Actualizar`, or `Volver a consultar` and hold the `/api/tutor/hours` request. `tutor-hours-screen.test.tsx` renders `state="loading"` in "exposes loading, empty, required-action, and error states". | A `status` named `Cargando horas` is visible, or `Cargando sección` on navigation. | The route skeleton on navigation; `Reintentar`, `Actualizar`, and `Volver a consultar` show an in-place skeleton named `Cargando horas` and move focus to the page title. | None |
| empty | The linked Tutor has no movements in the active period. `tutor-hours-screen.test.tsx` renders it in "exposes loading, empty, required-action, and error states". | `Todavía no hay movimientos registrados en el período actual.` is visible. | The balance panel and history are replaced by `Todavía no hay movimientos registrados en el período actual.` with `El saldo aparecerá cuando se registre el primer movimiento del período actual.` and `Actualizar`. | `Actualizar` reads again after the administration registers a movement. |
| error | The read of hours fails. `tutor-hours-screen.test.tsx` renders it in "states a load error once and keeps a specific reason as its description". | An alert reads `No se pudieron cargar las horas`. | `No se pudieron cargar las horas` and `Reintentar`. When the request returns a specific reason, the description carries it (for example `La sesión expiró. Volver a iniciar sesión para continuar.`); otherwise the title stands alone. | `Reintentar` reads the hours again. |
| required-action | The Tutor account is not linked to a Tutor profile. `tutor-hours-screen.test.tsx` renders it in "exposes loading, empty, required-action, and error states". | The heading `Completar la vinculación de la cuenta` is visible. | An `Acción requerida` status, `Completar la vinculación de la cuenta`, `La cuenta todavía no está vinculada a un perfil de Tutor. Contactar a la administración de Tutorías para solicitar acceso.`, and `Volver a consultar`; no link, because the Tutor cannot resolve the prerequisite. An open administrative cycle or a cycle membership is never required. | The administration links the account; `Volver a consultar` then reads again. |

## Copy

| Element | Copy |
| --- | --- |
| Title | Mis horas |
| Description | Saldo de horas y movimientos del período actual. |
| Primary action | None |
| Balance heading | Saldo actual |
| History heading | Historial de movimientos |
| History description | Movimientos del período actual, ordenados del más reciente al más antiguo. |
| Missing note | Sin nota |
| Reversal statuses | Movimiento revertido; Reversión registrada |
| Relationship links | Ver reversión vinculada; Ver movimiento original |
| Empty | Todavía no hay movimientos registrados en el período actual. |
| Empty action | Actualizar |
| Error | No se pudieron cargar las horas |
| Error action | Reintentar |
| Required-action action | Volver a consultar |
| Success | None |

## Accessibility

- The balance has a readable text state next to its duration.
- The balance panel and the history are regions named by their headings; the history is a table, or a list below 768px, named `Historial de movimientos`.
- Movement dates use `time` elements with ISO values.
- Relationship links point to the linked movement in the same layout.
- No mutation control is present.

## Acceptance criteria

- [ ] The Tutor sees only their own history.
- [ ] No mutation control exists.
- [ ] The current balance is explainable from the displayed history.
