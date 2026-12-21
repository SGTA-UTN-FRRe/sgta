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
  type RecordStatus,
  type SchedulePlanKind,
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
  transitionScheduleAssignmentStatus,
  transitionSchedulePlanStatus,
  updateScheduleAssignment,
  updateSchedulePlan,
} from "@/features/schedules/schedule-service";

import { getRows, resetDatabase, seedIdentities } from "./fixtures";
import { getIntegrationDatabase } from "./setup";

vi.mock("server-only", () => ({}));

beforeEach(async () => {
  await resetDatabase();
});

async function seedCareerAndTutor(firstName = "Ada", lastName = "Lovelace") {
  const database = getIntegrationDatabase();
  const [createdCareer] = await database
    .insert(career)
    .values({ name: "Computer Science", normalizedName: "computer science" })
    .returning({ id: career.id });
  const [createdTutor] = await database
    .insert(tutor)
    .values({ firstName, lastName, primaryCareerId: createdCareer!.id })
    .returning({ id: tutor.id });

  return { careerId: createdCareer!.id, tutorId: createdTutor!.id };
}

async function insertCycle(name: string, status: "OPEN" | "CLOSED") {
  const [cycle] = await getIntegrationDatabase()
    .insert(administrativeCycle)
    .values({ name, startDate: "2026-01-01", endDate: "2027-12-31", status })
    .returning({ id: administrativeCycle.id });

  return cycle!.id;
}

// Plans linked to a cycle can no longer be created through the service; they
// are the history an earlier release left behind.
async function insertCyclePlan(
  cycleId: string,
  values: {
    name: string;
    kind: SchedulePlanKind;
    validFrom: string;
    validTo: string;
    status?: RecordStatus;
  },
) {
  const [plan] = await getIntegrationDatabase()
    .insert(schedulePlan)
    .values({ cycleId, status: "ACTIVE", ...values })
    .returning({ id: schedulePlan.id });

  return plan!.id;
}

