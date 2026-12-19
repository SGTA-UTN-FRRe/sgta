---
mode: decision
status: active
---

# SGTA development roadmap

> Outcomes, order of work and evidence required to move forward.

## Objective

Help Tutorías at UTN FRRe prepare and share a weekly schedule, record and correct hour adjustments, and find tutors by career and subject. Keep existing spreadsheets useful on their own.

**Current phase:** Repository rehabilitation

## Current focus

Finish the repository work already in progress. The playbook update, unused code cleanup and Admin page guards are in place. Patch the vulnerable runtime dependencies next. Continue with account access and session revocation, then finish the database, request security, test and CI work. Preserve existing behavior during this work.

Next, simplify the product one workflow at a time. Identify what must survive before removing dependencies on cycles, legacy reports or unused screens. Then deliver the first calendar workflow on that smaller foundation, followed by the remaining retained workflows.

Two activities need no application code and can run alongside the current phase: the [schedule editor exercise](#early-usage-evidence) and the new forms for [2027 data capture](#2027-data-capture).

SGTA has a presentation deployment. [Functional status](PROJECT.md#functional-status) describes the current application and the limits of its testing. Daily use by Tutorías remains unverified. A synthetic trial, an internal release with real tutor data and institutional production are separate decisions.

## Constraints

- **One maintainer.** Prefer a complete workflow that can be tested, demonstrated and supported independently. Remove a rule or module when its replacement, consumers and data consequences are understood. Reducing the number of files is never an exit criterion.
- **Complement existing tools.** Forms, Sheets and Excel must remain useful without SGTA. Identify the source of each fact and where it is re-entered. Requiring a second maintained copy is a reason to revise the workflow.
- **Preserve meaning.** A calendar records intent. Only explicit, authorized movements change a balance. A zero balance says nothing about attendance, total work or scholarship eligibility. Corrections preserve history.
- **Preserve access and history.** Enforce access on the server, keep the last Admin available and protect private notes and balances. Current cycle boundaries and closed-period protections remain in force until a reviewed transition preserves their meaning.
- **Minimize exposure.** Use invented people and records in trials, screenshots and public demonstrations. Keep operational accounts, data and backups separate. Identified student records require institutional approval and the production controls below.
- **Keep SGTA as the working name.** A friendlier name can be tested with the area once the workflow is clear. No rename or site-wide visual change is necessary for the trial.
- **Respect approved design.** [Project Design](../design/PROJECT-DESIGN.md) and [UI Specification](../design/UI-SPEC.md) govern visible behavior. Agree on changes there before replacing existing screens. Preserve keyboard operation, focus, contrast, non-color cues and phone usability.

## Architecture decision

Keep one Next.js application with React, TypeScript, Better Auth, Drizzle and PostgreSQL. Keep the existing server routes thin. Reuse feature services for authorized page reads and HTTP requests. Keep business rules, validation, transactions and audit behavior with their owning feature. Test the existing HTTP contracts directly and verify persisted results against PostgreSQL.

Keep the presentation deployment on Vercel and Neon during rehabilitation and simplification. Review cost, account ownership, backups and recovery before operational use. A hosting change can be evaluated independently of the application structure.

Revisit a separate process only for a demonstrated need, such as an import that must resume after interruption. Measure the affected workflow first. A second API, a client rewrite and a hosting migration are outside the planned core.

## 2027 data capture

Open the new forms with the first 2027 administrative cycle, subject to coordination's review. This work is independent of application development and belongs to no phase. Responses collected with the old fields cannot be completed later, so a delay reduces what 2027 reports can show. The forms and their sheets must be useful without SGTA.

These definitions apply to the forms now and to any later integration. Coordination can correct them during the review:

- **Records.** An attention is one Tutor intervention on one matter. An activity is organized for several people. A participation is one identified student at a GET. A student links those records.
- **Figures.** Registered consultations, people served, attendance at activities and identified students have published definitions and are never added together.
- **Identity.** The student form requires DNI and accepts an optional legajo. Matching is deterministic: a matching identifier with a compatible surname links records, a conflict goes to review, and a name alone never links them.
- **Subjects.** One catalog, where a subject can belong to several careers. It lists tutored subjects plus `Seminario Universitario` and `Otra`.
- **GETs.** Each modality is its own GET, with its own responsible Tutors and declared attendance. While forms are in use, responses join a GET by subject, date and modality. An ambiguous join keeps the participation without a specific GET and changes no figure.

Integration with SGTA is later work under [Product expansion](#phase-product-expansion). Until then, responses stay in the area's sheets. Loading identified student data also requires [Production readiness](#phase-production-readiness).

## Phases

| Phase | Outcome | Depends on |
| --- | --- | --- |
| Repository rehabilitation | Account access, database behavior and verification are predictable. | None |
| Product simplification | Retained workflows have clear boundaries and historical records survive approved changes. | Repository rehabilitation |
| First calendar workflow | Coordination can prepare, change and share one week without maintaining a second copy by hand. | Product simplification |
| Core product completion | The team can manage calendars, hour balances, tutors and access in a recoverable internal environment. | First calendar workflow |
| Product expansion | Each additional capability solves a confirmed recurring task. | Core product completion. Production readiness also applies to identified student data. |
| Production readiness | An institutional owner can operate and recover the service. | Core product completion. Independent of optional expansion. |

## Phase: Repository rehabilitation

### Objective

Finish the existing maintenance work while preserving the running presentation application and its coverage.

### Scope

- Retain the playbook alignment, removal of verified dead tooling and page-level Admin checks already on the working branch.
- Patch runtime dependencies with known critical or high vulnerabilities. Keep development tooling upgrades separate.
- Protect the last enabled Admin and prevent self-lockout under concurrent changes. Revoke sessions atomically on disable or role change. Preserve bootstrap and audit rollback.
- Bound database connection waits and run queries sequentially on a shared transaction in hour writes. Exercise concurrent reversal against PostgreSQL.
- Enforce a browser security policy compatible with the application, omit untrusted audit addresses and confine browser test mode to loopback.
- Check migration history and detect schema changes missing a migration separately. Build once before browser tests, retain all required checks in CI Gate, remove assertion timeout overrides and group integration tests by domain.
- Reconcile test instructions, screenshot inventory and status links. Leave product features, schema, hosting, auth provider and visual identity unchanged.

### Exit criteria

- Unauthenticated and Tutor requests cannot read Admin page data. Competing account changes preserve an enabled Admin. Revoked sessions stay invalid, including after re-enabling an account.
- A focused hour mutation run shows one compensation under contention and no concurrent-query warning on that path. The local browser harness works and a non-local test origin is rejected.
- A synthetic schema change without a migration fails verification. Existing integration scenarios survive reorganization. `corepack pnpm verify` and CI Gate pass without weakened checks or flaky browser results.

## Phase: Product simplification

### Objective

Remove unnecessary work for operators while preserving every retained record and access boundary. Start with a dependency map for the retained workflows. Record what to keep, isolate or retire, who consumes it and how to verify preservation. Unresolved data or retention decisions block only the affected removal. Calendar export and new features can wait until the core is simpler.

### Early usage evidence

Before deciding what to remove, reconstruct one fictitious week in the existing schedule editor. This needs no code and can run during Repository rehabilitation. Record where the week comes from, what must appear in the shared image, who edits it, what is copied into another tool and the specific gaps in the editor. Use the findings to decide what to keep, isolate or retire.

### Decisions before removal

- Inventory consumers in pages, APIs, navigation, account redirects, background commands, test fixtures, documentation and exports. Check the actual target database and local import packages again. Treat historical records as potentially real and useful until their ownership, retention and recovery have been checked.
- Use the proposed defaults below during the recess so reversible work can continue. Coordination can correct any of them. Destructive changes still wait for explicit approval.
- Review the affected instructions and design decisions before replacing cycle-dependent behavior. Obtain explicit approval for schema changes, retirements and dependency removal.

| Decision | Proposed default |
| --- | --- |
| Balances across periods | Keep each period's balance separate, as recorded. Closing a period carries nothing forward, and historical periods are never summed into an opening balance. A carried balance requires an explicit, authorized movement. |
| Closed history | Keep closed periods read-only and available for consultation, including their movements, assignments and audit records. |
| Effective dates | Keep the stored dates of plans, movements and consultations, along with their original cycle reference. Do not infer or rewrite dates. |
| Tutor eligibility | Keep the current rule of active status plus membership in the cycle. If mandatory cycles are removed, active status decides and memberships remain as history. Deactivation blocks new records and leaves existing ones unchanged. |
| Existing assignments | Keep every assignment in its original plan with its times, modality and status. Do not move, merge or delete any automatically. An Admin retires an assignment explicitly. |

### Scope and exit criteria

| Boundary | Direction | Evidence before retiring an existing path |
| --- | --- | --- |
| Cycles and scholarships | Remove mandatory cycle administration from everyday work. Use dates where needed and keep multiple informational scholarship references on a tutor. | Reconcile eligibility, archived assignments, references, movements, reversals, balances by period and read-only history on a seeded upgrade. |
| Consultations and reports | Keep legacy intake and reports out of the core workflow. Retire mismatched implementations only after reviewing actual forms, report needs and consumers. | Useful source records, decisions and audit history have an approved destination. Remove only unused integrations and credentials. |
| Initial data commands | Review the cycle-dependent import and verification package separately from external surveys. | Every useful input has a preservation or replacement path before retiring commands, fixtures or documentation. |
| Tutor self-service | Defer new portal work. Preserve owner-scoped personal reads. Review team visibility separately. | Every enabled account has an appropriate landing page. No Tutor gains Admin access or loses required access as a side effect. |
| Shared calculations | Centralize effective schedule selection and movement-derived balances for retained consumers. Move settings beside their use. | The same fixture produces consistent results across views. Removed paths leave no broken navigation, APIs, tests or documentation links. |

Start with reversible changes that leave existing data intact. For changes to persisted data, use reviewed forward migrations. Exercise a fresh database and a seeded upgrade, compare before and after, and prove a recovery path before touching a shared environment. Update current-state documentation and affected specifications with each approved change. Run local verification and CI Gate on each deliverable.

## Phase: First calendar workflow

### Objective

Let coordination prepare next week's schedule, handle a change and distribute a readable version without maintaining another copy by hand. Start with the existing schedule editor.

### Scope

1. Start from the gaps recorded in the [schedule editor exercise](#early-usage-evidence).
2. Use one Admin, synthetic tutors and one weekly `Oficina` schedule. Reuse existing access, catalog and storage where possible. Allow copying a base week, changing a single shift and reopening the saved week without changing the base.
3. Export the revised week as a PNG suitable for sharing from a phone. For the demo, use the week, day, shift times and synthetic display names. Exclude private contacts, balances and notes. Confirm the shareable fields with coordination before exposing any real roster. Check readability on a phone and compare the image with the saved schedule.
4. Demonstrate the handoff on a phone. Check that the PNG is legible when shared in WhatsApp. If the team also organizes Instagram duties by week, try the same format with synthetic assignments. Defer platform-specific layouts until a concrete need is observed. Keep posting and social account management outside SGTA.
5. After export works, let enabled team members open the same designated week in a private read-only view. Reuse the current Tutor schedule surface where possible. The existing view is owner-scoped. Approve the team visibility rule and update the UI specification before widening it. Expose only the agreed schedule fields. Keep editing, other people’s private details and personal hour records out of the team view.

Keep the trial limited to the weekly workflow. Evaluate broader calendar needs separately. Anonymous student access and a public calendar require a separate publishing decision. Do not introduce a recurrence engine or connect shift edits to hour mutations.

### Exit criteria

- A browser scenario proves the original week survives an edit to its copy, the change persists after reload, and the export matches the revised week. The balance and movement history stay unchanged.
- If team visibility is approved, the exported image and private team view must use the same saved week. Verify the latest shift after a refresh, denied anonymous and disabled access, and rejected Tutor edit requests. Existing personal views remain owner-scoped. The export can ship independently while the team visibility rule is pending.
- Review changed views at 390, 768 and 1440 px, including keyboard use and visible focus. Regenerate affected README images. Inspect the exported image at phone size separately.
- A maintainer can repeat the demonstration using documented synthetic inputs and produce a legible artifact. Development can continue while institutional validation is pending.

### When coordination is available

Ask one person to repeat the exercise without coaching. Compare time with the current method and record help, duplicate work, missing details and willingness to repeat next week. Keep observations anonymous. If the image still needs manual reconstruction, fix that obstacle before widening the calendar scope. If scheduling offers little benefit, prioritize the next observed bottleneck. Only real use can establish adoption.

## Phase: Core product completion

### Objective

Complete calendars, hour balances, tutor records, catalogs, delegated access and a lightweight home. Verify the retained workflows with synthetic data. A decision to operate SGTA with real data is separate.

### Hour adjustments and history

Use the [movement handlers](../src/app/api/admin/hours/movements/route.ts), [reversal handler](../src/app/api/admin/hours/movements/%5BmovementId%5D/reverse/route.ts) and [hours page](../src/app/admin/hours/page.tsx) to verify the same workflow through HTTP and the browser.

- Starting at zero, credit 60 minutes and reverse the movement. Verify the balance after reload, preserved history and audit records. Competing reversals must produce one compensation and one conflict. Denied requests and failed audits must leave the balance unchanged.
- Treat creation retries as a separate case. Reproduce a lost response before changing behavior. Reuse an operation identifier for retries of one submission, scope it to the authenticated actor and operation, and reject conflicting input for that identifier. Commit the result atomically with the movement. Two intentional entries for the same amount must remain possible. Review any persistence change separately.

### Outcomes and acceptance

| Area | Required behavior | Limits and decisions before implementation |
| --- | --- | --- |
| Calendars | Create, copy, edit and retire independent calendars with a free title, optional period and reusable base week. Include weekends as needed. Support both `Oficina` shifts and mixed schedules with timed or untimed entries, optional tutors and modality. Export both layouts. | Confirm monthly use before building it. Keep conflicts local. A configurable warning for fewer than two in-person tutors applies only to `Oficina` and never blocks editing or export. |
| Hours | Rapid individual and group adjustments on phone and desktop, explicit tutor selection, today by default, 30/60/120 minutes or custom duration, reason, date and actor. Show signed balances, filters, paged history and direct compensation. | Confirm category mapping before retiring activity origins. Show `A favor`, `Sin deuda registrada` and `Debe horas`. Compare planned office load with weekly obligations separately. A confirmed Admin-only reset offsets positive balances atomically and leaves debts and zero balances unchanged. |
| Tutors | Maintain names, short display names, email, status, weekly hours, career and subject assignments and informational scholarship references without requiring a login. Preserve history on deactivation. | Confirm the need for phone and join date. Use initials if no approved avatar is available. Delete a mistaken entry only when unreferenced. Defer personal identifiers such as DNI and legajo. |
| Academic catalogs | Share subjects across careers, support multiple careers per tutor, use one primary career for accessible color cues, and find subjects with low or zero coverage. | Confirm `Seminario de Ingreso` names. Coverage describes declared teaching capacity. Keep search and pagination complete. |
| Access | Admins manage accounts and grant specific calendar, hours or tutor/catalog editing rights to Tutors. Enforce each permission on the server. Reserve account administration and credit resets for Admins. | Approve a read and write matrix before opening access. Deny unapproved fields by default, especially other tutors' balances and notes. Test direct API calls and revoked permissions. |
| Home and settings | Link to frequent actions, selected calendars and upcoming dates from their original sources. Keep module preferences with their workflows. | Validate what deserves space on Home. Avoid duplicate data entry and a general settings area without a demonstrated need. |

### Exit criteria

- A maintainer can demonstrate each retained workflow on synthetic data from a clean checkout. Unit, PostgreSQL, API and browser tests cover each changed boundary, including denial cases and transactional rollback.
- Agree on a warmer, calm, accessible direction through reference views before changing shared design tokens. Review all touched views on phone, tablet and desktop, including keyboard navigation and WCAG 2.2 AA checks. Resolve blocking and major findings and refresh relevant README screenshots.
- An internal release using real tutor data additionally requires a named operator, approved access, verified sign-in, a separate environment, an encrypted backup outside the primary database, a successful restore and a rollback procedure. Keep institutional use pending until these conditions hold.

## Phase: Product expansion

Select an increment only when the team can describe who uses it, what repeated work it replaces and how to verify the result. None is a prerequisite for the core.

- **Tutor portal.** Evaluate additional personal self-service separately from read-only team schedules. Restrict profile, movements and assignments to the authenticated owner. Define inactive-account behavior before changing current access.
- **GETs and activities.** Distinguish planning from completion. Reuse date, topic, modality, link and responsible tutors for calendars and shareable materials. Credit hours only through an explicit authorized decision per participant.
- **Surveys and reporting.** Integrate the forms from [2027 data capture](#2027-data-capture) using its definitions. Agree on duplicates and retention before integration. Preserve raw inputs and version mappings, normalize deterministically, review exceptions and prove that re-importing the same source changes no totals. Validate safe CSV, PDF or spreadsheet exports individually.
- **Optional assistance.** Consider AI only for a measurable review or drafting task with an approved cost limit, synthetic inputs and human review. Keep calculations deterministic and the entire workflow usable without it.

**Exit criteria.** Each increment works independently, preserves external tools, demonstrates the agreed improvement and passes authorization, privacy and regression checks. Integration never writes to the forms or their sheets, and no external publication follows from this roadmap.

## Phase: Production readiness

An institutional release requires a decision by Tutorías. It can proceed without building every optional module.

- Name owners for accounts, budget, maintenance and incident response. Validate normal recurring costs, portability and the procedure to transfer ownership.
- Approve the purpose, access, retention and anonymization of personal records. Verify session handling, audit boundaries and safe logs. Keep identified student data outside new workflows until these controls are approved and tested.
- Isolate production, presentation and previews. Rehearse migrations, secret rotation, deployment, rollback, automated encrypted backups and a timed restore. Review performance on representative synthetic volumes.
- Verify accessibility and actual workflows with intended users. Close critical and high-severity defects. Provide tracked operating instructions that another authorized maintainer can follow unaided.

**Exit criteria.** An authorized maintainer can deploy, monitor, recover and hand over the service. Record observed recovery time, tested permissions, user feedback and remaining limitations without publishing personal records or credentials.

## Maintenance

Keep one current phase and a matching row and section. Remove completed sections and rows when advancing, update dependencies and preserve outstanding decisions. Record implemented capabilities in the [project overview](PROJECT.md), [architecture](ARCHITECTURE.md), [testing guide](TESTING.md) and [deployment guide](DEPLOYMENT.md) only when supported by evidence.
