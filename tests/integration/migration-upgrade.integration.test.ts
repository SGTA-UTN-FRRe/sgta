import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { CAREER_COLORS } from "@/shared/career-color";
import migrationJournal from "../../drizzle/meta/_journal.json";
import { createDatabaseHandle, type DatabaseHandle } from "@/db/client-core";
import {
  getHourWorkspace,
  HOUR_ERROR_CODES,
  listHourBalances,
  listHourMovements,
  reverseHourMovement,
} from "@/features/hours/hour-service";
import {
  getScheduleWorkspace,
  SCHEDULE_ERROR_CODES,
  updateSchedulePlan,
} from "@/features/schedules/schedule-service";
import {
  getTutorSelfServiceHours,
  getTutorSelfServiceSchedule,
  getTutorSelfServiceSummary,
} from "@/features/tutor-self-service/tutor-self-service-service";
import {
  getTutorDetail,
  listSubjectCoverage,
  listTutors,
} from "@/features/tutors/tutor-service";

import { getIntegrationConnectionString } from "./setup";

const migrationsFolder = path.resolve("drizzle");

// Copies the committed migrations up to and including `lastIndex` into a temporary folder.
async function createPartialMigrationsFolder(lastIndex: number) {
  const folder = await mkdtemp(path.join(tmpdir(), "sgta-legacy-migrations-"));
  const entries = migrationJournal.entries.filter(({ idx }) => idx <= lastIndex);
  await mkdir(path.join(folder, "meta"));
  await writeFile(path.join(folder, "meta", "_journal.json"),
    JSON.stringify({ ...migrationJournal, entries }));
  await Promise.all(entries.map(({ tag }) => copyFile(
    path.join(migrationsFolder, `${tag}.sql`), path.join(folder, `${tag}.sql`),
  )));
  return folder;
}

// Runs `scenario` against a disposable database that is dropped afterwards.
async function withScratchDatabase(
  databaseName: string,
  scenario: (handle: DatabaseHandle) => Promise<void>,
) {
  const administrativeUrl = new URL(getIntegrationConnectionString());
  administrativeUrl.pathname = "/postgres";
  const administrativePool = new Pool({ connectionString: administrativeUrl.toString() });
  const scratchUrl = new URL(getIntegrationConnectionString());
  scratchUrl.pathname = `/${databaseName}`;
  let databaseCreated = false;

  try {
    await administrativePool.query(`CREATE DATABASE ${databaseName}`);
    databaseCreated = true;
    const handle = createDatabaseHandle({ connectionString: scratchUrl.toString() });
    // `pool.end()` resolves before its clients finish disconnecting; wait for each one so the
    // forced drop never terminates a live backend and surfaces an unhandled `57P01` error.
    const clientsEnded: Promise<void>[] = [];
    handle.pool.on("connect", (client) => {
      clientsEnded.push(new Promise((resolve) => client.once("end", () => resolve())));
    });
    try {
      await scenario(handle);
    } finally {
      await handle.close();
      await Promise.all(clientsEnded);
    }
  } finally {
    try {
      if (databaseCreated) await administrativePool.query(`DROP DATABASE ${databaseName} WITH (FORCE)`);
    } finally {
      await administrativePool.end();
    }
  }
}

function identifier(value: number) {
  return `10000000-0000-4000-8000-${String(value).padStart(12, "0")}`;
}

const ids = {
  admin: "upgrade-admin",
  tutorUser: "upgrade-tutor-user",
  career: identifier(1),
  cycle: identifier(2),
  tutor: identifier(3),
  regularPlan: identifier(4),
  specialPlan: identifier(5),
  dutyAssignment: identifier(6),
  recoveryAssignment: identifier(7),
  dutyOccurrence: identifier(8),
  recoveryOccurrence: identifier(9),
  attendance: identifier(10),
  absenceCategory: identifier(11),
  recoveryCategory: identifier(12),
  activity: identifier(13),
  credit: identifier(14),
  absenceDebit: identifier(15),
  reversedDebit: identifier(16),
  existingReversal: identifier(17),
};
const timestamp = "2027-04-07T12:00:00.000Z";
const movementDate = "2027-04-07";

