import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET as getAdminHours } from "@/app/api/admin/hours/route";
import {
  GET as getAdminHourMovements,
  POST as postAdminHourMovement,
} from "@/app/api/admin/hours/movements/route";
import { POST as postAdminHourMovementReverse } from "@/app/api/admin/hours/movements/[movementId]/reverse/route";
import {
  GET as getAdminHourCategories,
  POST as postAdminHourCategory,
} from "@/app/api/admin/settings/hour-categories/route";
import { PATCH as patchAdminHourCategory } from "@/app/api/admin/settings/hour-categories/[categoryId]/route";
import { PATCH as patchAdminHourCategoryStatus } from "@/app/api/admin/settings/hour-categories/[categoryId]/status/route";
import { listAuditEvents } from "@/db/audit-core";
import {
  activity,
  administrativeCycle,
  auditEvent,
  career,
  hourMovement,
  tutor,
  tutorCycleMembership,
} from "@/db/schema";
import {
  closeAdministrativeCycle,
  createAdministrativeCycle,
} from "@/features/cycles/cycle-service";
import {
  createHourCategory,
  getHourWorkspace,
  HOUR_ERROR_CODES,
  listHourBalances,
  listHourMovements,
  recognizeRecovery,
  recordBulkHourMovement,
  reverseHourMovement,
  transitionHourCategoryStatus,
} from "@/features/hours/hour-service";

import { authMocks, resetAuthMocks } from "./auth-mocks";
import {
  makeJsonRequest,
  resetDatabase,
  seedIdentities,
  waitForBlockedConnections,
} from "./fixtures";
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

