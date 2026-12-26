import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  selectTutorSelfServiceAssignmentsForDate,
  selectTutorSelfServiceEffectivePlan,
} from "@/features/tutor-self-service/tutor-self-service-service";

import {
  getIsoWeekday,
  MultipleActiveSpecialPlansError,
  selectAssignmentsForDate,
  selectEffectiveSchedulePlan,
  sumPlannedMinutesByTutor,
  type EffectiveScheduleAssignmentCandidate,
  type EffectiveSchedulePlanCandidate,
} from "./effective-schedule";

function makePlan(
  overrides: Partial<EffectiveSchedulePlanCandidate> & { id: string },
): EffectiveSchedulePlanCandidate {
  return {
    kind: "REGULAR",
    status: "ACTIVE",
    validFrom: "2027-01-01",
    validTo: "2027-12-31",
    updatedAt: new Date("2027-01-01T12:00:00.000Z"),
    ...overrides,
  };
}

function makeAssignment(
  overrides: Partial<EffectiveScheduleAssignmentCandidate> & {
    id: string;
    planId: string;
  },
): EffectiveScheduleAssignmentCandidate {
  return {
    pattern: "WEEKDAY",
    weekday: 1,
    assignmentDate: null,
    startMinutes: 540,
    ...overrides,
  };
}

describe("getIsoWeekday", () => {
  it("maps Monday through Sunday to ISO weekdays 1..7", () => {
    expect(getIsoWeekday("2027-03-01")).toBe(1);
    expect(getIsoWeekday("2027-03-02")).toBe(2);
    expect(getIsoWeekday("2027-03-03")).toBe(3);
    expect(getIsoWeekday("2027-03-04")).toBe(4);
    expect(getIsoWeekday("2027-03-05")).toBe(5);
    expect(getIsoWeekday("2027-03-06")).toBe(6);
    expect(getIsoWeekday("2027-03-07")).toBe(7);
  });
});