async function seedHistoricalRecords(pool: Pool) {
  await pool.query(
    `INSERT INTO "user" (id, name, email, email_verified, role, enabled, created_at, updated_at)
     VALUES ($1, $2, $3, true, 'ADMIN', true, $7, $7),
            ($4, $5, $6, true, 'TUTOR', true, $7, $7)`,
    [ids.admin, "Upgrade Admin", "upgrade.admin@example.test",
      ids.tutorUser, "Upgrade Tutor", "upgrade.tutor@example.test", timestamp],
  );
  await pool.query(
    `INSERT INTO career (id, name, normalized_name, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $4)`,
    [ids.career, "Upgrade Career", "upgrade career", timestamp],
  );
  // Extra careers deliberately arrive out of order; inactive careers also receive a color.
  for (let index = 8; index >= 0; index--) {
    await pool.query(`INSERT INTO career (id, name, normalized_name, status) VALUES ($1, $2, $3, $4)`,
      [identifier(100 + index), `Backfill Career ${index}`, `backfill career ${index}`, index === 0 ? "INACTIVE" : "ACTIVE"]);
  }
  await pool.query(
    `INSERT INTO administrative_cycle (id, name, start_date, end_date, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, 'OPEN', $5, $5)`,
    [ids.cycle, "Upgrade Cycle", "2027-01-01", "2027-12-31", timestamp],
  );
  await pool.query(
    `INSERT INTO tutor (id, first_name, last_name, primary_career_id, application_user_id, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $6)`,
    [ids.tutor, "Synthetic", "Tutor", ids.career, ids.tutorUser, timestamp],
  );
  await pool.query(
    `INSERT INTO tutor_cycle_membership (tutor_id, cycle_id, created_at, updated_at)
     VALUES ($1, $2, $3, $3)`,
    [ids.tutor, ids.cycle, timestamp],
  );
  await pool.query(
    `INSERT INTO schedule_plan (id, cycle_id, name, kind, valid_from, valid_to, created_at, updated_at)
     VALUES ($1, $3, $4, 'REGULAR', $6, $7, $8, $8),
            ($2, $3, $5, 'SPECIAL', $6, $7, $8, $8)`,
    [ids.regularPlan, ids.specialPlan, ids.cycle, "Regular upgrade plan",
      "Special upgrade plan", "2027-01-01", "2027-12-31", timestamp],
  );
  await pool.query(
    `INSERT INTO schedule_assignment
       (id, plan_id, tutor_id, pattern, weekday, assignment_date, start_minutes, end_minutes, kind, modality, created_at, updated_at)
     VALUES ($1, $3, $5, 'WEEKDAY', 3, NULL, 480, 540, 'DUTY', $7, $8, $8),
            ($2, $4, $5, 'DATE', NULL, $6, 600, 690, 'RECOVERY', $7, $8, $8)`,
    [ids.dutyAssignment, ids.recoveryAssignment, ids.regularPlan, ids.specialPlan,
      ids.tutor, movementDate, "Presencial", timestamp],
  );
  await pool.query(
    `INSERT INTO duty_occurrence
       (id, cycle_id, plan_id, assignment_id, tutor_id, occurrence_date, start_minutes, end_minutes, kind, modality, created_at)
     VALUES ($1, $3, $4, $6, $8, $9, 480, 540, 'DUTY', $10, $11),
            ($2, $3, $5, $7, $8, $9, 600, 690, 'RECOVERY', $10, $11)`,
    [ids.dutyOccurrence, ids.recoveryOccurrence, ids.cycle, ids.regularPlan,
      ids.specialPlan, ids.dutyAssignment, ids.recoveryAssignment, ids.tutor,
      movementDate, "Presencial", timestamp],
  );
  await pool.query(
    `INSERT INTO attendance_record
       (id, occurrence_id, status, debit_status, proposed_debit_minutes, recognized_debit_minutes, actor_id, created_at, updated_at)
     VALUES ($1, $2, 'ABSENT', 'CONFIRMED', 60, 60, $3, $4, $4)`,
    [ids.attendance, ids.dutyOccurrence, ids.admin, timestamp],
  );
  await pool.query(
    `INSERT INTO hour_category (id, name, normalized_name, activity_kind, status, created_at, updated_at)
     VALUES ($1, $3, $4, NULL, 'ACTIVE', $7, $7),
            ($2, $5, $6, 'RECOVERY', 'ACTIVE', $7, $7)`,
    [ids.absenceCategory, ids.recoveryCategory, "Inasistencia", "inasistencia",
      "Recuperación", "recuperación", timestamp],
  );
  await pool.query(
    `INSERT INTO activity
       (id, cycle_id, kind, activity_date, duration_minutes, note, actor_id, duty_occurrence_id, created_at)
     VALUES ($1, $2, 'RECOVERY', $3, 90, $4, $5, $6, $7)`,
    [ids.activity, ids.cycle, movementDate, "Historical recovery",
      ids.admin, ids.recoveryOccurrence, timestamp],
  );
  const movements = [
    { id: ids.credit, category: ids.recoveryCategory, direction: "CREDIT", duration: 90,
      note: "Historical recovery", activity: ids.activity, attendance: null, reversal: null },
    { id: ids.absenceDebit, category: ids.absenceCategory, direction: "DEBIT", duration: 60,
      note: "Historical absence", activity: null, attendance: ids.attendance, reversal: null },
    { id: ids.reversedDebit, category: ids.absenceCategory, direction: "DEBIT", duration: 45,
      note: "Historical correction", activity: null, attendance: null, reversal: null },
    { id: ids.existingReversal, category: ids.absenceCategory, direction: "CREDIT", duration: 45,
      note: "Historical correction", activity: null, attendance: null, reversal: ids.reversedDebit },
  ];
  for (const movement of movements) {
    await pool.query(
      `INSERT INTO hour_movement
         (id, cycle_id, tutor_id, category_id, direction, duration_minutes, movement_date,
          note, activity_id, attendance_record_id, reversal_of_movement_id, actor_id, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [movement.id, ids.cycle, ids.tutor, movement.category, movement.direction,
        movement.duration, movementDate, movement.note, movement.activity,
        movement.attendance, movement.reversal, ids.admin, timestamp],
    );
  }
  for (const [index, movement] of movements.entries()) {
    await pool.query(
      `INSERT INTO audit_event (id, actor_id, action, entity_type, entity_id, metadata, request_id, created_at)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)`,
      [identifier(20 + index), ids.admin,
        movement.reversal ? "hour_movement.reversed" : "hour_movement.recorded",
        "hour_movement", movement.id,
        JSON.stringify({ cycleId: ids.cycle, tutorId: ids.tutor,
          attendanceRecordId: movement.attendance,
          dutyOccurrenceId: movement.activity ? ids.recoveryOccurrence : null,
          reversalOfMovementId: movement.reversal }), "historical-upgrade", timestamp],
    );
  }
}

// Compare every retained field rather than selecting only known ledger columns.
async function retainedHistory(pool: Pool) {
  const tables = [
    "user", "career", "administrative_cycle", "tutor", "tutor_cycle_membership",
    "schedule_plan", "schedule_assignment", "hour_category", "activity",
    "hour_movement", "audit_event",
  ];
  const snapshot: Record<string, Record<string, unknown>[]> = {};
  for (const table of tables) {
    const omittedColumn = table === "activity" ? "duty_occurrence_id"
      : table === "hour_movement" ? "attendance_record_id"
      : table === "career" ? "color" : "";
    const result = await pool.query<{ record: Record<string, unknown> }>(
      `SELECT to_jsonb(retained) - $1::text AS record FROM "${table}" AS retained ORDER BY 1`,
      [omittedColumn],
    );
    snapshot[table] = result.rows.map(({ record }) => record);
  }
  return snapshot;
}

async function signedBalance(pool: Pool) {
  const result = await pool.query<{ balance: number }>(
    `SELECT sum(CASE WHEN direction = 'CREDIT' THEN duration_minutes ELSE -duration_minutes END)::integer AS balance
     FROM hour_movement WHERE cycle_id = $1 AND tutor_id = $2`,
    [ids.cycle, ids.tutor],
  );
  return result.rows[0]?.balance;
}

it("preserves populated ledger history and reversal capability across the removal upgrade", async () => {
  const legacyFolder = await createPartialMigrationsFolder(10);

  try {
    await withScratchDatabase("sgta_migration_upgrade", async ({ pool, db }) => {
      await migrate(db, { migrationsFolder: legacyFolder });
      await seedHistoricalRecords(pool);

      expect(await signedBalance(pool)).toBe(30);
      const legacyLinks = await pool.query(
        `SELECT m.attendance_record_id, a.duty_occurrence_id
         FROM hour_movement m CROSS JOIN activity a WHERE m.id = $1 AND a.id = $2`,
        [ids.absenceDebit, ids.activity],
      );
      expect(legacyLinks.rows).toEqual([{
        attendance_record_id: ids.attendance, duty_occurrence_id: ids.recoveryOccurrence,
      }]);
      expect((await pool.query("SELECT id FROM duty_occurrence")).rows).toHaveLength(2);
      expect((await pool.query("SELECT id FROM attendance_record")).rows).toHaveLength(1);
      const before = await retainedHistory(pool);
      expect(before.hour_movement).toHaveLength(4);
      expect(before.activity).toHaveLength(1);
      expect(before.audit_event).toHaveLength(4);

      await migrate(db, { migrationsFolder });
      // Legacy free-text modality ("Presencial") normalizes to the enum; all other history is unchanged.
      const upgraded: typeof before = {
        ...before,
        schedule_assignment: before.schedule_assignment.map((row) => ({ ...row, modality: "IN_PERSON" })),
        // Added later and never backfilled from scholarship references.
        tutor: before.tutor.map((row) => ({ ...row, weekly_required_minutes: null })),
        // Added later for new submissions; earlier movements leave it empty.
        hour_movement: before.hour_movement.map((row) => ({ ...row, operation_id: null })),
      };
      const backfilled = (await pool.query("SELECT color FROM career ORDER BY normalized_name, id")).rows;
      expect(backfilled.map(({ color }) => color)).toEqual(Array.from({ length: 10 }, (_, index) => CAREER_COLORS[index % CAREER_COLORS.length]));
      expect(await retainedHistory(pool)).toEqual(upgraded);
      expect(await signedBalance(pool)).toBe(30);
      await migrate(db, { migrationsFolder });
      expect(await retainedHistory(pool)).toEqual(upgraded);
      expect((await pool.query("SELECT color FROM career ORDER BY normalized_name, id")).rows).toEqual(backfilled);
      expect(await signedBalance(pool)).toBe(30);

      expect((await pool.query(
        `SELECT table_name FROM information_schema.tables
         WHERE table_schema = 'public' AND table_name IN ($1, $2)`,
        ["attendance_record", "duty_occurrence"],
      )).rows).toEqual([]);
      expect((await pool.query(
        `SELECT typname FROM pg_type JOIN pg_namespace ON pg_namespace.oid = pg_type.typnamespace
         WHERE nspname = 'public' AND typname IN ($1, $2)`,
        ["attendance_status", "attendance_debit_status"],
      )).rows).toEqual([]);
      expect((await pool.query(
        `SELECT table_name, column_name FROM information_schema.columns
         WHERE table_schema = 'public' AND
         ((table_name = 'activity' AND column_name = $1) OR
          (table_name = 'hour_movement' AND column_name = $2))`,
        ["duty_occurrence_id", "attendance_record_id"],
      )).rows).toEqual([]);
      expect(before.hour_category).toContainEqual(expect.objectContaining({
        id: ids.absenceCategory, name: "Inasistencia", status: "ACTIVE",
      }));

      expect(await listHourBalances(db, { kind: "cycle", cycleId: ids.cycle })).toEqual([
        expect.objectContaining({ tutor: expect.objectContaining({ id: ids.tutor }), signedBalanceMinutes: 30 }),
      ]);
      const { movements: history } = await listHourMovements(db, { cycleId: ids.cycle });
      expect(history.map(({ id }) => id).sort()).toEqual([
        ids.credit, ids.absenceDebit, ids.reversedDebit, ids.existingReversal,
      ].sort());
      expect(history).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: ids.credit, origin: expect.objectContaining({ id: ids.activity, kind: "RECOVERY" }) }),
        expect.objectContaining({ id: ids.reversedDebit, reversalState: "REVERSED", reversalMovementId: ids.existingReversal }),
        expect.objectContaining({ id: ids.existingReversal, reversalState: "REVERSAL", reversalOfMovementId: ids.reversedDebit }),
      ]));

      const reversed = await reverseHourMovement(db, ids.absenceDebit, {
        actorId: ids.admin, requestId: "upgrade-reversal",
    });
    expect(reversed.original).toMatchObject({ id: ids.absenceDebit, reversalState: "REVERSED" });
    expect(reversed.reversal).toMatchObject({
      reversalOfMovementId: ids.absenceDebit, direction: "CREDIT", durationMinutes: 60,
      category: { id: ids.absenceCategory }, actor: { id: ids.admin },
    });
    expect(await signedBalance(pool)).toBe(90);
    expect(await listHourBalances(db, { kind: "cycle", cycleId: ids.cycle })).toEqual([
      expect.objectContaining({ signedBalanceMinutes: 90 }),
    ]);
    const afterReversal = await retainedHistory(pool);
    const { hour_movement: movementsAfter, audit_event: auditsAfter, ...unchangedAfter } = afterReversal;
    const { hour_movement: movementsBefore, audit_event: auditsBefore, ...unchangedBefore } = upgraded;
    expect(unchangedAfter).toEqual(unchangedBefore);
    expect(movementsAfter).toHaveLength(5);
    expect(movementsAfter?.filter(({ id }) => id !== reversed.reversal.id)).toEqual(movementsBefore);
    expect(movementsAfter).toContainEqual(expect.objectContaining({
      id: reversed.reversal.id, reversal_of_movement_id: ids.absenceDebit,
      cycle_id: ids.cycle, tutor_id: ids.tutor, category_id: ids.absenceCategory,
      actor_id: ids.admin, direction: "CREDIT", duration_minutes: 60,
    }));
    expect(auditsAfter).toHaveLength(5);
    expect(auditsAfter?.filter(({ request_id }) => request_id !== "upgrade-reversal")).toEqual(auditsBefore);
    expect(auditsAfter).toContainEqual(expect.objectContaining({
      actor_id: ids.admin, action: "hour_movement.reversed", entity_id: reversed.reversal.id,
      request_id: "upgrade-reversal", metadata: expect.objectContaining({ reversalOfMovementId: ids.absenceDebit }),
    }));
    });
  } finally {
    await rm(legacyFolder, { recursive: true, force: true });
  }
});

const scopedIds = {
  admin: "scoped-upgrade-admin",
  tutorUser: "scoped-upgrade-tutor",
  career: identifier(201),
  closedCycle: identifier(202),
  openCycle: identifier(203),
  firstTutor: identifier(204),
  secondTutor: identifier(205),
  firstReference: identifier(206),
  secondReference: identifier(207),
  closedPlan: identifier(208),
  openRegularPlan: identifier(209),
  archivedSpecialPlan: identifier(210),
  category: identifier(211),
  activity: identifier(212),
  closedCredit: identifier(213),
  openDebit: identifier(214),
  reversedDebit: identifier(215),
  reversal: identifier(216),
  importRun: identifier(217),
  staging: identifier(218),
  consultation: identifier(219),
  subject: identifier(220),
  closedAssignment: identifier(230),
  openAssignment: identifier(231),
  archivedAssignment: identifier(232),
};
const closedTimestamp = "2026-03-02T12:00:00.000Z";
const openTimestamp = "2027-03-01T12:00:00.000Z";

async function seedCycleScopedRecords(pool: Pool) {
  await pool.query(
    `INSERT INTO "user" (id, name, email, email_verified, role, enabled, created_at, updated_at)
     VALUES ($1, 'Scoped Admin', 'scoped.admin@example.test', true, 'ADMIN', true, $3, $3),
            ($2, 'Scoped Tutor', 'scoped.tutor@example.test', true, 'TUTOR', true, $3, $3)`,
    [scopedIds.admin, scopedIds.tutorUser, closedTimestamp],
  );
  await pool.query(
    `INSERT INTO career (id, name, normalized_name, created_at, updated_at)
     VALUES ($1, 'Scoped Career', 'scoped career', $2, $2)`,
    [scopedIds.career, closedTimestamp],
  );
  await pool.query(
    `INSERT INTO scholarship_reference (id, type, normalized_type, created_at, updated_at)
     VALUES ($1, 'Beca A', 'beca a', $3, $3), ($2, 'Beca B', 'beca b', $3, $3)`,
    [scopedIds.firstReference, scopedIds.secondReference, closedTimestamp],
  );
  await pool.query(
    `INSERT INTO administrative_cycle (id, name, start_date, end_date, status, created_at, updated_at)
     VALUES ($1, 'Closed Cycle', '2026-01-01', '2026-12-31', 'CLOSED', $3, $4),
            ($2, 'Open Cycle', '2027-01-01', '2027-12-31', 'OPEN', $4, $4)`,
    [scopedIds.closedCycle, scopedIds.openCycle, closedTimestamp, openTimestamp],
  );
  await pool.query(
    `INSERT INTO tutor (id, first_name, last_name, primary_career_id, application_user_id, created_at, updated_at)
     VALUES ($1, 'First', 'Tutor', $3, $5, $4, $4), ($2, 'Second', 'Tutor', $3, NULL, $4, $4)`,
    [scopedIds.firstTutor, scopedIds.secondTutor, scopedIds.career, closedTimestamp, scopedIds.tutorUser],
  );
  await pool.query(
    `INSERT INTO subject (id, name, normalized_name, career_id, created_at, updated_at)
     VALUES ($1, 'Scoped Algorithms', 'scoped algorithms', $2, $3, $3)`,
    [scopedIds.subject, scopedIds.career, closedTimestamp],
  );
  await pool.query(
    `INSERT INTO tutor_subject (tutor_id, subject_id) VALUES ($1, $3), ($2, $3)`,
    [scopedIds.firstTutor, scopedIds.secondTutor, scopedIds.subject],
  );
  // The first Tutor held a different reference in each cycle; the second kept the same one.
  await pool.query(
    `INSERT INTO tutor_cycle_membership (tutor_id, cycle_id, scholarship_reference_id, created_at, updated_at)
     VALUES ($1, $3, $5, $7, $7), ($1, $4, $6, $8, $8),
            ($2, $3, $5, $7, $7), ($2, $4, $5, $8, $8)`,
    [scopedIds.firstTutor, scopedIds.secondTutor, scopedIds.closedCycle, scopedIds.openCycle,
      scopedIds.firstReference, scopedIds.secondReference, closedTimestamp, openTimestamp],
  );
  await pool.query(
    `INSERT INTO schedule_plan (id, cycle_id, name, kind, valid_from, valid_to, status, created_at, updated_at)
     VALUES ($1, $4, 'Closed regular', 'REGULAR', '2026-01-01', '2026-12-31', 'ACTIVE', $6, $6),
            ($2, $5, 'Open regular', 'REGULAR', '2027-01-01', '2027-12-31', 'ACTIVE', $7, $7),
            ($3, $5, 'Archived special', 'SPECIAL', '2027-03-01', '2027-03-31', 'INACTIVE', $7, $7)`,
    [scopedIds.closedPlan, scopedIds.openRegularPlan, scopedIds.archivedSpecialPlan,
      scopedIds.closedCycle, scopedIds.openCycle, closedTimestamp, openTimestamp],
  );
  await pool.query(
    `INSERT INTO schedule_assignment
       (id, plan_id, tutor_id, pattern, weekday, assignment_date, start_minutes, end_minutes, kind, modality, status, created_at, updated_at)
     VALUES ($1, $4, $7, 'WEEKDAY', 1, NULL, 480, 540, 'DUTY', 'IN_PERSON', 'ACTIVE', $8, $8),
            ($2, $5, $7, 'WEEKDAY', 2, NULL, 600, 660, 'DUTY', 'VIRTUAL', 'ACTIVE', $9, $9),
            ($3, $6, $7, 'DATE', NULL, '2027-03-10', 720, 780, 'RECOVERY', 'IN_PERSON', 'INACTIVE', $9, $9)`,
    [scopedIds.closedAssignment, scopedIds.openAssignment, scopedIds.archivedAssignment, scopedIds.closedPlan,
      scopedIds.openRegularPlan, scopedIds.archivedSpecialPlan, scopedIds.firstTutor,
      closedTimestamp, openTimestamp],
  );
  await pool.query(
    `INSERT INTO hour_category (id, name, normalized_name, activity_kind, created_at, updated_at)
     VALUES ($1, 'Recuperación', 'recuperación', 'RECOVERY', $2, $2)`,
    [scopedIds.category, closedTimestamp],
  );
  await pool.query(
    `INSERT INTO activity (id, cycle_id, kind, activity_date, duration_minutes, actor_id, created_at)
     VALUES ($1, $2, 'RECOVERY', '2027-03-10', 60, $3, $4)`,
    [scopedIds.activity, scopedIds.openCycle, scopedIds.admin, openTimestamp],
  );
  const movements = [
    [scopedIds.closedCredit, scopedIds.closedCycle, "CREDIT", 120, "2026-03-02", null, null, closedTimestamp],
    [scopedIds.openDebit, scopedIds.openCycle, "DEBIT", 60, "2027-03-01", null, null, openTimestamp],
    [scopedIds.reversedDebit, scopedIds.openCycle, "DEBIT", 30, "2027-03-05", scopedIds.activity, null, openTimestamp],
    [scopedIds.reversal, scopedIds.openCycle, "CREDIT", 30, "2027-03-05", null, scopedIds.reversedDebit, openTimestamp],
  ] as const;
  for (const [id, cycleId, direction, duration, date, activityId, reversalOf, createdAt] of movements) {
    await pool.query(
      `INSERT INTO hour_movement
         (id, cycle_id, tutor_id, category_id, direction, duration_minutes, movement_date,
          activity_id, reversal_of_movement_id, actor_id, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [id, cycleId, scopedIds.firstTutor, scopedIds.category, direction, duration, date,
        activityId, reversalOf, scopedIds.admin, createdAt],
    );
    await pool.query(
      `INSERT INTO audit_event (actor_id, action, entity_type, entity_id, metadata, created_at)
       VALUES ($1, $2, 'hour_movement', $3, $4::jsonb, $5)`,
      [scopedIds.admin, reversalOf === null ? "hour_movement.recorded" : "hour_movement.reversed",
        id, JSON.stringify({ cycleId }), createdAt],
    );
  }
  await pool.query(
    `INSERT INTO consultation_import_run (id, actor_id, status, source_spreadsheet_id, source_range, started_at, completed_at)
     VALUES ($1, $2, 'SUCCEEDED', 'synthetic-sheet', 'A1:Z9', $3, $3)`,
    [scopedIds.importRun, scopedIds.admin, closedTimestamp],
  );
  await pool.query(
    `INSERT INTO consultation_staging
       (id, source_spreadsheet_id, source_tab, source_row_key, source_fingerprint, first_seen_run_id, last_seen_run_id,
        status, classification, reviewed_by, reviewed_at, created_at, updated_at)
     VALUES ($1, 'synthetic-sheet', 'Respuestas', 'row-1', $2, $3, $3,
             'CONSOLIDATED', 'GENERAL', $4, $5, $5, $5)`,
    [scopedIds.staging, "a".repeat(64), scopedIds.importRun, scopedIds.admin, closedTimestamp],
  );
  await pool.query(
    `INSERT INTO consultation
       (id, staging_id, cycle_id, consultation_date, student_first_name, career_id, tutor_id, classification, created_at, updated_at)
     VALUES ($1, $2, $3, '2026-03-02', 'Synthetic', $4, $5, 'GENERAL', $6, $6)`,
    [scopedIds.consultation, scopedIds.staging, scopedIds.closedCycle, scopedIds.career,
      scopedIds.firstTutor, closedTimestamp],
  );
}

