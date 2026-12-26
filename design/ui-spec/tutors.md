# View: Tutores

Global rules, system states, and the route inventory live in [UI-SPEC](../UI-SPEC.md).

- Route: `/admin/tutors`. Access: Admin.
- Purpose and success condition: manage Tutor records and academic relationships from one canonical workflow, so the Admin can add, find, edit, deactivate, reactivate, and understand a Tutor quickly; Tutor data stays current without duplicate subject or coverage sources.
- Primary action: `Agregar tutor`, which opens the Tutor form sheet. Secondary: `Referencias de beca` in the header, which opens the scholarship reference catalog sheet, and `Editar`, `Ver materias`, `Reactivar` on rows. Consequential: `Desactivar tutor`.

## Content order

1. Page header with the quiet secondary `Referencias de beca` and `Agregar tutor`.
2. Search and filters: `Buscar tutor`, `Carrera`, `Estado`, the shared result count (`<n> resultado` or `<n> resultados`), and `Limpiar filtros` while any filter is active. In Compact only the search stays inline; `Carrera` and `Estado` move to the `Filtros` sheet.
3. Tutor list: Tutor, Carrera (career badge), Beca, Materias (the count of assigned subjects), Estado, and row actions. The Tutor cell shows the formal name as the control that opens the detail sheet and `Datos incompletos` when applicable. `Beca` lists the Tutor's scholarship reference types separated by commas, ordered alphabetically, or `Sin referencia` when there is none.
4. Selected Tutor detail or edit sheet.
5. Link `Ver materias` to the derived [Materias](subjects.md) subview, below the list.

Tutor data: id, first name, optional last name, optional preferred display name, optional institutional identifier, optional weekly required hours, primary career, status, subject assignments, zero or more informational scholarship references, read-only historical cycle memberships, and the optional provisioned Tutor account email for Admin-only account ownership management. Account identifiers and session or provider details never appear in Tutor-facing views.

Name formatting:

- Formal table identity is `Apellido, Nombre`, joining only the parts that exist.
- Informal display uses the preferred name, falling back to the first name.
- A missing surname shows no placeholder or dangling separator.
- The list shows `Datos incompletos` when the surname or institutional identifier is missing, derived from the null fields.
- No alias is fabricated.

## Wireframe

```text
Tutores                 [Referencias de beca] [Agregar tutor]
Gestionar perfiles, carrera, materias y estado.

[Buscar tutor...] [Carrera] [Estado]

| Tutor             Carrera   Beca    Materias   Estado     ... |
| Husak, Guillermo  ISI       ...     4          Activo         |
```

## Responsive exceptions

- Medium: keep Tutor, Carrera, Materias, and Estado; `Beca` moves to the row detail sheet.
- Compact: structured rows with the full name dominant and state and career visible; the row menu named `Acciones para <Tutor>` sits beside the name and holds `Ver detalle`, `Editar`, and `Desactivar tutor` or `Reactivar`. The form sheet and the confirmation dialogs become full height. The list shows every record without pagination, so it grows long with the registry.

## States