describe("hours integration", () => {
  it("reconstructs hour balances and preserves activity, recovery, and reversal history", async () => {
    const database = getIntegrationDatabase();
    const { admin } = await seedIdentities();
    const [createdCareer] = await database
      .insert(career)
      .values({ name: "Systems Engineering", normalizedName: "systems engineering" })
      .returning({ id: career.id });
    const [createdCycle] = await database
      .insert(administrativeCycle)
      .values({
        name: "Hour Service Cycle 2027",
        startDate: "2027-01-01",
        endDate: "2027-12-31",
        status: "OPEN",
      })
      .returning({ id: administrativeCycle.id });
    const domainTutors = await database
      .insert(tutor)
      .values([
        {
          firstName: "Ada",
          lastName: "Lovelace",
          primaryCareerId: createdCareer!.id,
        },
        {
          firstName: "Grace",
          lastName: "Hopper",
          primaryCareerId: createdCareer!.id,
        },
      ])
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

    await database.insert(tutorCycleMembership).values(
      [...domainTutors, inactiveTutor!].map((domainTutor) => ({
        tutorId: domainTutor.id,
        cycleId: createdCycle!.id,
      })),
    );

    const meetingCategory = await createHourCategory(
      database,
      { name: "Team meeting", activityKind: "MEETING" },
      { actorId: admin.id, requestId: "category-meeting" },
    );
    const recoveryCategory = await createHourCategory(
      database,
      { name: "Recovery", activityKind: "RECOVERY" },
      { actorId: admin.id, requestId: "category-recovery" },
    );
    const workshopCategory = await createHourCategory(
      database,
      { name: "Workshop", activityKind: "WORKSHOP" },
      { actorId: admin.id, requestId: "category-workshop" },
    );
    const extraordinaryCategory = await createHourCategory(
      database,
      { name: "Extraordinary", activityKind: "EXTRAORDINARY" },
      { actorId: admin.id, requestId: "category-extraordinary" },
    );
    const manualCategory = await createHourCategory(
      database,
      { name: "Manual adjustment" },
      { actorId: admin.id, requestId: "category-manual" },
    );

    const workspace = await getHourWorkspace(database);
    expect(workspace).toMatchObject({
      currentCycle: { id: createdCycle!.id, status: "OPEN" },
      categories: expect.arrayContaining([
        expect.objectContaining({ id: meetingCategory.id, activityKind: "MEETING" }),
        expect.objectContaining({ id: recoveryCategory.id, activityKind: "RECOVERY" }),
        expect.objectContaining({ id: workshopCategory.id, activityKind: "WORKSHOP" }),
        expect.objectContaining({ id: extraordinaryCategory.id, activityKind: "EXTRAORDINARY" }),
        expect.objectContaining({ id: manualCategory.id, activityKind: null }),
      ]),
    });
    expect(workspace.eligibleTutors).toHaveLength(2);
    expect(workspace.eligibleTutors.map((eligibleTutor) => eligibleTutor.id)).not.toContain(
      inactiveTutor!.id,
    );

    const bulk = await recordBulkHourMovement(
      database,
      {
        cycleId: createdCycle!.id,
        tutorIds: domainTutors.map((domainTutor) => domainTutor.id),
        categoryId: meetingCategory.id,
        direction: "CREDIT",
        duration: { hours: 1, minutes: 30 },
        movementDate: "2027-02-15",
        note: "Weekly coordination",
      },
      {
        actorId: admin.id,
        requestId: "bulk-meeting",
        ipAddress: "203.0.113.40",
      },
    );

    expect(bulk.movements).toHaveLength(2);
    expect(bulk.origin).toMatchObject({
      kind: "MEETING",
      durationMinutes: 90,
      actor: { id: admin.id, displayName: "Integration Admin" },
    });

    const workshop = await recordBulkHourMovement(
      database,
      {
        cycleId: createdCycle!.id,
        tutorIds: [domainTutors[1]!.id],
        categoryId: workshopCategory.id,
        direction: "CREDIT",
        duration: { durationMinutes: 45 },
        movementDate: "2027-02-15",
        note: "Workshop activity credit",
      },
      { actorId: admin.id, requestId: "bulk-workshop" },
    );
    expect(workshop.origin).toMatchObject({
      kind: "WORKSHOP",
      durationMinutes: 45,
    });

    const extraordinary = await recordBulkHourMovement(
      database,
      {
        cycleId: createdCycle!.id,
        tutorIds: [domainTutors[0]!.id],
        categoryId: extraordinaryCategory.id,
        direction: "CREDIT",
        duration: { durationMinutes: 20 },
        movementDate: "2027-02-16",
        note: "Extraordinary activity credit",
      },
      { actorId: admin.id, requestId: "bulk-extraordinary" },
    );
    expect(extraordinary.origin).toMatchObject({
      kind: "EXTRAORDINARY",
      durationMinutes: 20,
    });

    const recovery = await recognizeRecovery(
      database,
      {
        cycleId: createdCycle!.id,
        tutorIds: [domainTutors[0]!.id],
        categoryId: recoveryCategory.id,
        direction: "CREDIT",
        duration: { durationMinutes: 30 },
        movementDate: "2027-02-16",
        note: "Explicit recovery recognition",
      },
      { actorId: admin.id, requestId: "recovery" },
    );

    expect(recovery.origin).toMatchObject({ kind: "RECOVERY" });

    await expect(
      recordBulkHourMovement(
        database,
        {
          cycleId: createdCycle!.id,
          tutorIds: [domainTutors[0]!.id],
          categoryId: meetingCategory.id,
          direction: "CREDIT",
          duration: { durationMinutes: 15 },
          movementDate: "2027-02-16",
          note: "Rollback should not persist",
        },
        { actorId: admin.id, requestId: "x".repeat(256) },
      ),
    ).rejects.toMatchObject({ code: HOUR_ERROR_CODES.transactionFailed });

    await expect(
      database
        .select({ id: hourMovement.id })
        .from(hourMovement)
        .where(
          and(
            eq(hourMovement.categoryId, meetingCategory.id),
            eq(hourMovement.cycleId, createdCycle!.id),
            eq(hourMovement.note, "Rollback should not persist"),
          ),
        ),
    ).resolves.toEqual([]);
    await expect(
      database
        .select({ id: activity.id })
        .from(activity)
        .where(eq(activity.note, "Rollback should not persist")),
    ).resolves.toEqual([]);

    const firstMovement = bulk.movements.find(
      (movement) => movement.tutor.id === domainTutors[0]!.id,
    )!;
    let competingReversals:
      | Promise<PromiseSettledResult<Awaited<ReturnType<typeof reverseHourMovement>>>[]>
      | undefined;
    await database.transaction(async (transaction) => {
      await transaction
        .select({ id: hourMovement.id })
        .from(hourMovement)
        .where(eq(hourMovement.id, firstMovement.id))
        .for("update");
      competingReversals = Promise.allSettled([
        reverseHourMovement(database, firstMovement.id, {
          actorId: admin.id,
          requestId: "reversal-race-1",
        }),
        reverseHourMovement(database, firstMovement.id, {
          actorId: admin.id,
          requestId: "reversal-race-2",
        }),
      ]);
      await waitForBlockedConnections(2);
    });

    const reversalResults = (await competingReversals) ?? [];
    const fulfilledReversals = reversalResults.filter(
      (result) => result.status === "fulfilled",
    );
    expect(fulfilledReversals).toHaveLength(1);
    expect(reversalResults.find((result) => result.status === "rejected")).toMatchObject({
      reason: { code: HOUR_ERROR_CODES.movementAlreadyReversed },
    });
    const reversal = fulfilledReversals[0]!.value;

    expect(reversal.original).toMatchObject({
      id: firstMovement.id,
      direction: "CREDIT",
      durationMinutes: 90,
      reversalState: "REVERSED",
      reversalMovementId: reversal.reversal.id,
    });
    expect(reversal.reversal).toMatchObject({
      direction: "DEBIT",
      durationMinutes: 90,
      reversalOfMovementId: firstMovement.id,
      reversalState: "REVERSAL",
    });
    const compensationRows = await database
      .select({
        id: hourMovement.id,
        direction: hourMovement.direction,
        durationMinutes: hourMovement.durationMinutes,
        reversalOfMovementId: hourMovement.reversalOfMovementId,
      })
      .from(hourMovement)
      .where(eq(hourMovement.reversalOfMovementId, firstMovement.id));
    expect(compensationRows).toEqual([
      {
        id: reversal.reversal.id,
        direction: "DEBIT",
        durationMinutes: 90,
        reversalOfMovementId: firstMovement.id,
      },
    ]);
    await expect(
      database
        .select({
          id: auditEvent.id,
          entityId: auditEvent.entityId,
        })
        .from(auditEvent)
        .where(eq(auditEvent.action, "hour_movement.reversed")),
    ).resolves.toEqual([
      {
        id: expect.any(String),
        entityId: reversal.reversal.id,
      },
    ]);
    const [storedOriginal] = await database
      .select({
        direction: hourMovement.direction,
        durationMinutes: hourMovement.durationMinutes,
        note: hourMovement.note,
        reversalOfMovementId: hourMovement.reversalOfMovementId,
      })
      .from(hourMovement)
      .where(eq(hourMovement.id, firstMovement.id));
    expect(storedOriginal).toEqual({
      direction: "CREDIT",
      durationMinutes: 90,
      note: "Weekly coordination",
      reversalOfMovementId: null,
    });
    await expect(
      reverseHourMovement(database, firstMovement.id, { actorId: admin.id }),
    ).rejects.toMatchObject({ code: HOUR_ERROR_CODES.movementAlreadyReversed });
    await expect(
      reverseHourMovement(database, reversal.reversal.id, { actorId: admin.id }),
    ).rejects.toMatchObject({ code: HOUR_ERROR_CODES.reversalTargetInvalid });

    const balances = await listHourBalances(database, createdCycle!.id);
    expect(balances).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          tutor: expect.objectContaining({ id: domainTutors[0]!.id }),
          signedBalanceMinutes: 50,
          state: "current",
        }),
        expect.objectContaining({
          tutor: expect.objectContaining({ id: domainTutors[1]!.id }),
          signedBalanceMinutes: 135,
          state: "current",
        }),
      ]),
    );

    await transitionHourCategoryStatus(
      database,
      meetingCategory.id,
      { status: "INACTIVE" },
      { actorId: admin.id, requestId: "category-inactive" },
    );
    const history = await listHourMovements(database, {
      cycleId: createdCycle!.id,
      limit: 20,
    });
    const meetingHistory = history.filter(
      (movement) => movement.category.id === meetingCategory.id,
    );
    expect(meetingHistory).toHaveLength(3);
    expect(meetingHistory.every((movement) => movement.category.status === "INACTIVE")).toBe(
      true,
    );

    await closeAdministrativeCycle(database, createdCycle!.id, {
      actorId: admin.id,
      requestId: "close-hours-cycle",
    });
    await expect(
      listHourBalances(database, createdCycle!.id, { activeOnly: true }),
    ).resolves.toHaveLength(2);
    await expect(
      listHourMovements(database, {
        cycleId: createdCycle!.id,
        limit: 20,
      }),
    ).resolves.toHaveLength(6);
    await expect(
      recordBulkHourMovement(
        database,
        {
          cycleId: createdCycle!.id,
          tutorIds: [domainTutors[0]!.id],
          categoryId: recoveryCategory.id,
          direction: "CREDIT",
          duration: { durationMinutes: 15 },
          movementDate: "2027-02-17",
        },
        { actorId: admin.id },
      ),
    ).rejects.toMatchObject({ code: HOUR_ERROR_CODES.cycleNotOpen });
    await expect(
      reverseHourMovement(database, workshop.movements[0]!.id, {
        actorId: admin.id,
        requestId: "closed-cycle-reversal",
      }),
    ).rejects.toMatchObject({ code: HOUR_ERROR_CODES.cycleNotOpen });

    const hourEvents = await listAuditEvents(database, 100);
    expect(
      hourEvents
        .filter((event) => event.entityType === "hour_movement")
        .every((event) => event.actorId === admin.id),
    ).toBe(true);
    expect(
      hourEvents
        .filter((event) => event.entityType === "activity")
        .every((event) => event.actorId === admin.id),
    ).toBe(true);
    expect(hourEvents.some((event) => event.requestId === "bulk-meeting")).toBe(true);
    expect(JSON.stringify(hourEvents)).not.toContain("password");
    expect(JSON.stringify(hourEvents)).not.toContain("token");
  });

  it("enforces Admin authorization across the live hour API boundaries", async () => {
    const database = getIntegrationDatabase();
    const { admin, tutor: tutorIdentity } = await seedIdentities();
    const routeMovementId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const hourApiBoundaries = [
      {
        name: "hour workspace GET",
        invoke: () => getAdminHours(),
      },
      {
        name: "hour movement GET",
        invoke: () =>
          getAdminHourMovements(
            new Request("http://localhost/api/admin/hours/movements"),
          ),
      },
      {
        name: "hour movement POST",
        invoke: () =>
          postAdminHourMovement(
            makeJsonRequest("http://localhost/api/admin/hours/movements", "POST", {}),
          ),
      },
      {
        name: "hour movement reversal POST",
        invoke: () =>
          postAdminHourMovementReverse(
            new Request(
              `http://localhost/api/admin/hours/movements/${routeMovementId}/reverse`,
              { method: "POST" },
            ),
            { params: Promise.resolve({ movementId: routeMovementId }) },
          ),
      },
      {
        name: "hour category GET",
        invoke: () =>
          getAdminHourCategories(
            new Request("http://localhost/api/admin/settings/hour-categories"),
          ),
      },
      {
        name: "hour category POST",
        invoke: () =>
          postAdminHourCategory(
            makeJsonRequest(
              "http://localhost/api/admin/settings/hour-categories",
              "POST",
              {},
            ),
          ),
      },
    ];

    for (const boundary of hourApiBoundaries) {
      await expect(boundary.invoke(), boundary.name).resolves.toMatchObject({
        status: 401,
      });
    }

    authMocks.getSession.mockResolvedValue({
      user: { id: admin.id, role: "ADMIN" },
    });

    const [createdCareer] = await database
      .insert(career)
      .values({ name: "Route Systems", normalizedName: "route systems" })
      .returning({ id: career.id });
    const createdCycle = await createAdministrativeCycle(
      database,
      {
        name: "Route Hour Cycle 2027",
        startDate: "2027-01-01",
        endDate: "2027-12-31",
      },
      { actorId: admin.id },
    );
    const [createdTutor] = await database
      .insert(tutor)
      .values({
        firstName: "Katherine",
        lastName: "Johnson",
        primaryCareerId: createdCareer!.id,
      })
      .returning({ id: tutor.id });

    await database.insert(tutorCycleMembership).values({
      tutorId: createdTutor!.id,
      cycleId: createdCycle.id,
    });

    const categoryResponse = await postAdminHourCategory(
      makeJsonRequest(
        "http://localhost/api/admin/settings/hour-categories",
        "POST",
        { name: "Route meeting", activityKind: "MEETING" },
      ),
    );
    expect(categoryResponse.status).toBe(201);
    const categoryBody = (await categoryResponse.json()) as {
      category: { id: string };
    };

    const categoryListResponse = await getAdminHourCategories(
      new Request(
        "http://localhost/api/admin/settings/hour-categories?status=ACTIVE",
      ),
    );
    expect(categoryListResponse.status).toBe(200);
    await expect(categoryListResponse.json()).resolves.toMatchObject({
      categories: [expect.objectContaining({ id: categoryBody.category.id })],
    });

    const workspaceResponse = await getAdminHours();
    expect(workspaceResponse.status).toBe(200);
    await expect(workspaceResponse.json()).resolves.toMatchObject({
      currentCycle: { id: createdCycle.id },
      eligibleTutors: [expect.objectContaining({ id: createdTutor!.id })],
      categories: [expect.objectContaining({ id: categoryBody.category.id })],
    });

    const movementResponse = await postAdminHourMovement(
      makeJsonRequest(
        "http://localhost/api/admin/hours/movements",
        "POST",
        {
          cycleId: createdCycle.id,
          tutorIds: [createdTutor!.id],
          categoryId: categoryBody.category.id,
          direction: "CREDIT",
          duration: { hours: 1, minutes: 0 },
          movementDate: "2027-02-15",
          note: "Route-created meeting",
        },
      ),
    );
    expect(movementResponse.status).toBe(201);
    const movementBody = (await movementResponse.json()) as {
      movements: Array<{ id: string }>;
    };
    const movementId = movementBody.movements[0]!.id;

    const historyResponse = await getAdminHourMovements(
      new Request(
        `http://localhost/api/admin/hours/movements?cycleId=${createdCycle.id}`,
      ),
    );
    expect(historyResponse.status).toBe(200);
    await expect(historyResponse.json()).resolves.toMatchObject({
      movements: [expect.objectContaining({ id: movementId })],
    });

    const reverseResponse = await postAdminHourMovementReverse(
      new Request(
        `http://localhost/api/admin/hours/movements/${movementId}/reverse`,
        { method: "POST" },
      ),
      { params: Promise.resolve({ movementId }) },
    );
    expect(reverseResponse.status).toBe(201);
    await expect(reverseResponse.json()).resolves.toMatchObject({
      original: { id: movementId, reversalState: "REVERSED" },
      reversal: { reversalOfMovementId: movementId },
    });

    const repeatedReverseResponse = await postAdminHourMovementReverse(
      new Request(
        `http://localhost/api/admin/hours/movements/${movementId}/reverse`,
        { method: "POST" },
      ),
      { params: Promise.resolve({ movementId }) },
    );
    expect(repeatedReverseResponse.status).toBe(409);
    await expect(repeatedReverseResponse.json()).resolves.toEqual({
      error: HOUR_ERROR_CODES.movementAlreadyReversed,
    });

    const renameResponse = await patchAdminHourCategory(
      makeJsonRequest(
        `http://localhost/api/admin/settings/hour-categories/${categoryBody.category.id}`,
        "PATCH",
        { name: "Renamed route meeting" },
      ),
      { params: Promise.resolve({ categoryId: categoryBody.category.id }) },
    );
    expect(renameResponse.status).toBe(200);

    const deactivateResponse = await patchAdminHourCategoryStatus(
      makeJsonRequest(
        `http://localhost/api/admin/settings/hour-categories/${categoryBody.category.id}/status`,
        "PATCH",
        { status: "INACTIVE" },
      ),
      { params: Promise.resolve({ categoryId: categoryBody.category.id }) },
    );
    expect(deactivateResponse.status).toBe(200);

    const historicalCategoriesResponse = await getAdminHourCategories(
      new Request("http://localhost/api/admin/settings/hour-categories"),
    );
    expect(historicalCategoriesResponse.status).toBe(200);
    await expect(historicalCategoriesResponse.json()).resolves.toMatchObject({
      categories: [
        expect.objectContaining({
          id: categoryBody.category.id,
          status: "INACTIVE",
        }),
      ],
    });

    const noActiveCategoriesResponse = await getAdminHours();
    expect(noActiveCategoriesResponse.status).toBe(409);
    await expect(noActiveCategoriesResponse.json()).resolves.toEqual({
      error: "no_active_categories",
    });

    authMocks.getSession.mockResolvedValue({
      user: { id: tutorIdentity.id, role: "TUTOR" },
    });
    for (const boundary of hourApiBoundaries) {
      await expect(boundary.invoke(), boundary.name).resolves.toMatchObject({
        status: 403,
      });
    }
  });
});
