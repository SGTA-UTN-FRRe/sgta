import { describe, expect, it } from "vitest";

import type { SafeScheduleAssignment, SafeSchedulePlan } from "./schedule-service";
import { buildScheduleWeekImageModel } from "./schedule-week-image-model";

const weekStart = "2027-03-08";
const plan: SafeSchedulePlan = {
  createdAt: "2027-01-01T12:00:00.000Z",
  cycleId: null,
  id: "22222222-2222-4222-8222-222222222222",
  kind: "SPECIAL",
  name: "Semana del 08/03/2027",
  status: "ACTIVE",
  updatedAt: "2027-01-01T12:00:00.000Z",
  validFrom: "2027-03-08",
  validTo: "2027-03-14",
};

let sequence = 0;

function assignment(overrides: Partial<SafeScheduleAssignment> = {}): SafeScheduleAssignment {
  sequence += 1;
  return {
    assignmentDate: null,
    careerColor: "BLUE",
    careerName: "Ingeniería en Sistemas de Información",
    createdAt: "2027-01-01T12:00:00.000Z",
    endMinutes: 600,
    id: `assignment-${sequence}`,
    kind: "DUTY",
    modality: "IN_PERSON",
    pattern: "WEEKDAY",
    planId: plan.id,
    startMinutes: 480,
    status: "ACTIVE",
    tutorDisplayName: `Tutor ${sequence}`,
    tutorId: `tutor-${sequence}`,
    tutorName: `Apellido, Tutor ${sequence}`,
    updatedAt: "2027-01-01T12:00:00.000Z",
    weekday: 1,
    ...overrides,
  };
}

describe("schedule week image model", () => {
  it("contains only the approved fields", () => {
    const model = buildScheduleWeekImageModel(
      plan,
      [
        assignment({
          kind: "RECOVERY",
          modality: "VIRTUAL",
          tutorDisplayName: "Ani",
          tutorName: "Pereyra, Ana",
        }),
      ],
      weekStart,
    );

    expect(model).toEqual({
      title: "Horario de Tutorías",
      period: "Semana del 08/03/2027 al 12/03/2027",
      days: [
        {
          heading: "LUN 08/03",
          timeRanges: [
            {
              time: "08:00–10:00",
              blocks: [{ displayName: "Ani", careerColor: "BLUE", detail: "ISI · Virtual" }],
            },
          ],
        },
        { heading: "MAR 09/03", timeRanges: [] },
        { heading: "MIÉ 10/03", timeRanges: [] },
        { heading: "JUE 11/03", timeRanges: [] },
        { heading: "VIE 12/03", timeRanges: [] },
      ],
    });
  });

  it("groups a day by time range and orders each group by display name", () => {
    const { days } = buildScheduleWeekImageModel(
      plan,
      [
        assignment({ startMinutes: 480, endMinutes: 720, tutorDisplayName: "Bruno" }),
        assignment({ startMinutes: 600, endMinutes: 720, tutorDisplayName: "Carla" }),
        assignment({ tutorDisplayName: "Zoe" }),
        assignment({ tutorDisplayName: "Álvaro" }),
        assignment({ tutorDisplayName: "Beto" }),
      ],
      weekStart,
    );

    expect(
      days[0]!.timeRanges.map(({ blocks, time }) => [time, blocks.map((block) => block.displayName)]),
    ).toEqual([
      ["08:00–10:00", ["Álvaro", "Beto", "Zoe"]],
      ["08:00–12:00", ["Bruno"]],
      ["10:00–12:00", ["Carla"]],
    ]);
  });

  it("adds only the weekend days that have assignments", () => {
    const saturday = buildScheduleWeekImageModel(plan, [assignment({ weekday: 6 })], weekStart);
    const sunday = buildScheduleWeekImageModel(
      plan,
      [assignment({ pattern: "DATE", weekday: null, assignmentDate: "2027-03-14" })],
      weekStart,
    );

    expect(saturday.days.map((day) => day.heading).slice(5)).toEqual(["SÁB 13/03"]);
    expect(saturday.period).toBe("Semana del 08/03/2027 al 13/03/2027");
    expect(sunday.days.map((day) => day.heading).slice(5)).toEqual(["DOM 14/03"]);
  });

  it("leaves out other weeks' dates and the days outside the plan validity", () => {
    const { days } = buildScheduleWeekImageModel(
      { ...plan, validFrom: "2027-03-09" },
      [
        assignment({ weekday: 1 }),
        assignment({ weekday: 2, tutorDisplayName: "Dentro" }),
        assignment({ pattern: "DATE", weekday: null, assignmentDate: "2027-03-17" }),
      ],
      weekStart,
    );

    expect(
      days.map((day) => day.timeRanges.flatMap(({ blocks }) => blocks.map((block) => block.displayName))),
    ).toEqual([[], ["Dentro"], [], [], []]);
  });

  it("tells apart Tutors who share a display name, as the calendar does", () => {
    const { days } = buildScheduleWeekImageModel(
      plan,
      [
        assignment({ tutorDisplayName: "Ana", tutorName: "Pereyra, Ana" }),
        assignment({ tutorDisplayName: "Ana", tutorName: "Gómez, Ana", weekday: 2 }),
      ],
      weekStart,
    );

    expect(days[0]!.timeRanges[0]!.blocks[0]!.displayName).toBe("Ana P.");
    expect(days[1]!.timeRanges[0]!.blocks[0]!.displayName).toBe("Ana G.");
  });
});