| State ID | Setup or fixture | Ready when | Differs from System states | Recovery |
| --- | --- | --- | --- | --- |
| populated | Demo seed in `tests/screenshots/demo-data.ts`, opened at `/admin/tutors` with the Admin session. | The `Lista de tutores` table is visible, or the list with that name in Compact. | Search, filters, and the Tutor list. | None |
| loading | Change the search or a filter and hold the `/api/admin/tutors` request. No existing fixture. | A `status` named `Cargando registros` has `aria-busy="true"`. | A list skeleton that preserves the columns; the header action is disabled. | None |
| empty | An active career, with no Tutors and no active filter. `tutors-screen.test.tsx` renders `state="empty"` in "exposes the empty, search-empty, error, success, and required states". | `Todavía no hay tutores` is visible. | `Todavía no hay tutores` with `Agregar el primer tutor para comenzar a organizar la cobertura.` and `Agregar tutor`. | `Agregar tutor` creates the first Tutor. |
| search-empty | Enter a search or filter that matches no Tutor. `tutors-screen.test.tsx` renders `state="search-empty"` in "exposes the empty, search-empty, error, success, and required states". | `No encontramos tutores` is visible. | `No encontramos tutores` with `Probar con otro nombre o limpiar los filtros.` and `Limpiar filtros`. | `Limpiar filtros` restores the full list. |
| error | The `/api/admin/tutors` request fails after a search or filter change. `tutors-screen.test.tsx` renders `state="error"` in "exposes the empty, search-empty, error, success, and required states". | An alert reads `No se pudo cargar la lista`. | A load failure shows the system error state `No se pudo cargar la lista` with `Reintentar`; a save or status failure shows a form banner or a message inside the confirmation dialog and preserves the input. | `Reintentar` reads the list again; after a failed save or status change, submit it again. |
| success | Save a Tutor or change its status. `tests/e2e/admin-tutor-journey.spec.ts` does it in "creates a tutor and reads derived Materias coverage". | A `status` reads `Cambios guardados`. | An inline `Cambios guardados` notice with the concise confirmation. | None |
| required-action | No career is active. `tutors-screen.test.tsx` renders it in "exposes the empty, search-empty, error, success, and required states". | `Completar el catálogo académico` is visible. | `Completar el catálogo académico` with `Es necesario contar con al menos una carrera activa para gestionar tutores.` and `Configurar carreras`, which links to `/admin/tutors/subjects?manage=careers` and opens the Careers catalog sheet there. The header shows the same link in place of `Agregar tutor`. No administrative cycle is required. | `Configurar carreras` opens the Careers catalog sheet in [Materias](subjects.md#catalog-sheets). |

## Copy

| Element | Copy |
| --- | --- |
| Title | Tutores |
| Description | Gestionar perfiles, carrera, materias y estado. |
| Primary action | Agregar tutor |
| Catalog action | Referencias de beca |
| Required action | `Completar el catálogo académico`; `Configurar carreras` |
| Empty | `Todavía no hay tutores` with `Agregar tutor` |
| Incomplete data | Datos incompletos |
| Deactivate action | Desactivar tutor |
| Reactivate action | Reactivar |
| Movement link | `Ver movimientos` |
| Scholarship section | `Referencias de beca (informativo)`, `Seleccionar las referencias de beca asociadas al tutor.`, `<n> referencia seleccionada` or `<n> referencias seleccionadas`, `No hay referencias de beca activas.` |
| No scholarship | Sin referencia |
| Unsaved changes | `¿Cerrar la ficha?`, `Hay cambios sin guardar.`, `Cerrar`, `Cancelar` |
| Error | Form banner with field errors; system error state for loads |
| Success | `El tutor se agregó correctamente.`, `Los datos del tutor se actualizaron correctamente.`, `El tutor se desactivó y sus antecedentes se conservaron.`, `El tutor se reactivó correctamente.` |

## Interaction: Add or edit a Tutor

A right side sheet, full height in Compact, titled `Agregar tutor`, `Editar <Tutor>`, or `Detalle de <Tutor>`, with an icon close control named `Cerrar panel de tutor` and a footer holding `Cerrar` and the submit action: `Agregar tutor`, or `Guardar cambios`, which stays disabled until the form changes. The detail mode is read-only and always offers `Ver movimientos`, which opens `/admin/hours/movements?tutorId=<id>`. The sheet has these sections:

1. Identidad: `Nombre` (required), `Apellido (opcional)`, `Nombre preferido (opcional)`, `Identificador institucional (opcional)`, `Horas semanales obligatorias (opcional)` with the help `Se compara con el horario planificado. No modifica el saldo.`
2. Contexto académico: `Carrera` (required) with its career badge. Changing the career clears the selected subjects.
3. Materias: the subjects of the selected career as checkboxes, each before its label, with a selection count. Inactive subjects stay visible, disabled, marked `Inactiva · se conserva como antecedente`.
4. Referencias de beca (informativo): the active scholarship references as checkboxes, each before its label, with a selection count; zero, one, or several may be selected. A reference already assigned to the Tutor that became inactive stays visible, checked, and disabled, marked `Inactiva · se conserva como antecedente`. The section records reference data only and makes no compliance or certification claim.
5. Cuenta de acceso: `Correo de la cuenta habilitada (opcional)`.
6. Estado: the current status badge; a new Tutor is created active and later changes use the row actions.
Account linking:

- The Admin may enter the normalized email of an existing enabled provisioned Tutor account.
- An empty value clears the current link while preserving the Tutor record and history.
- The interface reports distinct safe errors for unknown, non-Tutor, disabled, or already-linked accounts.
- The UI never accepts or displays an application user identifier, session identifier, or provider token.

Validation:

- First name and career are required; surname is optional and a blank surname is stored as absent.
- A duplicate institutional identifier is prevented when present.
- Weekly required hours go from 0.5 to 168 in steps of 0.5; anything else shows `Ingresar una cantidad entre 0,5 y 168 horas, en pasos de media hora.` An empty field means that the Tutor has no weekly obligation, and it does not count as `Datos incompletos`.
- Duplicate subject assignments and duplicate scholarship references are prevented.
- A newly selected scholarship reference must be active; an assigned reference that became inactive is preserved while it stays selected.

Success closes the sheet, updates the list, and shows concise feedback. A server error shows a form banner and inline field errors and preserves valid input. Unsaved changes require confirmation before dismissing the sheet by the close control, `Cerrar`, or Escape; the confirmation is the shared alert dialog with the copy above and returns focus to the sheet's close control. Reloading or leaving the site with unsaved changes asks for the browser's confirmation.

## Sheet: Referencias de beca

`Referencias de beca` in the header opens a right sheet titled `Referencias de beca`, described as `Mantener tipos de referencia y datos conocidos. Esta información es orientativa y no certifica cumplimiento.`, that manages the scholarship reference catalog. It follows the shell, content order, data, form and row, state, copy, responsive, and accessibility rules of the [catalog sheets](subjects.md#catalog-sheets) in Materias.

- Fields: `Tipo de referencia`, `Horas requeridas conocidas (informativo)` (a non-negative whole number; otherwise `Las horas requeridas deben ser un número entero no negativo.`), and `Notas`. Columns `Tipo`, `Horas conocidas` (`<n> horas` or `Sin dato`), `Notas` (`Sin notas` when empty), `Estado`.
- Actions and names: `Agregar referencia de beca`; the edit form is named `Editar referencia <tipo>`; row actions `Editar referencia <tipo>` and `Activar referencia <tipo>` or `Inactivar referencia <tipo>`.
- Empty: `Todavía no hay referencias de beca registradas.`
- Success: `La referencia de beca se creó correctamente.`, `La referencia de beca se actualizó correctamente.`, `La referencia de beca se activó correctamente.`, `La referencia de beca se inactivó y se conservaron sus relaciones.`
- After any successful mutation, the Tutor form offers the updated active references without reloading the page.

Scholarship hours and notes are informational reference data only. The UI never presents a compliance result, certification, or automatic decision from those fields.

## Interaction: Deactivate

`Desactivar tutor` opens the confirmation dialog, which states that the Tutor becomes inactive and that subjects and cycle history are preserved, and on confirmation updates the state without destroying history. `Reactivar` uses the same dialog and states that the Tutor becomes available again. A failure stays inside the dialog and allows retry. Historical Tutors are never hard-deleted.

## Accessibility

- Table headers have semantic scope.
- Row actions carry the Tutor's identity in their accessible names: `Editar <Tutor>`, `Ver materias de <Tutor>`, `Desactivar tutor <Tutor>` or `Reactivar <Tutor>`, and in Compact the menu `Acciones para <Tutor>`, whose `Ver detalle` replaces `Ver materias`. The movements link in the detail sheet is named `Ver movimientos de <Tutor>`.
- The sheet is named and traps focus.
- The status confirmation dialog returns focus to the triggering action.
- Filter labels stay programmatically associated.

## Acceptance criteria

- [ ] Historical Tutors are not hard-deleted.
- [ ] Materias is derived, not manually duplicated.
- [ ] Create, edit, deactivate, and reactivate work across supported widths.
- [ ] Error and empty states are deliberate.
- [ ] Keyboard and focus behavior are verified.