async function snapshotTables(pool: Pool, tables: readonly string[]) {
  const snapshot: Record<string, Record<string, unknown>[]> = {};
  for (const table of tables) {
    const result = await pool.query<{ record: Record<string, unknown> }>(
      `SELECT to_jsonb(retained) AS record FROM "${table}" AS retained ORDER BY 1`,
    );
    snapshot[table] = result.rows.map(({ record }) => record);
  }
  return snapshot;
}

async function tutorScholarshipReferences(pool: Pool) {
  const result = await pool.query<{ tutor_id: string; scholarship_reference_id: string; created_at: Date }>(
    `SELECT tutor_id, scholarship_reference_id, created_at FROM tutor_scholarship_reference
     ORDER BY tutor_id, scholarship_reference_id`,
  );
  return result.rows.map((row) => ({ ...row, created_at: row.created_at.toISOString() }));
}

// Runs every retained workflow against the upgraded database: the open cycle stays in the
// active period, the closed cycle stays separate and read-only.
async function expectRetainedServicesReconcile(db: DatabaseHandle["db"], pool: Pool) {
  const actor = { actorId: scopedIds.admin, requestId: "optional-cycle-upgrade" };

  const tutors = await listTutors(db);
  expect(tutors.map(({ id, scholarshipReferences }) => ({
    id, references: scholarshipReferences.map((reference) => reference.id),
  }))).toEqual(expect.arrayContaining([
    { id: scopedIds.firstTutor, references: [scopedIds.firstReference, scopedIds.secondReference] },
    { id: scopedIds.secondTutor, references: [scopedIds.firstReference] },
  ]));
  const firstTutor = await getTutorDetail(db, scopedIds.firstTutor);
  expect(firstTutor.scholarshipReferences.map(({ id }) => id)).toEqual([
    scopedIds.firstReference, scopedIds.secondReference,
  ]);
  expect(firstTutor.memberships).toEqual(expect.arrayContaining([
    expect.objectContaining({
      cycle: expect.objectContaining({ id: scopedIds.openCycle, status: "OPEN" }),
      scholarshipReference: expect.objectContaining({ id: scopedIds.secondReference }),
    }),
    expect.objectContaining({
      cycle: expect.objectContaining({ id: scopedIds.closedCycle, status: "CLOSED" }),
      scholarshipReference: expect.objectContaining({ id: scopedIds.firstReference }),
    }),
  ]));
  expect(firstTutor.memberships).toHaveLength(2);

  const coverage = await listSubjectCoverage(db);
  expect(coverage.subjects).toHaveLength(1);
  expect(coverage.subjects[0]!.tutors.map(({ id }) => id).sort()).toEqual(
    [scopedIds.firstTutor, scopedIds.secondTutor].sort(),
  );

  const workspace = await getScheduleWorkspace(db, { date: "2027-04-06" }, actor);
  expect(workspace.plans.map(({ id }) => id).sort()).toEqual(
    [scopedIds.openRegularPlan, scopedIds.archivedSpecialPlan].sort(),
  );
  expect(workspace.selectedPlan).toMatchObject({ id: scopedIds.openRegularPlan, cycleId: scopedIds.openCycle });
  expect(workspace.assignments.map(({ id }) => id)).toEqual([scopedIds.openAssignment]);
  const archived = await getScheduleWorkspace(db, { planId: scopedIds.archivedSpecialPlan }, actor);
  expect(archived.selectedPlan).toMatchObject({ id: scopedIds.archivedSpecialPlan, status: "INACTIVE" });
  expect(archived.assignments).toEqual([
    expect.objectContaining({ id: scopedIds.archivedAssignment, status: "INACTIVE" }),
  ]);
  await expect(getScheduleWorkspace(db, { planId: scopedIds.closedPlan }, actor))
    .rejects.toMatchObject({ code: SCHEDULE_ERROR_CODES.planNotFound });
  await expect(updateSchedulePlan(db, scopedIds.closedPlan, { name: "Edited closed" }, actor))
    .rejects.toMatchObject({ code: SCHEDULE_ERROR_CODES.cycleNotOpen });

  const hourWorkspace = await getHourWorkspace(db, "2027-03-03");
  expect(hourWorkspace.balances).toEqual(expect.arrayContaining([
    expect.objectContaining({ tutor: expect.objectContaining({ id: scopedIds.firstTutor }), signedBalanceMinutes: -60 }),
    expect.objectContaining({ tutor: expect.objectContaining({ id: scopedIds.secondTutor }), signedBalanceMinutes: 0 }),
  ]));
  const { movements: activeHistory } = await listHourMovements(db, {});
  expect(activeHistory.map(({ id }) => id).sort()).toEqual(
    [scopedIds.openDebit, scopedIds.reversedDebit, scopedIds.reversal].sort(),
  );
  const { movements: closedHistory } = await listHourMovements(db, { cycleId: scopedIds.closedCycle });
  expect(closedHistory).toEqual([
    expect.objectContaining({ id: scopedIds.closedCredit, cycle: expect.objectContaining({ status: "CLOSED" }) }),
  ]);
  expect(await listHourBalances(db, { kind: "cycle", cycleId: scopedIds.closedCycle })).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ tutor: expect.objectContaining({ id: scopedIds.firstTutor }), signedBalanceMinutes: 120 }),
    ]),
  );

  const reversed = await reverseHourMovement(db, scopedIds.openDebit, actor);
  expect(reversed.reversal).toMatchObject({
    reversalOfMovementId: scopedIds.openDebit, direction: "CREDIT", durationMinutes: 60,
    cycle: expect.objectContaining({ id: scopedIds.openCycle }),
  });
  expect((await pool.query("SELECT cycle_id FROM hour_movement WHERE id = $1", [reversed.reversal.id])).rows)
    .toEqual([{ cycle_id: scopedIds.openCycle }]);
  await expect(reverseHourMovement(db, scopedIds.closedCredit, actor))
    .rejects.toMatchObject({ code: HOUR_ERROR_CODES.cycleNotOpen });

  const summary = await getTutorSelfServiceSummary(db, scopedIds.tutorUser, { today: "2027-04-05" });
  expect(summary).toMatchObject({
    state: "ready",
    tutor: { subjects: [{ id: scopedIds.subject }] },
    scholarshipReferences: [
      { id: scopedIds.firstReference, type: "Beca A" },
      { id: scopedIds.secondReference, type: "Beca B" },
    ],
    balance: { signedBalanceMinutes: 0, state: "settled" },
    nextDuty: { id: scopedIds.openAssignment, date: "2027-04-06" },
  });
  const tutorHours = await getTutorSelfServiceHours(db, scopedIds.tutorUser);
  expect(tutorHours).toMatchObject({ state: "ready", balance: { signedBalanceMinutes: 0 } });
  if (tutorHours.state !== "ready") throw new Error("Expected the upgraded Tutor hours to be ready.");
  expect(tutorHours.movements.map(({ id }) => id).sort()).toEqual(
    [scopedIds.openDebit, scopedIds.reversedDebit, scopedIds.reversal, reversed.reversal.id].sort(),
  );
  await expect(getTutorSelfServiceSchedule(db, scopedIds.tutorUser, {}, { today: "2027-04-05" }))
    .resolves.toMatchObject({
      state: "ready",
      effectivePlan: { id: scopedIds.openRegularPlan },
      nextDuty: { id: scopedIds.openAssignment },
    });
}

