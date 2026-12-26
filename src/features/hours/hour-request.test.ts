import { afterEach, describe, expect, it, vi } from "vitest";

import { getRejectionCode, HourRequestError, requestJson } from "./hour-request";

const fetchMock = vi.fn();

vi.stubGlobal("fetch", fetchMock);

describe("requestJson", () => {
  afterEach(() => fetchMock.mockReset());

  it("returns the body of a readable success and sends JSON headers", async () => {
    fetchMock.mockResolvedValue(Response.json({ movements: [] }, { status: 201 }));

    await expect(requestJson("/api/admin/hours/movements", { method: "POST" })).resolves.toEqual({ movements: [] });
    expect(fetchMock).toHaveBeenCalledWith("/api/admin/hours/movements", {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
    });
  });

  it("reports the code of a 4xx as a rejection", async () => {
    fetchMock.mockResolvedValue(Response.json({ error: "inactive_tutor" }, { status: 409 }));

    const error = await requestJson("/api/admin/hours").catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(HourRequestError);
    expect(getRejectionCode(error)).toBe("inactive_tutor");
  });

  it.each([
    ["a request that never answered", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["a 500 with a code", async () => Response.json({ error: "internal_server_error" }, { status: 500 })],
    ["a 502 with HTML", async () => new Response("<h1>Bad gateway</h1>", { status: 502 })],
    ["a 4xx without a code", async () => Response.json({ message: "Blocked" }, { status: 403 })],
    ["a 4xx with HTML", async () => new Response("<h1>Blocked</h1>", { status: 403 })],
    ["a 201 with an unreadable body", async () => new Response("{\"movements\":", { status: 201 })],
    ["a 201 without a body", async () => new Response(null, { status: 201 })],
  ])("leaves the outcome unknown after %s", async (_, respond) => {
    fetchMock.mockImplementation(respond);

    const error = await requestJson("/api/admin/hours/movements").catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(HourRequestError);
    expect(getRejectionCode(error)).toBeNull();
  });
});
