import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { resolveDefaultOperationalDate } from "./schedule-date";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("resolveDefaultOperationalDate", () => {
  it("uses today's Argentina date, including late evening", () => {
    expect(
      resolveDefaultOperationalDate(new Date("2027-04-06T01:30:00.000Z")),
    ).toBe("2027-04-05");
  });

  it("does not clamp dates to any administrative cycle", () => {
    expect(
      resolveDefaultOperationalDate(new Date("2030-01-15T15:00:00.000Z")),
    ).toBe("2030-01-15");
  });

  it("uses the configured server instant when no date is supplied", () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("SGTA_E2E_NOW", "2027-04-06T01:30:00.000Z");

    expect(resolveDefaultOperationalDate()).toBe("2027-04-05");
  });
});
