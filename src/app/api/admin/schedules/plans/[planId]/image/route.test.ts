import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getDatabase: vi.fn(),
  getSchedulePlanForWeek: vi.fn(),
  renderScheduleWeekImage: vi.fn(),
  requireApiRole: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/auth/authorization", () => ({
  requireApiRole: mocks.requireApiRole,
}));
vi.mock("@/db/client", () => ({ getDatabase: mocks.getDatabase }));
vi.mock("@/features/schedules/schedule-week-image", () => ({
  renderScheduleWeekImage: mocks.renderScheduleWeekImage,
}));
vi.mock("@/features/schedules/schedule-service", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/features/schedules/schedule-service")
  >();

  return { ...actual, getSchedulePlanForWeek: mocks.getSchedulePlanForWeek };
});

import {
  SCHEDULE_ERROR_CODES,
  ScheduleServiceError,
} from "@/features/schedules/schedule-service";

import { GET } from "./route";

const admin = {
  id: "admin-1",
  name: "Admin",
  email: "admin@example.com",
  role: "ADMIN" as const,
};
const planId = "11111111-1111-4111-8111-111111111111";
const planWeek = {
  plan: { id: planId, validFrom: "2027-03-08", validTo: "2027-03-14" },
  assignments: [],
};

function getImage(query = "?week=2027-03-08", requestedPlanId = planId) {
  return GET(
    new Request(
      `http://localhost/api/admin/schedules/plans/${requestedPlanId}/image${query}`,
    ),
    { params: Promise.resolve({ planId: requestedPlanId }) },
  );
}

describe("Admin schedule week image route", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getDatabase.mockReturnValue({});
    mocks.requireApiRole.mockResolvedValue(admin);
    mocks.getSchedulePlanForWeek.mockResolvedValue(planWeek);
    mocks.renderScheduleWeekImage.mockResolvedValue(new Uint8Array([1, 2, 3]).buffer);
  });

  it.each([
    ["anonymous", 401, "unauthorized"],
    ["Tutor", 403, "forbidden"],
  ])("denies %s requests before any database work", async (_role, status, error) => {
    mocks.requireApiRole.mockResolvedValue(Response.json({ error }, { status }));

    const response = await getImage();

    expect(response.status).toBe(status);
    expect(mocks.requireApiRole).toHaveBeenCalledWith("ADMIN");
    expect(mocks.getDatabase).not.toHaveBeenCalled();
  });

  it.each([
    ["a missing week", "", planId],
    ["a week that does not start on a Monday", "?week=2027-03-09", planId],
    ["an impossible date", "?week=2027-02-30", planId],
    ["a repeated week", "?week=2027-03-08&week=2027-03-15", planId],
    ["an unknown parameter", "?week=2027-03-08&career=ISI", planId],
    ["an invalid plan identifier", "?week=2027-03-08", "not-a-uuid"],
  ])("rejects %s before any database work", async (_case, query, requestedPlanId) => {
    const response = await getImage(query, requestedPlanId);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: "invalid_request" });
    expect(mocks.getDatabase).not.toHaveBeenCalled();
  });

  it("returns an uncached PNG named after the week", async () => {
    const response = await getImage();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-disposition")).toBe(
      'inline; filename="horario-2027-03-08.png"',
    );
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });

  it("accepts the marker that makes each preview URL unique", async () => {
    const response = await getImage("?week=2027-03-08&request=k3v9x2");

    expect(response.status).toBe(200);
  });

  it.each([
    [SCHEDULE_ERROR_CODES.validationError, 400, "invalid_request"],
    [SCHEDULE_ERROR_CODES.planNotFound, 404, "plan_not_found"],
  ])("maps %s to its status", async (code, status, error) => {
    mocks.getSchedulePlanForWeek.mockRejectedValue(new ScheduleServiceError(code, "Rejected."));

    const response = await getImage();

    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toEqual({ error });
  });

  it("answers with an error instead of a broken image when rendering fails", async () => {
    mocks.renderScheduleWeekImage.mockRejectedValue(new Error("render failed"));

    const response = await getImage();

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ error: "internal_server_error" });
  });
});