describe("schedules integration", () => {
  it("plans, assigns, and reads the workspace with no administrative cycle", async () => {
    const database = getIntegrationDatabase();
    const { admin } = await seedIdentities();
    const { tutorId } = await seedCareerAndTutor();
    const context = { actorId: admin.id };

    const regular = await createSchedulePlan(
      database,
      {
        name: "Regular 2027",
        kind: "REGULAR",
        validFrom: "2027-01-01",
        validTo: "2027-12-31",
      },
      context,
    );
    expect(regular.cycleId).toBeNull();
    const regularAssignment = await createScheduleAssignment(
      database,
      {
        planId: regular.id,
        tutorId,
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
        tutorId,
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
      database.select({ id: administrativeCycle.id }).from(administrativeCycle),
    ).resolves.toEqual([]);
    await expect(
      database.select({ tutorId: tutorCycleMembership.tutorId }).from(tutorCycleMembership),
    ).resolves.toEqual([]);

    await expect(
      resolveEffectivePlan(database, { date: "2027-03-01" }),
    ).resolves.toMatchObject({ id: regular.id, kind: "REGULAR" });
    await expect(
      resolveEffectivePlan(database, { date: "2027-03-08" }),
    ).resolves.toMatchObject({ id: special.id, kind: "SPECIAL" });
    await expect(
      resolveEffectivePlan(database, { date: "2028-06-01" }),
    ).resolves.toBeNull();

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
      { date: "2027-03-08" },
      context,
    );
    expect(specialWorkspace).not.toHaveProperty("currentCycle");
    expect(specialWorkspace.effective).toEqual({ date: "2027-03-08" });
    expect(specialWorkspace.selectedPlan).toMatchObject({ id: special.id, kind: "SPECIAL" });
    expect(specialWorkspace.eligibleTutors).toEqual([
      expect.objectContaining({ id: tutorId, status: "ACTIVE" }),
    ]);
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
      { date: "2027-03-08" },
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
    await updateSchedulePlan(
      database,
      regular.id,
      { validTo: "2028-03-31" },
      context,
    );
    const updatedWorkspace = await getScheduleWorkspace(
      database,
      { date: "2028-03-06" },
      context,
    );
    expect(updatedWorkspace.selectedPlan).toMatchObject({
      id: regular.id,
      validTo: "2028-03-31",
    });
    expect(updatedWorkspace.assignments).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: regularAssignment.id, startMinutes: 540, endMinutes: 660 }),
      ]),
    );

    await expect(listSchedulePlans(database, {})).resolves.toEqual(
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

    const auditRows = getRows<{ action: string; cycle_id: string | null }>(
      await database.execute(sql`
        SELECT action, metadata ->> 'cycleId' AS cycle_id
        FROM "audit_event"
        WHERE entity_type IN ('schedule_plan', 'schedule_assignment')
      `),
    );
    expect(auditRows.some((row) => row.action === "schedule_assignment.created")).toBe(true);
    expect(
      auditRows.filter((row) => row.action === "schedule_plan.created"),
    ).toEqual([
      { action: "schedule_plan.created", cycle_id: null },
      { action: "schedule_plan.created", cycle_id: null },
    ]);
  });

  it("returns the Tutor's career on assignments after the Tutor is deactivated", async () => {
    const database = getIntegrationDatabase();
    const { admin } = await seedIdentities();
    const [createdCareer] = await database
      .insert(career)
      .values({ name: "Chemical Engineering", normalizedName: "chemical engineering", color: "CYAN" })
      .returning({ id: career.id });
    const [createdTutor] = await database
      .insert(tutor)
      .values({
        firstName: "Rosalind",
        lastName: "Franklin",
        primaryCareerId: createdCareer!.id,
      })
      .returning({ id: tutor.id });

    const context = { actorId: admin.id };
    const plan = await createSchedulePlan(
      database,
      {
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
      { date: "2027-03-01" },
      context,
    );
    expect(workspace.selectedPlan).toMatchObject({ id: plan.id });
    expect(workspace.eligibleTutors).toEqual([]);
    expect(workspace.assignments).toEqual([
      expect.objectContaining({ id: assignment.id, ...careerFields }),
    ]);
    await expect(
      listScheduleAssignments(database, { planId: plan.id }),
    ).resolves.toEqual([expect.objectContaining({ id: assignment.id, ...careerFields })]);
  });

  it("enforces eligibility by Tutor status and assignment dates by plan validity only", async () => {
    const database = getIntegrationDatabase();
    const { admin } = await seedIdentities();
    const { careerId, tutorId: activeTutorId } = await seedCareerAndTutor(
      "Grace",
      "Hopper",
    );
    const [inactiveTutor] = await database
      .insert(tutor)
      .values({
        firstName: "Inactive",
        lastName: "Tutor",
        primaryCareerId: careerId,
        status: "INACTIVE",
      })
      .returning({ id: tutor.id });
    const context = { actorId: admin.id };
    const regular = await createSchedulePlan(
      database,
      {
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
        tutorId: activeTutorId,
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
          tutorId: activeTutorId,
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
          tutorId: activeTutorId,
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
    await expect(
      updateSchedulePlan(
        database,
        regular.id,
        { validFrom: "2028-01-01" },
        context,
      ),
    ).rejects.toMatchObject({ code: SCHEDULE_ERROR_CODES.validationError });
  });

  it("serializes competing cycle-free plan and assignment writes", async () => {
    const database = getIntegrationDatabase();
    const { admin } = await seedIdentities();
    const { tutorId } = await seedCareerAndTutor();
    const context = { actorId: admin.id };

    const regularInput = {
      name: "Regular",
      kind: "REGULAR" as const,
      validFrom: "2027-01-01",
      validTo: "2027-12-31",
    };
    const regularResults = await Promise.allSettled([
      createSchedulePlan(database, regularInput, context),
      createSchedulePlan(database, { ...regularInput, name: "Regular concurrent" }, context),
    ]);
    expect(regularResults.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(regularResults.find((result) => result.status === "rejected")).toMatchObject({
      reason: { code: SCHEDULE_ERROR_CODES.regularPlanConflict },
    });

    const specialInput = {
      name: "Special overlap",
      kind: "SPECIAL" as const,
      validFrom: "2027-04-05",
      validTo: "2027-04-09",
    };
    const specialResults = await Promise.allSettled([
      createSchedulePlan(database, specialInput, context),
      createSchedulePlan(
        database,
        { ...specialInput, name: "Special overlap concurrent", validFrom: "2027-04-08" },
        context,
      ),
    ]);
    expect(specialResults.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(specialResults.find((result) => result.status === "rejected")).toMatchObject({
      reason: { code: SCHEDULE_ERROR_CODES.specialPlanOverlap },
    });

    const regular = regularResults.find((result) => result.status === "fulfilled")!.value;
    const assignmentInput = {
      planId: regular.id,
      tutorId,
      pattern: "WEEKDAY" as const,
      weekday: 2,
      startMinutes: 480,
      endMinutes: 600,
      kind: "DUTY" as const,
    };
    const assignmentResults = await Promise.allSettled([
      createScheduleAssignment(database, assignmentInput, context),
      createScheduleAssignment(
        database,
        { ...assignmentInput, startMinutes: 540, endMinutes: 660 },
        context,
      ),
    ]);
    expect(assignmentResults.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(assignmentResults.find((result) => result.status === "rejected")).toMatchObject({
      reason: { code: SCHEDULE_ERROR_CODES.assignmentConflict },
    });

    const activePlans = await database
      .select({ kind: schedulePlan.kind })
      .from(schedulePlan)
      .where(eq(schedulePlan.status, "ACTIVE"));
    expect(activePlans.map((plan) => plan.kind).sort()).toEqual(["REGULAR", "SPECIAL"]);
  });

  it("treats open-cycle plans as active and rejects conflicts across both scopes", async () => {
    const database = getIntegrationDatabase();
    const { admin } = await seedIdentities();
    await seedCareerAndTutor();
    const context = { actorId: admin.id };
    const openCycleId = await insertCycle("Open 2027", "OPEN");
    const openRegularId = await insertCyclePlan(openCycleId, {
      name: "Open regular",
      kind: "REGULAR",
      validFrom: "2027-01-01",
      validTo: "2027-12-31",
    });
    const openSpecialId = await insertCyclePlan(openCycleId, {
      name: "Open special",
      kind: "SPECIAL",
      validFrom: "2027-05-03",
      validTo: "2027-05-07",
    });

    await expect(
      createSchedulePlan(
        database,
        { name: "Cycle-free regular", kind: "REGULAR", validFrom: "2027-01-01", validTo: "2027-12-31" },
        context,
      ),
    ).rejects.toMatchObject({ code: SCHEDULE_ERROR_CODES.regularPlanConflict });
    await expect(
      createSchedulePlan(
        database,
        { name: "Cycle-free special", kind: "SPECIAL", validFrom: "2027-05-06", validTo: "2027-05-10" },
        context,
      ),
    ).rejects.toMatchObject({ code: SCHEDULE_ERROR_CODES.specialPlanOverlap });

    const workspace = await getScheduleWorkspace(database, { date: "2027-05-04" }, context);
    expect(workspace.plans.map((plan) => plan.id).sort()).toEqual(
      [openRegularId, openSpecialId].sort(),
    );
    expect(workspace.selectedPlan).toMatchObject({ id: openSpecialId, cycleId: openCycleId });

    await expect(
      updateSchedulePlan(database, openSpecialId, { name: "Open special renamed" }, context),
    ).resolves.toMatchObject({ id: openSpecialId, cycleId: openCycleId, name: "Open special renamed" });
  });

  it("keeps closed-cycle plans out of the active scope and rejects every write to them", async () => {
    const database = getIntegrationDatabase();
    const { admin } = await seedIdentities();
    const { tutorId } = await seedCareerAndTutor();
    const context = { actorId: admin.id };
    const closedCycleId = await insertCycle("Closed 2026", "CLOSED");
    const closedRegularId = await insertCyclePlan(closedCycleId, {
      name: "Closed regular",
      kind: "REGULAR",
      validFrom: "2027-01-01",
      validTo: "2027-12-31",
    });
    const archivedClosedId = await insertCyclePlan(closedCycleId, {
      name: "Closed archived special",
      kind: "SPECIAL",
      validFrom: "2027-02-01",
      validTo: "2027-02-05",
      status: "INACTIVE",
    });
    const [closedAssignment] = await database
      .insert(scheduleAssignment)
      .values({
        planId: closedRegularId,
        tutorId,
        pattern: "WEEKDAY",
        weekday: 1,
        startMinutes: 480,
        endMinutes: 600,
        kind: "DUTY",
        status: "ACTIVE",
      })
      .returning({ id: scheduleAssignment.id });

    const cycleFreeRegular = await createSchedulePlan(
      database,
      { name: "Current regular", kind: "REGULAR", validFrom: "2027-01-01", validTo: "2027-12-31" },
      context,
    );
    const workspace = await getScheduleWorkspace(database, { date: "2027-03-01" }, context);
    expect(workspace.plans.map((plan) => plan.id)).toEqual([cycleFreeRegular.id]);
    await expect(resolveEffectivePlan(database, { date: "2027-03-01" })).resolves.toMatchObject({
      id: cycleFreeRegular.id,
    });
    await expect(
      getScheduleWorkspace(database, { planId: closedRegularId }, context),
    ).rejects.toMatchObject({ code: SCHEDULE_ERROR_CODES.planNotFound });

    const planAuditBefore = await database.select({ id: auditEvent.id }).from(auditEvent);
    await expect(
      transitionSchedulePlanStatus(database, archivedClosedId, { status: "ACTIVE" }, context),
    ).rejects.toMatchObject({ code: SCHEDULE_ERROR_CODES.cycleNotOpen });
    await expect(
      transitionSchedulePlanStatus(database, closedRegularId, { status: "INACTIVE" }, context),
    ).rejects.toMatchObject({ code: SCHEDULE_ERROR_CODES.cycleNotOpen });
    await expect(
      updateSchedulePlan(database, closedRegularId, { name: "Edited history" }, context),
    ).rejects.toMatchObject({ code: SCHEDULE_ERROR_CODES.cycleNotOpen });
    await expect(
      createScheduleAssignment(
        database,
        {
          planId: closedRegularId,
          tutorId,
          pattern: "WEEKDAY",
          weekday: 3,
          startMinutes: 480,
          endMinutes: 600,
          kind: "DUTY",
        },
        context,
      ),
    ).rejects.toMatchObject({ code: SCHEDULE_ERROR_CODES.cycleNotOpen });
    await expect(
      transitionScheduleAssignmentStatus(
        database,
        closedAssignment!.id,
        { status: "INACTIVE" },
        context,
      ),
    ).rejects.toMatchObject({ code: SCHEDULE_ERROR_CODES.cycleNotOpen });
    await expect(database.select({ id: auditEvent.id }).from(auditEvent)).resolves.toEqual(
      planAuditBefore,
    );

    await expect(
      listSchedulePlans(database, { cycleId: closedCycleId }),
    ).resolves.toEqual([
      expect.objectContaining({ id: closedRegularId, name: "Closed regular", status: "ACTIVE" }),
      expect.objectContaining({ id: archivedClosedId, status: "INACTIVE" }),
    ]);
    await expect(
      listScheduleAssignments(database, { planId: closedRegularId }),
    ).resolves.toEqual([expect.objectContaining({ id: closedAssignment!.id, status: "ACTIVE" })]);
  });

  it("drops a cycle's plans from the active scope when it closes without touching cycle-free plans", async () => {
    const database = getIntegrationDatabase();
    const { admin } = await seedIdentities();
    await seedCareerAndTutor();
    const context = { actorId: admin.id };
    const openCycleId = await insertCycle("Open 2027", "OPEN");
    const openSpecialId = await insertCyclePlan(openCycleId, {
      name: "Open special",
      kind: "SPECIAL",
      validFrom: "2027-05-03",
      validTo: "2027-05-07",
    });
    const cycleFreeRegular = await createSchedulePlan(
      database,
      { name: "Current regular", kind: "REGULAR", validFrom: "2027-01-01", validTo: "2027-12-31" },
      context,
    );

    const beforeClose = await getScheduleWorkspace(database, { date: "2027-05-04" }, context);
    expect(beforeClose.selectedPlan).toMatchObject({ id: openSpecialId });

    await database
      .update(administrativeCycle)
      .set({ status: "CLOSED", updatedAt: new Date() })
      .where(eq(administrativeCycle.id, openCycleId));

    const afterClose = await getScheduleWorkspace(database, { date: "2027-05-04" }, context);
    expect(afterClose.plans).toEqual([
      expect.objectContaining({ ...cycleFreeRegular, updatedAt: expect.any(String) }),
    ]);
    expect(afterClose.selectedPlan).toMatchObject({ id: cycleFreeRegular.id });
    await expect(
      createSchedulePlan(
        database,
        { name: "Replacement special", kind: "SPECIAL", validFrom: "2027-05-03", validTo: "2027-05-07" },
        context,
      ),
    ).resolves.toMatchObject({ cycleId: null, status: "ACTIVE" });
    const [closedPlan] = await database
      .select({ cycleId: schedulePlan.cycleId, status: schedulePlan.status })
      .from(schedulePlan)
      .where(eq(schedulePlan.id, openSpecialId));
    expect(closedPlan).toEqual({ cycleId: openCycleId, status: "ACTIVE" });
  });
});
