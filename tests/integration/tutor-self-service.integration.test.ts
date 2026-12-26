import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET as getTutorHours } from "@/app/api/tutor/hours/route";
import {
  GET as getTutorSchedule,
  POST as postTutorSchedule,
} from "@/app/api/tutor/schedule/route";
import { GET as getTutorSummary } from "@/app/api/tutor/summary/route";
import {
  activity,
  administrativeCycle,
  auditEvent,
  hourMovement,
  scheduleAssignment,
  schedulePlan,
  tutorCycleMembership,
} from "@/db/schema";
import {
  createHourCategory,
  recordBulkHourMovement,
} from "@/features/hours/hour-service";
import {
  createCareer,
  createScholarshipReference,
  createSubject,
  createTutor,
} from "@/features/tutors/tutor-service";
import {
  createScheduleAssignment,
  createSchedulePlan,
} from "@/features/schedules/schedule-service";
import {
  getTutorSelfServiceHours,
  getTutorSelfServiceSchedule,
  getTutorSelfServiceSummary,
  TUTOR_SELF_SERVICE_ERROR_CODES,
} from "@/features/tutor-self-service/tutor-self-service-service";
import { provisionUser } from "@/auth/provisioning";

import { authMocks, resetAuthMocks } from "./auth-mocks";
import { resetDatabase, seedIdentities } from "./fixtures";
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

beforeEach(async () => {
  await resetDatabase();
  resetAuthMocks();
});

