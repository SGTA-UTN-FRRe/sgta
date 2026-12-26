import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  account,
  activity,
  administrativeCycle,
  auditEvent,
  career,
  consultation,
  consultationImportRun,
  consultationStaging,
  hourCategory,
  hourMovement,
  scholarshipReference,
  session,
  scheduleAssignment,
  schedulePlan,
  subject,
  tutor,
  tutorCycleMembership,
  tutorSubject,
  user,
} from "@/db/schema";

import { getRows, resetDatabase, seedIdentities } from "./fixtures";
import {
  getIntegrationConnectionString,
  getIntegrationDatabase,
  POSTGRES_IMAGE,
} from "./setup";

vi.mock("server-only", () => ({}));

function postgresIdentifier(identifier: string) {
  return identifier.slice(0, 63);
}

async function expectPostgresErrorCode(
  operation: Promise<unknown>,
  code: string,
) {
  const error = await operation.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).not.toBeNull();
  const queryError = error as {
    code?: string;
    cause?: { code?: string };
  };
  expect(queryError.code ?? queryError.cause?.code).toBe(code);
}

beforeEach(async () => {
  await resetDatabase();
});

describe("PostgreSQL foundation integration", () => {
  it("applies the pinned migration to the isolated container and reruns it safely", async () => {
    const database = getIntegrationDatabase();
    const tables = getRows<{ table_name: string }>(
      await database.execute(sql`
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = 'public'
          AND table_name IN ('user', 'session', 'account', 'verification', 'administrative_cycle', 'audit_event', 'career', 'subject', 'scholarship_reference', 'tutor', 'tutor_subject', 'tutor_cycle_membership', 'tutor_scholarship_reference', 'schedule_plan', 'schedule_assignment', 'hour_category', 'activity', 'hour_movement', 'hour_operation', 'consultation_import_run', 'consultation_staging', 'consultation', 'consultation_duplicate_candidate')
        ORDER BY table_name
      `),
    );
    const migrations = getRows<{ migration_count: string }>(
      await database.execute(sql`
        SELECT count(*)::text AS migration_count
        FROM "drizzle"."__drizzle_migrations"
      `),
    );
    const indexes = getRows<{ indexname: string }>(
      await database.execute(sql`
        SELECT indexname
        FROM pg_indexes
        WHERE schemaname = 'public'
          AND indexname IN (
            'activity_cycle_date_idx',
            'activity_kind_idx',
            'career_normalized_name_unique',
            'consultation_date_idx',
            'consultation_classification_date_idx',
            'consultation_career_date_idx',
            'consultation_tutor_date_idx',
            'consultation_subject_date_idx',
            'consultation_cycle_date_idx',
            'consultation_staging_unique',
            'consultation_duplicate_candidate_pair_unique',
            'consultation_duplicate_candidate_decision_created_idx',
            'consultation_duplicate_candidate_first_staging_idx',
            'consultation_duplicate_candidate_second_staging_idx',
            'consultation_import_run_active_source_unique',
            'consultation_import_run_status_started_idx',
            'consultation_import_run_actor_started_idx',
            'consultation_staging_source_identity_unique',
            'consultation_staging_pending_queue_idx',
            'consultation_staging_source_run_idx',
            'consultation_staging_career_idx',
            'consultation_staging_tutor_idx',
            'consultation_staging_subject_idx',
            'consultation_staging_duplicate_resolution_idx',
            'hour_category_normalized_name_unique',
            'hour_category_status_idx',
            'hour_movement_activity_idx',
            'hour_movement_category_idx',
            'hour_movement_cycle_tutor_date_idx',
            'hour_movement_movement_date_idx',
            'hour_movement_operation_idx',
            'hour_movement_reversal_unique',
            'hour_operation_actor_kind_client_key_unique',
            'schedule_assignment_date_idx',
            'schedule_assignment_plan_status_idx',
            'schedule_assignment_tutor_status_idx',
            'schedule_plan_active_regular_unique',
            'schedule_plan_active_regular_unscoped_unique',
            'schedule_plan_cycle_status_idx',
            'schedule_plan_cycle_validity_idx',
            'subject_career_normalized_name_unique',
            'tutor_application_user_unique',
            'tutor_institutional_identifier_unique',
            'tutor_primary_career_idx',
            'tutor_status_idx',
            'tutor_cycle_membership_cycle_idx',
            'tutor_cycle_membership_scholarship_reference_idx',
            'tutor_scholarship_reference_ref_idx',
            'tutor_subject_subject_idx'
          )
        ORDER BY indexname
      `),
    );
    const foreignKeys = getRows<{ conname: string }>(
      await database.execute(sql`
        SELECT conname
        FROM pg_constraint
          WHERE contype = 'f'
        AND (
          conname IN (
            'activity_actor_id_user_id_fk',
            'activity_cycle_id_administrative_cycle_id_fk',
            'hour_movement_activity_id_activity_id_fk',
            'hour_movement_actor_id_user_id_fk',
            'hour_movement_category_id_hour_category_id_fk',
            'hour_movement_cycle_id_administrative_cycle_id_fk',
            'hour_movement_operation_id_hour_operation_id_fk',
            'hour_movement_reversal_of_movement_id_hour_movement_id_fk',
            'hour_movement_tutor_id_tutor_id_fk',
            'hour_operation_actor_id_user_id_fk',
            'schedule_assignment_plan_id_schedule_plan_id_fk',
            'schedule_assignment_tutor_id_tutor_id_fk',
            'schedule_plan_cycle_id_administrative_cycle_id_fk',
            'subject_career_id_career_id_fk',
            'tutor_application_user_id_user_id_fk',
            'tutor_primary_career_id_career_id_fk',
            'tutor_cycle_membership_tutor_id_tutor_id_fk',
            'tutor_cycle_membership_cycle_id_administrative_cycle_id_fk',
            'tutor_cycle_membership_scholarship_reference_id_scholarship_reference_id_fk',
            'tutor_scholarship_reference_tutor_id_tutor_id_fk',
            'tutor_scholarship_reference_scholarship_reference_id_scholarship_reference_id_fk',
            'tutor_subject_tutor_id_tutor_id_fk',
            'tutor_subject_subject_id_subject_id_fk'
          )
          OR conrelid::regclass::text IN (
            'consultation',
            'consultation_duplicate_candidate',
            'consultation_import_run',
            'consultation_staging'
          )
        )
        ORDER BY conname
      `),
    );
    const checks = getRows<{ conname: string }>(
      await database.execute(sql`
        SELECT conname
        FROM pg_constraint
          WHERE contype = 'c'
          AND conname IN (
            'activity_duration_minutes_positive_check',
            'activity_note_not_blank_check',
            'career_name_not_blank_check',
            'career_normalized_name_not_blank_check',
            'career_normalized_name_check',
            'consultation_import_run_counts_non_negative_check',
            'consultation_import_run_completion_check',
            'consultation_import_run_source_bounds_check',
            'consultation_import_run_error_code_check',
            'consultation_import_run_request_id_check',
            'consultation_staging_source_identity_bounds_check',
            'consultation_staging_source_fingerprint_check',
            'consultation_staging_anomaly_flags_bounds_check',
            'consultation_staging_acknowledged_anomalies_bounds_check',
            'consultation_staging_raw_field_bounds_check',
            'consultation_staging_normalized_field_bounds_check',
            'consultation_staging_classification_subject_check',
            'consultation_staging_review_state_check',
            'consultation_staging_review_version_check',
            'consultation_classification_subject_check',
            'consultation_student_name_bounds_check',
            'consultation_duplicate_candidate_order_check',
            'consultation_duplicate_candidate_rule_code_check',
            'consultation_duplicate_candidate_match_hash_check',
            'consultation_duplicate_candidate_decision_check',
            'hour_category_name_not_blank_check',
            'hour_category_normalized_name_not_blank_check',
            'hour_category_normalized_name_check',
            'hour_movement_duration_minutes_positive_check',
            'hour_movement_note_not_blank_check',
            'hour_movement_not_self_reversal_check',
            'hour_operation_fingerprint_check',
            'schedule_assignment_pattern_check',
            'schedule_assignment_time_range_check',
            'schedule_assignment_weekday_check',
            'schedule_plan_name_not_blank_check',
            'schedule_plan_validity_check',
            'subject_name_not_blank_check',
            'subject_normalized_name_not_blank_check',
            'subject_normalized_name_check',
            'scholarship_reference_type_not_blank_check',
            'scholarship_reference_normalized_type_not_blank_check',
            'scholarship_reference_normalized_type_check',
            'scholarship_reference_hours_non_negative_check',
            'tutor_first_name_not_blank_check',
            'tutor_last_name_not_blank_check',
            'tutor_preferred_display_name_check',
            'tutor_institutional_identifier_check',
            'tutor_institutional_identifier_normalized_check',
            'tutor_weekly_required_minutes_check'
          )
        ORDER BY conname
      `),
    );
    const enumValues = getRows<{ typname: string; enumlabel: string }>(
      await database.execute(sql`
        SELECT type.typname, enum.enumlabel
        FROM pg_type AS type
        JOIN pg_enum AS enum ON enum.enumtypid = type.oid
        WHERE type.typname IN ('user_role', 'administrative_cycle_status', 'record_status', 'hour_movement_direction', 'hour_operation_kind', 'activity_kind', 'schedule_plan_kind', 'schedule_assignment_pattern', 'schedule_assignment_kind', 'schedule_modality', 'consultation_source_provider', 'consultation_classification', 'consultation_staging_status', 'consultation_import_run_status', 'consultation_duplicate_decision', 'consultation_anomaly_code')
        ORDER BY type.typname, enum.enumsortorder
      `),
    );

    expect(POSTGRES_IMAGE).toBe("postgres:16.4-alpine");
    expect(tables.map((row) => row.table_name)).toEqual([
      "account",
      "activity",
      "administrative_cycle",
      "audit_event",
      "career",
      "consultation",
      "consultation_duplicate_candidate",
      "consultation_import_run",
      "consultation_staging",
      "hour_category",
      "hour_movement",
      "hour_operation",
      "schedule_assignment",
      "schedule_plan",
      "scholarship_reference",
      "session",
      "subject",
      "tutor",
      "tutor_cycle_membership",
      "tutor_scholarship_reference",
      "tutor_subject",
      "user",
      "verification",
    ]);
    expect(migrations[0]?.migration_count).toBe("20");
    expect(enumValues).toEqual([
      { typname: "activity_kind", enumlabel: "MEETING" },
      { typname: "activity_kind", enumlabel: "WORKSHOP" },
      { typname: "activity_kind", enumlabel: "EXTRAORDINARY" },
      { typname: "activity_kind", enumlabel: "RECOVERY" },
      { typname: "administrative_cycle_status", enumlabel: "OPEN" },
      { typname: "administrative_cycle_status", enumlabel: "CLOSED" },
      { typname: "consultation_anomaly_code", enumlabel: "MISSING_SOURCE_ROW_KEY" },
      { typname: "consultation_anomaly_code", enumlabel: "MISSING_CAREER" },
      { typname: "consultation_anomaly_code", enumlabel: "UNRESOLVED_CAREER" },
      { typname: "consultation_anomaly_code", enumlabel: "AMBIGUOUS_CAREER" },
      { typname: "consultation_anomaly_code", enumlabel: "MISSING_STUDENT_FIRST_NAME" },
      { typname: "consultation_anomaly_code", enumlabel: "MISSING_STUDENT_LAST_NAME" },
      { typname: "consultation_anomaly_code", enumlabel: "INVALID_CONSULTATION_DATE" },
      { typname: "consultation_anomaly_code", enumlabel: "MISSING_TUTOR" },
      { typname: "consultation_anomaly_code", enumlabel: "UNRESOLVED_TUTOR" },
      { typname: "consultation_anomaly_code", enumlabel: "AMBIGUOUS_TUTOR" },
      { typname: "consultation_anomaly_code", enumlabel: "MISSING_ACADEMIC_STAGE" },
      { typname: "consultation_anomaly_code", enumlabel: "MISSING_MODALITY" },
      { typname: "consultation_anomaly_code", enumlabel: "MISSING_TOPIC" },
      { typname: "consultation_anomaly_code", enumlabel: "POSSIBLE_DUPLICATE" },
      { typname: "consultation_anomaly_code", enumlabel: "SOURCE_ROW_CHANGED" },
      { typname: "consultation_classification", enumlabel: "SUBJECT" },
      { typname: "consultation_classification", enumlabel: "GENERAL" },
      { typname: "consultation_classification", enumlabel: "PENDING_CLASSIFICATION" },
      { typname: "consultation_duplicate_decision", enumlabel: "PENDING" },
      { typname: "consultation_duplicate_decision", enumlabel: "DUPLICATE" },
      { typname: "consultation_duplicate_decision", enumlabel: "NOT_DUPLICATE" },
      { typname: "consultation_import_run_status", enumlabel: "RUNNING" },
      { typname: "consultation_import_run_status", enumlabel: "SUCCEEDED" },
      { typname: "consultation_import_run_status", enumlabel: "PARTIAL" },
      { typname: "consultation_import_run_status", enumlabel: "FAILED" },
      { typname: "consultation_source_provider", enumlabel: "GOOGLE_SHEETS" },
      { typname: "consultation_staging_status", enumlabel: "PENDING_REVIEW" },
      { typname: "consultation_staging_status", enumlabel: "READY" },
      { typname: "consultation_staging_status", enumlabel: "CONSOLIDATED" },
      { typname: "consultation_staging_status", enumlabel: "DUPLICATE" },
      { typname: "hour_movement_direction", enumlabel: "CREDIT" },
      { typname: "hour_movement_direction", enumlabel: "DEBIT" },
      { typname: "hour_operation_kind", enumlabel: "MOVEMENT" },
      { typname: "hour_operation_kind", enumlabel: "CREDIT_RESET" },
      { typname: "record_status", enumlabel: "ACTIVE" },
      { typname: "record_status", enumlabel: "INACTIVE" },
      { typname: "schedule_assignment_kind", enumlabel: "DUTY" },
      { typname: "schedule_assignment_kind", enumlabel: "RECOVERY" },
      { typname: "schedule_assignment_pattern", enumlabel: "WEEKDAY" },
      { typname: "schedule_assignment_pattern", enumlabel: "DATE" },
      { typname: "schedule_modality", enumlabel: "IN_PERSON" },
      { typname: "schedule_modality", enumlabel: "VIRTUAL" },
      { typname: "schedule_plan_kind", enumlabel: "REGULAR" },
      { typname: "schedule_plan_kind", enumlabel: "SPECIAL" },
      { typname: "user_role", enumlabel: "ADMIN" },
      { typname: "user_role", enumlabel: "TUTOR" },
    ]);
    expect(indexes.map((row) => row.indexname)).toEqual([
      "activity_cycle_date_idx",
      "activity_kind_idx",
      "career_normalized_name_unique",
      "consultation_career_date_idx",
      "consultation_classification_date_idx",
      "consultation_cycle_date_idx",
      "consultation_date_idx",
      "consultation_duplicate_candidate_decision_created_idx",
      "consultation_duplicate_candidate_first_staging_idx",
      "consultation_duplicate_candidate_pair_unique",
      "consultation_duplicate_candidate_second_staging_idx",
      "consultation_import_run_active_source_unique",
      "consultation_import_run_actor_started_idx",
      "consultation_import_run_status_started_idx",
      "consultation_staging_career_idx",
      "consultation_staging_duplicate_resolution_idx",
      "consultation_staging_pending_queue_idx",
      "consultation_staging_source_identity_unique",
      "consultation_staging_source_run_idx",
      "consultation_staging_subject_idx",
      "consultation_staging_tutor_idx",
      "consultation_staging_unique",
      "consultation_subject_date_idx",
      "consultation_tutor_date_idx",
      "hour_category_normalized_name_unique",
      "hour_category_status_idx",
      "hour_movement_activity_idx",
      "hour_movement_category_idx",
      "hour_movement_cycle_tutor_date_idx",
      "hour_movement_movement_date_idx",
      "hour_movement_operation_idx",
      "hour_movement_reversal_unique",
      "hour_operation_actor_kind_client_key_unique",
      "schedule_assignment_date_idx",
      "schedule_assignment_plan_status_idx",
      "schedule_assignment_tutor_status_idx",
      "schedule_plan_active_regular_unique",
      "schedule_plan_active_regular_unscoped_unique",
      "schedule_plan_cycle_status_idx",
      "schedule_plan_cycle_validity_idx",
      "subject_career_normalized_name_unique",
      "tutor_application_user_unique",
      "tutor_cycle_membership_cycle_idx",
      "tutor_cycle_membership_scholarship_reference_idx",
      "tutor_institutional_identifier_unique",
      "tutor_primary_career_idx",
      "tutor_scholarship_reference_ref_idx",
      "tutor_status_idx",
      "tutor_subject_subject_idx",
    ]);
    expect(foreignKeys.map((row) => row.conname)).toEqual([
      "activity_actor_id_user_id_fk",
      "activity_cycle_id_administrative_cycle_id_fk",
      "hour_movement_activity_id_activity_id_fk",
      "hour_movement_actor_id_user_id_fk",
      "hour_movement_category_id_hour_category_id_fk",
      "hour_movement_cycle_id_administrative_cycle_id_fk",
      "hour_movement_operation_id_hour_operation_id_fk",
      "hour_movement_reversal_of_movement_id_hour_movement_id_fk",
      "hour_movement_tutor_id_tutor_id_fk",
      "hour_operation_actor_id_user_id_fk",
      "schedule_assignment_plan_id_schedule_plan_id_fk",
      "schedule_assignment_tutor_id_tutor_id_fk",
      "schedule_plan_cycle_id_administrative_cycle_id_fk",
      "subject_career_id_career_id_fk",
      "tutor_application_user_id_user_id_fk",
      "tutor_cycle_membership_cycle_id_administrative_cycle_id_fk",
      "tutor_cycle_membership_scholarship_reference_id_scholarship_ref",
      "tutor_cycle_membership_tutor_id_tutor_id_fk",
      "tutor_primary_career_id_career_id_fk",
      "tutor_scholarship_reference_tutor_id_tutor_id_fk",
      postgresIdentifier(
        "tutor_scholarship_reference_scholarship_reference_id_scholarship_reference_id_fk",
      ),
      "tutor_subject_subject_id_subject_id_fk",
      "tutor_subject_tutor_id_tutor_id_fk",
      "consultation_staging_id_consultation_staging_id_fk",
      "consultation_cycle_id_administrative_cycle_id_fk",
      "consultation_career_id_career_id_fk",
      "consultation_tutor_id_tutor_id_fk",
      "consultation_subject_id_subject_id_fk",
      postgresIdentifier(
        "consultation_duplicate_candidate_first_staging_id_consultation_staging_id_fk",
      ),
      postgresIdentifier(
        "consultation_duplicate_candidate_second_staging_id_consultation_staging_id_fk",
      ),
      postgresIdentifier(
        "consultation_duplicate_candidate_duplicate_staging_id_consultation_staging_id_fk",
      ),
      postgresIdentifier("consultation_duplicate_candidate_decided_by_user_id_fk"),
      "consultation_import_run_actor_id_user_id_fk",
      postgresIdentifier(
        "consultation_staging_first_seen_run_id_consultation_import_run_id_fk",
      ),
      postgresIdentifier(
        "consultation_staging_last_seen_run_id_consultation_import_run_id_fk",
      ),
      "consultation_staging_career_id_career_id_fk",
      "consultation_staging_tutor_id_tutor_id_fk",
      "consultation_staging_subject_id_subject_id_fk",
      "consultation_staging_suggested_subject_id_subject_id_fk",
      postgresIdentifier("consultation_staging_reviewed_by_user_id_fk"),
    ].sort());
    expect(checks.map((row) => row.conname)).toEqual([
      "activity_duration_minutes_positive_check",
      "activity_note_not_blank_check",
      "career_name_not_blank_check",
      "career_normalized_name_check",
      "career_normalized_name_not_blank_check",
      "consultation_classification_subject_check",
      "consultation_student_name_bounds_check",
      "consultation_duplicate_candidate_order_check",
      "consultation_duplicate_candidate_rule_code_check",
      "consultation_duplicate_candidate_match_hash_check",
      "consultation_duplicate_candidate_decision_check",
      "consultation_import_run_counts_non_negative_check",
      "consultation_import_run_completion_check",
      "consultation_import_run_source_bounds_check",
      "consultation_import_run_error_code_check",
      "consultation_import_run_request_id_check",
      "consultation_staging_source_identity_bounds_check",
      "consultation_staging_source_fingerprint_check",
      "consultation_staging_anomaly_flags_bounds_check",
      "consultation_staging_acknowledged_anomalies_bounds_check",
      "consultation_staging_raw_field_bounds_check",
      "consultation_staging_normalized_field_bounds_check",
      "consultation_staging_classification_subject_check",
      "consultation_staging_review_state_check",
      "consultation_staging_review_version_check",
      "hour_category_name_not_blank_check",
      "hour_category_normalized_name_check",
      "hour_category_normalized_name_not_blank_check",
      "hour_movement_duration_minutes_positive_check",
      "hour_movement_not_self_reversal_check",
      "hour_movement_note_not_blank_check",
      "hour_operation_fingerprint_check",
      "schedule_assignment_pattern_check",
      "schedule_assignment_time_range_check",
      "schedule_assignment_weekday_check",
      "schedule_plan_name_not_blank_check",
      "schedule_plan_validity_check",
      "scholarship_reference_hours_non_negative_check",
      "scholarship_reference_normalized_type_check",
      "scholarship_reference_normalized_type_not_blank_check",
      "scholarship_reference_type_not_blank_check",
      "subject_name_not_blank_check",
      "subject_normalized_name_check",
      "subject_normalized_name_not_blank_check",
      "tutor_first_name_not_blank_check",
      "tutor_institutional_identifier_check",
      "tutor_institutional_identifier_normalized_check",
      "tutor_last_name_not_blank_check",
      "tutor_preferred_display_name_check",
      "tutor_weekly_required_minutes_check",
    ].sort());
    const optionalCycleColumns = getRows<{ table_name: string; is_nullable: string }>(
      await database.execute(sql`
        SELECT table_name, is_nullable
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND column_name = 'cycle_id'
          AND table_name IN ('activity', 'hour_movement', 'schedule_plan', 'tutor_cycle_membership')
        ORDER BY table_name
      `),
    );
    expect(optionalCycleColumns).toEqual([
      { table_name: "activity", is_nullable: "YES" },
      { table_name: "hour_movement", is_nullable: "YES" },
      { table_name: "schedule_plan", is_nullable: "YES" },
      { table_name: "tutor_cycle_membership", is_nullable: "NO" },
    ]);
    const scholarshipPrimaryKey = getRows<{ conname: string; columns: string }>(
      await database.execute(sql`
        SELECT conname, pg_get_constraintdef(oid) AS columns
        FROM pg_constraint
        WHERE contype = 'p' AND conrelid = 'tutor_scholarship_reference'::regclass
      `),
    );
    expect(scholarshipPrimaryKey).toEqual([{
      conname: "tutor_scholarship_reference_pk",
      columns: "PRIMARY KEY (tutor_id, scholarship_reference_id)",
    }]);
    expect(getIntegrationConnectionString()).toMatch(
      /^postgres(?:ql)?:\/\/[^/]+\/sgta_integration$/,
    );
  });

  it("enforces consultation source identity and canonical classification constraints", async () => {
    const database = getIntegrationDatabase();
    const { admin } = await seedIdentities();
    const [createdCareer] = await database
      .insert(career)
      .values({ name: "Computer Science", normalizedName: "computer science" })
      .returning({ id: career.id });

    if (createdCareer === undefined) {
      throw new Error("The consultation fixture Career was not created.");
    }

    const [createdTutor] = await database
      .insert(tutor)
      .values({
        firstName: "Casey",
        lastName: "Tutor",
        primaryCareerId: createdCareer.id,
      })
      .returning({ id: tutor.id });

    if (createdTutor === undefined) {
      throw new Error("The consultation fixture Tutor was not created.");
    }

    const [createdSubject] = await database
      .insert(subject)
      .values({
        careerId: createdCareer.id,
        name: "Discrete Mathematics",
        normalizedName: "discrete mathematics",
      })
      .returning({ id: subject.id });

    if (createdSubject === undefined) {
      throw new Error("The consultation fixture Subject was not created.");
    }

    const [run] = await database
      .insert(consultationImportRun)
      .values({
        actorId: admin.id,
        status: "SUCCEEDED",
        sourceSpreadsheetId: "synthetic-sheet-id",
        sourceRange: "Responses 1!A:I",
        completedAt: new Date(),
      })
      .returning({ id: consultationImportRun.id });

    if (run === undefined) {
      throw new Error("The consultation fixture import run was not created.");
    }

    const insertStaging = (
      sourceRowKey: string,
      overrides: Partial<typeof consultationStaging.$inferInsert> = {},
    ) =>
      database
        .insert(consultationStaging)
        .values({
          sourceProvider: "GOOGLE_SHEETS",
          sourceSpreadsheetId: "synthetic-sheet-id",
          sourceTab: "Responses 1",
          sourceRowKey,
          sourceFingerprint: "a".repeat(64),
          firstSeenRunId: run.id,
          lastSeenRunId: run.id,
          ...overrides,
        })
        .returning({ id: consultationStaging.id });

    const [generalStaging] = await insertStaging("row-general");
    const [subjectStaging] = await insertStaging("row-subject");
    const [subjectWithoutSubjectStaging] = await insertStaging(
      "row-subject-without-subject",
    );
    const [generalWithSubjectStaging] = await insertStaging(
      "row-general-with-subject",
    );
    const [pendingClassificationStaging] = await insertStaging(
      "row-pending-classification",
    );

    if (
      generalStaging === undefined ||
      subjectStaging === undefined ||
      subjectWithoutSubjectStaging === undefined ||
      generalWithSubjectStaging === undefined ||
      pendingClassificationStaging === undefined
    ) {
      throw new Error("The consultation staging fixtures were not created.");
    }

    const canonicalFields = {
      consultationDate: "2026-09-22",
      studentFirstName: "Ana",
      studentLastName: "Pérez",
      careerId: createdCareer.id,
      tutorId: createdTutor.id,
      academicStage: "Second year",
      modality: "Virtual",
      rawTopic: "Synthetic topic",
    };

    await database.insert(consultation).values({
      ...canonicalFields,
      stagingId: generalStaging.id,
      classification: "GENERAL",
      subjectId: null,
    });
    await database.insert(consultation).values({
      ...canonicalFields,
      stagingId: subjectStaging.id,
      classification: "SUBJECT",
      subjectId: createdSubject.id,
    });

    await expectPostgresErrorCode(
      insertStaging("row-general"),
      "23505",
    );
    await expectPostgresErrorCode(
      database.insert(consultation).values({
        ...canonicalFields,
        stagingId: generalStaging.id,
        classification: "GENERAL",
        subjectId: null,
      }),
      "23505",
    );
    await expectPostgresErrorCode(
      database.insert(consultation).values({
        ...canonicalFields,
        stagingId: subjectWithoutSubjectStaging.id,
        classification: "SUBJECT",
        subjectId: null,
      }),
      "23514",
    );
    await expectPostgresErrorCode(
      database.insert(consultation).values({
        ...canonicalFields,
        stagingId: generalWithSubjectStaging.id,
        classification: "GENERAL",
        subjectId: createdSubject.id,
      }),
      "23514",
    );
    await expectPostgresErrorCode(
      database.insert(consultation).values({
        ...canonicalFields,
        stagingId: pendingClassificationStaging.id,
        classification: "PENDING_CLASSIFICATION",
        subjectId: null,
      }),
      "23514",
    );
    await expectPostgresErrorCode(
      insertStaging("row-invalid-fingerprint", {
        sourceFingerprint: "not-a-fingerprint",
      }),
      "23514",
    );
    await expectPostgresErrorCode(
      insertStaging("row-oversized-name", {
        rawStudentFirstName: "A".repeat(201),
      }),
      "23514",
    );
    await expectPostgresErrorCode(
      insertStaging("row-many-anomalies", {
        anomalyFlags: Array.from(
          { length: 33 },
          () => "MISSING_CAREER" as const,
        ),
      }),
      "23514",
    );
    await expectPostgresErrorCode(
      insertStaging("row-ready-pending-classification", {
        status: "READY",
        reviewedBy: admin.id,
        reviewedAt: new Date(),
      }),
      "23514",
    );

    const canonicalRows = await database
      .select({ classification: consultation.classification })
      .from(consultation);
    expect(canonicalRows.map((row) => row.classification)).toEqual([
      "GENERAL",
      "SUBJECT",
    ]);
    await expectPostgresErrorCode(
      database.delete(career).where(eq(career.id, createdCareer.id)),
      "23503",
    );
  });

  it("persists hour accounting facts and enforces non-destructive constraints", async () => {
    const database = getIntegrationDatabase();
    const { admin } = await seedIdentities();
    const [createdCareer] = await database
      .insert(career)
      .values({ name: "Computer Science", normalizedName: "computer science" })
      .returning({ id: career.id });
    const [createdCycle] = await database
      .insert(administrativeCycle)
      .values({
        name: "2027",
        startDate: "2027-01-01",
        endDate: "2027-12-31",
        status: "OPEN",
      })
      .returning({ id: administrativeCycle.id });
    const [createdTutor] = await database
      .insert(tutor)
      .values({
        firstName: "Ada",
        lastName: "Lovelace",
        primaryCareerId: createdCareer!.id,
      })
      .returning({ id: tutor.id });

    await database.insert(tutorCycleMembership).values({
      tutorId: createdTutor!.id,
      cycleId: createdCycle!.id,
    });

    const [createdCategory] = await database
      .insert(hourCategory)
      .values({
        name: "Meeting",
        normalizedName: "meeting",
        activityKind: "MEETING",
      })
      .returning({ id: hourCategory.id });
    const [createdActivity] = await database
      .insert(activity)
      .values({
        cycleId: createdCycle!.id,
        kind: "MEETING",
        activityDate: "2027-02-01",
        durationMinutes: 90,
        note: "Weekly coordination",
        actorId: admin.id,
      })
      .returning({ id: activity.id });
    const movementId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const [createdMovement] = await database
      .insert(hourMovement)
      .values({
        id: movementId,
        cycleId: createdCycle!.id,
        tutorId: createdTutor!.id,
        categoryId: createdCategory!.id,
        direction: "CREDIT",
        durationMinutes: 90,
        movementDate: "2027-02-01",
        activityId: createdActivity!.id,
        actorId: admin.id,
      })
      .returning({
        direction: hourMovement.direction,
        durationMinutes: hourMovement.durationMinutes,
        reversalOfMovementId: hourMovement.reversalOfMovementId,
      });

    expect(createdMovement).toEqual({
      direction: "CREDIT",
      durationMinutes: 90,
      reversalOfMovementId: null,
    });

    await expect(
      database.insert(hourCategory).values({
        name: " meeting ",
        normalizedName: "meeting",
      }),
    ).rejects.toMatchObject({ cause: { code: "23505" } });
    await expect(
      database.insert(hourCategory).values({ name: "   ", normalizedName: "" }),
    ).rejects.toMatchObject({ cause: { code: "23514" } });
    await expect(
      database.insert(activity).values({
        cycleId: createdCycle!.id,
        kind: "MEETING",
        activityDate: "2027-02-02",
        durationMinutes: 0,
        actorId: admin.id,
      }),
    ).rejects.toMatchObject({ cause: { code: "23514" } });
    await expect(
      database.insert(hourMovement).values({
        id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        cycleId: createdCycle!.id,
        tutorId: createdTutor!.id,
        categoryId: createdCategory!.id,
        direction: "CREDIT",
        durationMinutes: 0,
        movementDate: "2027-02-02",
        actorId: admin.id,
      }),
    ).rejects.toMatchObject({ cause: { code: "23514" } });

    const selfReversalId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    await expect(
      database.insert(hourMovement).values({
        id: selfReversalId,
        cycleId: createdCycle!.id,
        tutorId: createdTutor!.id,
        categoryId: createdCategory!.id,
        direction: "DEBIT",
        durationMinutes: 90,
        movementDate: "2027-02-02",
        reversalOfMovementId: selfReversalId,
        actorId: admin.id,
      }),
    ).rejects.toMatchObject({ cause: { code: "23514" } });

    const [createdReversal] = await database
      .insert(hourMovement)
      .values({
        id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        cycleId: createdCycle!.id,
        tutorId: createdTutor!.id,
        categoryId: createdCategory!.id,
        direction: "DEBIT",
        durationMinutes: 90,
        movementDate: "2027-02-02",
        reversalOfMovementId: movementId,
        actorId: admin.id,
      })
      .returning({ reversalOfMovementId: hourMovement.reversalOfMovementId });

    expect(createdReversal?.reversalOfMovementId).toBe(movementId);
    await expect(
      database.insert(hourMovement).values({
        id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
        cycleId: createdCycle!.id,
        tutorId: createdTutor!.id,
        categoryId: createdCategory!.id,
        direction: "DEBIT",
        durationMinutes: 90,
        movementDate: "2027-02-03",
        reversalOfMovementId: movementId,
        actorId: admin.id,
      }),
    ).rejects.toMatchObject({ cause: { code: "23505" } });

    await expect(
      database.delete(hourCategory).where(eq(hourCategory.id, createdCategory!.id)),
    ).rejects.toMatchObject({ cause: { code: "23503" } });
    await expect(
      database.delete(activity).where(eq(activity.id, createdActivity!.id)),
    ).rejects.toMatchObject({ cause: { code: "23503" } });

    const [storedMovement] = await database
      .select({
        direction: hourMovement.direction,
        durationMinutes: hourMovement.durationMinutes,
        reversalOfMovementId: hourMovement.reversalOfMovementId,
      })
      .from(hourMovement)
      .where(eq(hourMovement.id, movementId));

    expect(storedMovement).toEqual({
      direction: "CREDIT",
      durationMinutes: 90,
      reversalOfMovementId: null,
    });
  });

  it("persists schedule configuration with structural constraints", async () => {
    const database = getIntegrationDatabase();
    const [createdCareer] = await database
      .insert(career)
      .values({ name: "Computer Science", normalizedName: "computer science" })
      .returning({ id: career.id });
    const [createdCycle] = await database
      .insert(administrativeCycle)
      .values({
        name: "Schedule Cycle 2027",
        startDate: "2027-01-01",
        endDate: "2027-12-31",
        status: "OPEN",
      })
      .returning({ id: administrativeCycle.id });
    const [createdTutor] = await database
      .insert(tutor)
      .values({
        firstName: "Ada",
        lastName: "Lovelace",
        primaryCareerId: createdCareer!.id,
      })
      .returning({ id: tutor.id });

    await database.insert(tutorCycleMembership).values({
      tutorId: createdTutor!.id,
      cycleId: createdCycle!.id,
    });

    const [createdPlan] = await database
      .insert(schedulePlan)
      .values({
        cycleId: createdCycle!.id,
        name: "Regular 2027",
        kind: "REGULAR",
        validFrom: "2027-01-01",
        validTo: "2027-12-31",
      })
      .returning({ id: schedulePlan.id });
    await database.insert(scheduleAssignment).values({
      planId: createdPlan!.id,
      tutorId: createdTutor!.id,
      pattern: "WEEKDAY",
      weekday: 1,
      startMinutes: 480,
      endMinutes: 600,
      kind: "DUTY",
      modality: "IN_PERSON",
    });

    await expect(
      database.insert(schedulePlan).values({
        cycleId: createdCycle!.id,
        name: "Invalid dates",
        kind: "SPECIAL",
        validFrom: "2027-02-01",
        validTo: "2027-01-31",
      }),
    ).rejects.toMatchObject({ cause: { code: "23514" } });
    await expect(
      database.insert(schedulePlan).values({
        cycleId: createdCycle!.id,
        name: "Second regular",
        kind: "REGULAR",
        validFrom: "2027-01-01",
        validTo: "2027-12-31",
      }),
    ).rejects.toMatchObject({ cause: { code: "23505" } });
    await expect(
      database.insert(scheduleAssignment).values({
        planId: createdPlan!.id,
        tutorId: createdTutor!.id,
        pattern: "WEEKDAY",
        startMinutes: 480,
        endMinutes: 600,
      }),
    ).rejects.toMatchObject({ cause: { code: "23514" } });
    await expect(
      database.insert(scheduleAssignment).values({
        planId: createdPlan!.id,
        tutorId: createdTutor!.id,
        pattern: "DATE",
        assignmentDate: "2027-01-05",
        startMinutes: 600,
        endMinutes: 600,
      }),
    ).rejects.toMatchObject({ cause: { code: "23514" } });
    await expect(
      database.insert(scheduleAssignment).values({
        planId: createdPlan!.id,
        tutorId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        pattern: "DATE",
        assignmentDate: "2027-01-05",
        startMinutes: 600,
        endMinutes: 660,
      }),
    ).rejects.toMatchObject({ cause: { code: "23503" } });
    await expect(
      database.delete(schedulePlan).where(eq(schedulePlan.id, createdPlan!.id)),
    ).rejects.toMatchObject({ cause: { code: "23503" } });
  });

  it("persists tutors without surnames and still rejects blank surnames", async () => {
    const database = getIntegrationDatabase();
    const [createdCareer] = await database
      .insert(career)
      .values({ name: "Computer Science", normalizedName: "computer science" })
      .returning({ id: career.id });
    const [createdTutor] = await database
      .insert(tutor)
      .values({
        firstName: "Ada",
        lastName: null,
        primaryCareerId: createdCareer!.id,
      })
      .returning({ id: tutor.id, lastName: tutor.lastName });

    expect(createdTutor).toEqual({ id: expect.any(String), lastName: null });
    await expect(
      database.insert(tutor).values({
        firstName: "Grace",
        lastName: "   ",
        primaryCareerId: createdCareer!.id,
      }),
    ).rejects.toMatchObject({ cause: { code: "23514" } });
  });

  it("persists canonical tutor data and enforces relationship and reference constraints", async () => {
    const database = getIntegrationDatabase();
    const [primaryCareer] = await database
      .insert(career)
      .values({ name: "Computer Science", normalizedName: "computer science" })
      .returning({ id: career.id });
    const [secondaryCareer] = await database
      .insert(career)
      .values({ name: "Business", normalizedName: "business" })
      .returning({ id: career.id });
    const [primarySubject] = await database
      .insert(subject)
      .values({
        careerId: primaryCareer!.id,
        name: "Algorithms",
        normalizedName: "algorithms",
      })
      .returning({ id: subject.id });
    const [sameNamedSubjectInAnotherCareer] = await database
      .insert(subject)
      .values({
        careerId: secondaryCareer!.id,
        name: "Algorithms",
        normalizedName: "algorithms",
      })
      .returning({ id: subject.id });
    const [scholarship] = await database
      .insert(scholarshipReference)
      .values({
        type: "Institutional Scholarship",
        normalizedType: "institutional scholarship",
        knownRequiredHours: 120,
        notes: "Reference only",
      })
      .returning({ id: scholarshipReference.id });
    const [openCycle] = await database
      .insert(administrativeCycle)
      .values({
        name: "2027",
        startDate: "2027-01-01",
        endDate: "2027-12-31",
        status: "OPEN",
      })
      .returning({ id: administrativeCycle.id });
    const [createdTutor] = await database
      .insert(tutor)
      .values({
        firstName: "Ada",
        lastName: "Lovelace",
        preferredDisplayName: "Ada",
        institutionalIdentifier: "LEG-001",
        normalizedInstitutionalIdentifier: "leg-001",
        primaryCareerId: primaryCareer!.id,
      })
      .returning({ id: tutor.id });

    expect(primaryCareer).toBeDefined();
    expect(secondaryCareer).toBeDefined();
    expect(primarySubject).toBeDefined();
    expect(sameNamedSubjectInAnotherCareer).toBeDefined();
    expect(scholarship).toBeDefined();
    expect(openCycle).toBeDefined();
    expect(createdTutor).toBeDefined();

    await database.insert(tutorSubject).values({
      tutorId: createdTutor!.id,
      subjectId: primarySubject!.id,
    });
    await database.insert(tutorCycleMembership).values({
      tutorId: createdTutor!.id,
      cycleId: openCycle!.id,
      scholarshipReferenceId: scholarship!.id,
    });

    await expect(
      database
        .insert(career)
        .values({ name: " computer science ", normalizedName: "computer science" }),
    ).rejects.toMatchObject({ cause: { code: "23505" } });
    await expect(
      database
        .insert(subject)
        .values({
          careerId: primaryCareer!.id,
          name: "Algorithms",
          normalizedName: "algorithms",
        }),
    ).rejects.toMatchObject({ cause: { code: "23505" } });
    await expect(
      database.insert(scholarshipReference).values({
        type: " institutional scholarship ",
        normalizedType: "institutional scholarship",
      }),
    ).rejects.toMatchObject({ cause: { code: "23505" } });
    await expect(
      database
        .insert(tutor)
        .values({
          firstName: "Grace",
          lastName: "Hopper",
          institutionalIdentifier: "LEG-001",
          normalizedInstitutionalIdentifier: "leg-001",
          primaryCareerId: primaryCareer!.id,
        }),
    ).rejects.toMatchObject({ cause: { code: "23505" } });
    await expect(
      database.insert(tutorSubject).values({
        tutorId: createdTutor!.id,
        subjectId: primarySubject!.id,
      }),
    ).rejects.toMatchObject({ cause: { code: "23505" } });
    await expect(
      database.insert(tutorCycleMembership).values({
        tutorId: createdTutor!.id,
        cycleId: openCycle!.id,
        scholarshipReferenceId: scholarship!.id,
      }),
    ).rejects.toMatchObject({ cause: { code: "23505" } });
    await expect(
      database.insert(scholarshipReference).values({
        type: "Invalid Scholarship",
        normalizedType: "invalid scholarship",
        knownRequiredHours: -1,
      }),
    ).rejects.toMatchObject({ cause: { code: "23514" } });
    await expect(
      database.insert(career).values({ name: "   ", normalizedName: "" }),
    ).rejects.toMatchObject({ cause: { code: "23514" } });
    await expect(
      database.insert(tutor).values({
        firstName: "Alan",
        lastName: "Turing",
        institutionalIdentifier: "LEG-002",
        primaryCareerId: primaryCareer!.id,
      }),
    ).rejects.toMatchObject({ cause: { code: "23514" } });

    for (const weeklyRequiredMinutes of [0, 15, 45, 10_110]) {
      await expect(
        database.update(tutor).set({ weeklyRequiredMinutes }).where(eq(tutor.id, createdTutor!.id)),
        String(weeklyRequiredMinutes),
      ).rejects.toMatchObject({ cause: { code: "23514" } });
    }
    for (const weeklyRequiredMinutes of [30, 10_080, null]) {
      await database.update(tutor).set({ weeklyRequiredMinutes }).where(eq(tutor.id, createdTutor!.id));
    }

    await database
      .update(tutor)
      .set({ status: "INACTIVE" })
      .where(eq(tutor.id, createdTutor!.id));
    await database
      .update(career)
      .set({ status: "INACTIVE" })
      .where(eq(career.id, primaryCareer!.id));
    await database
      .update(subject)
      .set({ status: "INACTIVE" })
      .where(eq(subject.id, primarySubject!.id));
    await database
      .update(scholarshipReference)
      .set({ status: "INACTIVE" })
      .where(eq(scholarshipReference.id, scholarship!.id));

    await expect(
      database
        .select({ id: tutorSubject.tutorId })
        .from(tutorSubject)
        .where(eq(tutorSubject.tutorId, createdTutor!.id)),
    ).resolves.toEqual([{ id: createdTutor!.id }]);
    await expect(
      database
        .select({ tutorId: tutorCycleMembership.tutorId })
        .from(tutorCycleMembership)
        .where(eq(tutorCycleMembership.tutorId, createdTutor!.id)),
    ).resolves.toEqual([{ tutorId: createdTutor!.id }]);
    await expect(
      database
        .select({ status: tutor.status })
        .from(tutor)
        .where(eq(tutor.id, createdTutor!.id)),
    ).resolves.toEqual([{ status: "INACTIVE" }]);
  });

  it("prevents destructive deletion of referenced academic history", async () => {
    const database = getIntegrationDatabase();
    const [createdCareer] = await database
      .insert(career)
      .values({ name: "Computer Science", normalizedName: "computer science" })
      .returning({ id: career.id });
    const [createdSubject] = await database
      .insert(subject)
      .values({
        careerId: createdCareer!.id,
        name: "Algorithms",
        normalizedName: "algorithms",
      })
      .returning({ id: subject.id });
    const [createdCycle] = await database
      .insert(administrativeCycle)
      .values({
        name: "2027",
        startDate: "2027-01-01",
        endDate: "2027-12-31",
        status: "OPEN",
      })
      .returning({ id: administrativeCycle.id });
    const [createdTutor] = await database
      .insert(tutor)
      .values({
        firstName: "Ada",
        lastName: "Lovelace",
        primaryCareerId: createdCareer!.id,
      })
      .returning({ id: tutor.id });

    await database.insert(tutorSubject).values({
      tutorId: createdTutor!.id,
      subjectId: createdSubject!.id,
    });
    await database.insert(tutorCycleMembership).values({
      tutorId: createdTutor!.id,
      cycleId: createdCycle!.id,
    });

    await expect(
      database.delete(tutor).where(eq(tutor.id, createdTutor!.id)),
    ).rejects.toMatchObject({ cause: { code: "23503" } });
    await expect(
      database.delete(subject).where(eq(subject.id, createdSubject!.id)),
    ).rejects.toMatchObject({ cause: { code: "23503" } });
    await expect(
      database.delete(career).where(eq(career.id, createdCareer!.id)),
    ).rejects.toMatchObject({ cause: { code: "23503" } });

    await expect(
      database
        .select({ tutorId: tutorSubject.tutorId, subjectId: tutorSubject.subjectId })
        .from(tutorSubject),
    ).resolves.toEqual([
      { tutorId: createdTutor!.id, subjectId: createdSubject!.id },
    ]);
    await expect(
      database
        .select({ tutorId: tutorCycleMembership.tutorId, cycleId: tutorCycleMembership.cycleId })
        .from(tutorCycleMembership),
    ).resolves.toEqual([{ tutorId: createdTutor!.id, cycleId: createdCycle!.id }]);
  });

  it("enforces date, open-cycle, foreign-key, cascade, and audit actor constraints", async () => {
    const database = getIntegrationDatabase();

    await expect(
      database.insert(administrativeCycle).values({
        name: "Invalid cycle",
        startDate: "2027-12-31",
        endDate: "2027-01-01",
        status: "OPEN",
      }),
    ).rejects.toMatchObject({ cause: { code: "23514" } });

    await database.insert(administrativeCycle).values({
      name: "Open cycle",
      startDate: "2027-01-01",
      endDate: "2027-12-31",
      status: "OPEN",
    });
    await expect(
      database.insert(administrativeCycle).values({
        name: "Second open cycle",
        startDate: "2028-01-01",
        endDate: "2028-12-31",
        status: "OPEN",
      }),
    ).rejects.toMatchObject({ cause: { code: "23505" } });
    await database.insert(administrativeCycle).values({
      name: "Closed cycle",
      startDate: "2028-01-01",
      endDate: "2028-12-31",
      status: "CLOSED",
    });

    await expect(
      database.insert(session).values({
        id: "orphan-session",
        token: "orphan-session-token",
        userId: "missing-user",
        expiresAt: new Date("2030-01-01T00:00:00.000Z"),
      }),
    ).rejects.toMatchObject({ cause: { code: "23503" } });

    const relationshipUserId = "relationship-user";
    await database.insert(user).values({
      id: relationshipUserId,
      name: "Relationship User",
      email: "relationship@example.test",
      emailVerified: true,
      role: "ADMIN",
      enabled: true,
    });
    await database.insert(session).values({
      id: "relationship-session",
      token: "relationship-session-token",
      userId: relationshipUserId,
      expiresAt: new Date("2030-01-01T00:00:00.000Z"),
    });
    await database.insert(account).values({
      id: "relationship-account",
      accountId: "relationship-account-id",
      providerId: "google",
      userId: relationshipUserId,
    });
    await database.insert(auditEvent).values({
      actorId: relationshipUserId,
      action: "relationship.test",
      entityType: "user",
      entityId: relationshipUserId,
      metadata: {},
    });

    await database.delete(user).where(eq(user.id, relationshipUserId));

    await expect(
      database
        .select({ id: session.id })
        .from(session)
        .where(eq(session.id, "relationship-session")),
    ).resolves.toEqual([]);
    await expect(
      database
        .select({ id: account.id })
        .from(account)
        .where(eq(account.id, "relationship-account")),
    ).resolves.toEqual([]);
    await expect(
      database
        .select({ actorId: auditEvent.actorId })
        .from(auditEvent)
        .where(eq(auditEvent.action, "relationship.test")),
    ).resolves.toEqual([{ actorId: null }]);
  });
});
