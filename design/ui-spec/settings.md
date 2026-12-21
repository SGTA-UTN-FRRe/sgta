# View: Configuración

Global rules, system states, and the route inventory live in [UI-SPEC](../UI-SPEC.md).

- Route: `/admin/settings`. Access: Admin.
- Purpose and success condition: keep low-frequency administrative configuration outside the main operational navigation; the Admin manages the current cycle without cluttering primary navigation. Reference catalogs are managed beside their workflows: Careers and Subjects in [Materias](subjects.md#catalog-sheets), scholarship references in [Tutores](tutors.md), and hour categories in [Horas](hours.md).
- Primary action: the current-cycle action inside `Ciclo actual`: `Crear ciclo` without an open cycle, otherwise `Cerrar ciclo`, which opens the close confirmation. The page header carries the secondary `Actualizar`, which reloads the cycles; it is hidden while a load failure offers `Reintentar`.

## Content order

1. Page header with `Actualizar`.
2. The Settings feedback region (load or save failure, success) and the pending status, when present.
3. `Ciclo actual`: the status badge (`Ciclo abierto` or `Requiere acción`), then
   - with an open cycle: its name, its period (`1 de enero de 2026 — 31 de diciembre de 2026`), `Para crear un ciclo nuevo, primero cerrar el ciclo actual.`, and `Cerrar ciclo`;
   - without one: the required-action notice and the `Crear ciclo` form (`Nombre`, `Fecha de inicio`, `Fecha de finalización`, all required). The form exists only while no cycle is open.
4. `Historial de ciclos`, a button at the end of `Ciclo actual` that opens a dialog listing every cycle, newest first, with its name, period, and `Abierto` or `Cerrado` badge, or `Todavía no hay ciclos registrados.` Opening it performs no mutation.

## Wireframe

```text
Configuración
Administrar el ciclo vigente.

Ciclo actual                                   [Ciclo abierto]
2026
1 de enero de 2026 — 31 de diciembre de 2026    [Cerrar ciclo]
Para crear un ciclo nuevo, primero cerrar el ciclo actual.
[Historial de ciclos]
```

## Responsive exceptions

- Compact: the cycle period and `Cerrar ciclo` stack; the `Crear ciclo` form is one column.

## States

| State ID | Setup or fixture | Ready when | Differs from System states | Recovery |
| --- | --- | --- | --- | --- |
| populated | Demo seed in `tests/screenshots/demo-data.ts`, opened at the `settings` path in `tests/screenshots/routes.ts`. | The `Ciclo actual` heading is visible. | Cycle controls. | None |
| loading | Activate `Actualizar` or submit a cycle action, and hold the request. `settings-screen.test.tsx` renders `initialState="loading"` in "exposes initial loading and error states". | A `status` named `Guardando cambios de configuración` is visible, or `Actualizando configuración` for `Actualizar`. | One shared status above `Ciclo actual`, `Guardando cambios de configuración…` for a cycle action or `Actualizando configuración…` for `Actualizar`, with a thin skeleton line; the cycle controls stay visible and are disabled. The cycle submit reads `Guardando ciclo…` only while a cycle is being created. | None |
| error | The server read of the cycles fails. `settings-screen.test.tsx` renders it in "replaces the workspace with one retry when the first load fails". | An alert reads `No se pudo cargar la configuración.`. | Load failure: `No se pudo cargar la configuración.` with `Reintentar para volver a consultar los datos.` and `Reintentar`. On the first load, it replaces the cycle controls; after a failed `Actualizar`, the last loaded data stays visible below it. A session or permission reason replaces the description (`La sesión expiró. Volver a iniciar sesión para continuar.`, `La cuenta no tiene permisos para administrar la configuración.`). Save failure: the specific reason is reported in the Settings feedback region while the form stays filled, with no retry action; reasons include `Ya existe un ciclo abierto. Cerrar el ciclo actual antes de crear otro.` and an invalid date range; the fallback is `No se pudo guardar la configuración. Intentar nuevamente.` | `Reintentar` reads the cycles again; after a failed save, correct the form and submit it again. |
| required-action | No administrative cycle is open. `settings-screen.test.tsx` renders it in "shows the required action state when no cycle is open". | `Todavía no hay un ciclo abierto` is visible. | The `Requiere acción` badge and the notice `Todavía no hay un ciclo abierto` with `Crear un ciclo para establecer el contexto de las operaciones administrativas.`, followed by the `Crear ciclo` form. | Submit the `Crear ciclo` form. |
| success | Submit a cycle action. `settings-screen.test.tsx` does it in "creates a cycle and announces success". | A `status` named `Resultado de configuración` reads the confirmation. | `El ciclo se creó correctamente.` or `El ciclo se cerró correctamente. El historial se conserva.` in the feedback region. | None |

## Copy

| Element | Copy |
| --- | --- |
| Title | Configuración |
| Description | Administrar el ciclo vigente. |
| Primary action | Crear ciclo; Cerrar ciclo |
| Secondary action | Actualizar; Reintentar after a load failure |
| Cycle status | Ciclo abierto; Requiere acción |
| Open-cycle hint | Para crear un ciclo nuevo, primero cerrar el ciclo actual. |
| Required-action notice | Todavía no hay un ciclo abierto; Crear un ciclo para establecer el contexto de las operaciones administrativas. |
| Cycle history | Historial de ciclos; Los ciclos cerrados conservan su información para consulta futura.; Abierto; Cerrado; Todavía no hay ciclos registrados. |
| Close confirmation | Title `Confirmar cierre del ciclo`; action `Confirmar cierre` (`Cerrando ciclo…` while pending) |
| Pending | Guardando cambios de configuración…; Actualizando configuración…; Guardando ciclo… |
| Load error | No se pudo cargar la configuración.; Reintentar para volver a consultar los datos. |
| Save error fallback | No se pudo guardar la configuración. Intentar nuevamente. |
| Success | El ciclo se creó correctamente.; El ciclo se cerró correctamente. El historial se conserva. |

## Cycle close

The close action uses the shared confirmation dialog and shows the current cycle's identity, that history remains preserved, that the next cycle begins with a zero hour balance, and an explicit confirmation. No automatic balance transfer is offered. Cycle close is audited. While pending, the confirmation reads `Cerrando ciclo…` and cannot submit again. After a successful close, focus moves to the cycle history region and `Ciclo actual` shows the `Crear ciclo` form for the successor, which starts with a zero balance.

## Accessibility

- The cycle history and close confirmation are a dialog and an alert dialog that contain focus, close with Escape, and return focus to their trigger; after a close, focus moves to the cycle history region.
- The feedback region is an alert for failures and a polite status for success; the pending status is a polite status named by its message.

## Acceptance criteria

- [ ] Low-frequency settings do not clutter primary navigation.
- [ ] Cycle close is explicit and audited.
- [ ] No automatic balance transfer is implied.
