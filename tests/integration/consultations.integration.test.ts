import { and, eq, inArray, or } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET as getAdminConsultations } from "@/app/api/admin/consultations/route";
import {
  GET as getAdminConsultationReview,
  PATCH as patchAdminConsultationReview,
} from "@/app/api/admin/consultations/review/[stagingId]/route";
import {
  administrativeCycle,
  auditEvent,
  career,
  consultation,
  consultationDuplicateCandidate,
  consultationImportRun,
  consultationStaging,
  subject,
  tutor,
} from "@/db/schema";
import { importConsultationRows } from "@/features/consultations/consultation-import-service";
import {
  ConsultationSourceError,
  CONSULTATION_SOURCE_ERROR_CODES,
  type ConsultationSourceAdapter,
} from "@/features/consultations/consultation-source";
import {
  CONSULTATION_ERROR_CODES,
  decideConsultationReview,
  getConsultationReview,
  getConsultationWorkspace,
} from "@/features/consultations/consultation-service";
import { consultationSourceConfigSchema } from "@/features/consultations/consultation-validation";

import { authMocks, resetAuthMocks } from "./auth-mocks";
import { makeJsonRequest, resetDatabase, seedIdentities } from "./fixtures";
import { getIntegrationDatabase } from "./setup";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", async () => ({
  headers: (await import("./auth-mocks")).authMocks.headers,
}));
vi.mock("next/navigation", async () => ({
  redirect: (await import("./auth-mocks")).authMocks.redirect,
}));
vi.mock("@/auth/index", async () => ({
  getAuth: (await import("./auth-mocks")).authMocks.getAuth,
}));
vi.mock("@/db/client", async () => ({
  getDatabase: (await import("./auth-mocks")).authMocks.getDatabase,
}));

async function seedConsultationReviewData(adminId: string) {
  const database = getIntegrationDatabase();
  const now = new Date("2026-09-22T12:00:00.000Z");
  const [careerRecord] = await database
    .insert(career)
    .values({
      name: "Historical Engineering",
      normalizedName: "historical engineering",
      status: "INACTIVE",
    })
    .returning();
  if (careerRecord === undefined) {
    throw new Error("The consultation review Career fixture was not created.");
  }
  const [subjectRecord] = await database
    .insert(subject)
    .values({
      careerId: careerRecord.id,
      name: "Historical Algebra",
      normalizedName: "historical algebra",
      status: "INACTIVE",
    })
    .returning();
  const [tutorRecord] = await database
    .insert(tutor)
    .values({
      firstName: "Review",
      lastName: "Tutor",
      preferredDisplayName: "Review Tutor",
      primaryCareerId: careerRecord.id,
      status: "INACTIVE",
    })
    .returning();
  const [run] = await database
    .insert(consultationImportRun)
    .values({
      actorId: adminId,
      status: "SUCCEEDED",
      sourceSpreadsheetId: "consultation-review-fixture",
      sourceRange: "Review!A:I",
      startedAt: now,
      completedAt: now,
    })
    .returning();
  if (subjectRecord === undefined || tutorRecord === undefined || run === undefined) {
    throw new Error("The consultation review reference fixtures were not created.");
  }

  async function insertStaging(
    sourceRowKey: string,
    overrides: Partial<typeof consultationStaging.$inferInsert> = {},
  ) {
    const [staging] = await database
      .insert(consultationStaging)
      .values({
        sourceSpreadsheetId: "consultation-review-fixture",
        sourceTab: "Review",
        sourceRowKey,
        sourceFingerprint: "d".repeat(64),
        firstSeenRunId: run.id,
        lastSeenRunId: run.id,
        rawCareer: "Historical Engineering",
        rawStudentFirstName: "Private Student",
        rawStudentLastName: "Example",
        rawConsultationDate: "22/09/2026",
        rawTutor: "Review Tutor",
        rawAcademicStage: "Second year",
        rawModality: "Virtual",
        rawTopic: "Private source topic",
        rawContact: "student.contact@example.test",
        normalizedCareer: "historical engineering",
        careerId: careerRecord.id,
        normalizedStudentFirstName: "private student",
        normalizedStudentLastName: "example",
        normalizedConsultationDate: "2026-09-22",
        normalizedTutor: "review tutor",
        tutorId: tutorRecord.id,
        normalizedAcademicStage: "second year",
        normalizedModality: "virtual",
        normalizedTopic: "private source topic",
        normalizedContact: "student.contact@example.test",
        ...overrides,
      })
      .returning();
    if (staging === undefined) {
      throw new Error("The consultation review staging fixture was not created.");
    }
    return staging;
  }

  return { careerRecord, subjectRecord, tutorRecord, insertStaging, now };
}