describe("selectEffectiveSchedulePlan", () => {
  it("prefers an active special plan over an active regular plan on matching dates", () => {
    const regular = makePlan({ id: "regular-1" });
    const special = makePlan({
      id: "special-1",
      kind: "SPECIAL",
      validFrom: "2027-04-05",
      validTo: "2027-04-07",
    });

    expect(
      selectEffectiveSchedulePlan([regular, special], "2027-04-05"),
    ).toBe(special);
    expect(
      selectEffectiveSchedulePlan([regular, special], "2027-04-07"),
    ).toBe(special);
    expect(
      selectEffectiveSchedulePlan([regular, special], "2027-04-08"),
    ).toBe(regular);
  });

  it("ignores inactive plans and plans outside the requested date", () => {
    const inactiveSpecial = makePlan({
      id: "special-inactive",
      kind: "SPECIAL",
      status: "INACTIVE",
      validFrom: "2027-04-01",
      validTo: "2027-04-30",
    });
    const inactiveRegular = makePlan({
      id: "regular-inactive",
      status: "INACTIVE",
    });
    const futureRegular = makePlan({
      id: "regular-future",
      validFrom: "2027-05-01",
      validTo: "2027-05-31",
    });

    expect(
      selectEffectiveSchedulePlan(
        [inactiveSpecial, inactiveRegular, futureRegular],
        "2027-04-05",
      ),
    ).toBeNull();
  });

  it("throws MultipleActiveSpecialPlansError with conflicting IDs ordered by validFrom then id", () => {
    const laterStart = makePlan({
      id: "plan-a",
      kind: "SPECIAL",
      validFrom: "2027-04-04",
      validTo: "2027-04-10",
    });
    const earlierStartSecondId = makePlan({
      id: "plan-c",
      kind: "SPECIAL",
      validFrom: "2027-04-01",
      validTo: "2027-04-10",
    });
    const earlierStartFirstId = makePlan({
      id: "plan-b",
      kind: "SPECIAL",
      validFrom: "2027-04-01",
      validTo: "2027-04-10",
    });

    let thrown: unknown;
    try {
      selectEffectiveSchedulePlan(
        [laterStart, earlierStartSecondId, earlierStartFirstId],
        "2027-04-05",
      );
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(MultipleActiveSpecialPlansError);
    expect(
      (thrown as MultipleActiveSpecialPlansError).conflictingPlanIds,
    ).toEqual(["plan-b", "plan-c", "plan-a"]);
  });

  it("breaks ties among active regular plans by updatedAt descending then id ascending", () => {
    const older = makePlan({
      id: "plan-a",
      updatedAt: new Date("2027-01-01T10:00:00.000Z"),
    });
    const newerSecondId = makePlan({
      id: "plan-c",
      updatedAt: new Date("2027-01-02T10:00:00.000Z"),
    });
    const newerFirstId = makePlan({
      id: "plan-b",
      updatedAt: new Date("2027-01-02T10:00:00.000Z"),
    });

    expect(
      selectEffectiveSchedulePlan(
        [older, newerSecondId, newerFirstId],
        "2027-04-05",
      ),
    ).toBe(newerFirstId);
  });
});

describe("selectAssignmentsForDate", () => {
  it("matches weekday and specific-date assignments for the target plan sorted by startMinutes then id", () => {
    const assignments = [
      makeAssignment({
        id: "b-late",
        planId: "plan-1",
        pattern: "WEEKDAY",
        weekday: 1,
        startMinutes: 600,
      }),
      makeAssignment({
        id: "a-late",
        planId: "plan-1",
        pattern: "DATE",
        weekday: null,
        assignmentDate: "2027-04-05",
        startMinutes: 600,
      }),
      makeAssignment({
        id: "early",
        planId: "plan-1",
        pattern: "DATE",
        weekday: null,
        assignmentDate: "2027-04-05",
        startMinutes: 480,
      }),
      makeAssignment({
        id: "other-weekday",
        planId: "plan-1",
        pattern: "WEEKDAY",
        weekday: 2,
        startMinutes: 480,
      }),
      makeAssignment({
        id: "other-date",
        planId: "plan-1",
        pattern: "DATE",
        weekday: null,
        assignmentDate: "2027-04-06",
        startMinutes: 480,
      }),
      makeAssignment({
        id: "other-plan",
        planId: "plan-2",
        pattern: "WEEKDAY",
        weekday: 1,
        startMinutes: 480,
      }),
    ];

    expect(
      selectAssignmentsForDate(assignments, "plan-1", "2027-04-05").map(
        (assignment) => assignment.id,
      ),
    ).toEqual(["early", "a-late", "b-late"]);
  });

  it("matches tutor self-service plan and assignment selection on a shared fixture", () => {
    const sharedPlans = [
      {
        id: "plan-regular",
        cycleId: "cycle-1",
        name: "Regular 2027",
        kind: "REGULAR" as const,
        validFrom: "2027-01-01",
        validTo: "2027-12-31",
        status: "ACTIVE" as const,
        createdAt: new Date("2027-01-01T00:00:00.000Z"),
        updatedAt: new Date("2027-01-02T00:00:00.000Z"),
      },
      {
        id: "plan-special",
        cycleId: "cycle-1",
        name: "Exámenes abril",
        kind: "SPECIAL" as const,
        validFrom: "2027-04-05",
        validTo: "2027-04-09",
        status: "ACTIVE" as const,
        createdAt: new Date("2027-03-01T00:00:00.000Z"),
        updatedAt: new Date("2027-03-02T00:00:00.000Z"),
      },
    ];
    const sharedAssignments = [
      {
        id: "assignment-weekday",
        planId: "plan-special",
        pattern: "WEEKDAY" as const,
        weekday: 1,
        assignmentDate: null,
        startMinutes: 660,
        endMinutes: 720,
        kind: "DUTY" as const,
        modality: "VIRTUAL" as const,
      },
      {
        id: "assignment-date",
        planId: "plan-special",
        pattern: "DATE" as const,
        weekday: null,
        assignmentDate: "2027-04-05",
        startMinutes: 540,
        endMinutes: 600,
        kind: "RECOVERY" as const,
        modality: "IN_PERSON" as const,
      },
      {
        id: "assignment-regular",
        planId: "plan-regular",
        pattern: "WEEKDAY" as const,
        weekday: 1,
        assignmentDate: null,
        startMinutes: 480,
        endMinutes: 540,
        kind: "DUTY" as const,
        modality: "IN_PERSON" as const,
      },
    ];

    for (const date of ["2027-04-05", "2027-04-12", "2026-12-31"]) {
      const sharedPlan = selectEffectiveSchedulePlan(sharedPlans, date);
      const selfServicePlan = selectTutorSelfServiceEffectivePlan(
        sharedPlans,
        date,
      );

      expect(selfServicePlan).toBe(sharedPlan);

      const sharedDayAssignments =
        sharedPlan === null
          ? []
          : selectAssignmentsForDate(sharedAssignments, sharedPlan.id, date);
      const selfServiceDayAssignments =
        selectTutorSelfServiceAssignmentsForDate(
          sharedAssignments,
          selfServicePlan,
          date,
        );

      expect(selfServiceDayAssignments).toEqual(sharedDayAssignments);
    }
  });
});

describe("sumPlannedMinutesByTutor", () => {
  const weekStart = "2027-04-05";
  const duty = (id: string, planId: string, tutorId: string, minutes: number, day: number | string) => ({
    ...makeAssignment({
      id,
      planId,
      ...(typeof day === "string"
        ? { pattern: "DATE" as const, weekday: null, assignmentDate: day }
        : { weekday: day }),
    }),
    tutorId,
    endMinutes: 540 + minutes,
  });

  it("uses the special plan on its days and the regular plan on the rest, from Monday to Sunday", () => {
    const plans = [
      makePlan({ id: "regular" }),
      makePlan({ id: "special", kind: "SPECIAL", validFrom: "2027-04-07", validTo: "2027-04-08" }),
    ];
    const duties = [
      duty("monday", "regular", "ada", 120, 1),
      duty("replaced", "regular", "ada", 240, 3),
      duty("sunday", "regular", "ada", 60, 7),
      duty("special-date", "special", "ada", 30, "2027-04-07"),
      duty("special-outside", "special", "ada", 90, "2027-04-09"),
      duty("previous-sunday", "regular", "ada", 90, "2027-04-04"),
      duty("next-monday", "regular", "ada", 90, "2027-04-12"),
      duty("other-tutor", "special", "grace", 45, 4),
      duty("only-replaced", "regular", "hedy", 45, 4),
    ];

    expect(sumPlannedMinutesByTutor(plans, duties, weekStart)).toEqual(
      new Map([["ada", 210], ["grace", 45]]),
    );
  });

  it("counts nothing without an effective plan and rejects an ambiguous week", () => {
    const duties = [duty("monday", "special-1", "ada", 120, 1)];
    expect(sumPlannedMinutesByTutor([], duties, weekStart)).toEqual(new Map());

    const overlapping = ["special-1", "special-2"].map((id) => makePlan({ id, kind: "SPECIAL" }));
    expect(() => sumPlannedMinutesByTutor(overlapping, duties, weekStart)).toThrow(MultipleActiveSpecialPlansError);
  });
});
