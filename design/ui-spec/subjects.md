# View: Materias

Global rules, system states, and the route inventory live in [UI-SPEC](../UI-SPEC.md).

- Route: `/admin/tutors/subjects`. Access: Admin.
- Purpose and success condition: inspect which Tutors cover each Subject, derived from canonical Subject, TutorSubject, and Tutor status facts without requiring an administrative cycle; the Admin finds coverage without a separately maintained list.
- Primary action: none; Tutor assignments are edited in [Tutores](tutors.md). The header carries four quiet outline actions: `Gestionar carreras` and `Gestionar materias`, which open the [catalog sheets](#catalog-sheets) for Careers and Subjects, `Ver tutores` (to `/admin/tutors`), and `Actualizar`, which reads the coverage again.

## Content order

1. Page header below Tutores, with a breadcrumb back to `Tutores`, the description `Tutores disponibles por materia.`, `Gestionar carreras`, `Gestionar materias`, `Ver tutores`, and `Actualizar`.
2. Search: `Buscar materia, carrera o tutor`, matching the Subject name, the career name, and each Tutor's formal name, first name, last name, preferred display name, and institutional identifier. The term is kept in the `search` URL parameter (replacing the history entry, preserving other parameters and the fragment); `Limpiar filtros` appears while a term is set.
3. Coverage context: `Criterio de cobertura` with `Solo tutores activos con asignación vigente.` and `Horas planificadas` with `No disponibles en esta vista hasta contar con datos de horarios.`, because the coverage read model has no schedule data.
4. Result count: `Mostrando <n> materia con cobertura.` or `Mostrando <n> materias con cobertura.`
5. Subject list, ordered by career and then Subject name: the Subject name, its career as a `CareerBadge`, and its Tutors ordered by last and first name. The list contains only active Subjects of active careers that have at least one active Tutor assigned to it; a Subject without such a Tutor does not appear. Each Tutor is a link with the formal name (`Apellido, Nombre`) to `/admin/tutors?search=<formal name>`. A status badge appears only when it is not the default: `Inactiva` on a Subject, and `Inactivo` with `Relación histórica` on a Tutor.
6. The coverage summary reads `Sin cobertura activa`, `1 tutor activo`, or `<n> tutores activos`, followed by `+ 1 histórico` or `+ <n> históricos` when inactive Tutors are listed.

This view is never independently edited as another source of truth. The Career and Subject catalogs it derives from are managed in its catalog sheets.

## Wireframe

Wide:

```text
Tutores > Materias
Materias     [Gestionar carreras] [Gestionar materias] [Ver tutores] [Actualizar]
Tutores disponibles por materia.

[Buscar materia, carrera o tutor]

CRITERIO DE COBERTURA                     HORAS PLANIFICADAS
Solo tutores activos con asignación ...   No disponibles en esta vista ...

Mostrando 14 materias con cobertura.
Materia                       Carrera     Cobertura activa
Algoritmos y Estructuras ...  (ISI)       2 tutores activos            ^
                                          Benítez, Lucía
                                          Quiroga, Tomás
```

## Responsive exceptions

- Wide (from 1280px): an expandable table with `Materia`, `Carrera`, and `Cobertura activa`; each row's coverage summary is a disclosure, open by default, that lists the Tutors below a divider.
- Medium (from 768px): a compact table with `Materia`, `Carrera`, and `Tutores`, listing the Tutors directly.
- Compact (below 768px): a disclosure list per Subject; the closed summary shows the Subject name, its career badge, and the coverage summary, and opening it lists the Tutors.
- The coverage context stacks in Compact and uses two columns from Medium.
- The header actions sit below the title and wrap until Wide.

## States

| State ID | Setup or fixture | Ready when | Differs from System states | Recovery |
| --- | --- | --- | --- | --- |
| populated | Demo seed in `tests/screenshots/demo-data.ts`, opened at `/admin/tutors/subjects` with the Admin session. | The `Cobertura de materias` table is visible, or the list with that name in Compact. | Search, coverage context, result count, and the derived Subject list. | None |
| loading | Activate `Actualizar` and hold the `/api/admin/tutors/subjects` request. `subject-coverage-screen.test.tsx` renders `state="loading"` in "shows a loading skeleton and recovers from a server error". | A `status` named `Cargando cobertura de materias` has `aria-busy="true"`. | While `Actualizar` or `Reintentar` reads again, the search and `Actualizar` are disabled and the context and list are replaced by a list skeleton announced as `Cargando cobertura de materias`. | None |
| empty | No active Subject has an active Tutor assigned. `subject-coverage-screen.test.tsx` renders it in "renders the empty state with navigation to the canonical tutor workflow". | `Todavía no hay cobertura` is visible. | `Todavía no hay cobertura` with `Las materias con tutores activos aparecerán aquí cuando existan asignaciones vigentes.` and a `Gestionar tutores` link to `/admin/tutors`. | `Gestionar tutores` opens Tutores to assign Subjects. |
| search-empty | Enter a search that matches no Subject, career, or Tutor. `subject-coverage-screen.test.tsx` does it in "supports search-empty recovery without changing the canonical data". | `No encontramos cobertura` is visible. | `No encontramos cobertura` with `Probar con otro término o limpiar la búsqueda para ver toda la cobertura.`; `Limpiar filtros` in the search bar restores the full list without reading again. | `Limpiar filtros` clears the search. |
| error | The coverage read fails. `subject-coverage-screen.test.tsx` renders it in "shows a loading skeleton and recovers from a server error". | An alert reads `No se pudo cargar la cobertura`. | `No se pudo cargar la cobertura` with `Reintentar para volver a consultar las materias.` and `Reintentar`; the search and list are hidden and the header keeps `Gestionar carreras`, `Gestionar materias`, and `Ver tutores`. | `Reintentar` reads the coverage again. |

## Copy

| Element | Copy |
| --- | --- |
| Title | Materias |
| Description | Tutores disponibles por materia. |
| Primary action | None |
| Header actions | Gestionar carreras; Gestionar materias; Ver tutores; Actualizar |
| Search label | Buscar materia, carrera o tutor |
| Clear search | Limpiar filtros |
| Context labels | Criterio de cobertura; Horas planificadas |
| Coverage criterion | Solo tutores activos con asignación vigente. |
| Planned hours | No disponibles en esta vista hasta contar con datos de horarios. |
| Result count | `Mostrando <n> materias con cobertura.` |
| Coverage summary | `Sin cobertura activa`; `1 tutor activo`; `<n> tutores activos`; `+ <n> históricos` |
| Historical Tutor | Inactivo; Relación histórica |
| Empty | Todavía no hay cobertura |
| Empty action | Gestionar tutores |
| Error | No se pudo cargar la cobertura |
| Error description | Reintentar para volver a consultar las materias. |
| Loading | Cargando cobertura de materias |
| Success | None in the page; catalog confirmations appear inside the catalog sheets |

## Catalog sheets

The Career and Subject catalogs are managed from this view in two right `Sheet` overlays, one per catalog. [Tutores](tutors.md) and [Horas](hours.md) host their own catalogs with the same rules.

- Triggers: `Gestionar carreras` opens `Carreras`; `Gestionar materias` opens `Materias`. Arriving with `?manage=careers` or `?manage=subjects` opens the matching sheet; closing it removes the parameter, replacing the history entry and keeping the other parameters.
- Shell: a right sheet, full height in Compact, titled with the catalog name, with its description, a count badge of active values (`5 activas`), and an icon close control named `Cerrar`. Escape and the close control dismiss it; focus returns to its trigger, or to the page heading when the sheet opened on arrival.
- Content order: the sheet header, the catalog feedback region and the pending status when present, the add and edit form, then the responsive list or table of every value.
- Data: on open, the sheet reads its complete catalog, active and inactive (`?status=ALL`); the host page keeps reading only the active options it needs. After any successful mutation the host refreshes what depends on the catalog: here, the coverage.
- Forms and rows: `Editar` on a row loads it into the form, which is then named `Editar <entidad> <nombre>` and offers `Guardar cambios` and `Cancelar`; each row offers `Editar` plus `Activar` or `Inactivar`. Inactive values remain visible for historical context, but inactive Careers cannot be selected for new Subjects and inactive catalog values are not offered as new Tutor form options. No sheet offers a hard-delete action. Status badges read `Activa` or `Inactiva`.
- Careers (`Carreras`, `Mantener las carreras disponibles para el contexto académico de los tutores.`): `Nombre de la carrera`, `Color en Horarios`; columns `Carrera`, `Color`, `Estado`; add action `Agregar carrera`.
- Subjects (`Materias`, `Administrar materias dentro de una carrera activa. Las relaciones históricas se conservan.`): `Nombre de la materia` and a required `Carrera` selection whose inactive options read `<Carrera> · inactiva` and are disabled; without an active Career, `Agregar materia` is disabled and `Crear o activar una carrera antes de agregar materias.` explains why. Columns `Materia`, `Carrera` (career badge and name), `Estado`; add action `Agregar materia`.

### Career color

The career form includes the `Color en Horarios` field, and the career list shows each career's color.

- Field: a radio group of the eight palette colors. Each option shows a career badge preview with the career's abbreviation in that color, followed by the Spanish color label (`Azul`, `Esmeralda`, `Violeta`, `Amarillo`, `Cian`, `Magenta`, `Lima`, `Grafito`); the radio's accessible name is the color label. Options lay out in two columns in Compact and four from `sm`.
- Description in edit mode: `Identifica a los tutores de esta carrera en la grilla de horarios.`
- Description in create mode adds a second sentence: `Identifica a los tutores de esta carrera en la grilla de horarios. Si no se elige un color, se asigna automáticamente el menos usado.`
- List cell (`Color` column in Wide and Medium, and the Compact list item): the career badge followed by the Spanish color label.
- The server rejects values outside the palette; a color change follows the career audit trail.

### Catalog sheet states

| State ID | Setup or fixture | Ready when | Differs from System states | Recovery |
| --- | --- | --- | --- | --- |
| catalog-loading | Open a catalog sheet and hold its `?status=ALL` read. `catalog-sheets.test.tsx` holds it in "loads the complete catalog on open and retries a failed read". | A `status` named `Cargando catálogo` is visible inside the sheet. | `Cargando catálogo…` with a thin skeleton line replaces the form and list. | None |
| catalog-populated | Demo seed, then `Gestionar carreras` or `Gestionar materias`. | The `Carreras registradas` or `Materias registradas` table is visible, or the list with that name in Compact. | Form and list. | None |
| catalog-empty | A catalog without values. `catalog-sheets.test.tsx` renders it in "explains the missing active career and the empty catalog". | `Todavía no hay materias registradas.` is visible. | A muted line below the form, which is the add action: `Todavía no hay carreras registradas.` or `Todavía no hay materias registradas.` | Submit the form to add the first value. |
| catalog-error | The catalog read fails. `catalog-sheets.test.tsx` does it in "loads the complete catalog on open and retries a failed read". | An alert reads `No se pudo cargar el catálogo.` | `No se pudo cargar el catálogo.` with `Reintentar para volver a consultar los datos.` and `Reintentar` replaces the form and list. A session or permission reason replaces the description (`La sesión expiró. Volver a iniciar sesión para continuar.`, `La cuenta no tiene permisos para administrar este catálogo.`). | `Reintentar` reads the catalog again. |
| catalog-saving | Submit the form or a status action and hold the request. | A `status` named `Guardando cambios` is visible. | `Guardando cambios…` with a thin skeleton line above the form; the form and every row action are disabled. | None |
| catalog-save-error | A save is rejected. `catalog-sheets.test.tsx` does it in "preserves the input and focus on a duplicate conflict". | An alert inside the sheet reads the reason. | The specific reason in the catalog feedback region while the form stays filled and focus returns to its first field, with no retry action; server validation remains authoritative. Reasons include duplicate names, invalid Career and Subject combinations, and an inactive selection; the fallback is `No se pudieron guardar los cambios. Intentar nuevamente.` | Correct the form and submit it again. |
| catalog-success | Submit the form or a status action. `catalog-sheets.test.tsx` does it in "creates and edits a career with its color". | A `status` named `Resultado del catálogo` reads the confirmation. | `<Entidad> se creó correctamente.`, `<Entidad> se actualizó correctamente.`, `<Entidad> se activó correctamente.`, or `<Entidad> se inactivó y se conservaron sus relaciones.` | None |

### Catalog sheet copy

| Element | Copy |
| --- | --- |
| Triggers | Gestionar carreras; Gestionar materias |
| Sheet titles | Carreras; Materias |
| Count badge | `<n> activas` |
| Catalog actions | Agregar carrera; Agregar materia; Editar; Guardar cambios; Cancelar; Activar; Inactivar |
| Career color field | Color en Horarios |
| Loading | Cargando catálogo… |
| Pending save | Guardando cambios… |
| Empty | Todavía no hay carreras registradas.; Todavía no hay materias registradas. |
| Load error | `No se pudo cargar el catálogo.` with `Reintentar para volver a consultar los datos.` and `Reintentar` |
| Save error fallback | No se pudieron guardar los cambios. Intentar nuevamente. |
| Permission error | La cuenta no tiene permisos para administrar este catálogo. |
| Success | La carrera se creó correctamente.; La materia se actualizó correctamente. (and the matching line for each action) |

### Catalog sheet responsive behavior

- Wide: full catalog tables with labeled row actions.
- Medium: tables keep every column; the `Materias` career cell shows only the career badge, whose accessible name and tooltip are the career name; `Editar` shows only its icon and keeps its accessible name; row actions stay on one line.
- Compact: the sheet is full width and height; each catalog becomes a list of items with the name and row actions, then the remaining fields; forms are one column.

### Catalog sheet accessibility

- The sheet is a named dialog that contains focus, closes with Escape, and returns focus as described above.
- Every catalog form is named (`Agregar carrera`, `Editar carrera <nombre>`, `Agregar materia`, `Editar materia <nombre>`); row actions carry the entity and its name (`Editar materia Física I`, `Inactivar carrera <nombre>`).
- The feedback region is an alert for failures and a polite status named `Resultado del catálogo` for success; the loading and pending statuses are polite statuses named by their message.

## Accessibility

- The table and the Compact list are both named `Cobertura de materias`; the table caption is visually hidden and the Subject name is the row header.
- Each Tutor link is named `Ver tutor <formal name>`; each Tutor list is named `Tutores asociados`.
- Coverage summaries are native disclosures operable with Enter and Space; their chevron is decorative.
- The result count is a polite live region; the loading skeleton is a `status`, the error is an `alert`.
- Career badges carry the full career name as their accessible name.
- `Gestionar carreras` and `Gestionar materias` announce that they open a dialog.
