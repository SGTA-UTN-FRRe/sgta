import { sql, type SQL, type SQLWrapper } from "drizzle-orm";

export type HourMovementDirection = "CREDIT" | "DEBIT";
export type HourBalanceState = "inFavor" | "settled" | "owes";
export type HourMovementReversalState = "CONFIRMED" | "REVERSED" | "REVERSAL";

export function calculateSignedHourMinutes(
  direction: HourMovementDirection,
  durationMinutes: number,
): number {
  return direction === "CREDIT" ? durationMinutes : -durationMinutes;
}

export function deriveHourBalanceState(
  signedBalanceMinutes: number,
): HourBalanceState {
  if (signedBalanceMinutes === 0) {
    return "settled";
  }

  return signedBalanceMinutes > 0 ? "inFavor" : "owes";
}

export function computeSignedBalanceMinutes(
  movements: readonly {
    direction: HourMovementDirection;
    durationMinutes: number;
  }[],
): number {
  return movements.reduce(
    (total, movement) =>
      total +
      calculateSignedHourMinutes(movement.direction, movement.durationMinutes),
    0,
  );
}

export function signedHourMovementMinutesSql(
  directionColumn: SQLWrapper,
  durationMinutesColumn: SQLWrapper,
): SQL {
  return sql`coalesce(
    sum(
      case
        when ${directionColumn} = ${"CREDIT"} then ${durationMinutesColumn}
        else -${durationMinutesColumn}
      end
    ),
    0
  )`;
}

export function deriveMovementReversalState(
  reversalOfMovementId: string | null,
  reversalMovementId: string | null,
): HourMovementReversalState {
  if (reversalOfMovementId !== null) {
    return "REVERSAL";
  }

  return reversalMovementId === null ? "CONFIRMED" : "REVERSED";
}
