import { randomUUID } from "node:crypto";

import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST as postAdminHourCreditReset } from "@/app/api/admin/hours/credit-resets/route";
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
import { provisionUser } from "@/auth/provisioning";
import { listAuditEvents } from "@/db/audit-core";
import {
  activity,
  administrativeCycle,
  auditEvent,
  career,
  hourCategory,
  hourMovement,
  hourOperation,
  scheduleAssignment,
  schedulePlan,
  tutor,
  tutorCycleMembership,
} from "@/db/schema";
import {
  createHourCategory,
  getHourWorkspace,
  HOUR_ERROR_CODES,
  listHourBalances,
  listHourMovements,
  recordBulkHourMovement,
  resetHourCredits,
  reverseHourMovement,
  transitionHourCategoryStatus,
} from "@/features/hours/hour-service";

import { authMocks, resetAuthMocks } from "./auth-mocks";
import {
  getRows,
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

/** A Wednesday; its week goes from 2027-03-01 to 2027-03-07. */
const today = "2027-03-03";

/** One Admin session, two active Tutors, and one active category, with an empty ledger. */
async function seedEmptyLedger() {
  const database = getIntegrationDatabase();
  const { admin } = await seedIdentities();
  authMocks.getSession.mockResolvedValue({ user: { id: admin.id, role: "ADMIN" } });
  const [createdCareer] = await database
    .insert(career)
    .values({ name: "Ledger Systems", normalizedName: "ledger systems" })
    .returning({ id: career.id });
  const [ada, grace] = await database
    .insert(tutor)
    .values(["Ada", "Grace"].map((firstName) => ({ firstName, primaryCareerId: createdCareer!.id })))
    .returning({ id: tutor.id });
  const category = await createHourCategory(database, { name: "Ledger adjustment" }, { actorId: admin.id });
  const input = (change: Record<string, unknown> = {}) => ({
    operationId: randomUUID() as string,
    tutorIds: [ada!.id, grace!.id],
    categoryId: category.id,
    direction: "CREDIT",
    duration: { hours: 1, minutes: 0 },
    movementDate: "2027-02-15",
    note: "Ledger entry",
    ...change,
  });

  return { database, admin, ada: ada!, grace: grace!, category, input };
}

async function submitMovement(body: unknown, requestId = "ledger-submission") {
  const request = makeJsonRequest("http://localhost/api/admin/hours/movements", "POST", body);
  request.headers.set("x-request-id", requestId);
  const response = await postAdminHourMovement(request);
  return {
    status: response.status,
    body: (await response.json()) as { error?: string; movements: Array<{ id: string }> },
  };
}

/** Rows a submission may write; equal counts before and after prove that nothing changed. */
async function countLedgerRows() {
  const database = getIntegrationDatabase();
  const [movements, operations, audits] = await Promise.all([
    database.$count(hourMovement),
    database.$count(hourOperation),
    database.$count(auditEvent, eq(auditEvent.entityType, "hour_movement")),
  ]);
  return { movements, operations, audits };
}

/** Signed active-period balance of each active Tutor, by first name. */
async function readBalances() {
  const { balances } = await getHourWorkspace(getIntegrationDatabase(), today);
  return Object.fromEntries(balances.map((balance) => [balance.tutor.formalName, balance.signedBalanceMinutes]));
}

/** Holds the ledger while requests queue behind it, in order, and then releases it. */
async function queueBehindLedger<T extends unknown[]>(writes: { [K in keyof T]: () => Promise<T[K]> }) {
  const queued: Array<Promise<unknown>> = [];
  await getIntegrationDatabase().transaction(async (transaction) => {
    await transaction.execute(sql`select pg_advisory_xact_lock(hashtext('sgta.hour-ledger'))`);
    for (const write of writes) {
      queued.push(write());
      await waitForBlockedConnections(queued.length);
    }
  });
  return (await Promise.allSettled(queued)) as { [K in keyof T]: PromiseSettledResult<T[K]> };
}

const movementIds = (movements: Array<{ id: string }>) => movements.map(({ id }) => id).sort();

describe("hours integration", () => {
  it("reconstructs cycle-free hour balances and preserves stored activity origins and reversal history", async () => {
    const database = getIntegrationDatabase();
    const { admin } = await seedIdentities();
    const [createdCareer] = await database
      .insert(career)
      .values({ name: "Systems Engineering", normalizedName: "systems engineering" })
      .returning({ id: career.id });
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

    const meetingCategory = await createHourCategory(
      database,
      { name: "Team meeting" },
      { actorId: admin.id, requestId: "category-meeting" },
    );
    const recoveryCategory = await createHourCategory(
      database,
      { name: "Recovery" },
      { actorId: admin.id, requestId: "category-recovery" },
    );
    const workshopCategory = await createHourCategory(
      database,
      { name: "Workshop" },
      { actorId: admin.id, requestId: "category-workshop" },
    );
    const extraordinaryCategory = await createHourCategory(
      database,
      { name: "Extraordinary" },
      { actorId: admin.id, requestId: "category-extraordinary" },
    );
    const manualCategory = await createHourCategory(
      database,
      { name: "Manual adjustment" },
      { actorId: admin.id, requestId: "category-manual" },
    );

    const workspace = await getHourWorkspace(database, today);
    expect(workspace).not.toHaveProperty("currentCycle");
    expect(workspace).toMatchObject({
      categories: expect.arrayContaining([
        expect.objectContaining({ id: meetingCategory.id }),
        expect.objectContaining({ id: recoveryCategory.id }),
        expect.objectContaining({ id: workshopCategory.id }),
        expect.objectContaining({ id: extraordinaryCategory.id }),
        expect.objectContaining({ id: manualCategory.id }),
      ]),
    });
    expect(workspace.eligibleTutors).toHaveLength(2);
    expect(workspace.eligibleTutors.map((eligibleTutor) => eligibleTutor.id)).not.toContain(
      inactiveTutor!.id,
    );

    const bulk = await recordBulkHourMovement(
      database,
      {
                operationId: randomUUID(),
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
    expect(bulk).not.toHaveProperty("cycle");
    expect(bulk.movements.every((movement) => movement.cycle === null)).toBe(true);
    expect(bulk.movements.every((movement) => movement.origin === null)).toBe(true);
    await expect(database.select({ id: activity.id }).from(activity)).resolves.toEqual([]);

    // Earlier releases created an activity for each of these movements.
    const storedOrigins = [
      { kind: "MEETING", category: meetingCategory, tutorId: domainTutors[1]!.id, durationMinutes: 15 },
      { kind: "WORKSHOP", category: workshopCategory, tutorId: domainTutors[1]!.id, durationMinutes: 45 },
      { kind: "EXTRAORDINARY", category: extraordinaryCategory, tutorId: domainTutors[0]!.id, durationMinutes: 20 },
      { kind: "RECOVERY", category: recoveryCategory, tutorId: domainTutors[0]!.id, durationMinutes: 30 },
    ] as const;
    const storedMovementIds = new Map<string, string>();
    for (const { category, durationMinutes, kind, tutorId } of storedOrigins) {
      await database
        .update(hourCategory)
        .set({ activityKind: kind })
        .where(eq(hourCategory.id, category.id));
      const [storedActivity] = await database
        .insert(activity)
        .values({ kind, activityDate: "2027-02-15", durationMinutes, note: `Stored ${kind}`, actorId: admin.id })
        .returning({ id: activity.id });
      const [storedMovement] = await database
        .insert(hourMovement)
        .values({
          tutorId, categoryId: category.id, direction: "CREDIT", durationMinutes,
          movementDate: "2027-02-15", note: `Stored ${kind}`, activityId: storedActivity!.id, actorId: admin.id,
        })
        .returning({ id: hourMovement.id });
      storedMovementIds.set(kind, storedMovement!.id);

      await expect(listHourMovements(database, { source: kind })).resolves.toMatchObject({
        total: 1,
        movements: [{
          id: storedMovement!.id,
          direction: "CREDIT",
          durationMinutes,
          note: `Stored ${kind}`,
          origin: { id: storedActivity!.id, kind, durationMinutes, actor: { id: admin.id, displayName: "Integration Admin" } },
        }],
      });
    }
    await expect(listHourMovements(database, { source: "MANUAL" })).resolves.toMatchObject({ total: 2 });

    await expect(
      recordBulkHourMovement(
        database,
        {
                    operationId: randomUUID(),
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
            isNull(hourMovement.cycleId),
            eq(hourMovement.note, "Rollback should not persist"),
          ),
        ),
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
      cycle: null,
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

    const storedReversal = await reverseHourMovement(
      database,
      storedMovementIds.get("RECOVERY")!,
      { actorId: admin.id },
    );
    expect(storedReversal.original.origin).toMatchObject({ kind: "RECOVERY" });
    expect(storedReversal.reversal).toMatchObject({
      direction: "DEBIT",
      durationMinutes: 30,
      origin: { id: storedReversal.original.origin!.id, kind: "RECOVERY" },
    });
    await expect(listHourMovements(database, { source: "RECOVERY" })).resolves.toMatchObject({ total: 2 });
    await expect(database.select({ id: activity.id }).from(activity)).resolves.toHaveLength(storedOrigins.length);

    const balances = await listHourBalances(database, { kind: "active" });
    expect(balances).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          tutor: expect.objectContaining({ id: domainTutors[0]!.id }),
          signedBalanceMinutes: 20,
          state: "inFavor",
        }),
        expect.objectContaining({
          tutor: expect.objectContaining({ id: domainTutors[1]!.id }),
          signedBalanceMinutes: 150,
          state: "inFavor",
        }),
      ]),
    );

    await transitionHourCategoryStatus(
      database,
      meetingCategory.id,
      { status: "INACTIVE" },
      { actorId: admin.id, requestId: "category-inactive" },
    );
    const { movements: history } = await listHourMovements(database, { limit: 20 });
    const meetingHistory = history.filter(
      (movement) => movement.category.id === meetingCategory.id,
    );
    expect(meetingHistory).toHaveLength(4);
    expect(meetingHistory.every((movement) => movement.category.status === "INACTIVE")).toBe(
      true,
    );

    await expect(
      database.select({ id: administrativeCycle.id }).from(administrativeCycle),
    ).resolves.toEqual([]);
    await expect(
      database.select({ tutorId: tutorCycleMembership.tutorId }).from(tutorCycleMembership),
    ).resolves.toEqual([]);
    await expect(
      recordBulkHourMovement(
        database,
        {
          operationId: randomUUID(),
          tutorIds: [inactiveTutor!.id],
          categoryId: manualCategory.id,
          direction: "CREDIT",
          duration: { durationMinutes: 15 },
          movementDate: "2027-02-17",
        },
        { actorId: admin.id },
      ),
    ).rejects.toMatchObject({ code: HOUR_ERROR_CODES.inactiveTutor });

    const hourEvents = await listAuditEvents(database, 100);
    expect(
      hourEvents
        .filter((event) => event.entityType === "hour_movement")
        .every((event) => event.actorId === admin.id),
    ).toBe(true);
    expect(hourEvents.some((event) => event.entityType === "activity")).toBe(false);
    expect(hourEvents.some((event) => event.requestId === "bulk-meeting")).toBe(true);
    expect(JSON.stringify(hourEvents)).not.toContain("password");
    expect(JSON.stringify(hourEvents)).not.toContain("token");
  });

  it("records any active category as a credit or a debit without creating an activity", async () => {
    const database = getIntegrationDatabase();
    const { admin } = await seedIdentities();
    const [createdCareer] = await database
      .insert(career)
      .values({ name: "Category Systems", normalizedName: "category systems" })
      .returning({ id: career.id });
    const tutors = await database
      .insert(tutor)
      .values(["Ada", "Grace"].map((firstName) => ({ firstName, primaryCareerId: createdCareer!.id })))
      .returning({ id: tutor.id });
    const categories = await database
      .insert(hourCategory)
      .values(([null, "MEETING", "WORKSHOP", "EXTRAORDINARY", "RECOVERY"] as const).map((activityKind) => ({
        name: `Category ${activityKind}`, normalizedName: `category ${activityKind}`.toLowerCase(), activityKind,
      })))
      .returning({ id: hourCategory.id });

    for (const { id: categoryId } of categories) {
      for (const direction of ["CREDIT", "DEBIT"] as const) {
        const { movements } = await recordBulkHourMovement(
          database,
          {
            operationId: randomUUID(),
            tutorIds: tutors.map(({ id }) => id), categoryId, direction,
            duration: { durationMinutes: 60 }, movementDate: "2027-02-15",
          },
          { actorId: admin.id },
        );
        expect(movements).toHaveLength(tutors.length);
        for (const movement of movements) {
          expect(movement).toMatchObject({ category: { id: categoryId }, direction, durationMinutes: 60, origin: null });
        }
      }
    }

    const stored = await database
      .select({ activityId: hourMovement.activityId })
      .from(hourMovement)
      .where(inArray(hourMovement.tutorId, tutors.map(({ id }) => id)));
    expect(stored).toHaveLength(categories.length * 2 * tutors.length);
    expect(stored.every(({ activityId }) => activityId === null)).toBe(true);
    await expect(database.select({ id: activity.id }).from(activity)).resolves.toEqual([]);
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
    const [createdTutor] = await database
      .insert(tutor)
      .values({
        firstName: "Katherine",
        lastName: "Johnson",
        primaryCareerId: createdCareer!.id,
      })
      .returning({ id: tutor.id });

    const categoryResponse = await postAdminHourCategory(
      makeJsonRequest(
        "http://localhost/api/admin/settings/hour-categories",
        "POST",
        { name: "Route meeting" },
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
      eligibleTutors: [expect.objectContaining({ id: createdTutor!.id })],
      categories: [expect.objectContaining({ id: categoryBody.category.id })],
    });

    const movementResponse = await postAdminHourMovement(
      makeJsonRequest(
        "http://localhost/api/admin/hours/movements",
        "POST",
        {
          operationId: randomUUID(),
          tutorIds: [createdTutor!.id],
          categoryId: categoryBody.category.id,
          direction: "CREDIT",
          duration: { hours: 1, minutes: 0 },
          movementDate: "2030-01-15",
          note: "Route-created meeting",
        },
      ),
    );
    expect(movementResponse.status).toBe(201);
    const movementBody = (await movementResponse.json()) as {
      movements: Array<{ id: string; cycle: null; movementDate: string }>;
    };
    expect(movementBody.movements[0]).toMatchObject({ cycle: null, movementDate: "2030-01-15" });
    const movementId = movementBody.movements[0]!.id;

    const historyResponse = await getAdminHourMovements(
      new Request("http://localhost/api/admin/hours/movements"),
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

  it("keeps closed periods separate and read-only while open-cycle and cycle-free movements share the active period", async () => {
    const database = getIntegrationDatabase();
    const { admin } = await seedIdentities();
    const context = { actorId: admin.id };
    const [createdCareer] = await database
      .insert(career)
      .values({ name: "Period Systems", normalizedName: "period systems" })
      .returning({ id: career.id });
    const [periodTutor] = await database
      .insert(tutor)
      .values({ firstName: "Hedy", lastName: "Lamarr", primaryCareerId: createdCareer!.id })
      .returning({ id: tutor.id });
    const cycles = await database
      .insert(administrativeCycle)
      .values([
        { name: "Closed 2026", startDate: "2026-03-01", endDate: "2026-07-31", status: "CLOSED" },
        { name: "Open 2026", startDate: "2026-08-01", endDate: "2026-12-31", status: "OPEN" },
      ])
      .returning({ id: administrativeCycle.id, name: administrativeCycle.name });
    const closedCycleId = cycles.find((cycle) => cycle.name === "Closed 2026")!.id;
    const openCycleId = cycles.find((cycle) => cycle.name === "Open 2026")!.id;
    await database.insert(tutorCycleMembership).values([
      { tutorId: periodTutor!.id, cycleId: closedCycleId },
      { tutorId: periodTutor!.id, cycleId: openCycleId },
    ]);
    const category = await createHourCategory(
      database,
      { name: "Period adjustment" },
      context,
    );
    // Movements linked to a cycle are history an earlier release left behind.
    const cycleMovements = await database
      .insert(hourMovement)
      .values([
        {
          cycleId: closedCycleId,
          tutorId: periodTutor!.id,
          categoryId: category.id,
          direction: "CREDIT",
          durationMinutes: 120,
          movementDate: "2026-05-04",
          note: "Closed period credit",
          actorId: admin.id,
        },
        {
          cycleId: openCycleId,
          tutorId: periodTutor!.id,
          categoryId: category.id,
          direction: "CREDIT",
          durationMinutes: 30,
          movementDate: "2026-09-07",
          note: "Open cycle credit",
          actorId: admin.id,
        },
      ])
      .returning({ id: hourMovement.id, note: hourMovement.note });
    const closedMovementId = cycleMovements.find((row) => row.note === "Closed period credit")!.id;
    const openMovementId = cycleMovements.find((row) => row.note === "Open cycle credit")!.id;

    const recorded = await recordBulkHourMovement(
      database,
      {
        operationId: randomUUID(),
        tutorIds: [periodTutor!.id],
        categoryId: category.id,
        direction: "DEBIT",
        duration: { durationMinutes: 10 },
        movementDate: "2027-01-04",
      },
      context,
    );
    const cycleFreeMovementId = recorded.movements[0]!.id;
    expect(recorded.movements[0]).toMatchObject({ cycle: null, signedDurationMinutes: -10 });

    const { movements: activeHistory, filterOptions, total } = await listHourMovements(database, {});
    expect(total).toBe(2);
    expect(filterOptions).toEqual({
      tutors: [{ id: periodTutor!.id, formalName: "Lamarr, Hedy" }],
      categories: [{ id: category.id, name: "Period adjustment" }],
    });
    expect(activeHistory.map((movement) => movement.id).sort()).toEqual(
      [openMovementId, cycleFreeMovementId].sort(),
    );
    expect(activeHistory.find((movement) => movement.id === openMovementId)?.cycle).toMatchObject({
      id: openCycleId,
      status: "OPEN",
    });
    await expect(listHourBalances(database, { kind: "active" })).resolves.toEqual([
      expect.objectContaining({ tutor: expect.objectContaining({ id: periodTutor!.id }), signedBalanceMinutes: 20 }),
    ]);
    await expect(getHourWorkspace(database, today)).resolves.toMatchObject({
      balances: [expect.objectContaining({ signedBalanceMinutes: 20 })],
    });

    await expect(listHourMovements(database, { cycleId: closedCycleId })).resolves.toMatchObject({
      movements: [{ id: closedMovementId, cycle: { id: closedCycleId, status: "CLOSED" } }],
      total: 1,
      nextCursor: null,
      filterOptions: { tutors: [{ id: periodTutor!.id }], categories: [{ id: category.id }] },
    });
    await expect(
      listHourBalances(database, { kind: "cycle", cycleId: closedCycleId }),
    ).resolves.toEqual([expect.objectContaining({ signedBalanceMinutes: 120 })]);

    const movementCountBefore = (await database.select({ id: hourMovement.id }).from(hourMovement)).length;
    await expect(
      reverseHourMovement(database, closedMovementId, context),
    ).rejects.toMatchObject({ code: HOUR_ERROR_CODES.cycleNotOpen });
    await expect(database.select({ id: hourMovement.id }).from(hourMovement)).resolves.toHaveLength(
      movementCountBefore,
    );

    const cycleFreeReversal = await reverseHourMovement(database, cycleFreeMovementId, context);
    expect(cycleFreeReversal.reversal).toMatchObject({ cycle: null, direction: "CREDIT" });
    await expect(listHourBalances(database, { kind: "active" })).resolves.toEqual([
      expect.objectContaining({ signedBalanceMinutes: 30 }),
    ]);

    await database
      .update(administrativeCycle)
      .set({ status: "CLOSED", updatedAt: new Date() })
      .where(eq(administrativeCycle.id, openCycleId));

    const afterClosing = await listHourMovements(database, {});
    expect(afterClosing.movements.map(({ id }) => id)).not.toContain(openMovementId);
    expect(afterClosing).toMatchObject({ movements: { length: 2 }, total: 2 });
    await expect(listHourBalances(database, { kind: "active" })).resolves.toEqual([
      expect.objectContaining({ signedBalanceMinutes: 0, state: "settled" }),
    ]);
    await expect(listHourMovements(database, { cycleId: openCycleId })).resolves.toMatchObject({
      movements: [{ id: openMovementId, cycle: { status: "CLOSED" } }],
      total: 1,
    });
    await expect(
      reverseHourMovement(database, openMovementId, context),
    ).rejects.toMatchObject({ code: HOUR_ERROR_CODES.cycleNotOpen });
    await expect(
      listHourMovements(database, { cycleId: "99999999-9999-4999-8999-999999999999" }),
    ).rejects.toMatchObject({ code: HOUR_ERROR_CODES.cycleNotFound });
  });

  it("pages and filters a history longer than one request without losing or repeating a movement", async () => {
    const database = getIntegrationDatabase();
    const { admin } = await seedIdentities();
    const context = { actorId: admin.id };
    const [createdCareer] = await database
      .insert(career)
      .values({ name: "Ingeniería Química", normalizedName: "ingeniería química" })
      .returning({ id: career.id });
    const [mainTutor, oldTutor] = await database
      .insert(tutor)
      .values([
        { firstName: "Ada", lastName: "Lovelace", primaryCareerId: createdCareer!.id },
        { firstName: "César", lastName: "Milstein", primaryCareerId: createdCareer!.id },
      ])
      .returning({ id: tutor.id });
    const common = await createHourCategory(database, { name: "Common" }, context);
    const rare = await createHourCategory(database, { name: "Rare" }, context);
    const [workshop] = await database
      .insert(activity)
      .values({ kind: "WORKSHOP", activityDate: "2027-01-01", durationMinutes: 15, actorId: admin.id })
      .returning({ id: activity.id });
    const base = {
      tutorId: mainTutor!.id, categoryId: common.id, direction: "CREDIT" as const,
      durationMinutes: 30, movementDate: "2027-01-02", actorId: admin.id,
    };
    // The oldest movement is the only one that matches each distinguishing filter.
    await database.insert(hourMovement).values([
      {
        ...base, tutorId: oldTutor!.id, categoryId: rare.id, direction: "DEBIT", activityId: workshop!.id,
        durationMinutes: 15, note: "50%_off", createdAt: new Date("2026-01-01T00:00:00.000Z"),
      },
      // Pairs share the millisecond that the ISO value keeps but differ in microseconds.
      ...Array.from({ length: 229 }, (_, index) => ({
        ...base,
        note: `Movement ${index}`,
        createdAt: sql`timestamptz '2026-01-02 00:00:00.000100+00' + make_interval(secs => ${Math.floor(index / 4)}::int, mins => 0) + ${(index % 4) * 200} * interval '1 microsecond'`,
      })),
    ]);
    // Movements recorded together share their exact time.
    await database.execute(sql`update "hour_movement" set "created_at" = date_trunc('second', "created_at") where "note" like 'Movement 1%'`);

    const readAll = async (filters: Record<string, unknown>, betweenPages?: () => Promise<unknown>) => {
      const ids: string[] = [];
      let cursor: string | null = null;
      let total = 0;
      do {
        const page: Awaited<ReturnType<typeof listHourMovements>> = await listHourMovements(database, {
          ...filters, ...(cursor === null ? {} : { cursor }),
        });
        ids.push(...page.movements.map(({ id }) => id));
        total = page.total;
        cursor = page.nextCursor;
        await betweenPages?.();
        betweenPages = undefined;
      } while (cursor !== null);
      return { ids, total };
    };

    const stored = await database
      .select({ id: hourMovement.id })
      .from(hourMovement)
      .orderBy(desc(hourMovement.createdAt), desc(hourMovement.id));
    const storedIds = stored.map(({ id }) => id);
    expect(storedIds).toHaveLength(230);
    await expect(readAll({})).resolves.toEqual({ ids: storedIds, total: 230 });
    // An exact multiple of the page size ends without an empty page.
    await expect(readAll({ limit: 115 })).resolves.toEqual({ ids: storedIds, total: 230 });

    const oldest = storedIds.at(-1)!;
    for (const filters of [
      { tutorId: oldTutor!.id }, { categoryId: rare.id }, { direction: "DEBIT" }, { source: "WORKSHOP" },
      { search: "cesar" }, { search: "MILSTEIN, CÉS" }, { search: "rare" }, { search: "50%_" }, { search: "%_" },
    ]) {
      await expect(listHourMovements(database, filters), JSON.stringify(filters)).resolves.toMatchObject({
        movements: [{ id: oldest }], total: 1, nextCursor: null,
        filterOptions: { tutors: { length: 2 }, categories: { length: 2 } },
      });
    }
    await expect(listHourMovements(database, { search: "\\" })).resolves.toMatchObject({ total: 0 });
    await expect(listHourMovements(database, { search: "quimica" })).resolves.toMatchObject({ total: 230 });
    await expect(listHourMovements(database, { search: "INTEGRATION ADMIN" })).resolves.toMatchObject({ total: 230 });
    await expect(listHourMovements(database, { source: "MANUAL" })).resolves.toMatchObject({ total: 229 });

    const reversed = await reverseHourMovement(database, oldest, context);
    await expect(listHourMovements(database, { reversal: "REVERSED" })).resolves.toMatchObject({
      movements: [{ id: oldest }], total: 1,
    });
    await expect(listHourMovements(database, { reversal: "REVERSAL" })).resolves.toMatchObject({
      movements: [{ id: reversed.reversal.id }], total: 1,
    });

    // Between two pages someone reverses a loaded row and records a new movement.
    const confirmedIds = storedIds.filter((id) => id !== oldest);
    const changed = await readAll({ reversal: "CONFIRMED" }, async () => {
      await reverseHourMovement(database, confirmedIds[3]!, context);
      await recordBulkHourMovement(database, {
        operationId: randomUUID(),
        tutorIds: [mainTutor!.id], categoryId: common.id, direction: "CREDIT",
        duration: 30, movementDate: "2027-01-03",
      }, context);
    });
    expect(changed).toEqual({ ids: confirmedIds, total: 229 });

    await expect(
      listHourMovements(database, { cursor: "99999999-9999-4999-8999-999999999999" }),
    ).rejects.toMatchObject({ code: HOUR_ERROR_CODES.movementNotFound });
    const { balances } = await getHourWorkspace(database, today);
    expect(balances.find((balance) => balance.tutor.id === oldTutor!.id)).toMatchObject({
      signedBalanceMinutes: 0, state: "settled", categoryIds: [rare.id],
    });
  });

  it("compares the effective week with the obligation without touching balances", async () => {
    const { ada, category, database, admin, grace, input } = await seedEmptyLedger();
    await recordBulkHourMovement(database, input(), { actorId: admin.id });
    await database.update(tutor).set({ weeklyRequiredMinutes: 480 }).where(eq(tutor.id, ada.id));
    const readWeek = async () => {
      const { balances, weekStart } = await getHourWorkspace(database, today);
      expect(weekStart).toBe("2027-03-01");
      expect(balances).toHaveLength(2);
      for (const balance of balances) {
        expect(balance).toMatchObject({ signedBalanceMinutes: 60, state: "inFavor", categoryIds: [category.id] });
      }
      return Object.fromEntries(balances.map(({ tutor: { id }, weeklyLoad }) => [id, weeklyLoad]));
    };

    await expect(readWeek()).resolves.toEqual({
      [ada.id]: { plannedMinutes: 0, requiredMinutes: 480 },
      [grace.id]: { plannedMinutes: 0, requiredMinutes: null },
    });

    const [closedCycle] = await database
      .insert(administrativeCycle)
      .values({ name: "Closed 2027", startDate: "2027-01-01", endDate: "2027-12-31", status: "CLOSED" })
      .returning({ id: administrativeCycle.id });
    const plan = async (values: Partial<typeof schedulePlan.$inferInsert>) => {
      const [created] = await database
        .insert(schedulePlan)
        .values({ name: "Plan", kind: "REGULAR", validFrom: "2027-01-01", validTo: "2027-12-31", ...values })
        .returning({ id: schedulePlan.id });
      return created!.id;
    };
    const midweek = { kind: "SPECIAL" as const, validFrom: "2027-03-03", validTo: "2027-03-04" };
    const regular = await plan({ name: "Regular" });
    const special = await plan({ name: "Midweek", ...midweek });
    const closed = await plan({ name: "Closed", kind: "SPECIAL", cycleId: closedCycle!.id });
    const weekly = (planId: string, tutorId: string, weekday: number, minutes: number) =>
      ({ planId, tutorId, pattern: "WEEKDAY" as const, weekday, startMinutes: 540, endMinutes: 540 + minutes });
    await database.insert(scheduleAssignment).values([
      weekly(regular, ada.id, 1, 120),
      { ...weekly(regular, ada.id, 5, 45), modality: "VIRTUAL" },
      { ...weekly(regular, ada.id, 2, 200), kind: "RECOVERY" },
      { ...weekly(regular, ada.id, 2, 210), status: "INACTIVE" },
      weekly(regular, ada.id, 3, 220),
      weekly(special, ada.id, 3, 30),
      weekly(regular, grace.id, 7, 90),
      weekly(closed, grace.id, 1, 230),
    ]);
    await expect(readWeek()).resolves.toEqual({
      [ada.id]: { plannedMinutes: 195, requiredMinutes: 480 },
      [grace.id]: { plannedMinutes: 90, requiredMinutes: null },
    });

    // The service rejects overlapping special plans, so only stored data can make a week ambiguous.
    await plan({ name: "Overlapping", ...midweek });
    await expect(readWeek()).resolves.toEqual({
      [ada.id]: { plannedMinutes: null, requiredMinutes: 480 },
      [grace.id]: { plannedMinutes: null, requiredMinutes: null },
    });
  });

  it("records a repeated submission once, in sequence and concurrently", async () => {
    const { ada, database, grace, input } = await seedEmptyLedger();
    const submission = input();

    const first = await submitMovement(submission);
    // A client that lost the response sends the same request again.
    const repeated = await submitMovement({ ...submission, tutorIds: [grace.id, ada.id] });
    expect([first.status, repeated.status]).toEqual([201, 200]);
    expect(repeated.body).toEqual(first.body);
    await expect(countLedgerRows()).resolves.toEqual({ movements: 2, operations: 1, audits: 2 });

    const concurrent = input({ duration: { durationMinutes: 30 } });
    const competing = await Promise.all([submitMovement(concurrent), submitMovement(concurrent)]);
    expect(competing.map(({ status }) => status).sort()).toEqual([200, 201]);
    expect(movementIds(competing[0].body.movements)).toEqual(movementIds(competing[1].body.movements));
    await expect(countLedgerRows()).resolves.toEqual({ movements: 4, operations: 2, audits: 4 });

    // Two intentional equal entries use two identifiers.
    expect((await submitMovement(input())).status).toBe(201);
    const balances = await listHourBalances(database, { kind: "active" });
    expect(balances.map(({ signedBalanceMinutes }) => signedBalanceMinutes)).toEqual([150, 150]);
  });

  it("rejects a used identifier with other input and keeps the identifiers of each Admin apart", async () => {
    const { ada, admin, input } = await seedEmptyLedger();
    const submission = input();
    const first = await submitMovement(submission);
    const recorded = await countLedgerRows();

    for (const change of [
      { tutorIds: [ada.id] }, { direction: "DEBIT" }, { duration: { hours: 2, minutes: 0 } },
      { movementDate: "2027-02-16" }, { note: null },
    ]) {
      const conflict = await submitMovement({ ...submission, ...change });
      expect(conflict, JSON.stringify(change)).toEqual({ status: 409, body: { error: HOUR_ERROR_CODES.operationConflict } });
    }
    await expect(countLedgerRows()).resolves.toEqual(recorded);

    const { user: secondAdmin } = await provisionUser(
      getIntegrationDatabase(),
      { email: "second.admin@example.test", name: "Second Admin", role: "ADMIN", enabled: true },
      { actorId: admin.id, source: "admin" },
    );
    authMocks.getSession.mockResolvedValue({ user: { id: secondAdmin.id, role: "ADMIN" } });
    const other = await submitMovement(submission);
    expect(other.status).toBe(201);
    expect(movementIds(other.body.movements)).not.toEqual(movementIds(first.body.movements));
    await expect(countLedgerRows()).resolves.toEqual({ movements: 4, operations: 2, audits: 4 });
  });

  it("frees the identifier of a failed submission and replays a stored one after its records become inactive", async () => {
    const { ada, admin, category, database, input } = await seedEmptyLedger();
    const submission = input();
    const nothing = { movements: 0, operations: 0, audits: 0 };

    await expect(
      recordBulkHourMovement(database, submission, { actorId: admin.id, requestId: "x".repeat(256) }),
    ).rejects.toMatchObject({ code: HOUR_ERROR_CODES.transactionFailed });
    await expect(countLedgerRows()).resolves.toEqual(nothing);

    await database.update(tutor).set({ status: "INACTIVE" }).where(eq(tutor.id, ada.id));
    await expect(submitMovement(submission)).resolves.toEqual({
      status: 409, body: { error: HOUR_ERROR_CODES.inactiveTutor },
    });
    await expect(countLedgerRows()).resolves.toEqual(nothing);

    await database.update(tutor).set({ status: "ACTIVE" }).where(eq(tutor.id, ada.id));
    const first = await submitMovement(submission);
    expect(first.status).toBe(201);

    await database.update(tutor).set({ status: "INACTIVE" }).where(eq(tutor.id, ada.id));
    await transitionHourCategoryStatus(database, category.id, { status: "INACTIVE" }, { actorId: admin.id });
    const replay = await submitMovement(submission);
    expect(replay.status).toBe(200);
    expect(movementIds(replay.body.movements)).toEqual(movementIds(first.body.movements));
    await expect(countLedgerRows()).resolves.toEqual({ movements: 2, operations: 1, audits: 2 });
  });

  it("stores the time after the ledger lock was granted, not the start of the transaction", async () => {
    const { ada, admin, database, input } = await seedEmptyLedger();
    const { movements: [original] } = await recordBulkHourMovement(
      database, input({ tutorIds: [ada.id] }), { actorId: admin.id },
    );
    let writes: Promise<unknown> | undefined;
    let releasedAt = "";

    await database.transaction(async (transaction) => {
      await transaction.execute(sql`select pg_advisory_xact_lock(hashtext('sgta.hour-ledger'))`);
      writes = Promise.all([
        recordBulkHourMovement(database, input({ note: "Waiting creation" }), { actorId: admin.id }),
        reverseHourMovement(database, original!.id, { actorId: admin.id }),
      ]);
      await waitForBlockedConnections(2);
      [{ releasedAt }] = getRows<{ releasedAt: string }>(
        await transaction.execute(sql`select clock_timestamp()::text as "releasedAt"`),
      ) as [{ releasedAt: string }];
    });
    await writes;

    const waited = await database
      .select({ storedLater: sql<boolean>`${hourMovement.createdAt} > ${releasedAt}::timestamptz` })
      .from(hourMovement)
      .where(sql`${hourMovement.id} <> ${original!.id}`);
    expect(waited).toEqual([{ storedLater: true }, { storedLater: true }, { storedLater: true }]);
  });

  it("adjusts, reads, and reverses a balance through the API without losing the original", async () => {
    const { ada, admin, database, input } = await seedEmptyLedger();
    const signedBalance = async () => {
      const workspace = (await (await getAdminHours()).json()) as {
        balances: Array<{ tutor: { id: string }; signedBalanceMinutes: number }>;
      };
      return workspace.balances.find((balance) => balance.tutor.id === ada.id)?.signedBalanceMinutes;
    };
    const reverse = async (movementId: string) => {
      const response = await postAdminHourMovementReverse(
        makeJsonRequest(`http://localhost/api/admin/hours/movements/${movementId}/reverse`, "POST"),
        { params: Promise.resolve({ movementId }) },
      );
      return {
        status: response.status,
        body: (await response.json()) as { error?: string; original: { id: string }; reversal: { id: string } },
      };
    };
    const storedMovement = (id: string) => database.select().from(hourMovement).where(eq(hourMovement.id, id));

    await expect(signedBalance()).resolves.toBe(0);
    const created = await submitMovement(input({ tutorIds: [ada.id] }));
    expect(created.status).toBe(201);
    const movementId = created.body.movements[0]!.id;
    await expect(signedBalance()).resolves.toBe(60);
    const [stored] = await storedMovement(movementId);
    const beforeReversal = await countLedgerRows();
    expect(beforeReversal).toEqual({ movements: 1, operations: 1, audits: 1 });

    const tutorAccount = await provisionUser(
      database,
      { email: "ledger.tutor@example.test", name: "Ledger Tutor", role: "TUTOR", enabled: true },
      { actorId: admin.id, source: "admin" },
    );
    const disabledAdmin = await provisionUser(
      database,
      { email: "ledger.disabled@example.test", name: "Disabled Admin", role: "ADMIN", enabled: false },
      { actorId: admin.id, source: "admin" },
    );
    for (const [session, status] of [
      [null, 401],
      [{ user: { id: disabledAdmin.user.id, role: "ADMIN" } }, 401],
      [{ user: { id: tutorAccount.user.id, role: "TUTOR" } }, 403],
    ] as const) {
      authMocks.getSession.mockResolvedValue(session);
      expect((await submitMovement(input())).status).toBe(status);
      expect((await reverse(movementId)).status).toBe(status);
    }
    authMocks.getSession.mockResolvedValue({ user: { id: admin.id, role: "ADMIN" } });
    await expect(
      reverseHourMovement(database, movementId, { actorId: admin.id, requestId: "x".repeat(256) }),
    ).rejects.toMatchObject({ code: HOUR_ERROR_CODES.transactionFailed });
    await expect(countLedgerRows()).resolves.toEqual(beforeReversal);
    await expect(signedBalance()).resolves.toBe(60);

    const attempts = await Promise.all([reverse(movementId), reverse(movementId)]);
    const accepted = attempts.find(({ status }) => status === 201)!;
    expect(attempts.find(({ status }) => status === 409)?.body).toEqual({
      error: HOUR_ERROR_CODES.movementAlreadyReversed,
    });
    await expect(signedBalance()).resolves.toBe(0);
    await expect(countLedgerRows()).resolves.toEqual({ movements: 2, operations: 1, audits: 2 });
    await expect(storedMovement(movementId)).resolves.toEqual([stored]);
    await expect(storedMovement(accepted.body.reversal.id)).resolves.toEqual([
      expect.objectContaining({ direction: "DEBIT", durationMinutes: 60, reversalOfMovementId: movementId }),
    ]);

    const audits = await database
      .select({ action: auditEvent.action, actorId: auditEvent.actorId, entityId: auditEvent.entityId })
      .from(auditEvent)
      .where(eq(auditEvent.entityType, "hour_movement"))
      .orderBy(auditEvent.createdAt);
    expect(audits).toEqual([
      { action: "hour_movement.created", actorId: admin.id, entityId: movementId },
      { action: "hour_movement.reversed", actorId: admin.id, entityId: accepted.body.reversal.id },
    ]);
  });

  it("resets every positive balance once and leaves debts, zeros, and history unchanged", async () => {
    const { ada, admin, category, database, grace, input } = await seedEmptyLedger();
    const context = { actorId: admin.id };
    const [{ primaryCareerId }] = await database.select().from(tutor).limit(1) as [typeof tutor.$inferSelect];
    const [linus, retired] = await database
      .insert(tutor)
      .values(["Linus", "Retired"].map((firstName) => ({ firstName, primaryCareerId })))
      .returning({ id: tutor.id });
    const [closed] = await database
      .insert(administrativeCycle)
      .values({ name: "Closed ledger", startDate: "2026-03-01", endDate: "2026-07-31", status: "CLOSED" })
      .returning({ id: administrativeCycle.id });
    await recordBulkHourMovement(database, input({ tutorIds: [ada.id, retired!.id] }), context);
    await recordBulkHourMovement(database, input({ tutorIds: [ada.id] }), context);
    await recordBulkHourMovement(database, input({ tutorIds: [linus!.id], direction: "DEBIT" }), context);
    await database.update(tutor).set({ status: "INACTIVE" }).where(eq(tutor.id, retired!.id));
    await database.insert(hourMovement).values({
      cycleId: closed!.id, tutorId: grace.id, categoryId: category.id, direction: "CREDIT",
      durationMinutes: 30, movementDate: "2026-04-01", actorId: admin.id,
    });
    const storedMovements = () => database.select().from(hourMovement).orderBy(hourMovement.createdAt, hourMovement.id);
    const earlier = await storedMovements();
    const before = await countLedgerRows();
    await expect(readBalances()).resolves.toEqual({ Ada: 120, Grace: 0, Linus: -60 });

    const reset = {
      operationId: randomUUID(), categoryId: category.id, movementDate: "2027-02-20", note: "Reset",
      expectedBalances: [{ tutorId: ada.id, minutes: 120 }],
    };
    const submitReset = async (body: unknown) => {
      const response = await postAdminHourCreditReset(
        makeJsonRequest("http://localhost/api/admin/hours/credit-resets", "POST", body),
      );
      return {
        status: response.status,
        body: (await response.json()) as {
          error?: string; resetTutors: number; offsetMinutes: number; movements: Array<{ id: string }>;
        },
      };
    };

    for (const expectedBalances of [
      [{ tutorId: ada.id, minutes: 60 }],
      [{ tutorId: grace.id, minutes: 120 }],
      [{ tutorId: ada.id, minutes: 120 }, { tutorId: retired!.id, minutes: 60 }],
    ]) {
      await expect(submitReset({ ...reset, expectedBalances })).resolves.toEqual({
        status: 409, body: { error: HOUR_ERROR_CODES.balancesChanged },
      });
    }
    await expect(
      resetHourCredits(database, reset, { actorId: admin.id, requestId: "x".repeat(256) }),
    ).rejects.toMatchObject({ code: HOUR_ERROR_CODES.transactionFailed });
    authMocks.getSession.mockResolvedValue(null);
    expect((await submitReset(reset)).status).toBe(401);
    const tutorAccount = await provisionUser(
      database,
      { email: "reset.tutor@example.test", name: "Reset Tutor", role: "TUTOR", enabled: true },
      { actorId: admin.id, source: "admin" },
    );
    authMocks.getSession.mockResolvedValue({ user: { id: tutorAccount.user.id, role: "TUTOR" } });
    expect((await submitReset(reset)).status).toBe(403);
    authMocks.getSession.mockResolvedValue({ user: { id: admin.id, role: "ADMIN" } });
    await expect(countLedgerRows()).resolves.toEqual(before);

    const created = await submitReset(reset);
    expect(created).toMatchObject({
      status: 201,
      body: {
        resetTutors: 1, offsetMinutes: 120,
        movements: [{
          tutor: { id: ada.id }, cycle: null, direction: "DEBIT", durationMinutes: 120,
          note: "Reset", movementDate: "2027-02-20", isCreditReset: true, reversalState: "CONFIRMED",
        }],
      },
    });
    await expect(readBalances()).resolves.toEqual({ Ada: 0, Grace: 0, Linus: -60 });
    expect((await storedMovements()).slice(0, earlier.length)).toEqual(earlier);
    const after = await countLedgerRows();
    expect(after).toEqual({
      movements: before.movements + 1, operations: before.operations + 1, audits: before.audits + 1,
    });
    await expect(
      database
        .select({ entityType: auditEvent.entityType, metadata: auditEvent.metadata })
        .from(auditEvent)
        .where(eq(auditEvent.action, "hour_credit_reset.created")),
    ).resolves.toEqual([{
      entityType: "hour_operation",
      metadata: { tutorCount: 1, offsetMinutes: 120, categoryId: category.id, movementDate: "2027-02-20" },
    }]);

    const resetMovementId = created.body.movements[0]!.id;
    await reverseHourMovement(database, resetMovementId, context);
    const replay = await submitReset(reset);
    expect(replay).toMatchObject({ status: 200, body: { resetTutors: 1, offsetMinutes: 120 } });
    expect(movementIds(replay.body.movements)).toEqual([resetMovementId]);
    await expect(submitReset({ ...reset, note: "Other" })).resolves.toMatchObject({
      status: 409, body: { error: HOUR_ERROR_CODES.operationConflict },
    });
    await expect(database.$count(hourMovement)).resolves.toBe(after.movements + 1);
    await expect(readBalances()).resolves.toMatchObject({ Ada: 120 });
  });

  it("keeps an offset credit until its reset is reversed, and classifies both reset movements", async () => {
    const { ada, admin, category, database, input } = await seedEmptyLedger();
    const context = { actorId: admin.id };
    const { movements: [credit] } = await recordBulkHourMovement(database, input({ tutorIds: [ada.id] }), context);
    const { movements: [debit] } = await recordBulkHourMovement(
      database, input({ tutorIds: [ada.id], direction: "DEBIT", duration: { hours: 0, minutes: 15 } }), context,
    );
    const { movements: [reset] } = await resetHourCredits(database, {
      operationId: randomUUID(), categoryId: category.id, movementDate: "2027-02-20",
      expectedBalances: [{ tutorId: ada.id, minutes: 45 }],
    }, context);
    const idsBySource = async (source: string) =>
      movementIds((await listHourMovements(database, { source })).movements);

    await expect(reverseHourMovement(database, credit!.id, context)).rejects.toMatchObject({
      code: HOUR_ERROR_CODES.creditAlreadyReset,
    });
    await expect(readBalances()).resolves.toMatchObject({ Ada: 0 });

    const { reversal } = await reverseHourMovement(database, reset!.id, context);
    expect(reversal.isCreditReset).toBe(true);
    await expect(readBalances()).resolves.toMatchObject({ Ada: 45 });
    await expect(idsBySource("CREDIT_RESET")).resolves.toEqual(movementIds([reset!, reversal]));
    await expect(idsBySource("MANUAL")).resolves.toEqual(movementIds([credit!, debit!]));
    await expect(listHourMovements(database, { source: "CREDIT_RESET" })).resolves.toMatchObject({ total: 2 });

    await reverseHourMovement(database, credit!.id, context);
    await expect(readBalances()).resolves.toMatchObject({ Ada: -15 });
  });

  it("offsets a credit once when a reset competes with a reversal or with another reset", async () => {
    const { ada, admin, category, database, input } = await seedEmptyLedger();
    const context = { actorId: admin.id };
    const credit = async () =>
      (await recordBulkHourMovement(database, input({ tutorIds: [ada.id] }), context)).movements[0]!.id;
    const reset = () => resetHourCredits(database, {
      operationId: randomUUID(), categoryId: category.id, movementDate: "2027-02-20",
      expectedBalances: [{ tutorId: ada.id, minutes: 60 }],
    }, context);
    const rejectedWith = (code: string) => ({ status: "rejected", reason: expect.objectContaining({ code }) });

    const resetFirst = await credit();
    const [, lateReversal] = await queueBehindLedger([reset, () => reverseHourMovement(database, resetFirst, context)]);
    expect(lateReversal).toEqual(rejectedWith(HOUR_ERROR_CODES.creditAlreadyReset));
    await expect(readBalances()).resolves.toMatchObject({ Ada: 0 });

    const reversedFirst = await credit();
    const [, lateReset] = await queueBehindLedger([() => reverseHourMovement(database, reversedFirst, context), reset]);
    expect(lateReset).toEqual(rejectedWith(HOUR_ERROR_CODES.balancesChanged));
    await expect(readBalances()).resolves.toMatchObject({ Ada: 0 });

    await credit();
    const [firstReset, secondReset] = await queueBehindLedger([reset, reset]);
    expect(firstReset.status).toBe("fulfilled");
    expect(secondReset).toEqual(rejectedWith(HOUR_ERROR_CODES.balancesChanged));
    await expect(readBalances()).resolves.toMatchObject({ Ada: 0 });
  });

  it("stores a credit that waited for a reset after it, so it stays and can be reversed", async () => {
    const { ada, admin, category, database, input } = await seedEmptyLedger();
    const context = { actorId: admin.id };
    await recordBulkHourMovement(database, input({ tutorIds: [ada.id] }), context);

    const [reset, waiting] = await queueBehindLedger([
      () => resetHourCredits(database, {
        operationId: randomUUID(), categoryId: category.id, movementDate: "2027-02-20",
        expectedBalances: [{ tutorId: ada.id, minutes: 60 }],
      }, context),
      () => recordBulkHourMovement(database, input({ tutorIds: [ada.id], note: "Waiting credit" }), context),
    ]);
    if (reset.status === "rejected" || waiting.status === "rejected") throw new Error("Both writes must succeed.");
    await expect(readBalances()).resolves.toMatchObject({ Ada: 60 });
    const [newest] = (await listHourMovements(database, {})).movements;
    const waitingId = waiting.value.movements[0]!.id;
    expect(newest!.id).toBe(waitingId);

    await reverseHourMovement(database, waitingId, context);
    await expect(readBalances()).resolves.toMatchObject({ Ada: 0 });
  });
});
