import { describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";

vi.mock("server-only", () => ({}));

import { hourMovement } from "@/db/schema";
import { hourMovements, hoursScreenData } from "@/features/hours/hours-screen.fixtures";
import { applyMovementsToBalances } from "@/features/hours/hours-screen-utils";
import { calculateTutorSelfServiceBalance } from "@/features/tutor-self-service/tutor-self-service-service";

import {
  calculateSignedHourMinutes,
  computeSignedBalanceMinutes,
  deriveHourBalanceState,
  deriveMovementReversalState,
  signedHourMovementMinutesSql,
} from "./hour-balance";

describe("calculateSignedHourMinutes", () => {
  it("returns positive minutes for credits and negative minutes for debits", () => {
    expect(calculateSignedHourMinutes("CREDIT", 90)).toBe(90);
    expect(calculateSignedHourMinutes("DEBIT", 45)).toBe(-45);
    expect(calculateSignedHourMinutes("CREDIT", 0)).toBe(0);
    expect(calculateSignedHourMinutes("DEBIT", 0)).toBe(-0);
  });
});

describe("deriveHourBalanceState", () => {
  it("names positive, zero, and negative balances", () => {
    expect(deriveHourBalanceState(1)).toBe("inFavor");
    expect(deriveHourBalanceState(60)).toBe("inFavor");
    expect(deriveHourBalanceState(0)).toBe("settled");
    expect(deriveHourBalanceState(-0)).toBe("settled");
    expect(deriveHourBalanceState(-1)).toBe("owes");
    expect(deriveHourBalanceState(-90)).toBe("owes");
  });
});

describe("computeSignedBalanceMinutes", () => {
  it("returns zero for an empty list and for self-cancelling reversal pairs", () => {
    expect(computeSignedBalanceMinutes([])).toBe(0);
    expect(
      computeSignedBalanceMinutes([
        { direction: "DEBIT", durationMinutes: 45 },
        { direction: "CREDIT", durationMinutes: 45 },
      ]),
    ).toBe(0);
  });

  it("sums mixed credit and debit movements deterministically", () => {
    expect(
      computeSignedBalanceMinutes([
        { direction: "CREDIT", durationMinutes: 90 },
        { direction: "DEBIT", durationMinutes: 45 },
        { direction: "CREDIT", durationMinutes: 45 },
        { direction: "DEBIT", durationMinutes: 120 },
      ]),
    ).toBe(-30);
  });
});

describe("deriveMovementReversalState", () => {
  it("maps original, reversed, and reversal relationships consistently", () => {
    expect(deriveMovementReversalState(null, null)).toBe("CONFIRMED");
    expect(deriveMovementReversalState(null, "reversal-1")).toBe("REVERSED");
    expect(deriveMovementReversalState("original-1", null)).toBe("REVERSAL");
    expect(deriveMovementReversalState("original-1", "reversal-2")).toBe(
      "REVERSAL",
    );
  });
});

describe("signedHourMovementMinutesSql", () => {
  it("builds a parameterized coalesce sum case expression", () => {
    const query = new PgDialect().sqlToQuery(
      signedHourMovementMinutesSql(
        hourMovement.direction,
        hourMovement.durationMinutes,
      ),
    );

    expect(query.params).toEqual(["CREDIT"]);
    expect(query.sql.replace(/\s+/g, " ")).toBe(
      'coalesce( sum( case when "hour_movement"."direction" = $1 then "hour_movement"."duration_minutes" else -"hour_movement"."duration_minutes" end ), 0 )',
    );
  });
});

describe("shared hour balance consistency", () => {
  it("produces identical balances and states across shared helpers, hours UI utils, and tutor self-service", () => {
    const [baseBalance] = hoursScreenData.balances;
    const [baseMovement] = hourMovements;
    if (baseBalance === undefined || baseMovement === undefined) {
      throw new Error("Expected populated hours fixture entries.");
    }

    const scenarios = [
      {
        name: "reversal pair cancels to zero",
        movements: [
          {
            ...baseMovement,
            id: "mov-1",
            tutor: baseBalance.tutor,
            direction: "DEBIT" as const,
            durationMinutes: 45,
            signedDurationMinutes: calculateSignedHourMinutes("DEBIT", 45),
          },
          {
            ...baseMovement,
            id: "mov-2",
            tutor: baseBalance.tutor,
            direction: "CREDIT" as const,
            durationMinutes: 45,
            signedDurationMinutes: calculateSignedHourMinutes("CREDIT", 45),
          },
        ],
        expectedMinutes: 0,
        expectedState: "settled" as const,
      },
      {
        name: "net negative balance owes hours",
        movements: [
          {
            ...baseMovement,
            id: "mov-3",
            tutor: baseBalance.tutor,
            direction: "CREDIT" as const,
            durationMinutes: 30,
            signedDurationMinutes: calculateSignedHourMinutes("CREDIT", 30),
          },
          {
            ...baseMovement,
            id: "mov-4",
            tutor: baseBalance.tutor,
            direction: "DEBIT" as const,
            durationMinutes: 90,
            signedDurationMinutes: calculateSignedHourMinutes("DEBIT", 90),
          },
        ],
        expectedMinutes: -60,
        expectedState: "owes" as const,
      },
      {
        name: "net positive balance is in favor",
        movements: [
          {
            ...baseMovement,
            id: "mov-5",
            tutor: baseBalance.tutor,
            direction: "CREDIT" as const,
            durationMinutes: 120,
            signedDurationMinutes: calculateSignedHourMinutes("CREDIT", 120),
          },
          {
            ...baseMovement,
            id: "mov-6",
            tutor: baseBalance.tutor,
            direction: "DEBIT" as const,
            durationMinutes: 45,
            signedDurationMinutes: calculateSignedHourMinutes("DEBIT", 45),
          },
        ],
        expectedMinutes: 75,
        expectedState: "inFavor" as const,
      },
    ];

    for (const scenario of scenarios) {
      const zeroBalance = {
        ...baseBalance,
        signedBalanceMinutes: 0,
        state: deriveHourBalanceState(0),
      };
      const sharedMinutes = computeSignedBalanceMinutes(scenario.movements);
      const sharedState = deriveHourBalanceState(sharedMinutes);
      const [hoursBalance] = applyMovementsToBalances(
        [zeroBalance],
        scenario.movements,
      );
      const selfServiceBalance = calculateTutorSelfServiceBalance(
        scenario.movements,
      );

      expect(sharedMinutes, scenario.name).toBe(scenario.expectedMinutes);
      expect(sharedState, scenario.name).toBe(scenario.expectedState);
      expect(hoursBalance?.signedBalanceMinutes, scenario.name).toBe(
        sharedMinutes,
      );
      expect(hoursBalance?.state, scenario.name).toBe(sharedState);
      expect(selfServiceBalance, scenario.name).toEqual({
        signedBalanceMinutes: sharedMinutes,
        state: sharedState,
      });
    }
  });
});
