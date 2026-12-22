---
status: active
---

# SGTA development roadmap

> Outcomes, order of work and evidence required to move forward.

## Objective

Help Tutorías at UTN FRRe prepare and share a weekly schedule, record and correct hour adjustments, and find tutors by career and subject. Keep existing spreadsheets useful on their own.

**Current phase:** First calendar workflow

## Current focus

Deliver the first calendar workflow on the simplified foundation. The retained workflows run without mandatory administrative cycles, share one implementation of effective schedules and hour balances, and manage their reference catalogs beside the screens that use them. Then complete the remaining retained workflows.

Two activities need no application code and can run alongside the current phase: the [schedule editor exercise](#early-usage-evidence), whose findings set this phase's scope, and the new forms for [2027 data capture](#2027-data-capture).

SGTA has a presentation deployment. [Functional status](PROJECT.md#functional-status) describes the current application and the limits of its testing. Daily use by Tutorías remains unverified. A synthetic trial, an internal release with real tutor data and institutional production are separate decisions.

## Constraints

- **One maintainer.** Prefer a complete workflow that can be tested, demonstrated and supported independently. Remove a rule or module when its replacement, consumers and data consequences are understood. Reducing the number of files is never an exit criterion.
- **Complement existing tools.** Forms, Sheets and Excel must remain useful without SGTA. Identify the source of each fact and where it is re-entered. Requiring a second maintained copy is a reason to revise the workflow.
- **Preserve meaning.** A calendar records intent. Only explicit, authorized movements change a balance. A zero balance says nothing about attendance, total work or scholarship eligibility. Corrections preserve history.
- **Preserve access and history.** Enforce access on the server, keep the last Admin available and protect private notes and balances. Closed periods stay read-only and keep their own balance.
- **Minimize exposure.** Use invented people and records in trials, screenshots and public demonstrations. Keep operational accounts, data and backups separate. Identified student records require institutional approval and the production controls below.
- **Keep SGTA as the working name.** A friendlier name can be tested with the area once the workflow is clear. No rename or site-wide visual change is necessary for the trial.
- **Respect approved design.** [Project Design](../design/DESIGN.md) and [UI Specification](../design/UI-SPEC.md) govern visible behavior. Agree on changes there before replacing existing screens. Preserve keyboard operation, focus, contrast, non-color cues and phone usability.

## Architecture decision

Keep one Next.js application with React, TypeScript, Better Auth, Drizzle and PostgreSQL. Keep the existing server routes thin. Reuse feature services for authorized page reads and HTTP requests. Keep business rules, validation, transactions and audit behavior with their owning feature. Test the existing HTTP contracts directly and verify persisted results against PostgreSQL.

Keep the presentation deployment on Vercel and Neon while the core is completed. Review cost, account ownership, backups and recovery before operational use. A hosting change can be evaluated independently of the application structure.

Revisit a separate process only for a demonstrated need, such as an import that must resume after interruption. Measure the affected workflow first. A second API, a client rewrite and a hosting migration are outside the planned core.

## 2027 data capture

Open the new forms with the first 2027 administrative cycle, subject to coordination's review. This work is independent of application development and belongs to no phase. Responses collected with the old fields cannot be completed later, so a delay reduces what 2027 reports can show. The forms and their sheets must be useful without SGTA.

These definitions apply to the forms now and to any later integration. Coordination can correct them during the review:

- **Records.** An attention is one Tutor intervention on one matter. An activity is organized for several people. A participation is one identified student at a GET. A student links those records.
- **Figures.** Registered consultations, people served, attendance at activities and identified students have published definitions and are never added together.
- **Identity.** The student form requires DNI and accepts an optional legajo. Matching is deterministic: a matching identifier with a compatible surname links records, a conflict goes to review, and a name alone never links them.
- **Subjects.** One catalog, where a subject can belong to several careers. It lists tutored subjects plus `Seminario Universitario` and `Otra`.
- **GETs.** Each modality is its own GET, with its own responsible Tutors and declared attendance. While forms are in use, responses join a GET by subject, date and modality. An ambiguous join keeps the participation without a specific GET and changes no figure.

Integration with SGTA is later work under [Surveys and reporting](#phase-surveys-and-reporting). Until then, responses stay in the area's sheets. Loading identified student data also requires [Production readiness](#phase-production-readiness).

## Phases

| Phase | Outcome | Depends on |
| --- | --- | --- |
| First calendar workflow | Coordination can prepare, change and share one week without maintaining a second copy by hand. | None |
| Core product completion | The team can manage calendars, hour balances, tutors and access in a recoverable internal environment. | First calendar workflow |
| Visual renewal | Every retained view follows one approved warm, calm and accessible direction. | Core product completion, including its approved [visual direction](#visual-direction) |
| GETs and activities | The team can plan a GET or another activity, share it and record what happened. | Visual renewal |
| Surveys and reporting | The area can produce its reports from reviewed records with defined figures. | GETs and activities. Production readiness also applies to identified student data. |
| Tutor portal and in-app capture | Tutors can consult their own information and record their own work once. | GETs and activities. Surveys and reporting for consultation capture. |
| Production readiness | An institutional owner can operate and recover the service. | Core product completion. Independent of the visual and expansion phases. |
| Pilot and cutover | Tutorías works from reconciled data in SGTA without maintaining a duplicate spreadsheet. | Production readiness |

GETs and activities, Surveys and reporting, and Tutor portal and in-app capture are expansion phases. Start one only when the team can describe who uses it, what repeated work it replaces and how to verify the result. None is a prerequisite for the core or for production. Each must work independently, preserve external tools and pass authorization, privacy and regression checks. No external publication follows from this roadmap.

Later phases state only their objective, limits and exit criteria. Define their detailed scope when they are planned. Unplanned outcomes wait in [Deferred](#deferred).

## Phase: First calendar workflow

### Objective

Let coordination prepare next week's schedule, handle a change and distribute a readable version without maintaining another copy by hand. Start with the existing schedule editor.

### Early usage evidence

Before changing the editor, reconstruct one fictitious week in it. This needs no code. Record where the week comes from, what must appear in the shared image, who edits it, what is copied into another tool and the specific gaps in the editor. Use the findings to set the scope below.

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

### Visual direction

Decide the direction after the hours work and before building independent calendars or the new Home, so those screens are built once. This step produces a decision. Applying it to the whole product belongs to [Visual renewal](#phase-visual-renewal).

- Prepare reference views of Horarios, Horas and Inicio with synthetic data, on phone and desktop. Take warmth, calm, typography, spacing and clarity from the Claude interface as inspiration, with an identity that belongs to SGTA. Do not copy its brand or components.
- Settle the color question on those views. The approved design uses saturated colors and excludes pastels, while the renewal asks for warm and soft tones. Compare at least one option that keeps saturated color for careers and states over a warm, calm base.
- Decide whether the current type families stay. Check contrast, non-color cues, focus and legibility on the reference views before approval.
- Record the approved direction in [Project Design](../design/DESIGN.md). Change shared tokens only after that approval. Hours, tutors, catalogs and access can continue on the current design meanwhile.

### Outcomes and acceptance

| Area | Required behavior | Limits and decisions before implementation |
| --- | --- | --- |
| Calendars | Create, copy, edit and retire independent calendars with a free title, optional period and reusable base week. Include weekends as needed. Support both `Oficina` shifts and mixed schedules with timed or untimed entries, optional tutors and modality. Export both layouts. | Approve the [visual direction](#visual-direction) first. Confirm monthly use before building it. Keep conflicts local. A configurable warning for fewer than two in-person tutors applies only to `Oficina` and never blocks editing or export. |
| Hours | Rapid individual and group adjustments on phone and desktop, explicit tutor selection, today by default, 30/60/120 minutes or custom duration, reason, date and actor. Show signed balances, filters, paged history and direct compensation. | Confirm category mapping before retiring activity origins. Show `A favor`, `Sin deuda registrada` and `Debe horas`. Compare planned office load with weekly obligations separately. A confirmed Admin-only reset offsets positive balances atomically and leaves debts and zero balances unchanged. |
| Tutors | Maintain names, short display names, email, status, weekly hours, career and subject assignments and informational scholarship references without requiring a login. Preserve history on deactivation. | Confirm the need for phone and join date. Use initials if no approved avatar is available. Delete a mistaken entry only when unreferenced. Defer personal identifiers such as DNI and legajo. |
| Academic catalogs | Share subjects across careers, support multiple careers per tutor, use one primary career for accessible color cues, and find subjects with low or zero coverage. | Confirm `Seminario de Ingreso` names. Coverage describes declared teaching capacity. Keep search and pagination complete. |
| Access | Admins manage accounts and grant specific calendar, hours or tutor/catalog editing rights to Tutors. Enforce each permission on the server. Reserve account administration and credit resets for Admins. | Approve a read and write matrix before opening access. Deny unapproved fields by default, especially other tutors' balances and notes. Test direct API calls and revoked permissions. |
| Home and settings | Link to frequent actions, selected calendars and upcoming dates from their original sources. Keep module preferences with their workflows. | Approve the [visual direction](#visual-direction) first. Validate what deserves space on Home. Avoid duplicate data entry and a general settings area without a demonstrated need. |

### Exit criteria

- A maintainer can demonstrate each retained workflow on synthetic data from a clean checkout. Unit, PostgreSQL, API and browser tests cover each changed boundary, including denial cases and transactional rollback.
- The visual direction is approved and recorded in Project Design. Review all touched views on phone, tablet and desktop, including keyboard navigation and WCAG 2.2 AA checks. Resolve blocking and major findings and refresh relevant README screenshots.
- An internal release using real tutor data additionally requires a named operator, approved access, verified sign-in, a separate environment, an encrypted backup outside the primary database, a successful restore and a rollback procedure. Keep institutional use pending until these conditions hold.

## Phase: Visual renewal

### Objective

Apply the approved direction to every retained view once the core workflows are stable, before new modules add more screens.

### Limits

- Change shared tokens and primitives first, then review each view. Do not restyle at the call site or keep two visual systems.
- Preserve workflows, routes, permissions and data. Handle a workflow problem found during the review as separate work.
- Keep a single light color scheme.

### Exit criteria

- Project Design, the UI specification and the implemented tokens describe the same system, without leftovers from the previous direction.
- Every view passes the review at 390, 768 and 1440 px, including keyboard use, visible focus and WCAG 2.2 AA checks, with no open blocking or major findings.
- Career colors and states remain distinguishable without relying on color. The exported schedule image follows the direction and stays legible on a phone.
- README screenshots are regenerated.

## Phase: GETs and activities

### Objective

Let the team plan GETs and other activities, share them and record their result, because activities serve many people and must appear in the area's reports.

### Limits

- Distinguish planning from completion. Use the [2027 data capture](#2027-data-capture) definitions: each modality is its own GET, with its own responsible Tutors and declared attendance.
- Reuse date, topic, modality, link and responsible Tutors for calendars and shareable materials without entering them again.
- Credit hours only through an explicit authorized decision per participant.
- Let a Tutor organize a GET without becoming an Admin. Approve that permission in the access matrix first.
- Keep identified participations in Surveys and reporting. Keep these activities distinct from the ones stored as origins of older hour movements.

### Exit criteria

- An authorized person can plan, change, cancel and complete a GET, with its change history preserved. The server rejects anyone without that permission.
- A GET whose date passed without a recorded result is visible as pending.
- The shared material matches the saved GET and is legible on a phone.
- Completing an activity changes no hour balance by itself.

## Phase: Surveys and reporting

### Objective

Turn the forms' responses into reviewed records, and generate the area's reports from them with traceable figures.

### Limits

- Use the [2027 data capture](#2027-data-capture) definitions. Integration never writes to the forms or their sheets, which keep working without SGTA.
- Agree on duplicates, retention and the report structure with coordination before integration.
- Preserve raw inputs and version mappings, normalize deterministically and send only genuine exceptions to review. A record under review still counts.
- Load identified student data only after Production readiness.
- Keep the archived consultation tables untouched in PostgreSQL until this integration decides their destination.
- Exclude grades, causal claims and scholarship certification.

### Exit criteria

- Importing the same source again changes no totals. Reordered or deleted source rows neither duplicate nor lose records, and a correction made in SGTA survives a new import.
- Every report states its period, cutoff, filters and pending reviews. Registered consultations, people served, attendance and identified students are never added together.
- Reports with aggregated figures contain no personal identifiers. The server limits any report with student data to authorized people.
- Each approved export format, such as CSV, PDF or a spreadsheet, is validated individually, contains every filtered row and encodes user-controlled values safely.

## Phase: Tutor portal and in-app capture

### Objective

Give each Tutor their own information in one place, and let them record a consultation or the result of an activity from a phone when that replaces a form step.

### Limits

- Evaluate personal self-service separately from read-only team schedules. Restrict profile, movements and assignments to the authenticated owner.
- Define inactive-account behavior before changing current access.
- Approve the write rule before opening it: a Tutor writes only their own consultations and the activities they are responsible for.
- Decide with coordination what happens to each form when SGTA offers the same function. A record is never entered in both places. The student form stays, because students do not sign in to SGTA.

### Exit criteria

- Direct requests for another Tutor's information or records are rejected by the server, and every change leaves an audit record.
- Records from the forms and from SGTA follow the same definitions and produce the same figures.
- Tutors complete the capture flow on their own phones without coaching.

## Phase: Production readiness

An institutional release requires a decision by Tutorías. It can proceed without the visual renewal or any expansion phase.

- Name owners for accounts, budget, maintenance and incident response. Validate normal recurring costs, portability and the procedure to transfer ownership.
- Approve the purpose, access, retention and anonymization of personal records. Verify session handling, audit boundaries and safe logs. Keep identified student data outside new workflows until these controls are approved and tested.
- Isolate production, presentation and previews. Rehearse migrations, secret rotation, deployment, rollback, automated encrypted backups and a timed restore. Review performance on representative synthetic volumes.
- Verify accessibility and actual workflows with intended users. Close critical and high-severity defects. Provide tracked operating instructions that another authorized maintainer can follow unaided.

**Exit criteria.** An authorized maintainer can deploy, monitor, recover and hand over the service. Record observed recovery time, tested permissions, user feedback and remaining limitations without publishing personal records or credentials.

## Phase: Pilot and cutover

### Objective

Move validated operational data into production, prove the main workflows with the team and retire the duplicate spreadsheet work.

### Limits

- Include only the workflows that are complete when the pilot is planned. Do not add modules during it.
- Keep the existing spreadsheets as the reference until the agreed cutoff.
- Record opening hour balances as explicit movements, so every balance stays reconstructable.

### Exit criteria

- Tutors, catalogs, schedules and opening balances reconcile with the approved source records. The responsible Admin reviews every exception.
- The parallel period, the cutoff date, the conditions to proceed and the conditions to abort are agreed before the change. The way back is rehearsed.
- An Admin and several Tutors complete their regular work in SGTA without unresolved defects that block it.
- User guidance and the maintainer handover are complete, and the first stable release is tagged.

## Deferred

These outcomes have no phase. Each returns only when a confirmed need brings it back, with its scope reviewed against the product at that time.

| Outcome | Last known scope | Needed first |
| --- | --- | --- |
| 2026 history | Load the 2026 consultations and activities, identified by origin and never presented as directly comparable with 2027. Earlier detail is available with `git show f1850e6:docs/DEVELOPMENT-ROADMAP.md`. | Surveys and reporting, and a decision on the archived consultation tables. |
| Exam agenda | Midterms, make-up exams, finals and entry-course evaluations by subject or career, beside the week's GETs. | GETs and activities, and a person who maintains the exams. |
| Public page | Information for students without signing in, such as office hours, GETs and contact channels. | A separate publishing decision by Tutorías. |
| Optional assistance | AI for a measurable review or drafting task, with an approved cost limit, synthetic inputs and human review. Calculations stay deterministic and the workflow stays usable without it. | A measured task that justifies it. |

## Maintenance

Keep one current phase and a matching row and section. Remove completed sections and rows when advancing, update dependencies and preserve outstanding decisions. When an unfinished outcome leaves a phase, move it to [Deferred](#deferred) or record the decision to drop it. Record implemented capabilities in the [project overview](PROJECT.md), [architecture](ARCHITECTURE.md), [testing guide](TESTING.md) and [deployment guide](DEPLOYMENT.md) only when supported by evidence.
