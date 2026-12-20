import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  administrativeCycle,
  auditEvent,
  career,
  scheduleAssignment,
  schedulePlan,
  tutor,
  tutorCycleMembership,
} from "@/db/schema";
import { transitionTutorStatus } from "@/features/tutors/tutor-service";
import {
  createScheduleAssignment,
  createSchedulePlan,
  getScheduleWorkspace,
  listScheduleAssignments,
  listSchedulePlans,
  resolveEffectivePlan,
  SCHEDULE_ERROR_CODES,
  transitionSchedulePlanStatus,
  updateScheduleAssignment,
} from "@/features/schedules/schedule-service";

import { getRows, resetDatabase, seedIdentities } from "./fixtures";
import { getIntegrationDatabase } from "./setup";

vi.mock("server-only", () => ({}));

beforeEach(async () => {
  await resetDatabase();
});

describe("schedules integration", () => {
  it("resolves effective plans and reads the schedule workspace without writes", async () => {
    const database = getIntegrationDatabase();
    const { admin } = await seedIdentities();
    const [createdCareer] = await database
      .insert(career)
      .values({ name: "Computer Science", normalizedName: "computer science" })
      .returning({ id: career.id });
    const [createdCycle] = await database
      .insert(administrativeCycle)
      .values({
        name: "Schedule Services 2027",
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

    const context = { actorId: admin.id };
    const regular = await createSchedulePlan(
      database,
      {
        cycleId: createdCycle!.id,
        name: "Regular 2027",
        kind: "REGULAR",
        validFrom: "2027-01-01",
        validTo: "2027-12-31",
      },
      context,
    );
    const regularAssignment = await createScheduleAssignment(
      database,
      {
        planId: regular.id,
        tutorId: createdTutor!.id,
        pattern: "WEEKDAY",
        weekday: 1,
        startMinutes: 480,
        endMinutes: 600,
        kind: "DUTY",
        modality: "IN_PERSON",
      },
      context,
    );
    const special = await createSchedulePlan(
      database,
      {
        cycleId: createdCycle!.id,
        name: "Exam Week",
        kind: "SPECIAL",
        validFrom: "2027-03-08",
        validTo: "2027-03-12",
      },
      context,
    );
    const specialAssignment = await createScheduleAssignment(
      database,
      {
        planId: special.id,
        tutorId: createdTutor!.id,
        pattern: "WEEKDAY",
        weekday: 1,
        startMinutes: 600,
        endMinutes: 720,
        kind: "RECOVERY",
        modality: "VIRTUAL",
      },
      context,
    );

    await expect(
      resolveEffectivePlan(database, {
        cycleId: createdCycle!.id,
        date: "2027-03-01",
      }),
    ).resolves.toMatchObject({ id: regular.id, kind: "REGULAR" });
    await expect(
      resolveEffectivePlan(database, {
        cycleId: createdCycle!.id,
        date: "2027-03-08",
      }),
    ).resolves.toMatchObject({ id: special.id, kind: "SPECIAL" });

    const plansBeforeWorkspace = await database
      .select({ id: schedulePlan.id })
      .from(schedulePlan);
    const assignmentsBeforeWorkspace = await database
      .select({ id: scheduleAssignment.id })
      .from(scheduleAssignment);
    const auditEventsBeforeWorkspace = await database
      .select({ id: auditEvent.id })
      .from(auditEvent);
    const specialWorkspace = await getScheduleWorkspace(
      database,
      { cycleId: createdCycle!.id, date: "2027-03-08" },
      context,
    );
    expect(specialWorkspace.effective).toEqual({ date: "2027-03-08" });
    expect(specialWorkspace.selectedPlan).toMatchObject({ id: special.id, kind: "SPECIAL" });
    expect(specialWorkspace.assignments).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: specialAssignment.id })]),
    );
    await expect(
      database.select({ id: schedulePlan.id }).from(schedulePlan),
    ).resolves.toEqual(plansBeforeWorkspace);
    await expect(
      database.select({ id: scheduleAssignment.id }).from(scheduleAssignment),
    ).resolves.toEqual(assignmentsBeforeWorkspace);
    await expect(
      database.select({ id: auditEvent.id }).from(auditEvent),
    ).resolves.toEqual(auditEventsBeforeWorkspace);

    await transitionSchedulePlanStatus(
      database,
      special.id,
      { status: "INACTIVE" },
      context,
    );
    const fallbackWorkspace = await getScheduleWorkspace(
      database,
      { cycleId: createdCycle!.id, date: "2027-03-08" },
      context,
    );
    expect(fallbackWorkspace.selectedPlan).toMatchObject({
      id: regular.id,
      kind: "REGULAR",
    });

    await updateScheduleAssignment(
      database,
      regularAssignment.id,
      {
        pattern: "WEEKDAY",
        weekday: 1,
        startMinutes: 540,
        endMinutes: 660,
        kind: "DUTY",
        modality: "VIRTUAL",
      },
      context,
    );
    const updatedWorkspace = await getScheduleWorkspace(
      database,
      { cycleId: createdCycle!.id, date: "2027-03-01" },
      context,
    );
    expect(updatedWorkspace.assignments).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: regularAssignment.id, startMinutes: 540, endMinutes: 660 }),
      ]),
    );

    await expect(
      listSchedulePlans(database, { cycleId: createdCycle!.id }),
    ).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: regular.id, status: "ACTIVE" }),
        expect.objectContaining({ id: special.id, status: "INACTIVE" }),
      ]),
    );
    await expect(
      listScheduleAssignments(database, { planId: regular.id }),
    ).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: regularAssignment.id }),
      ]),
    );

    const auditRows = getRows<{ action: string }>(
      await database.execute(sql`
        SELECT action
        FROM "audit_event"
        WHERE entity_type IN ('schedule_plan', 'schedule_assignment')
      `),
    );
    expect(auditRows.some((row) => row.action === "schedule_plan.created")).toBe(true);
    expect(auditRows.some((row) => row.action === "schedule_assignment.created")).toBe(true);
  });

  it("returns the Tutor's career on assignments after the Tutor is deactivated", async () => {
    const database = getIntegrationDatabase();
    const { admin } = await seedIdentities();
    const [createdCareer] = await database
      .insert(career)
      .values({ name: "Chemical Engineering", normalizedName: "chemical engineering", color: "CYAN" })
      .returning({ id: career.id });
    const [createdCycle] = await database
      .insert(administrativeCycle)
      .values({
        name: "Schedule Careers 2027",
        startDate: "2027-01-01",
        endDate: "2027-12-31",
        status: "OPEN",
      })
      .returning({ id: administrativeCycle.id });
    const [createdTutor] = await database
      .insert(tutor)
      .values({
        firstName: "Rosalind",
        lastName: "Franklin",
        primaryCareerId: createdCareer!.id,
      })
      .returning({ id: tutor.id });
    await database.insert(tutorCycleMembership).values({
      tutorId: createdTutor!.id,
      cycleId: createdCycle!.id,
    });

    const context = { actorId: admin.id };
    const plan = await createSchedulePlan(
      database,
      {
        cycleId: createdCycle!.id,
        name: "Regular 2027",
        kind: "REGULAR",
        validFrom: "2027-01-01",
        validTo: "2027-12-31",
      },
      context,
    );
    const assignment = await createScheduleAssignment(
      database,
      {
        planId: plan.id,
        tutorId: createdTutor!.id,
        pattern: "WEEKDAY",
        weekday: 1,
        startMinutes: 480,
        endMinutes: 600,
        kind: "DUTY",
        modality: "IN_PERSON",
      },
      context,
    );
    const careerFields = {
      careerName: "Chemical Engineering",
      careerColor: "CYAN",
    };
    expect(assignment).toMatchObject(careerFields);

    await transitionTutorStatus(
      database,
      createdTutor!.id,
      { status: "INACTIVE" },
      context,
    );
    const workspace = await getScheduleWorkspace(
      database,
      { cycleId: createdCycle!.id, date: "2027-03-01" },
      context,
    );
    expect(workspace.selectedPlan).toMatchObject({ id: plan.id });
    expect(workspace.assignments).toEqual([
      expect.objectContaining({ id: assignment.id, ...careerFields }),
    ]);
    await expect(
      listScheduleAssignments(database, { planId: plan.id }),
    ).resolves.toEqual([expect.objectContaining({ id: assignment.id, ...careerFields })]);
  });

  it("serializes special-plan overlap and enforces assignment eligibility and conflicts", async () => {
    const database = getIntegrationDatabase();
    const { admin } = await seedIdentities();
    const [createdCareer] = await database
      .insert(career)
      .values({ name: "Computer Science", normalizedName: "computer science" })
      .returning({ id: career.id });
    const [createdCycle] = await database
      .insert(administrativeCycle)
      .values({
        name: "Schedule Rules 2027",
        startDate: "2027-01-01",
        endDate: "2027-12-31",
        status: "OPEN",
      })
      .returning({ id: administrativeCycle.id });
    const [activeTutor] = await database
      .insert(tutor)
      .values({
        firstName: "Grace",
        lastName: "Hopper",
        primaryCareerId: createdCareer!.id,
      })
      .returning({ id: tutor.id });
    const [inactiveTutor] = await database
      .insert(tutor)
      .values({
        firstName: "Inactive",
        lastName: "Tutor",
        primaryCareerId: createdCareer!.id,
        status: "INACTIVE",
      })
      .returning({ id: tutor.id });
    const [nonMemberTutor] = await database
      .insert(tutor)
      .values({
        firstName: "No",
        lastName: "Membership",
        primaryCareerId: createdCareer!.id,
      })
      .returning({ id: tutor.id });

    await database.insert(tutorCycleMembership).values([
      { tutorId: activeTutor!.id, cycleId: createdCycle!.id },
      { tutorId: inactiveTutor!.id, cycleId: createdCycle!.id },
    ]);

    const context = { actorId: admin.id };
    const regular = await createSchedulePlan(
      database,
      {
        cycleId: createdCycle!.id,
        name: "Regular 2027",
        kind: "REGULAR",
        validFrom: "2027-01-01",
        validTo: "2027-12-31",
      },
      context,
    );
    const firstAssignment = await createScheduleAssignment(
      database,
      {
        planId: regular.id,
        tutorId: activeTutor!.id,
        pattern: "WEEKDAY",
        weekday: 1,
        startMinutes: 480,
        endMinutes: 600,
        kind: "DUTY",
      },
      context,
    );

    await expect(
      createScheduleAssignment(
        database,
        {
          planId: regular.id,
          tutorId: activeTutor!.id,
          pattern: "WEEKDAY",
          weekday: 1,
          startMinutes: 540,
          endMinutes: 660,
          kind: "DUTY",
        },
        context,
      ),
    ).rejects.toMatchObject({
      code: SCHEDULE_ERROR_CODES.assignmentConflict,
      details: { conflictingAssignmentIds: [firstAssignment.id] },
    });
    await expect(
      createScheduleAssignment(
        database,
        {
          planId: regular.id,
          tutorId: inactiveTutor!.id,
          pattern: "DATE",
          assignmentDate: "2027-03-02",
          startMinutes: 480,
          endMinutes: 600,
          kind: "DUTY",
        },
        context,
      ),
    ).rejects.toMatchObject({ code: SCHEDULE_ERROR_CODES.inactiveTutor });
    await expect(
      createScheduleAssignment(
        database,
        {
          planId: regular.id,
          tutorId: nonMemberTutor!.id,
          pattern: "DATE",
          assignmentDate: "2027-03-02",
          startMinutes: 480,
          endMinutes: 600,
          kind: "DUTY",
        },
        context,
      ),
    ).rejects.toMatchObject({ code: SCHEDULE_ERROR_CODES.tutorNotInCycle });
    await expect(
      createScheduleAssignment(
        database,
        {
          planId: regular.id,
          tutorId: activeTutor!.id,
          pattern: "DATE",
          assignmentDate: "2028-01-01",
          startMinutes: 480,
          endMinutes: 600,
          kind: "DUTY",
        },
        context,
      ),
    ).rejects.toMatchObject({
      code: SCHEDULE_ERROR_CODES.assignmentDateOutsidePlan,
    });

    const overlapInput = {
      cycleId: createdCycle!.id,
      name: "Special overlap",
      kind: "SPECIAL" as const,
      validFrom: "2027-04-05",
      validTo: "2027-04-09",
    };
    const concurrent = await Promise.allSettled([
      createSchedulePlan(database, overlapInput, context),
      createSchedulePlan(
        database,
        { ...overlapInput, name: "Special overlap concurrent" },
        context,
      ),
    ]);
    expect(
      concurrent.filter((result) => result.status === "fulfilled").length,
    ).toBe(1);
    const rejected = concurrent.find((result) => result.status === "rejected");
    expect(rejected).toMatchObject({
      status: "rejected",
      reason: { code: SCHEDULE_ERROR_CODES.specialPlanOverlap },
    });

    await database
      .update(administrativeCycle)
      .set({ status: "CLOSED", updatedAt: new Date() })
      .where(eq(administrativeCycle.id, createdCycle!.id));
    await expect(
      transitionSchedulePlanStatus(
        database,
        regular.id,
        { status: "INACTIVE" },
        context,
      ),
    ).rejects.toMatchObject({ code: SCHEDULE_ERROR_CODES.cycleNotOpen });
  });
});
