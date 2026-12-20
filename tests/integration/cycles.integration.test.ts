import { beforeEach, describe, expect, it, vi } from "vitest";

import { listAuditEvents } from "@/db/audit-core";
import {
  closeAdministrativeCycle,
  createAdministrativeCycle,
  getCurrentAdministrativeCycle,
  listAdministrativeCycles,
} from "@/features/cycles/cycle-service";
import {
  createHourCategory,
  listHourBalances,
  listHourMovements,
  recordBulkHourMovement,
} from "@/features/hours/hour-service";
import {
  createCareer,
  createTutor,
  updateTutor,
} from "@/features/tutors/tutor-service";

import { resetDatabase, seedIdentities } from "./fixtures";
import { getIntegrationDatabase } from "./setup";

vi.mock("server-only", () => ({}));

beforeEach(async () => {
  await resetDatabase();
});

describe("administrative cycles integration", () => {
  it("records the complete cycle lifecycle with actor attribution and history", async () => {
    const database = getIntegrationDatabase();
    const { admin } = await seedIdentities();
    const auditContext = {
      actorId: admin.id,
      requestId: "cycle-request-1",
      ipAddress: "203.0.113.20",
    };
    const careerRecord = await createCareer(
      database,
      { name: "Cycle Lifecycle Engineering" },
      auditContext,
    );
    const created = await createAdministrativeCycle(
      database,
      {
        name: "Integration Cycle 2027",
        startDate: "2027-01-01",
        endDate: "2027-12-31",
      },
      auditContext,
    );
    const historicalTutor = await createTutor(
      database,
      {
        firstName: "Cycle",
        lastName: "Lifecycle Tutor",
        primaryCareerId: careerRecord.id,
        subjectIds: [],
        cycleId: created.id,
      },
      auditContext,
    );
    const category = await createHourCategory(
      database,
      { name: "Lifecycle credit" },
      auditContext,
    );
    const historicalMovement = await recordBulkHourMovement(
      database,
      {
        cycleId: created.id,
        tutorIds: [historicalTutor.id],
        categoryId: category.id,
        direction: "CREDIT",
        duration: { durationMinutes: 90 },
        movementDate: "2027-06-15",
        note: "Historical cycle balance",
      },
      auditContext,
    );

    await expect(listHourBalances(database, created.id)).resolves.toEqual([
      expect.objectContaining({
        tutor: expect.objectContaining({ id: historicalTutor.id }),
        signedBalanceMinutes: 90,
      }),
    ]);

    await expect(getCurrentAdministrativeCycle(database)).resolves.toMatchObject({
      id: created.id,
      status: "OPEN",
    });

    const closed = await closeAdministrativeCycle(database, created.id, {
      actorId: admin.id,
      requestId: "cycle-request-2",
      ipAddress: "203.0.113.20",
    });

    expect(closed).toMatchObject({ id: created.id, status: "CLOSED" });
    await expect(getCurrentAdministrativeCycle(database)).resolves.toBeNull();
    await expect(listAdministrativeCycles(database)).resolves.toEqual([
      expect.objectContaining({ id: created.id, status: "CLOSED" }),
    ]);
    await expect(listHourBalances(database, created.id)).resolves.toEqual([
      expect.objectContaining({
        tutor: expect.objectContaining({ id: historicalTutor.id }),
        cycle: expect.objectContaining({ id: created.id, status: "CLOSED" }),
        signedBalanceMinutes: 90,
      }),
    ]);
    await expect(
      listHourMovements(database, { cycleId: created.id }),
    ).resolves.toEqual([
      expect.objectContaining({
        id: historicalMovement.movements[0]!.id,
        cycle: expect.objectContaining({ id: created.id, status: "CLOSED" }),
        signedDurationMinutes: 90,
      }),
    ]);
    await expect(
      closeAdministrativeCycle(database, created.id, { actorId: admin.id }),
    ).rejects.toMatchObject({ code: "cycle_already_closed" });

    const successor = await createAdministrativeCycle(
      database,
      {
        name: "Integration Cycle 2028",
        startDate: "2028-01-01",
        endDate: "2028-12-31",
      },
      { ...auditContext, requestId: "cycle-request-3" },
    );
    await updateTutor(
      database,
      historicalTutor.id,
      { cycleId: successor.id },
      { ...auditContext, requestId: "cycle-tutor-request-1" },
    );

    await expect(getCurrentAdministrativeCycle(database)).resolves.toMatchObject({
      id: successor.id,
      status: "OPEN",
    });
    await expect(listHourBalances(database, successor.id)).resolves.toEqual([
      expect.objectContaining({
        tutor: expect.objectContaining({ id: historicalTutor.id }),
        cycle: expect.objectContaining({ id: successor.id, status: "OPEN" }),
        signedBalanceMinutes: 0,
        state: "current",
      }),
    ]);
    await expect(
      listHourMovements(database, { cycleId: successor.id }),
    ).resolves.toEqual([]);

    const cycleEvents = await listAuditEvents(database, 100);
    const lifecycleEvents = cycleEvents.filter(
      (event) => event.entityId === created.id,
    );
    expect(lifecycleEvents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          actorId: admin.id,
          action: "cycle.created",
          entityType: "administrative_cycle",
          metadata: {
            startDate: "2027-01-01",
            endDate: "2027-12-31",
            status: "OPEN",
          },
        }),
        expect.objectContaining({
          actorId: admin.id,
          action: "cycle.closed",
          entityType: "administrative_cycle",
          metadata: { previousStatus: "OPEN", status: "CLOSED" },
        }),
      ]),
    );
    expect(
      lifecycleEvents.some((event) => event.requestId === "cycle-request-1"),
    ).toBe(true);
    expect(
      lifecycleEvents.some((event) => event.requestId === "cycle-request-2"),
    ).toBe(true);
  });
});
