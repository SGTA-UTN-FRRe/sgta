import { describe, expect, it, vi } from "vitest";

import type { Database } from "@/db/client-core";

vi.mock("server-only", () => ({}));

import { listAdministrativeCycles } from "./cycle-service";

const openCycle = {
  id: "cycle-1",
  name: "Ciclo 2027",
  startDate: "2027-01-01",
  endDate: "2027-12-31",
  status: "OPEN" as const,
  createdAt: new Date("2027-01-01T00:00:00.000Z"),
  updatedAt: new Date("2027-01-01T00:00:00.000Z"),
};

const closedCycle = {
  id: "cycle-0",
  name: "Ciclo 2026",
  startDate: "2026-01-01",
  endDate: "2026-12-31",
  status: "CLOSED" as const,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-09-16T12:00:00.000Z"),
};

function asDatabase(value: unknown) {
  return value as Database;
}

describe("AdministrativeCycle read-only service", () => {
  it("returns ordered historical cycles as safe records", async () => {
    const selectOrderBy = vi.fn().mockResolvedValue([openCycle, closedCycle]);
    const selectFrom = vi.fn().mockReturnValue({ orderBy: selectOrderBy });
    const select = vi.fn().mockReturnValue({ from: selectFrom });
    const database = asDatabase({ select });

    await expect(listAdministrativeCycles(database)).resolves.toEqual([
      {
        ...openCycle,
        createdAt: openCycle.createdAt.toISOString(),
        updatedAt: openCycle.updatedAt.toISOString(),
      },
      {
        ...closedCycle,
        createdAt: closedCycle.createdAt.toISOString(),
        updatedAt: closedCycle.updatedAt.toISOString(),
      },
    ]);
    expect(selectOrderBy).toHaveBeenCalledTimes(1);
  });
});
