import { describe, expect, it } from "vitest";

import {
  assignmentWindowsOverlap,
  copyScheduleWeekInputSchema,
  createScheduleAssignmentInputSchema,
  createSchedulePlanInputSchema,
  getIsoWeekday,
} from "./schedule-validation";

describe("schedule validation", () => {
  it("rejects invalid calendar dates, reversed validity, and unknown keys", () => {
    expect(() =>
      createSchedulePlanInputSchema.parse({
        name: "Regular",
        kind: "REGULAR",
        validFrom: "2027-02-30",
        validTo: "2027-03-01",
      }),
    ).toThrow();

    expect(() =>
      createSchedulePlanInputSchema.parse({
        name: "Special",
        kind: "SPECIAL",
        validFrom: "2027-03-10",
        validTo: "2027-03-01",
      }),
    ).toThrow();

    expect(() =>
      createSchedulePlanInputSchema.parse({
        name: "Regular",
        kind: "REGULAR",
        validFrom: "2027-03-01",
        validTo: "2027-03-10",
        unexpected: true,
      }),
    ).toThrow();
  });

  it("creates plans without a cycle and rejects a supplied cycle", () => {
    const plan = {
      name: "Regular",
      kind: "REGULAR",
      validFrom: "2027-03-01",
      validTo: "2027-07-31",
    } as const;

    expect(createSchedulePlanInputSchema.parse(plan)).toEqual({
      ...plan,
      status: "ACTIVE",
    });
    expect(() =>
      createSchedulePlanInputSchema.parse({
        ...plan,
        cycleId: "11111111-1111-4111-8111-111111111111",
      }),
    ).toThrow();
  });

  it("accepts a week copy that starts on a Monday", () => {
    expect(
      copyScheduleWeekInputSchema.parse({
        name: "  Semana del 08/03/2027 ",
        weekStart: "2027-03-08",
      }),
    ).toEqual({ name: "Semana del 08/03/2027", weekStart: "2027-03-08" });
  });

  it.each([
    ["a Sunday", { name: "Week", weekStart: "2027-03-07" }],
    ["a Tuesday", { name: "Week", weekStart: "2027-03-09" }],
    ["an invalid date", { name: "Week", weekStart: "2027-02-30" }],
    ["a missing week", { name: "Week" }],
    ["a blank name", { name: "  ", weekStart: "2027-03-08" }],
    ["an unknown key", { name: "Week", weekStart: "2027-03-08", kind: "REGULAR" }],
  ])("rejects a week copy with %s", (_case, input) => {
    expect(copyScheduleWeekInputSchema.safeParse(input).success).toBe(false);
  });

  it("requires one assignment date pattern and a positive time interval", () => {
    const common = {
      planId: "11111111-1111-4111-8111-111111111111",
      tutorId: "22222222-2222-4222-8222-222222222222",
      startMinutes: 480,
      endMinutes: 600,
    };

    expect(() =>
      createScheduleAssignmentInputSchema.parse({
        ...common,
        pattern: "WEEKDAY",
        weekday: 1,
        assignmentDate: "2027-03-01",
      }),
    ).toThrow();
    expect(() =>
      createScheduleAssignmentInputSchema.parse({
        ...common,
        pattern: "DATE",
        assignmentDate: "2027-03-01",
        startMinutes: 600,
        endMinutes: 600,
      }),
    ).toThrow();
  });

  it("calculates ISO weekdays and modeled recurrence overlap", () => {
    expect(getIsoWeekday("2027-03-01")).toBe(1);
    expect(getIsoWeekday("2027-03-07")).toBe(7);

    const mondayMorning = {
      pattern: "WEEKDAY" as const,
      weekday: 1,
      assignmentDate: null,
      startMinutes: 480,
      endMinutes: 600,
    };
    const mondayMidday = {
      ...mondayMorning,
      startMinutes: 540,
      endMinutes: 660,
    };
    const mondayEvening = {
      ...mondayMorning,
      startMinutes: 600,
      endMinutes: 660,
    };
    const dateAssignment = {
      pattern: "DATE" as const,
      weekday: null,
      assignmentDate: "2027-03-01",
      startMinutes: 500,
      endMinutes: 520,
    };

    expect(
      assignmentWindowsOverlap(
        mondayMorning,
        mondayMidday,
        "2027-03-01",
        "2027-03-31",
      ),
    ).toBe(true);
    expect(
      assignmentWindowsOverlap(
        mondayMorning,
        mondayEvening,
        "2027-03-01",
        "2027-03-31",
      ),
    ).toBe(false);
    expect(
      assignmentWindowsOverlap(
        mondayMorning,
        dateAssignment,
        "2027-03-01",
        "2027-03-31",
      ),
    ).toBe(true);
  });

  it("keeps date-only weekday validation stable across host time zones", () => {
    const previousTimeZone = process.env.TZ;
    const weekdayAssignment = {
      pattern: "WEEKDAY" as const,
      weekday: 5,
      assignmentDate: null,
      startMinutes: 600,
      endMinutes: 660,
    };
    const dateAssignment = {
      pattern: "DATE" as const,
      weekday: null,
      assignmentDate: "2027-01-08",
      startMinutes: 630,
      endMinutes: 690,
    };

    try {
      process.env.TZ = "America/Los_Angeles";
      const losAngelesWeekday = getIsoWeekday("2027-01-08");
      const losAngelesOverlap = assignmentWindowsOverlap(
        weekdayAssignment,
        dateAssignment,
        "2027-01-01",
        "2027-01-10",
      );

      process.env.TZ = "Pacific/Kiritimati";
      expect(getIsoWeekday("2027-01-08")).toBe(losAngelesWeekday);
      expect(
        assignmentWindowsOverlap(
          weekdayAssignment,
          dateAssignment,
          "2027-01-01",
          "2027-01-10",
        ),
      ).toBe(losAngelesOverlap);
      expect(losAngelesWeekday).toBe(5);
      expect(losAngelesOverlap).toBe(true);
    } finally {
      if (previousTimeZone === undefined) {
        delete process.env.TZ;
      } else {
        process.env.TZ = previousTimeZone;
      }
    }
  });
});
