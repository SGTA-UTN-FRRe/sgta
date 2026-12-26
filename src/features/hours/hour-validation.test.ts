import { describe, expect, it } from "vitest";

import {
  createHourCategoryInputSchema,
  parseRecordBulkHourMovementInput,
  recordBulkHourMovementInputSchema,
  resetHourCreditsInputSchema,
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

  it("accepts a credit reset only with unique Tutors and positive whole balances", () => {
    const [first, second] = [
      "55555555-5555-4555-8555-555555555555", "66666666-6666-4666-8666-666666666666",
    ];
    const reset = {
      operationId,
      categoryId: "77777777-7777-4777-8777-777777777777",
      movementDate: "2027-02-15",
      expectedBalances: [{ tutorId: first, minutes: 120 }, { tutorId: second, minutes: 100_001 }],
    };
    expect(resetHourCreditsInputSchema.parse(reset)).toEqual({ ...reset, note: null });

    const entries = Array.from({ length: 501 }, (_, index) => ({
      tutorId: `55555555-5555-4555-8555-${String(index).padStart(12, "0")}`, minutes: 1,
    }));
    expect(resetHourCreditsInputSchema.safeParse({ ...reset, expectedBalances: entries.slice(1) }).success).toBe(true);
    for (const expectedBalances of [
      [],
      entries,
      [{ tutorId: first, minutes: 60 }, { tutorId: first, minutes: 60 }],
      [{ tutorId: first, minutes: 0 }],
      [{ tutorId: first, minutes: -60 }],
      [{ tutorId: first, minutes: 1.5 }],
      [{ tutorId: first, minutes: "60" }],
      [{ tutorId: first, minutes: 60, name: "Ada" }],
    ]) {
      expect(resetHourCreditsInputSchema.safeParse({ ...reset, expectedBalances }).success).toBe(false);
    }
    expect(resetHourCreditsInputSchema.safeParse({ ...reset, direction: "DEBIT" }).success).toBe(false);
  });
});
