import { sql, type SQL, type SQLWrapper } from "drizzle-orm";

/**
 * Matches rows of the active operational period: rows without a cycle, and
 * rows of a cycle that is still `OPEN`. Rows of a `CLOSED` cycle stay history.
 */
export function isInActivePeriodSql(cycleId: SQLWrapper): SQL<boolean> {
  return sql<boolean>`(${cycleId} is null or ${cycleId} in (select "id" from "administrative_cycle" where "status" = 'OPEN'))`;
}
