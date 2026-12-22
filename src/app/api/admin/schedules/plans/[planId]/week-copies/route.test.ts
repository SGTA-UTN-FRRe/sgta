import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  copyScheduleWeek: vi.fn(),
  getDatabase: vi.fn(),
  requireApiRole: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/auth/authorization", () => ({
  requireApiRole: mocks.requireApiRole,
}));
vi.mock("@/db/client", () => ({ getDatabase: mocks.getDatabase }));
vi.mock("@/features/schedules/schedule-service", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/features/schedules/schedule-service")
  >();

  return { ...actual, copyScheduleWeek: mocks.copyScheduleWeek };
});

import {
  SCHEDULE_ERROR_CODES,
  ScheduleServiceError,
} from "@/features/schedules/schedule-service";

import { POST } from "./route";

const admin = {
  id: "admin-1",
  name: "Admin",
  email: "admin@example.com",
  role: "ADMIN" as const,
};
const planId = "11111111-1111-4111-8111-111111111111";
const validBody = { name: "Semana del 08/03/2027", weekStart: "2027-03-08" };

function postCopy(body: unknown, sourcePlanId = planId) {
  return POST(
    new Request(
      `http://localhost/api/admin/schedules/plans/${sourcePlanId}/week-copies`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      },
    ),
    { params: Promise.resolve({ planId: sourcePlanId }) },
  );
}

describe("Admin schedule week copy route", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getDatabase.mockReturnValue({});
    mocks.requireApiRole.mockResolvedValue(admin);
  });

  it.each([
    ["anonymous", 401, "unauthorized"],
    ["Tutor", 403, "forbidden"],
  ])("denies %s requests before any database work", async (_role, status, error) => {
    mocks.requireApiRole.mockResolvedValue(Response.json({ error }, { status }));

    const response = await postCopy(validBody);

    expect(response.status).toBe(status);
    expect(mocks.requireApiRole).toHaveBeenCalledWith("ADMIN");
    expect(mocks.getDatabase).not.toHaveBeenCalled();
    expect(mocks.copyScheduleWeek).not.toHaveBeenCalled();
  });

  it.each([
    ["a week that does not start on a Monday", { ...validBody, weekStart: "2027-03-09" }, planId],
    ["an unknown field", { ...validBody, kind: "REGULAR" }, planId],
    ["an invalid plan identifier", validBody, "not-a-uuid"],
  ])("rejects %s before any database work", async (_case, body, sourcePlanId) => {
    const response = await postCopy(body, sourcePlanId);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: "invalid_request",
    });
    expect(mocks.getDatabase).not.toHaveBeenCalled();
  });

  it("returns the copy with an Admin actor context", async () => {
    const database = {};
    const copy = {
      plan: { id: "22222222-2222-4222-8222-222222222222" },
      copiedAssignments: 3,
      skippedAssignments: 1,
    };
    mocks.getDatabase.mockReturnValue(database);
    mocks.copyScheduleWeek.mockResolvedValue(copy);

    const response = await postCopy(validBody);

    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual(copy);
    expect(mocks.copyScheduleWeek).toHaveBeenCalledWith(database, planId, validBody, {
      actorId: admin.id,
      requestId: undefined,
      ipAddress: undefined,
    });
  });

  it.each([
    [SCHEDULE_ERROR_CODES.specialPlanOverlap, 409, "special_plan_overlap"],
    [SCHEDULE_ERROR_CODES.cycleNotOpen, 409, "cycle_not_open"],
    [SCHEDULE_ERROR_CODES.planNotFound, 404, "plan_not_found"],
  ])("maps %s to its status", async (code, status, error) => {
    mocks.copyScheduleWeek.mockRejectedValue(
      new ScheduleServiceError(code, "Rejected."),
    );

    const response = await postCopy(validBody);

    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toEqual({ error });
  });
});