describe("Tutor self-service integration", () => {
  it("reads owner-scoped active-period models without cycle membership or mutation", async () => {
    const database = getIntegrationDatabase();
    const { admin, tutor: firstIdentity, disabled } = await seedIdentities();
    const { user: secondIdentity } = await provisionUser(
      database,
      {
        email: "second.tutor.integration@example.test",
        name: "Second Integration Tutor",
        role: "TUTOR",
        enabled: true,
      },
      { actorId: admin.id, source: "admin" },
    );
    const { user: unlinkedIdentity } = await provisionUser(
      database,
      {
        email: "unlinked.tutor.integration@example.test",
        name: "Unlinked Integration Tutor",
        role: "TUTOR",
        enabled: true,
      },
      { actorId: admin.id, source: "admin" },
    );
    const auditContext = {
      actorId: admin.id,
      requestId: "tutor-self-service-read-test",
    };
    const careerRecord = await createCareer(
      database,
      { name: "Self-Service Engineering" },
      auditContext,
    );
    const firstSubject = await createSubject(
      database,
      { name: "Owner-scoped Algorithms", careerId: careerRecord.id },
      auditContext,
    );
    const secondSubject = await createSubject(
      database,
      { name: "Owner-scoped Physics", careerId: careerRecord.id },
      auditContext,
    );
    const scholarship = await createScholarshipReference(
      database,
      {
        type: "Self-Service Reference",
        knownRequiredHours: 120,
        notes: "Informational reference",
      },
      auditContext,
    );
    const secondScholarship = await createScholarshipReference(
      database,
      { type: "Another Self-Service Reference" },
      auditContext,
    );
    const [openCycle] = await database
      .insert(administrativeCycle)
      .values({
        name: "Self-Service 2027",
        startDate: "2027-01-01",
        endDate: "2027-12-31",
        status: "OPEN",
      })
      .returning();
    if (openCycle === undefined) {
      throw new Error("Expected open cycle row to be inserted.");
    }
    const [closedCycle] = await database
      .insert(administrativeCycle)
      .values({
        name: "Self-Service 2026",
        startDate: "2026-01-01",
        endDate: "2026-12-31",
        status: "CLOSED",
      })
      .returning({ id: administrativeCycle.id });

    const firstTutor = await createTutor(
      database,
      {
        firstName: "Ada",
        lastName: "Lovelace",
        preferredDisplayName: "Ada",
        primaryCareerId: careerRecord.id,
        subjectIds: [firstSubject.id],
        scholarshipReferenceIds: [scholarship.id, secondScholarship.id],
        applicationEmail: firstIdentity.email,
      },
      auditContext,
    );
    const secondTutor = await createTutor(
      database,
      {
        firstName: "Grace",
        lastName: "Hopper",
        primaryCareerId: careerRecord.id,
        subjectIds: [secondSubject.id],
        applicationEmail: secondIdentity.email,
      },
      auditContext,
    );

    const regularPlan = await createSchedulePlan(
      database,
      {
        name: "Self-Service Regular",
        kind: "REGULAR",
        validFrom: "2027-01-01",
        validTo: "2027-12-31",
      },
      auditContext,
    );
    const specialPlan = await createSchedulePlan(
      database,
      {
        name: "Self-Service Special",
        kind: "SPECIAL",
        validFrom: "2027-04-05",
        validTo: "2027-04-07",
      },
      auditContext,
    );
    const regularAssignment = await createScheduleAssignment(
      database,
      {
        planId: regularPlan.id,
        tutorId: firstTutor.id,
        pattern: "WEEKDAY",
        weekday: 1,
        startMinutes: 480,
        endMinutes: 600,
        kind: "DUTY",
        modality: "IN_PERSON",
      },
      auditContext,
    );
    await createScheduleAssignment(
      database,
      {
        planId: regularPlan.id,
        tutorId: secondTutor.id,
        pattern: "WEEKDAY",
        weekday: 1,
        startMinutes: 840,
        endMinutes: 960,
        kind: "DUTY",
        modality: "VIRTUAL",
      },
      auditContext,
    );
    const specialAssignment = await createScheduleAssignment(
      database,
      {
        planId: specialPlan.id,
        tutorId: firstTutor.id,
        pattern: "DATE",
        assignmentDate: "2027-04-05",
        startMinutes: 600,
        endMinutes: 720,
        kind: "DUTY",
        modality: "IN_PERSON",
      },
      auditContext,
    );

    const category = await createHourCategory(
      database,
      { name: "Self-Service Duty Hours" },
      auditContext,
    );
    await recordBulkHourMovement(
      database,
      {
        operationId: randomUUID(),
        tutorIds: [firstTutor.id],
        categoryId: category.id,
        direction: "CREDIT",
        duration: { hours: 2, minutes: 0 },
        movementDate: "2027-04-05",
        note: "First tutor credit",
      },
      auditContext,
    );
    await recordBulkHourMovement(
      database,
      {
        operationId: randomUUID(),
        tutorIds: [firstTutor.id],
        categoryId: category.id,
        direction: "DEBIT",
        duration: { hours: 0, minutes: 30 },
        movementDate: "2027-04-06",
        note: "First tutor debit",
      },
      auditContext,
    );
    await recordBulkHourMovement(
      database,
      {
        operationId: randomUUID(),
        tutorIds: [secondTutor.id],
        categoryId: category.id,
        direction: "CREDIT",
        duration: { hours: 1, minutes: 0 },
        movementDate: "2027-04-05",
        note: "Second tutor credit",
      },
      auditContext,
    );
    await database.insert(hourMovement).values([
      {
        cycleId: openCycle.id,
        tutorId: firstTutor.id,
        categoryId: category.id,
        direction: "CREDIT",
        durationMinutes: 15,
        movementDate: "2027-03-01",
        note: "Open cycle credit",
        actorId: admin.id,
      },
      {
        cycleId: closedCycle!.id,
        tutorId: firstTutor.id,
        categoryId: category.id,
        direction: "CREDIT",
        durationMinutes: 999,
        movementDate: "2026-06-01",
        note: "Closed cycle history",
        actorId: admin.id,
      },
    ]);
    const [closedPlan] = await database
      .insert(schedulePlan)
      .values({
        cycleId: closedCycle!.id,
        name: "Closed Self-Service Special",
        kind: "SPECIAL",
        validFrom: "2027-04-12",
        validTo: "2027-04-12",
      })
      .returning({ id: schedulePlan.id });
    await database.insert(scheduleAssignment).values({
      planId: closedPlan!.id,
      tutorId: firstTutor.id,
      pattern: "DATE",
      assignmentDate: "2027-04-12",
      startMinutes: 1200,
      endMinutes: 1260,
    });

    const beforeCounts = await Promise.all([
      database.select({ id: schedulePlan.id }).from(schedulePlan),
      database.select({ id: scheduleAssignment.id }).from(scheduleAssignment),
      database.select({ id: hourMovement.id }).from(hourMovement),
      database.select({ id: activity.id }).from(activity),
      database.select({ id: auditEvent.id }).from(auditEvent),
    ]);

    const summary = await getTutorSelfServiceSummary(
      database,
      firstIdentity.id,
      { today: "2027-04-05" },
    );
    const defaultSchedule = await getTutorSelfServiceSchedule(
      database,
      firstIdentity.id,
      {},
      { today: "2027-04-05" },
    );
    const lateEveningInstant = new Date("2027-04-06T01:30:00.000Z");
    const lateEveningSummary = await getTutorSelfServiceSummary(
      database,
      firstIdentity.id,
      { now: lateEveningInstant },
    );
    const lateEveningSchedule = await getTutorSelfServiceSchedule(
      database,
      firstIdentity.id,
      {},
      { now: lateEveningInstant },
    );
    const specialSchedule = await getTutorSelfServiceSchedule(
      database,
      firstIdentity.id,
      { date: "2027-04-05" },
      { today: "2027-04-05" },
    );
    const regularSchedule = await getTutorSelfServiceSchedule(
      database,
      firstIdentity.id,
      { date: "2027-04-12" },
      { today: "2027-04-05" },
    );
    const firstHours = await getTutorSelfServiceHours(
      database,
      firstIdentity.id,
    );
    const secondHours = await getTutorSelfServiceHours(
      database,
      secondIdentity.id,
    );
    const unlinkedSummary = await getTutorSelfServiceSummary(
      database,
      unlinkedIdentity.id,
      { today: "2027-04-05" },
    );

    expect(summary).toMatchObject({
      state: "ready",
      tutor: {
        displayName: "Ada",
        subjects: [{ id: firstSubject.id, status: "ACTIVE" }],
      },
      scholarshipReferences: [
        { id: secondScholarship.id, type: "Another Self-Service Reference" },
        { id: scholarship.id, type: "Self-Service Reference", knownRequiredHours: 120 },
      ],
      balance: { signedBalanceMinutes: 105, state: "inFavor" },
    });
    expect(summary).not.toHaveProperty("cycle");
    expect(summary).not.toHaveProperty("membership");
    await expect(database.select().from(tutorCycleMembership)).resolves.toEqual([]);
    expect(defaultSchedule).toMatchObject({
      state: "ready",
      effectivePlan: { id: specialPlan.id, kind: "SPECIAL" },
      nextDuty: { id: specialAssignment.id, date: "2027-04-05" },
    });
    if (summary.state !== "ready" || defaultSchedule.state !== "ready") {
      throw new Error("Expected the linked Tutor read models to be ready.");
    }
    expect(summary.nextDuty).toEqual(defaultSchedule.nextDuty);
    expect(lateEveningSummary).toMatchObject({
      state: "ready",
      nextDuty: null,
    });
    expect(lateEveningSchedule).toMatchObject({
      state: "ready",
      window: { anchorDate: "2027-04-05" },
      nextDuty: null,
    });

    expect(specialSchedule).toMatchObject({
      state: "ready",
      effectivePlan: { id: specialPlan.id },
      days: expect.arrayContaining([
        expect.objectContaining({
          date: "2027-04-05",
          assignments: [expect.objectContaining({ id: specialAssignment.id })],
        }),
      ]),
    });
    expect(JSON.stringify(specialSchedule)).not.toContain(regularAssignment.id);
    expect(JSON.stringify(specialSchedule)).not.toContain(secondTutor.id);
    expect(JSON.stringify(regularSchedule)).not.toContain(closedPlan!.id);
    expect(regularSchedule).toMatchObject({
      state: "ready",
      effectivePlan: { id: regularPlan.id, kind: "REGULAR" },
      days: expect.arrayContaining([
        expect.objectContaining({
          date: "2027-04-12",
          assignments: [expect.objectContaining({ id: regularAssignment.id })],
        }),
      ]),
    });

    expect(firstHours).toMatchObject({
      state: "ready",
      balance: { signedBalanceMinutes: 105, state: "inFavor" },
      historyComplete: true,
    });
    expect(secondHours).toMatchObject({
      state: "ready",
      balance: { signedBalanceMinutes: 60, state: "inFavor" },
    });
    if (firstHours.state !== "ready" || secondHours.state !== "ready") {
      throw new Error("Expected linked Tutor hour models to be ready.");
    }
    expect(firstHours.movements).toHaveLength(3);
    expect(firstHours.movements.map((movement) => movement.note)).toEqual(
      expect.arrayContaining([
        "First tutor credit",
        "First tutor debit",
        "Open cycle credit",
      ]),
    );
    expect(JSON.stringify(firstHours)).not.toContain("Closed cycle history");
    expect(JSON.stringify(firstHours)).not.toContain("Second tutor credit");
    expect(JSON.stringify(firstHours)).not.toContain("actorId");
    expect(JSON.stringify(firstHours)).not.toContain("session");
    expect(unlinkedSummary).toEqual({
      state: "required-action",
      reason: "ACCOUNT_NOT_LINKED",
    });

    authMocks.getSession.mockResolvedValue({
      user: { id: firstIdentity.id, role: "TUTOR" },
    });
    const routeSummaryResponse = await getTutorSummary(
      new Request("http://localhost/api/tutor/summary"),
    );
    expect(routeSummaryResponse.status).toBe(200);
    expect(routeSummaryResponse.headers.get("Cache-Control")).toBe("no-store");
    const routeSummaryBody = await routeSummaryResponse.json();
    expect(routeSummaryBody).toMatchObject({
      state: "ready",
      tutor: { displayName: "Ada" },
    });
    expect(JSON.stringify(routeSummaryBody)).not.toContain("tutorId");
    expect(JSON.stringify(routeSummaryBody)).not.toContain("weeklyRequired");
    expect(JSON.stringify(routeSummaryBody)).not.toContain(secondIdentity.email);

    const routeScheduleResponse = await getTutorSchedule(
      new Request("http://localhost/api/tutor/schedule?date=2027-04-05"),
    );
    expect(routeScheduleResponse.status).toBe(200);
    expect(routeScheduleResponse.headers.get("Cache-Control")).toBe("no-store");
    await expect(routeScheduleResponse.json()).resolves.toMatchObject({
      effectivePlan: { id: specialPlan.id, kind: "SPECIAL" },
      state: "ready",
    });

    const routeHoursResponse = await getTutorHours(
      new Request("http://localhost/api/tutor/hours"),
    );
    expect(routeHoursResponse.status).toBe(200);
    expect(routeHoursResponse.headers.get("Cache-Control")).toBe("no-store");
    await expect(routeHoursResponse.json()).resolves.toMatchObject({
      balance: { signedBalanceMinutes: 105 },
      state: "ready",
    });

    for (const query of [`tutorId=${secondTutor.id}`, `cycleId=${openCycle.id}`]) {
      const response = await getTutorSchedule(
        new Request(`http://localhost/api/tutor/schedule?${query}`),
      );
      expect(response.status).toBe(400);
    }
    expect(
      (await getTutorHours(new Request(`http://localhost/api/tutor/hours?cycleId=${closedCycle!.id}`)))
        .status,
    ).toBe(400);
    expect(postTutorSchedule().status).toBe(405);

    authMocks.getSession.mockResolvedValue(null);
    expect(
      (
        await getTutorSummary(
          new Request("http://localhost/api/tutor/summary"),
        )
      ).status,
    ).toBe(401);

    authMocks.getSession.mockResolvedValue({
      user: { id: disabled.id, role: "TUTOR" },
    });
    expect(
      (await getTutorHours(new Request("http://localhost/api/tutor/hours"))).status,
    ).toBe(401);
    await expect(
      getTutorSelfServiceHours(database, disabled.id),
    ).rejects.toMatchObject({ code: TUTOR_SELF_SERVICE_ERROR_CODES.ownerNotAllowed });

    authMocks.getSession.mockResolvedValue({
      user: { id: admin.id, role: "ADMIN" },
    });
    expect(
      (
        await getTutorSchedule(
          new Request("http://localhost/api/tutor/schedule"),
        )
      ).status,
    ).toBe(403);
    await expect(
      getTutorSummary(new Request("http://localhost/api/tutor/summary")),
    ).resolves.toMatchObject({ status: 403 });

    const afterCounts = await Promise.all([
      database.select({ id: schedulePlan.id }).from(schedulePlan),
      database.select({ id: scheduleAssignment.id }).from(scheduleAssignment),
      database.select({ id: hourMovement.id }).from(hourMovement),
      database.select({ id: activity.id }).from(activity),
      database.select({ id: auditEvent.id }).from(auditEvent),
    ]);
    expect(afterCounts.map((rows) => rows.length)).toEqual(
      beforeCounts.map((rows) => rows.length),
    );
  });

  it("reads the active period without any cycle and excludes a cycle once it closes", async () => {
    const database = getIntegrationDatabase();
    const { admin, tutor: tutorIdentity } = await seedIdentities();
    const auditContext = {
      actorId: admin.id,
      requestId: "tutor-self-service-no-cycle-test",
    };
    const careerRecord = await createCareer(
      database,
      { name: "No Cycle Engineering" },
      auditContext,
    );
    const linkedTutor = await createTutor(
      database,
      {
        firstName: "Linked",
        lastName: "WithoutCycle",
        primaryCareerId: careerRecord.id,
        applicationEmail: tutorIdentity.email,
      },
      auditContext,
    );
    const category = await createHourCategory(
      database,
      { name: "No Cycle Hours" },
      auditContext,
    );
    const plan = await createSchedulePlan(
      database,
      {
        name: "No Cycle Regular",
        kind: "REGULAR",
        validFrom: "2027-01-01",
        validTo: "2027-12-31",
      },
      auditContext,
    );
    const assignment = await createScheduleAssignment(
      database,
      {
        planId: plan.id,
        tutorId: linkedTutor.id,
        pattern: "WEEKDAY",
        weekday: 2,
        startMinutes: 600,
        endMinutes: 660,
        kind: "DUTY",
        modality: "IN_PERSON",
      },
      auditContext,
    );
    await recordBulkHourMovement(
      database,
      {
        operationId: randomUUID(),
        tutorIds: [linkedTutor.id],
        categoryId: category.id,
        direction: "DEBIT",
        duration: { hours: 1, minutes: 0 },
        movementDate: "2027-04-05",
      },
      auditContext,
    );

    await expect(database.select().from(administrativeCycle)).resolves.toEqual([]);
    await expect(
      getTutorSelfServiceSummary(database, tutorIdentity.id, {
        today: "2027-04-05",
      }),
    ).resolves.toMatchObject({
      state: "ready",
      scholarshipReferences: [],
      balance: { signedBalanceMinutes: -60, state: "owes" },
      nextDuty: { id: assignment.id, date: "2027-04-06" },
    });

    const [cycle] = await database
      .insert(administrativeCycle)
      .values({
        name: "Self-Service Closing Cycle",
        startDate: "2027-01-01",
        endDate: "2027-12-31",
        status: "OPEN",
      })
      .returning({ id: administrativeCycle.id });
    if (cycle === undefined) {
      throw new Error("Expected closing cycle row to be inserted.");
    }
    await database.insert(hourMovement).values({
      cycleId: cycle.id,
      tutorId: linkedTutor.id,
      categoryId: category.id,
      direction: "CREDIT",
      durationMinutes: 240,
      movementDate: "2027-03-01",
      note: "Cycle credit",
      actorId: admin.id,
    });
    await expect(getTutorSelfServiceHours(database, tutorIdentity.id)).resolves.toMatchObject({
      state: "ready",
      balance: { signedBalanceMinutes: 180, state: "inFavor" },
    });

    await database
      .update(administrativeCycle)
      .set({ status: "CLOSED" })
      .where(eq(administrativeCycle.id, cycle.id));

    const hoursAfterClose = await getTutorSelfServiceHours(database, tutorIdentity.id);
    expect(hoursAfterClose).toMatchObject({
      state: "ready",
      balance: { signedBalanceMinutes: -60, state: "owes" },
    });
    expect(JSON.stringify(hoursAfterClose)).not.toContain("Cycle credit");
    await expect(
      getTutorSelfServiceSchedule(database, tutorIdentity.id, {}, { today: "2027-04-05" }),
    ).resolves.toMatchObject({
      state: "ready",
      effectivePlan: { id: plan.id },
      nextDuty: { id: assignment.id },
    });
  });
});
