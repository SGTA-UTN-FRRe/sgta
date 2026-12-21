import { describe, expect, it } from "vitest";
import type { AdminOverviewReadModel } from "./admin-overview-service";
import { buildAdminOverviewViewModel } from "./attention";

const model = {
  currentDate: "2026-09-16",
  negativeBalances: { status: "ready", value: 2 },
  upcomingDuties: { status: "ready", value: [{ id: "duty", date: "2026-09-16", dayLabel: "Hoy", time: "08:00 — 10:00", tutor: "Example Tutor", modality: "Presencial" }] },
} satisfies AdminOverviewReadModel;

describe("Admin overview view model", () => {
  it("keeps counts and their existing destinations with duty context", () => {
    const { data, state } = buildAdminOverviewViewModel(model);
    expect(state).toBe("default");
    expect(data.attention.map(({ count, href }) => ({ count, href }))).toEqual([
      { count: 2, href: "/admin/hours" },
    ]);
    expect(data.currentDate).toBe(model.currentDate);
    expect(data.upcomingDuties).toEqual(model.upcomingDuties.value);
  });

  it("shows empty attention while preserving available duties", () => {
    const { data, state } = buildAdminOverviewViewModel({ ...model, negativeBalances: { status: "ready", value: 0 } });
    expect(state).toBe("empty");
    expect(data.attention).toEqual([]);
    expect(data.upcomingDuties).toEqual(model.upcomingDuties.value);
  });

  it("keeps upcoming duties available when the balance read fails", () => {
    const { data, state } = buildAdminOverviewViewModel({ ...model, negativeBalances: { status: "error" } });
    expect(state).toBe("default");
    expect(data.attention).toEqual([]);
    expect(data.attentionFailures?.map(({ actionHref }) => actionHref)).toEqual(["/admin/hours"]);
    expect(data.upcomingFailure).toBeNull();
    expect(data.upcomingDuties).toEqual(model.upcomingDuties.value);
  });

  it("keeps balance attention available when the duty read fails", () => {
    const { data, state } = buildAdminOverviewViewModel({ ...model, upcomingDuties: { status: "error" } });
    expect(state).toBe("default");
    expect(data.attention).toHaveLength(1);
    expect(data.attentionFailures).toEqual([]);
    expect(data.upcomingFailure?.actionHref).toBe("/admin/schedules?date=2026-09-16");
    expect(data.upcomingDuties).toEqual([]);
  });
});