it("keeps cycle-scoped history and backfills tutor scholarship references when cycles become optional", async () => {
  const cycleRequiredFolder = await createPartialMigrationsFolder(16);
  const cycleScopedTables = [
    "administrative_cycle", "tutor_cycle_membership", "schedule_plan", "schedule_assignment",
    "hour_movement", "activity", "consultation_import_run", "consultation_staging",
    "consultation", "audit_event",
  ] as const;

  try {
    await withScratchDatabase("sgta_optional_cycle_upgrade", async ({ pool, db }) => {
      await migrate(db, { migrationsFolder: cycleRequiredFolder });
      await seedCycleScopedRecords(pool);
      const before = await snapshotTables(pool, cycleScopedTables);
      expect(before.hour_movement).toHaveLength(4);
      expect(before.audit_event).toHaveLength(4);
      expect(before.consultation).toHaveLength(1);

      const expectedReferences = [
        { tutor_id: scopedIds.firstTutor, scholarship_reference_id: scopedIds.firstReference, created_at: closedTimestamp },
        { tutor_id: scopedIds.firstTutor, scholarship_reference_id: scopedIds.secondReference, created_at: openTimestamp },
        { tutor_id: scopedIds.secondTutor, scholarship_reference_id: scopedIds.firstReference, created_at: closedTimestamp },
      ];

      await migrate(db, { migrationsFolder });
      // Later migrations add only the submission reference, which earlier movements leave empty.
      const upgraded = {
        ...before,
        hour_movement: before.hour_movement!.map((movement) => ({ ...movement, operation_id: null })),
      };
      expect(await snapshotTables(pool, cycleScopedTables)).toEqual(upgraded);
      expect(await tutorScholarshipReferences(pool)).toEqual(expectedReferences);

      // A second migrator run is a no-op, and the backfill itself stays idempotent when replayed.
      await migrate(db, { migrationsFolder });
      const backfillSql = await readFile(
        path.join(migrationsFolder, "0017_optional-cycles-tutor-scholarships.sql"), "utf8",
      );
      const backfill = backfillSql.split("--> statement-breakpoint").at(-1)!;
      expect(backfill).toContain(`INSERT INTO "tutor_scholarship_reference"`);
      await pool.query(backfill);
      expect(await snapshotTables(pool, cycleScopedTables)).toEqual(upgraded);
      expect(await tutorScholarshipReferences(pool)).toEqual(expectedReferences);

      await expectRetainedServicesReconcile(db, pool);

      // New records may omit the cycle, and a single active regular plan applies to that scope.
      await pool.query(
        `INSERT INTO schedule_plan (cycle_id, name, kind, valid_from, valid_to)
         VALUES (NULL, 'Unscoped regular', 'REGULAR', '2027-04-01', '2027-12-31')`,
      );
      await expect(pool.query(
        `INSERT INTO schedule_plan (cycle_id, name, kind, valid_from, valid_to)
         VALUES (NULL, 'Second unscoped regular', 'REGULAR', '2027-04-01', '2027-12-31')`,
      )).rejects.toMatchObject({ code: "23505", constraint: "schedule_plan_active_regular_unscoped_unique" });
    });
  } finally {
    await rm(cycleRequiredFolder, { recursive: true, force: true });
  }
});