beforeEach(async () => {
  await resetDatabase();
  resetAuthMocks();
});

describe("consultation intake integration", () => {
  it("imports source rows idempotently, reopens changed reviews, and preserves canonical data", async () => {
    const database = getIntegrationDatabase();
    const { admin } = await seedIdentities();
    const [createdCareer] = await database
      .insert(career)
      .values({ name: "Computer Science", normalizedName: "computer science" })
      .returning({ id: career.id });
    if (createdCareer === undefined) {
      throw new Error("The import fixture Career was not created.");
    }

    const [createdTutor] = await database
      .insert(tutor)
      .values({
        firstName: "Casey",
        lastName: "Tutor",
        preferredDisplayName: "Casey Tutor",
        primaryCareerId: createdCareer.id,
      })
      .returning({ id: tutor.id });
    if (createdTutor === undefined) {
      throw new Error("The import fixture Tutor was not created.");
    }

    const config = consultationSourceConfigSchema.parse({
      spreadsheetId: "synthetic-import-sheet",
      range: "Responses!A:I",
      serviceAccountEmail: "consultations@example.test",
      privateKey:
        "-----BEGIN PRIVATE KEY-----\nsynthetic-integration-key\n-----END PRIVATE KEY-----",
      headerMap: {
        career: "Career",
        studentFirstName: "First name",
        studentLastName: "Last name",
        consultationDate: "Date",
        tutor: "Tutor",
        academicStage: "Stage",
        modality: "Modality",
        topic: "Topic",
        contact: "Contact",
      },
    });
    const sourceConfiguration = { status: "configured" as const, config };
    const sourceRow = (sourceRowKey: string, sourceFingerprint: string, topic: string) => ({
      sourceRowKey,
      sourceFingerprint: sourceFingerprint.repeat(64),
      career: "Computer Science",
      studentFirstName: "Ana",
      studentLastName: "Diaz",
      consultationDate: "22/09/2026",
      tutor: "Casey Tutor",
      academicStage: "Second year",
      modality: "Virtual",
      topic,
      contact: "ana@example.test",
    });

    let sourceRows = [sourceRow("row:2", "a", "Original topic")];
    let sourceFailure = false;
    let sourceReadCount = 0;
    const sourceAdapter: ConsultationSourceAdapter = {
      async readRows() {
        sourceReadCount += 1;
        if (sourceFailure) {
          throw new ConsultationSourceError(CONSULTATION_SOURCE_ERROR_CODES.unavailable);
        }
        return { sourceTab: "Responses", rows: sourceRows };
      },
    };
    let currentTime = new Date("2026-09-22T12:00:00.000Z");
    const dependencies = {
      db: database,
      sourceConfiguration,
      sourceAdapter,
      now: () => new Date(currentTime),
    };

    const firstImport = await importConsultationRows({ actorId: admin.id }, dependencies);
    expect(firstImport).toMatchObject({
      outcome: "completed",
      summary: { status: "SUCCEEDED", newRows: 1, alreadyProcessedRows: 0, reviewRows: 1 },
    });

    const [stagingBeforeReview] = await database
      .select()
      .from(consultationStaging)
      .where(eq(consultationStaging.sourceRowKey, "row:2"));
    if (stagingBeforeReview === undefined) {
      throw new Error("The import staging row was not created.");
    }

    await database
      .update(consultationStaging)
      .set({
        status: "CONSOLIDATED",
        classification: "GENERAL",
        reviewedBy: admin.id,
        reviewedAt: currentTime,
        anomalyFlags: [],
      })
      .where(eq(consultationStaging.id, stagingBeforeReview.id));
    await database.insert(consultation).values({
      stagingId: stagingBeforeReview.id,
      consultationDate: "2026-09-22",
      studentFirstName: "Ana",
      studentLastName: "Diaz",
      studentContact: "ana@example.test",
      careerId: createdCareer.id,
      tutorId: createdTutor.id,
      academicStage: "Second year",
      modality: "Virtual",
      rawTopic: "Original topic",
      classification: "GENERAL",
      subjectId: null,
    });

    currentTime = new Date("2026-09-22T12:01:00.000Z");
    sourceRows = [
      sourceRow("row:2", "b", "Changed source topic"),
      sourceRow("row:3", "c", "Same consultation from another row"),
      {
        ...sourceRow("row:4", "d", ""),
        career: "Unlisted career",
        tutor: "Unlisted tutor",
        consultationDate: "09/22/2026",
        academicStage: "",
        modality: "",
      },
    ];
    const changedImport = await importConsultationRows({ actorId: admin.id }, dependencies);
    expect(changedImport).toMatchObject({
      outcome: "completed",
      summary: {
        status: "SUCCEEDED",
        newRows: 2,
        alreadyProcessedRows: 0,
        reviewRows: 3,
        duplicateCandidates: 1,
      },
    });

    const [anomalyStaging] = await database
      .select()
      .from(consultationStaging)
      .where(eq(consultationStaging.sourceRowKey, "row:4"));
    expect(anomalyStaging?.anomalyFlags).toEqual(
      expect.arrayContaining([
        "UNRESOLVED_CAREER",
        "UNRESOLVED_TUTOR",
        "INVALID_CONSULTATION_DATE",
        "MISSING_TOPIC",
        "MISSING_ACADEMIC_STAGE",
        "MISSING_MODALITY",
      ]),
    );

    const [reopenedStaging] = await database
      .select()
      .from(consultationStaging)
      .where(eq(consultationStaging.id, stagingBeforeReview.id));
    const [preservedCanonical] = await database
      .select()
      .from(consultation)
      .where(eq(consultation.stagingId, stagingBeforeReview.id));
    expect(reopenedStaging).toMatchObject({
      status: "PENDING_REVIEW",
      classification: "PENDING_CLASSIFICATION",
      rawTopic: "Changed source topic",
      sourceChangeCount: 1,
      sourceChangedAt: currentTime,
    });
    expect(reopenedStaging?.anomalyFlags).toEqual(
      expect.arrayContaining(["SOURCE_ROW_CHANGED", "POSSIBLE_DUPLICATE"]),
    );
    expect(preservedCanonical).toMatchObject({
      classification: "GENERAL",
      rawTopic: "Original topic",
    });
    const [duplicateCandidate] = await database
      .select()
      .from(consultationDuplicateCandidate);
    if (duplicateCandidate === undefined) {
      throw new Error("The exact duplicate candidate was not created.");
    }

    const duplicateStaging = (await database
      .select()
      .from(consultationStaging)
      .where(eq(consultationStaging.sourceSpreadsheetId, config.spreadsheetId)))
      .filter((row) => row.sourceRowKey === "row:2" || row.sourceRowKey === "row:3");
    expect(duplicateStaging).toHaveLength(2);
    for (const row of duplicateStaging) {
      await database
        .update(consultationStaging)
        .set({
          status: "CONSOLIDATED",
          classification: "GENERAL",
          reviewedBy: admin.id,
          reviewedAt: currentTime,
        })
        .where(eq(consultationStaging.id, row.id));
    }
    const secondDuplicateRow = duplicateStaging.find((row) => row.sourceRowKey === "row:3");
    if (secondDuplicateRow === undefined) {
      throw new Error("The second duplicate staging row was not found.");
    }
    await database.insert(consultation).values({
      stagingId: secondDuplicateRow.id,
      consultationDate: "2026-09-22",
      studentFirstName: "Ana",
      studentLastName: "Diaz",
      studentContact: "ana@example.test",
      careerId: createdCareer.id,
      tutorId: createdTutor.id,
      academicStage: "Second year",
      modality: "Virtual",
      rawTopic: "Same consultation from another row",
      classification: "GENERAL",
      subjectId: null,
    });
    await database
      .update(consultationDuplicateCandidate)
      .set({ decision: "NOT_DUPLICATE", decidedBy: admin.id, decidedAt: currentTime })
      .where(eq(consultationDuplicateCandidate.id, duplicateCandidate.id));

    currentTime = new Date("2026-09-22T12:02:00.000Z");
    const repeatedImport = await importConsultationRows({ actorId: admin.id }, dependencies);
    expect(repeatedImport).toMatchObject({
      outcome: "completed",
      summary: {
        newRows: 0,
        alreadyProcessedRows: 3,
        reviewRows: 1,
        duplicateCandidates: 1,
      },
    });
    const repeatedDuplicateRows = (await database
      .select()
      .from(consultationStaging)
      .where(eq(consultationStaging.sourceSpreadsheetId, config.spreadsheetId)))
      .filter((row) => row.sourceRowKey === "row:2" || row.sourceRowKey === "row:3");
    expect(repeatedDuplicateRows.map((row) => row.status)).toEqual([
      "CONSOLIDATED",
      "CONSOLIDATED",
    ]);
    const [repeatedCandidate] = await database
      .select()
      .from(consultationDuplicateCandidate)
      .where(eq(consultationDuplicateCandidate.id, duplicateCandidate.id));
    expect(repeatedCandidate?.decision).toBe("NOT_DUPLICATE");

    sourceFailure = true;
    currentTime = new Date("2026-09-22T12:03:00.000Z");
    const unavailableImport = await importConsultationRows(
      { actorId: admin.id },
      dependencies,
    );
    expect(unavailableImport).toMatchObject({
      outcome: "failed",
      summary: { status: "FAILED", errorCode: "source_unavailable" },
    });
    expect(await database.select().from(consultation)).toHaveLength(2);
    expect(await database.select().from(consultationStaging)).toHaveLength(3);

    const failedAudit = await database
      .select({ metadata: auditEvent.metadata })
      .from(auditEvent)
      .where(eq(auditEvent.entityId, unavailableImport.summary.runId!));
    expect(JSON.stringify(failedAudit)).not.toContain("Ana");
    expect(JSON.stringify(failedAudit)).not.toContain("ana@example.test");
    expect(JSON.stringify(failedAudit)).toContain("source_unavailable");

    const missingConfiguration = await importConsultationRows(
      { actorId: admin.id },
      {
        ...dependencies,
        sourceConfiguration: { status: "unavailable", code: "source_not_configured" },
      },
    );
    expect(missingConfiguration).toMatchObject({
      outcome: "failed",
      summary: { status: "FAILED", errorCode: "source_not_configured" },
    });
    expect(sourceReadCount).toBe(4);
    expect(await database.select().from(consultation)).toHaveLength(2);
  });

  it("resolves explicit references, consolidates atomically, and makes decision retries idempotent", async () => {
    const database = getIntegrationDatabase();
    const { admin } = await seedIdentities();
    const fixtures = await seedConsultationReviewData(admin.id);
    const staging = await fixtures.insertStaging("task3-explicit-resolution", {
      rawCareer: null,
      rawTutor: null,
      rawConsultationDate: "not a date",
      normalizedCareer: null,
      careerId: null,
      normalizedTutor: null,
      tutorId: null,
      normalizedConsultationDate: null,
      anomalyFlags: [
        "MISSING_CAREER",
        "MISSING_TUTOR",
        "INVALID_CONSULTATION_DATE",
        "SOURCE_ROW_CHANGED",
      ],
    });
    await database.insert(administrativeCycle).values({
      name: "Historical Consultation Cycle",
      startDate: "2026-01-01",
      endDate: "2026-12-31",
      status: "CLOSED",
    });

    const reviewBefore = await getConsultationReview(database, staging.id);
    expect(reviewBefore.references.careers).toContainEqual(
      expect.objectContaining({ id: fixtures.careerRecord.id, status: "INACTIVE" }),
    );
    expect(reviewBefore.references.tutors).toContainEqual(
      expect.objectContaining({ id: fixtures.tutorRecord.id, status: "INACTIVE" }),
    );
    expect(reviewBefore.references.subjects).toContainEqual(
      expect.objectContaining({ id: fixtures.subjectRecord.id, status: "INACTIVE" }),
    );

    const decision = {
      expectedVersion: 1,
      careerId: fixtures.careerRecord.id,
      tutorId: fixtures.tutorRecord.id,
      consultationDate: "2026-09-22",
      classification: "SUBJECT" as const,
      subjectId: fixtures.subjectRecord.id,
      acknowledgedAnomalies: ["SOURCE_ROW_CHANGED" as const],
    };
    const context = {
      actorId: admin.id,
      requestId: "consultation-review-atomic-test",
      ipAddress: "192.0.2.10",
    };
    const result = await decideConsultationReview(
      database,
      staging.id,
      decision,
      context,
    );

    expect(result.outcome).toBe("consolidated");
    expect(result.review).toMatchObject({
      status: "CONSOLIDATED",
      classification: "SUBJECT",
      acknowledgedAnomalies: ["SOURCE_ROW_CHANGED"],
      canonical: {
        classification: "SUBJECT",
        subject: "Historical Algebra",
        career: "Historical Engineering",
        tutor: "Review Tutor",
      },
    });
    const [canonical] = await database
      .select()
      .from(consultation)
      .where(eq(consultation.stagingId, staging.id));
    expect(canonical).toMatchObject({
      cycleId: expect.any(String),
      subjectId: fixtures.subjectRecord.id,
      studentContact: "student.contact@example.test",
    });

    await expect(
      decideConsultationReview(database, staging.id, decision, context),
    ).resolves.toMatchObject({ outcome: "consolidated" });
    expect(
      await database
        .select()
        .from(consultation)
        .where(eq(consultation.stagingId, staging.id)),
    ).toHaveLength(1);

    const auditRows = await database
      .select({ actorId: auditEvent.actorId, action: auditEvent.action, metadata: auditEvent.metadata })
      .from(auditEvent)
      .where(
        and(
          inArray(auditEvent.action, ["consultation_review.decided", "consultation.consolidated"]),
          or(eq(auditEvent.entityId, staging.id), eq(auditEvent.entityType, "consultation")),
        ),
      );
    expect(auditRows).toHaveLength(2);
    expect(auditRows.every((event) => event.actorId === admin.id)).toBe(true);
    expect(JSON.stringify(auditRows)).not.toContain("Private Student");
    expect(JSON.stringify(auditRows)).not.toContain("student.contact@example.test");
    expect(JSON.stringify(auditRows)).not.toContain("Private source topic");

    const workspace = await getConsultationWorkspace(database, {});
    expect(workspace).toMatchObject({
      rows: [{ stagingId: staging.id, classification: "SUBJECT" }],
      reviewQueue: [],
      pendingReviewCount: 0,
      totalRows: 1,
    });
  });

  it("rejects stale decisions and keeps pending classifications out of canonical rows", async () => {
    const database = getIntegrationDatabase();
    const { admin } = await seedIdentities();
    const fixtures = await seedConsultationReviewData(admin.id);
    const canonicalStage = await fixtures.insertStaging("task3-stale-review");
    await decideConsultationReview(
      database,
      canonicalStage.id,
      { expectedVersion: 1, classification: "GENERAL" },
      { actorId: admin.id },
    );

    await expect(
      decideConsultationReview(
        database,
        canonicalStage.id,
        {
          expectedVersion: 1,
          classification: "SUBJECT",
          subjectId: fixtures.subjectRecord.id,
        },
        { actorId: admin.id },
      ),
    ).rejects.toMatchObject({ code: CONSULTATION_ERROR_CODES.staleReview });

    const pendingStage = await fixtures.insertStaging("task3-pending-classification");
    const pendingDecision = await decideConsultationReview(
      database,
      pendingStage.id,
      { expectedVersion: 1, acknowledgedAnomalies: [] },
      { actorId: admin.id },
    );
    expect(pendingDecision.outcome).toBe("review_saved");
    expect(pendingDecision.review.status).toBe("PENDING_REVIEW");
    expect(pendingDecision.review.canonical).toBeNull();

    const workspace = await getConsultationWorkspace(database, {});
    expect(workspace.rows).toHaveLength(1);
    expect(workspace.reviewQueue).toEqual([
      expect.objectContaining({
        stagingId: pendingStage.id,
        classification: "PENDING_CLASSIFICATION",
        hasCanonical: false,
      }),
    ]);
    const subjectResults = await getConsultationWorkspace(database, {
      classification: "SUBJECT",
    });
    expect(subjectResults.rows).toEqual([]);
  });

  it("retains confirmed duplicate evidence and rolls back a decision when audit persistence fails", async () => {
    const database = getIntegrationDatabase();
    const { admin } = await seedIdentities();
    const fixtures = await seedConsultationReviewData(admin.id);
    const duplicate = await fixtures.insertStaging("task3-confirmed-duplicate", {
      anomalyFlags: ["POSSIBLE_DUPLICATE"],
    });
    const survivor = await fixtures.insertStaging("task3-duplicate-survivor", {
      anomalyFlags: ["POSSIBLE_DUPLICATE"],
    });
    const [candidate] = await database
      .insert(consultationDuplicateCandidate)
      .values({
        firstStagingId: duplicate.id < survivor.id ? duplicate.id : survivor.id,
        secondStagingId: duplicate.id < survivor.id ? survivor.id : duplicate.id,
        ruleCode: "exact_person_date_career_tutor",
        matchKeyHash: "e".repeat(64),
      })
      .returning();
    if (candidate === undefined) {
      throw new Error("The duplicate candidate fixture was not created.");
    }

    const duplicateResult = await decideConsultationReview(
      database,
      duplicate.id,
      {
        expectedVersion: 1,
        duplicateDecisions: [{ candidateId: candidate.id, decision: "DUPLICATE" }],
      },
      { actorId: admin.id },
    );
    expect(duplicateResult.outcome).toBe("duplicate");
    expect(duplicateResult.review.status).toBe("DUPLICATE");
    expect(await database.select().from(consultation)).toHaveLength(0);
    expect(await database.select().from(consultationStaging)).toHaveLength(2);
    const [confirmedCandidate] = await database
      .select()
      .from(consultationDuplicateCandidate)
      .where(eq(consultationDuplicateCandidate.id, candidate.id));
    expect(confirmedCandidate).toMatchObject({
      decision: "DUPLICATE",
      duplicateStagingId: duplicate.id,
      decidedBy: admin.id,
    });
    await expect(
      decideConsultationReview(
        database,
        survivor.id,
        {
          expectedVersion: 1,
          duplicateDecisions: [{ candidateId: candidate.id, decision: "DUPLICATE" }],
        },
        { actorId: admin.id },
      ),
    ).rejects.toMatchObject({
      code: CONSULTATION_ERROR_CODES.duplicateDecisionConflict,
    });

    const rollbackRow = await fixtures.insertStaging("task3-audit-rollback", {
      anomalyFlags: ["POSSIBLE_DUPLICATE"],
    });
    const rollbackPeer = await fixtures.insertStaging("task3-audit-rollback-peer", {
      anomalyFlags: ["POSSIBLE_DUPLICATE"],
    });
    const [rollbackCandidate] = await database
      .insert(consultationDuplicateCandidate)
      .values({
        firstStagingId: rollbackRow.id < rollbackPeer.id ? rollbackRow.id : rollbackPeer.id,
        secondStagingId: rollbackRow.id < rollbackPeer.id ? rollbackPeer.id : rollbackRow.id,
        ruleCode: "exact_person_date_career_tutor",
        matchKeyHash: "f".repeat(64),
      })
      .returning();
    if (rollbackCandidate === undefined) {
      throw new Error("The rollback duplicate candidate fixture was not created.");
    }

    await expect(
      decideConsultationReview(
        database,
        rollbackRow.id,
        {
          expectedVersion: 1,
          duplicateDecisions: [
            { candidateId: rollbackCandidate.id, decision: "DUPLICATE" },
          ],
        },
        { actorId: admin.id, requestId: "r".repeat(256) },
      ),
    ).rejects.toMatchObject({
      code: CONSULTATION_ERROR_CODES.transactionFailed,
    });
    const [unchangedStaging] = await database
      .select()
      .from(consultationStaging)
      .where(eq(consultationStaging.id, rollbackRow.id));
    const [unchangedCandidate] = await database
      .select()
      .from(consultationDuplicateCandidate)
      .where(eq(consultationDuplicateCandidate.id, rollbackCandidate.id));
    expect(unchangedStaging).toMatchObject({
      status: "PENDING_REVIEW",
      reviewVersion: 1,
    });
    expect(unchangedCandidate).toMatchObject({
      decision: "PENDING",
      duplicateStagingId: null,
      decidedBy: null,
    });
  });

  it("enforces database-backed Admin authorization on consultation APIs", async () => {
    const database = getIntegrationDatabase();
    const { admin, tutor: tutorIdentity } = await seedIdentities();
    const fixtures = await seedConsultationReviewData(admin.id);
    const staging = await fixtures.insertStaging("task3-admin-route-auth");
    const detailRequest = new Request(
      `http://localhost/api/admin/consultations/review/${staging.id}`,
    );
    const listRequest = new Request("http://localhost/api/admin/consultations");
    const reviewContext = { params: Promise.resolve({ stagingId: staging.id }) };

    authMocks.getSession.mockResolvedValue({ user: { id: tutorIdentity.id } });
    const tutorResponses = await Promise.all([
      getAdminConsultations(listRequest),
      getAdminConsultationReview(detailRequest, reviewContext),
      patchAdminConsultationReview(
        makeJsonRequest(
          `http://localhost/api/admin/consultations/review/${staging.id}`,
          "PATCH",
          { expectedVersion: 1, classification: "GENERAL" },
        ),
        reviewContext,
      ),
    ]);
    expect(tutorResponses.map((response) => response.status)).toEqual([
      403,
      403,
      403,
    ]);
    expect(tutorResponses.every((response) => response.headers.get("Cache-Control") === "no-store")).toBe(true);
    const [unchanged] = await database
      .select()
      .from(consultationStaging)
      .where(eq(consultationStaging.id, staging.id));
    expect(unchanged).toMatchObject({ status: "PENDING_REVIEW", reviewVersion: 1 });

    authMocks.getSession.mockResolvedValue({ user: { id: admin.id } });
    const adminWorkspace = await getAdminConsultations(listRequest);
    const adminDetail = await getAdminConsultationReview(detailRequest, reviewContext);
    expect(adminWorkspace.status).toBe(200);
    expect(adminDetail.status).toBe(200);
    const adminDecision = await patchAdminConsultationReview(
      makeJsonRequest(
        `http://localhost/api/admin/consultations/review/${staging.id}`,
        "PATCH",
        { expectedVersion: 1, classification: "GENERAL" },
      ),
      reviewContext,
    );
    expect(adminDecision.status).toBe(200);
    expect(await adminDecision.json()).toMatchObject({
      outcome: "consolidated",
      review: { status: "CONSOLIDATED", classification: "GENERAL" },
    });
  });

  it("rejects a concurrent source read and recovers an expired import lease", async () => {
    const database = getIntegrationDatabase();
    const { admin } = await seedIdentities();
    const config = consultationSourceConfigSchema.parse({
      spreadsheetId: "synthetic-lease-sheet",
      range: "Responses!A:I",
      serviceAccountEmail: "consultations@example.test",
      privateKey:
        "-----BEGIN PRIVATE KEY-----\nsynthetic-integration-key\n-----END PRIVATE KEY-----",
      headerMap: {
        career: "Career",
        studentFirstName: "First name",
        studentLastName: "Last name",
        consultationDate: "Date",
        tutor: "Tutor",
        academicStage: "Stage",
        modality: "Modality",
        topic: "Topic",
      },
    });
    const sourceConfiguration = { status: "configured" as const, config };
    const fixedTime = new Date("2026-09-22T13:00:00.000Z");
    let signalStarted: (() => void) | undefined;
    let releaseRead: ((batch: { sourceTab: string; rows: unknown[] }) => void) | undefined;
    const readStarted = new Promise<void>((resolve) => {
      signalStarted = resolve;
    });
    const blockedRead = new Promise<{ sourceTab: string; rows: unknown[] }>((resolve) => {
      releaseRead = resolve;
    });
    const sourceAdapter: ConsultationSourceAdapter = {
      readRows: vi.fn(() => {
        signalStarted?.();
        return blockedRead;
      }),
    };
    const dependencies = {
      db: database,
      sourceConfiguration,
      sourceAdapter,
      now: () => new Date(fixedTime),
    };

    const activeImport = importConsultationRows({ actorId: admin.id }, dependencies);
    await readStarted;
    const concurrentImport = await importConsultationRows(
      { actorId: admin.id },
      dependencies,
    );
    expect(concurrentImport).toMatchObject({
      outcome: "conflict",
      summary: { status: "RUNNING", errorCode: null },
    });
    expect(sourceAdapter.readRows).toHaveBeenCalledOnce();
    releaseRead?.({ sourceTab: "Responses", rows: [] });
    expect(await activeImport).toMatchObject({ outcome: "completed" });

    const [expiredRun] = await database
      .insert(consultationImportRun)
      .values({
        actorId: admin.id,
        status: "RUNNING",
        sourceSpreadsheetId: config.spreadsheetId,
        sourceRange: config.range,
        startedAt: new Date(fixedTime.getTime() - 31 * 60 * 1000),
      })
      .returning({ id: consultationImportRun.id });
    if (expiredRun === undefined) {
      throw new Error("The expired import lease fixture was not created.");
    }

    const activeRunsBeforeRecovery = await database
      .select({ id: consultationImportRun.id, startedAt: consultationImportRun.startedAt })
      .from(consultationImportRun)
      .where(
        and(
          eq(consultationImportRun.status, "RUNNING"),
          eq(consultationImportRun.sourceSpreadsheetId, config.spreadsheetId),
          eq(consultationImportRun.sourceRange, config.range),
        ),
      );
    expect(activeRunsBeforeRecovery.map((run) => run.id)).toEqual([expiredRun.id]);

    const recoveredImport = await importConsultationRows(
      { actorId: admin.id },
      {
        ...dependencies,
        sourceAdapter: { async readRows() { return { sourceTab: "Responses", rows: [] }; } },
      },
    );
    expect(recoveredImport.outcome).toBe("completed");
    const [recoveredRun] = await database
      .select()
      .from(consultationImportRun)
      .where(eq(consultationImportRun.id, expiredRun.id));
    expect(recoveredRun).toMatchObject({
      status: "FAILED",
      errorCode: "import_lease_expired",
    });
  });
});
