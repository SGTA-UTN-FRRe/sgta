import { describe, expect, it } from "vitest";

import {
  createHourCategoryInputSchema,
  parseRecordBulkHourMovementInput,
  recordBulkHourMovementInputSchema,
} from "./hour-validation";

const cycleId = "11111111-1111-4111-8111-111111111111";
const categoryId = "22222222-2222-4222-8222-222222222222";
const tutorId = "33333333-3333-4333-8333-333333333333";
const operationId = "44444444-4444-4444-8444-444444444444";

describe("hour validation", () => {
  it("converts hour and minute parts to a positive minute duration", () => {
    const parsed = parseRecordBulkHourMovementInput({
      operationId,
      tutorIds: [tutorId],
      categoryId,
      direction: "CREDIT",
      duration: { hours: "1", minutes: "15" },
      movementDate: "2027-02-15",
      note: " Weekly coordination ",
    });

    expect(parsed.duration).toBe(75);
    expect(parsed.note).toBe("Weekly coordination");
  });

  it("rejects zero duration, duplicate tutors, invalid dates, and unknown fields", () => {
    expect(() =>
      recordBulkHourMovementInputSchema.parse({
        operationId,
        tutorIds: [tutorId, tutorId],
        categoryId,
        direction: "CREDIT",
        duration: { hours: 0, minutes: 0 },
        movementDate: "2027-02-30",
        unexpected: true,
      }),
    ).toThrow();
  });

  it("records new movements without a cycle and rejects a supplied one", () => {
    const movement = {
      operationId,
      tutorIds: [tutorId],
      categoryId,
      direction: "CREDIT",
      duration: { hours: 1, minutes: 0 },
      movementDate: "2030-01-15",
    } as const;

    expect(parseRecordBulkHourMovementInput(movement).movementDate).toBe("2030-01-15");
    expect(() =>
      recordBulkHourMovementInputSchema.parse({ ...movement, cycleId }),
    ).toThrow();
  });

  it("requires the identifier of the submission", () => {
    const movement = {
      tutorIds: [tutorId], categoryId, direction: "CREDIT", duration: 60, movementDate: "2030-01-15",
    };

    for (const invalid of [movement, { ...movement, operationId: "retry-1" }]) {
      expect(recordBulkHourMovementInputSchema.safeParse(invalid).error?.issues).toEqual([
        expect.objectContaining({ path: ["operationId"] }),
      ]);
    }
  });

  it("takes only a name for a category", () => {
    expect(createHourCategoryInputSchema.parse({ name: " Recovery " })).toEqual({ name: "Recovery" });

    expect(() =>
      createHourCategoryInputSchema.parse({
        name: "Recovery",
        activityKind: "RECOVERY",
      }),
    ).toThrow();
  });
});
