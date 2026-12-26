import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getDatabase: vi.fn(),
  requireApiRole: vi.fn(),
  resetHourCredits: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/auth/authorization", () => ({ requireApiRole: mocks.requireApiRole }));
vi.mock("@/db/client", () => ({ getDatabase: mocks.getDatabase }));
vi.mock("@/features/hours/hour-service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/hours/hour-service")>()),
  resetHourCredits: mocks.resetHourCredits,
}));

import { HOUR_ERROR_CODES, HourServiceError } from "@/features/hours/hour-service";

import { POST } from "./route";

const validBody = {
  operationId: "77777777-7777-4777-8777-777777777777",
  categoryId: "33333333-3333-4333-8333-333333333333",
  movementDate: "2027-02-15",
  note: "End of period",
  expectedBalances: [{ tutorId: "22222222-2222-4222-8222-222222222222", minutes: 90 }],
};
const result = { resetTutors: 1, offsetMinutes: 90, movements: [] };

function resetRequest(body: unknown) {
  return new Request("http://localhost/api/admin/hours/credit-resets", {
    method: "POST",
    headers: { "content-type": "application/json", "x-request-id": "reset-1" },
    body: JSON.stringify(body),
  });
}

describe("Admin credit reset route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getDatabase.mockReturnValue({});
    mocks.requireApiRole.mockResolvedValue({ id: "admin-1", role: "ADMIN" });
  });

  it("denies the request before reading its body", async () => {
    mocks.requireApiRole.mockResolvedValue(Response.json({ error: "forbidden" }, { status: 403 }));

    expect((await POST(resetRequest({}))).status).toBe(403);
    expect(mocks.requireApiRole).toHaveBeenCalledWith("ADMIN");
    expect(mocks.resetHourCredits).not.toHaveBeenCalled();
  });

  it("answers a new reset with 201 and a repeated one with 200, in the authenticated context", async () => {
    mocks.resetHourCredits.mockResolvedValueOnce({ ...result, replayed: false });
    const created = await POST(resetRequest(validBody));
    expect(created.status).toBe(201);
    expect(created.headers.get("cache-control")).toBe("no-store");
    await expect(created.json()).resolves.toEqual(result);
    expect(mocks.resetHourCredits).toHaveBeenCalledWith(
      {}, validBody, expect.objectContaining({ actorId: "admin-1", requestId: "reset-1" }),
    );

    mocks.resetHourCredits.mockResolvedValueOnce({ ...result, replayed: true });
    const replay = await POST(resetRequest(validBody));
    expect(replay.status).toBe(200);
    await expect(replay.json()).resolves.toEqual(result);
  });

  it("rejects invalid input and maps changed balances to a conflict", async () => {
    const invalid = await POST(resetRequest({ ...validBody, expectedBalances: [] }));
    expect(invalid.status).toBe(400);
    await expect(invalid.json()).resolves.toMatchObject({ error: "invalid_request" });
    expect(mocks.resetHourCredits).not.toHaveBeenCalled();

    mocks.resetHourCredits.mockRejectedValue(
      new HourServiceError(HOUR_ERROR_CODES.balancesChanged, "private balance detail"),
    );
    const conflict = await POST(resetRequest(validBody));
    expect(conflict.status).toBe(409);
    await expect(conflict.json()).resolves.toEqual({ error: "balances_changed" });
  });
});
