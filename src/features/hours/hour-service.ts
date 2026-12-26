import "server-only";

import { createHash } from "node:crypto";

import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  sql,
  type SQL,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";

import { isInActivePeriodSql } from "@/db/active-period";
import { recordAuditEvent } from "@/db/audit-core";
import type { Database } from "@/db/client-core";
import { addCalendarDays } from "@/shared/argentina-business-time";
import { getIsoWeekday, sumPlannedMinutesByTutor } from "@/shared/effective-schedule";
import { formatTutorName } from "@/shared/tutor-name";
import {
  calculateSignedHourMinutes,
  deriveHourBalanceState,
  deriveMovementReversalState,
  signedHourMovementMinutesSql,
  type HourBalanceState,
} from "@/shared/hour-balance";
import {
  activity,
  administrativeCycle,
  career,
  hourCategory,
  hourMovement,
  hourOperation,
  scheduleAssignment,
  schedulePlan,
  tutor,
  tutorCycleMembership,
  user,
  type ActivityKind,
  type AdministrativeCycleStatus,
  type HourMovementDirection,
  type HourOperationKind,
  type RecordStatus,
} from "@/db/schema";

import {
  hourCategoryStatusSchema,
  parseCreateHourCategoryInput,
  parseHourCategoryStatusTransitionInput,
  parseHourId,
  parseHourMovementHistoryInput,
  parseRecordBulkHourMovementInput,
  parseResetHourCreditsInput,
  parseUpdateHourCategoryInput,
  normalizeHourCategoryName,
  type ParsedHourMovementHistoryInput,
  type ParsedRecordBulkHourMovementInput,
  type ParsedResetHourCreditsInput,
} from "./hour-validation";

const movementActor = alias(user, "hour_movement_actor");
const activityActor = alias(user, "hour_activity_actor");

export const HOUR_ERROR_CODES = {
  validationError: "validation_error",
  queryFailed: "query_failed",
  transactionFailed: "transaction_failed",
  actorRequired: "actor_required",
  actorNotFound: "actor_not_found",
  cycleNotFound: "cycle_not_found",
  cycleNotOpen: "cycle_not_open",
  tutorNotFound: "tutor_not_found",
  inactiveTutor: "inactive_tutor",
  categoryNotFound: "category_not_found",
  inactiveCategory: "inactive_category",
  duplicateCategoryName: "duplicate_category_name",
  statusAlreadySet: "status_already_set",
  movementNotFound: "movement_not_found",
  movementAlreadyReversed: "movement_already_reversed",
  reversalTargetInvalid: "reversal_target_invalid",
  operationConflict: "operation_conflict",
  balancesChanged: "balances_changed",
  creditAlreadyReset: "credit_already_reset",
} as const;

export type HourServiceErrorCode =
  (typeof HOUR_ERROR_CODES)[keyof typeof HOUR_ERROR_CODES];

export type HourValidationIssue = {
  code: string;
  path: Array<string | number>;
  message: string;
};

export type HourServiceErrorDetails = Record<
  string,
  string | number | null | string[]
>;

export class HourServiceError extends Error {
  readonly code: HourServiceErrorCode;
  readonly details?: HourServiceErrorDetails;
  readonly issues?: HourValidationIssue[];

  constructor(
    code: HourServiceErrorCode,
    message: string,
    options: {
      details?: HourServiceErrorDetails;
      issues?: HourValidationIssue[];
    } = {},
  ) {
    super(message);
    this.name = "HourServiceError";
    this.code = code;
    this.details = options.details;
    this.issues = options.issues;
  }
}

export type HourMutationContext = {
  actorId?: string | null;
  requestId?: string | null;
  ipAddress?: string | null;
};

/**
 * The period an hour read covers. `active` is the operational period: movements
 * without a cycle plus those of a still-open cycle. `cycle` reads one cycle's
 * own history, which is how a closed cycle stays consultable.
 */
export type HourPeriodScope =
  | { kind: "active" }
  | { kind: "cycle"; cycleId: string };

export type SafeHourCycle = {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  status: AdministrativeCycleStatus;
};

export type SafeHourCategory = {
  id: string;
  name: string;
  status: RecordStatus;
  createdAt: string;
  updatedAt: string;
};

export type SafeHourCategoryReference = Pick<
  SafeHourCategory,
  "id" | "name" | "status"
>;

export type SafeHourTutor = {
  id: string;
  formalName: string;
  careerName: string;
  status: RecordStatus;
};

export type SafeHourBalance = {
  tutor: SafeHourTutor;
  signedBalanceMinutes: number;
  state: HourBalanceState;
  /** Distinct categories of the Tutor's movements in the period. */
  categoryIds: string[];
};

export type SafeHourActivityOrigin = {
  id: string;
  kind: ActivityKind;
  activityDate: string;
  durationMinutes: number;
  note: string | null;
  actor: {
    id: string;
    displayName: string;
  };
  createdAt: string;
};

export type SafeHourMovement = {
  id: string;
  tutor: SafeHourTutor;
  category: SafeHourCategoryReference;
  /** `null` for movements of the active period that carry no cycle. */
  cycle: SafeHourCycle | null;
  direction: HourMovementDirection;
  durationMinutes: number;
  signedDurationMinutes: number;
  movementDate: string;
  note: string | null;
  actor: {
    id: string;
    displayName: string;
  };
  origin: SafeHourActivityOrigin | null;
  /** The movement, or the one it reverses, was created by a credit reset. */
  isCreditReset: boolean;
  reversalOfMovementId: string | null;
  reversalMovementId: string | null;
  reversalState: "CONFIRMED" | "REVERSED" | "REVERSAL";
  createdAt: string;
};

export type SafeHourMovementFilterOptions = {
  tutors: Pick<SafeHourTutor, "id" | "formalName">[];
  categories: Pick<SafeHourCategoryReference, "id" | "name">[];
};

export type SafeHourMovementPage = {
  movements: SafeHourMovement[];
  /** Every movement that matches the filters, regardless of the cursor. */
  total: number;
  /** Last returned movement, or `null` when no older one matches. */
  nextCursor: string | null;
  /** Tutors and categories with movements in the period, regardless of the other filters. */
  filterOptions: SafeHourMovementFilterOptions;
};

export type SafeHourBulkMovementResult = {
  movements: SafeHourMovement[];
};

/** `replayed` is true when an earlier request already stored the same submission. */
export type HourBulkMovementOutcome = SafeHourBulkMovementResult & { replayed: boolean };

export type SafeHourCreditResetResult = {
  resetTutors: number;
  offsetMinutes: number;
  movements: SafeHourMovement[];
};

export type HourCreditResetOutcome = SafeHourCreditResetResult & { replayed: boolean };

export type SafeHourReversalResult = {
  original: SafeHourMovement;
  reversal: SafeHourMovement;
};

export type SafeHourWorkspaceBalance = SafeHourBalance & {
  /** Planned office time against the weekly obligation; it never changes the balance. */
  weeklyLoad: {
    /** `null` when the schedule could not be read or resolved. */
    plannedMinutes: number | null;
    requiredMinutes: number | null;
  };
};

export type SafeHourWorkspace = {
  balances: SafeHourWorkspaceBalance[];
  /** Monday of the week that `weeklyLoad` compares. */
  weekStart: string;
  eligibleTutors: SafeHourTutor[];
  categories: SafeHourCategory[];
};

type SelectDatabase = Pick<Database, "select">;
export type HourMutationDatabase = Pick<
  Database,
  "select" | "insert" | "update" | "execute"
>;
type MutationDatabase = HourMutationDatabase;

type HourCycleRow = {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  status: AdministrativeCycleStatus;
};

type HourCategoryRow = {
  id: string;
  name: string;
  status: RecordStatus;
  createdAt: Date;
  updatedAt: Date;
};

type HourMovementRow = {
  id: string;
  tutorId: string;
  tutorFirstName: string;
  tutorLastName: string | null;
  tutorStatus: RecordStatus;
  careerName: string;
  categoryId: string;
  categoryName: string;
  categoryStatus: RecordStatus;
  cycleId: string | null;
  cycleName: string | null;
  cycleStartDate: string | null;
  cycleEndDate: string | null;
  cycleStatus: AdministrativeCycleStatus | null;
  direction: HourMovementDirection;
  durationMinutes: number;
  movementDate: string;
  note: string | null;
  activityId: string | null;
  activityKind: ActivityKind | null;
  activityDate: string | null;
  activityDurationMinutes: number | null;
  activityNote: string | null;
  activityActorId: string | null;
  activityActorName: string | null;
  activityCreatedAt: Date | null;
  isCreditReset: boolean;
  reversalOfMovementId: string | null;
  actorId: string;
  actorName: string;
  createdAt: Date;
};

const hourCycleSelection = {
  id: administrativeCycle.id,
  name: administrativeCycle.name,
  startDate: administrativeCycle.startDate,
  endDate: administrativeCycle.endDate,
  status: administrativeCycle.status,
};

const hourCategorySelection = {
  id: hourCategory.id,
  name: hourCategory.name,
  status: hourCategory.status,
  createdAt: hourCategory.createdAt,
  updatedAt: hourCategory.updatedAt,
};

function toIso(value: Date) {
  return value.toISOString();
}

function toSafeCycle(row: HourCycleRow): SafeHourCycle {
  return {
    id: row.id,
    name: row.name,
    startDate: row.startDate,
    endDate: row.endDate,
    status: row.status,
  };
}

function toSafeCategory(row: HourCategoryRow): SafeHourCategory {
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  };
}

function toSafeTutor(row: {
  id: string;
  firstName: string;
  lastName: string | null;
  careerName: string;
  status: RecordStatus;
}): SafeHourTutor {
  return {
    id: row.id,
    formalName: formatTutorName(row),
    careerName: row.careerName,
    status: row.status,
  };
}

export { calculateSignedHourMinutes, deriveHourBalanceState };

function parseServiceInput<T>(
  parser: (input: unknown) => T,
  input: unknown,
): T {
  try {
    return parser(input);
  } catch (error) {
    if (error instanceof z.ZodError) {
      throw createValidationError(error);
    }

    throw error;
  }
}

function createValidationError(error: z.ZodError) {
  return new HourServiceError(
    HOUR_ERROR_CODES.validationError,
    "The hour input is invalid.",
    {
      issues: error.issues.map((issue) => ({
        code: issue.code,
        path: issue.path.filter(
          (segment): segment is string | number =>
            typeof segment === "string" || typeof segment === "number",
        ),
        message: issue.message,
      })),
    },
  );
}

function parseIdentifier(value: string, field: string) {
  try {
    return parseHourId(value);
  } catch {
    throw new HourServiceError(
      HOUR_ERROR_CODES.validationError,
      "The hour identifier is invalid.",
      { details: { field } },
    );
  }
}

function getDatabaseErrorProperty(error: unknown, property: "code" | "constraint") {
  if (typeof error !== "object" || error === null) {
    return undefined;
  }

  const value = (error as Record<string, unknown>)[property];
  return typeof value === "string" ? value : undefined;
}

function getDatabaseErrorInfo(error: unknown) {
  let current: unknown = error;

  for (let depth = 0; depth < 3; depth += 1) {
    if (current === null || typeof current !== "object") {
      break;
    }

    const code = getDatabaseErrorProperty(current, "code");
    const constraint = getDatabaseErrorProperty(current, "constraint");

    if (code !== undefined || constraint !== undefined) {
      return { code, constraint };
    }

    current = (current as { cause?: unknown }).cause;
  }

  return { code: undefined, constraint: undefined };
}

export function mapHourMutationError(error: unknown): HourServiceError {
  if (error instanceof HourServiceError) {
    return error;
  }

  const { code, constraint } = getDatabaseErrorInfo(error);
  const constraintName = constraint ?? "";

  if (code === "23505") {
    if (constraintName.includes("hour_category_normalized_name")) {
      return new HourServiceError(
        HOUR_ERROR_CODES.duplicateCategoryName,
        "The hour category name is already in use.",
      );
    }

    if (constraintName.includes("hour_movement_reversal")) {
      return new HourServiceError(
        HOUR_ERROR_CODES.movementAlreadyReversed,
        "The movement has already been reversed.",
      );
    }
  }

  if (code === "23503") {
    return new HourServiceError(
      HOUR_ERROR_CODES.transactionFailed,
      "The hour operation references data that is no longer available.",
    );
  }

  if (code === "23514" || code === "22P02") {
    return new HourServiceError(
      HOUR_ERROR_CODES.validationError,
      "The hour operation contains an invalid value.",
    );
  }

  return new HourServiceError(
    HOUR_ERROR_CODES.transactionFailed,
    "The hour operation could not be completed.",
  );
}

async function runMutation<T>(
  db: Database,
  operation: (transaction: MutationDatabase) => Promise<T>,
) {
  try {
    return await db.transaction((transaction) => operation(transaction));
  } catch (error) {
    throw mapHourMutationError(error);
  }
}

async function runQuery<T>(operation: () => Promise<T>) {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof HourServiceError) {
      throw error;
    }

    throw new HourServiceError(
      HOUR_ERROR_CODES.queryFailed,
      "The hour data could not be loaded.",
    );
  }
}

/**
 * Every hour write waits here for the ledger, before any other row lock. Creations and
 * reversals share the lock, so they do not block each other; a credit reset takes it alone,
 * so no balance changes between its check and its writes.
 */
async function lockHourLedger(db: MutationDatabase, mode: "shared" | "exclusive") {
  await db.execute(
    mode === "shared"
      ? sql`select pg_advisory_xact_lock_shared(hashtext('sgta.hour-ledger'))`
      : sql`select pg_advisory_xact_lock(hashtext('sgta.hour-ledger'))`,
  );
}

/**
 * Stored time of an hour write that already holds the ledger lock. `now()` would be the
 * start of the transaction, which is earlier than any write the lock waited for.
 */
const ledgerWriteTime = sql`clock_timestamp()`;

function fingerprintInput(input: unknown) {
  return createHash("sha256").update(JSON.stringify(input)).digest("hex");
}

/** Stores the submission, or finds the one a previous request stored under the same key. */
async function claimHourOperation(
  db: MutationDatabase,
  operation: { actorId: string; kind: HourOperationKind; clientKey: string; fingerprint: string },
): Promise<{ id: string; replayed: boolean }> {
  // A competing request with the same key waits here until this transaction ends.
  const [created] = await db
    .insert(hourOperation)
    .values(operation)
    .onConflictDoNothing()
    .returning({ id: hourOperation.id });

  if (created !== undefined) {
    return { id: created.id, replayed: false };
  }

  const [stored] = await db
    .select({ id: hourOperation.id, fingerprint: hourOperation.fingerprint })
    .from(hourOperation)
    .where(
      and(
        eq(hourOperation.actorId, operation.actorId),
        eq(hourOperation.kind, operation.kind),
        eq(hourOperation.clientKey, operation.clientKey),
      ),
    )
    .limit(1);

  if (stored === undefined) {
    throw new HourServiceError(
      HOUR_ERROR_CODES.transactionFailed,
      "The hour operation could not be stored.",
    );
  }

  if (stored.fingerprint !== operation.fingerprint) {
    throw new HourServiceError(
      HOUR_ERROR_CODES.operationConflict,
      "The operation identifier was already used with different input.",
      { details: { operationId: stored.id } },
    );
  }

  return { id: stored.id, replayed: true };
}

async function getCycleRecord(
  db: SelectDatabase,
  cycleId: string,
  options: { lock?: boolean } = {},
) {
  if (options.lock === true) {
    const [row] = await db
      .select(hourCycleSelection)
      .from(administrativeCycle)
      .where(eq(administrativeCycle.id, cycleId))
      .limit(1)
      .for("update");

    return row;
  }

  const [row] = await db
    .select(hourCycleSelection)
    .from(administrativeCycle)
    .where(eq(administrativeCycle.id, cycleId))
    .limit(1);

  return row;
}

async function requireCycle(
  db: SelectDatabase,
  cycleId: string,
  options: { lock?: boolean } = {},
): Promise<HourCycleRow> {
  const row = await getCycleRecord(db, cycleId, options);

  if (row === undefined) {
    throw new HourServiceError(
      HOUR_ERROR_CODES.cycleNotFound,
      "The administrative cycle was not found.",
      { details: { cycleId } },
    );
  }

  return row;
}

function movementScopeCondition(scope: HourPeriodScope): SQL {
  return scope.kind === "active"
    ? isInActivePeriodSql(hourMovement.cycleId)
    : eq(hourMovement.cycleId, scope.cycleId);
}

async function requireActor(db: SelectDatabase, actorId: string | null | undefined) {
  const normalizedActorId = actorId?.trim();

  if (normalizedActorId === undefined || normalizedActorId.length === 0) {
    throw new HourServiceError(
      HOUR_ERROR_CODES.actorRequired,
      "An authenticated actor is required for hour changes.",
    );
  }

  const [actor] = await db
    .select({ id: user.id, displayName: user.name })
    .from(user)
    .where(eq(user.id, normalizedActorId))
    .limit(1);

  if (actor === undefined) {
    throw new HourServiceError(
      HOUR_ERROR_CODES.actorNotFound,
      "The audit actor was not found.",
      { details: { actorId: normalizedActorId } },
    );
  }

  return actor;
}

async function getCategoryRecord(db: SelectDatabase, categoryId: string) {
  const [row] = await db
    .select(hourCategorySelection)
    .from(hourCategory)
    .where(eq(hourCategory.id, categoryId))
    .limit(1);

  return row;
}

async function requireActiveCategory(
  db: SelectDatabase,
  categoryId: string,
): Promise<HourCategoryRow> {
  const row = await getCategoryRecord(db, categoryId);

  if (row === undefined) {
    throw new HourServiceError(
      HOUR_ERROR_CODES.categoryNotFound,
      "The hour category was not found.",
      { details: { categoryId } },
    );
  }

  if (row.status !== "ACTIVE") {
    throw new HourServiceError(
      HOUR_ERROR_CODES.inactiveCategory,
      "The selected hour category is inactive.",
      { details: { categoryId } },
    );
  }

  return row;
}

async function getTutorRows(db: SelectDatabase, tutorIds?: string[]) {
  return db
    .select({
      id: tutor.id,
      firstName: tutor.firstName,
      lastName: tutor.lastName,
      careerName: career.name,
      status: tutor.status,
    })
    .from(tutor)
    .innerJoin(career, eq(tutor.primaryCareerId, career.id))
    .where(tutorIds === undefined ? undefined : inArray(tutor.id, tutorIds))
    .orderBy(
      asc(sql`lower(${tutor.lastName})`),
      asc(sql`lower(${tutor.firstName})`),
      asc(tutor.id),
    );
}

async function requireEligibleTutors(
  db: SelectDatabase,
  tutorIds: string[],
): Promise<SafeHourTutor[]> {
  const rows = await getTutorRows(db, tutorIds);
  const rowsById = new Map(rows.map((row) => [row.id, row]));

  return tutorIds.map((tutorId) => {
    const row = rowsById.get(tutorId);

    if (row === undefined) {
      throw new HourServiceError(
        HOUR_ERROR_CODES.tutorNotFound,
        "One of the selected Tutors was not found.",
        { details: { tutorId } },
      );
    }

    if (row.status !== "ACTIVE") {
      throw new HourServiceError(
        HOUR_ERROR_CODES.inactiveTutor,
        "One of the selected Tutors is inactive.",
        { details: { tutorId } },
      );
    }

    return toSafeTutor(row);
  });
}

// A reversal has no operation of its own, so it is classified through its original.
const isCreditResetSql = sql<boolean>`exists (
  select 1 from "hour_movement" as "reset_movement"
  inner join "hour_operation" as "reset_operation" on "reset_operation"."id" = "reset_movement"."operation_id"
  where "reset_movement"."id" = coalesce(${hourMovement.reversalOfMovementId}, ${hourMovement.id})
    and "reset_operation"."kind" = 'CREDIT_RESET'
)`;

async function getMovementRows(
  db: SelectDatabase,
  conditions: SQL[],
  limit?: number,
): Promise<HourMovementRow[]> {
  const query = db
    .select({
      id: hourMovement.id,
      tutorId: tutor.id,
      tutorFirstName: tutor.firstName,
      tutorLastName: tutor.lastName,
      tutorStatus: tutor.status,
      careerName: career.name,
      categoryId: hourCategory.id,
      categoryName: hourCategory.name,
      categoryStatus: hourCategory.status,
      cycleId: administrativeCycle.id,
      cycleName: administrativeCycle.name,
      cycleStartDate: administrativeCycle.startDate,
      cycleEndDate: administrativeCycle.endDate,
      cycleStatus: administrativeCycle.status,
      direction: hourMovement.direction,
      durationMinutes: hourMovement.durationMinutes,
      movementDate: hourMovement.movementDate,
      note: hourMovement.note,
      activityId: activity.id,
      activityKind: activity.kind,
      activityDate: activity.activityDate,
      activityDurationMinutes: activity.durationMinutes,
      activityNote: activity.note,
      activityActorId: activityActor.id,
      activityActorName: activityActor.name,
      activityCreatedAt: activity.createdAt,
      isCreditReset: isCreditResetSql,
      reversalOfMovementId: hourMovement.reversalOfMovementId,
      actorId: movementActor.id,
      actorName: movementActor.name,
      createdAt: hourMovement.createdAt,
    })
    .from(hourMovement)
    .leftJoin(administrativeCycle, eq(hourMovement.cycleId, administrativeCycle.id))
    .innerJoin(tutor, eq(hourMovement.tutorId, tutor.id))
    .innerJoin(career, eq(tutor.primaryCareerId, career.id))
    .innerJoin(hourCategory, eq(hourMovement.categoryId, hourCategory.id))
    .innerJoin(movementActor, eq(hourMovement.actorId, movementActor.id))
    .leftJoin(activity, eq(hourMovement.activityId, activity.id))
    .leftJoin(activityActor, eq(activity.actorId, activityActor.id))
    .where(and(...conditions))
    .orderBy(desc(hourMovement.createdAt), desc(hourMovement.id));

  return limit === undefined ? query : query.limit(limit);
}

// The database has no `unaccent`, and `lower` alone depends on its collation.
const ACCENTED_LETTERS = "áàäâãåéèëêíìïîóòöôõúùüûñçÁÀÄÂÃÅÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑÇ";
const PLAIN_LETTERS = "aaaaaaeeeeiiiiooooouuuuncaaaaaaeeeeiiiiooooouuuunc";

function normalizedSearchSql(value: SQL) {
  return sql`lower(translate(${value}, ${ACCENTED_LETTERS}, ${PLAIN_LETTERS}))`;
}

function movementSearchCondition(search: string) {
  const pattern = `%${search.normalize("NFC").replace(/[\\%_]/g, "\\$&")}%`;
  // One field per line, so a search never matches across two fields.
  const searchable = sql`concat_ws(chr(10),
    concat_ws(', ', ${tutor.lastName}, ${tutor.firstName}),
    ${career.name}, ${hourCategory.name}, ${hourMovement.note}, ${movementActor.name})`;

  return sql`${normalizedSearchSql(searchable)} like ${normalizedSearchSql(sql`${pattern}::text`)} escape '\\'`;
}

const isReversedSql = sql`exists (select 1 from "hour_movement" as "reversed_by" where "reversed_by"."reversal_of_movement_id" = ${hourMovement.id})`;

function movementFilterConditions(
  scope: HourPeriodScope,
  filters: ParsedHourMovementHistoryInput,
): SQL[] {
  const conditions: SQL[] = [movementScopeCondition(scope)];

  if (filters.tutorId !== undefined) {
    conditions.push(eq(hourMovement.tutorId, filters.tutorId));
  }

  if (filters.categoryId !== undefined) {
    conditions.push(eq(hourMovement.categoryId, filters.categoryId));
  }

  if (filters.direction !== undefined) {
    conditions.push(eq(hourMovement.direction, filters.direction));
  }

  if (filters.source === "MANUAL") {
    conditions.push(isNull(hourMovement.activityId), sql`not ${isCreditResetSql}`);
  } else if (filters.source === "CREDIT_RESET") {
    conditions.push(isCreditResetSql);
  } else if (filters.source !== undefined) {
    conditions.push(eq(activity.kind, filters.source));
  }

  if (filters.reversal === "REVERSAL") {
    conditions.push(isNotNull(hourMovement.reversalOfMovementId));
  } else if (filters.reversal !== undefined) {
    conditions.push(
      isNull(hourMovement.reversalOfMovementId),
      filters.reversal === "REVERSED" ? isReversedSql : sql`not ${isReversedSql}`,
    );
  }

  if (filters.search !== undefined) {
    conditions.push(movementSearchCondition(filters.search));
  }

  return conditions;
}

async function countMovements(db: SelectDatabase, conditions: SQL[]) {
  const [row] = await db
    .select({ total: count() })
    .from(hourMovement)
    .innerJoin(tutor, eq(hourMovement.tutorId, tutor.id))
    .innerJoin(career, eq(tutor.primaryCareerId, career.id))
    .innerJoin(hourCategory, eq(hourMovement.categoryId, hourCategory.id))
    .innerJoin(movementActor, eq(hourMovement.actorId, movementActor.id))
    .leftJoin(activity, eq(hourMovement.activityId, activity.id))
    .where(and(...conditions));

  return row?.total ?? 0;
}

async function getMovementFilterOptions(
  db: SelectDatabase,
  scope: HourPeriodScope,
): Promise<SafeHourMovementFilterOptions> {
  const inPeriod = movementScopeCondition(scope);
  const [tutors, categories] = await Promise.all([
    db
      .select({ id: tutor.id, firstName: tutor.firstName, lastName: tutor.lastName })
      .from(tutor)
      .where(inArray(tutor.id, db.select({ id: hourMovement.tutorId }).from(hourMovement).where(inPeriod))),
    db
      .select({ id: hourCategory.id, name: hourCategory.name })
      .from(hourCategory)
      .where(inArray(hourCategory.id, db.select({ id: hourMovement.categoryId }).from(hourMovement).where(inPeriod))),
  ]);

  return {
    tutors: tutors
      .map((row) => ({ id: row.id, formalName: formatTutorName(row) }))
      .sort((left, right) => left.formalName.localeCompare(right.formalName, "es-AR")),
    categories: categories.sort((left, right) => left.name.localeCompare(right.name, "es-AR")),
  };
}

function toSafeActivityOrigin(row: HourMovementRow): SafeHourActivityOrigin | null {
  if (
    row.activityId === null ||
    row.activityKind === null ||
    row.activityDate === null ||
    row.activityDurationMinutes === null ||
    row.activityActorId === null ||
    row.activityActorName === null ||
    row.activityCreatedAt === null
  ) {
    return null;
  }

  return {
    id: row.activityId,
    kind: row.activityKind,
    activityDate: row.activityDate,
    durationMinutes: row.activityDurationMinutes,
    note: row.activityNote,
    actor: {
      id: row.activityActorId,
      displayName: row.activityActorName,
    },
    createdAt: toIso(row.activityCreatedAt),
  };
}

function toSafeMovement(
  row: HourMovementRow,
  reversalMovementId: string | null,
): SafeHourMovement {
  const tutorRecord = {
    id: row.tutorId,
    firstName: row.tutorFirstName,
    lastName: row.tutorLastName,
    careerName: row.careerName,
    status: row.tutorStatus,
  };
  const cycle =
    row.cycleId === null ||
    row.cycleName === null ||
    row.cycleStartDate === null ||
    row.cycleEndDate === null ||
    row.cycleStatus === null
      ? null
      : toSafeCycle({
          id: row.cycleId,
          name: row.cycleName,
          startDate: row.cycleStartDate,
          endDate: row.cycleEndDate,
          status: row.cycleStatus,
        });
  const reversalState = deriveMovementReversalState(
    row.reversalOfMovementId,
    reversalMovementId,
  );

  return {
    id: row.id,
    tutor: toSafeTutor(tutorRecord),
    category: {
      id: row.categoryId,
      name: row.categoryName,
      status: row.categoryStatus,
    },
    cycle,
    direction: row.direction,
    durationMinutes: row.durationMinutes,
    signedDurationMinutes: calculateSignedHourMinutes(
      row.direction,
      row.durationMinutes,
    ),
    movementDate: row.movementDate,
    note: row.note,
    actor: {
      id: row.actorId,
      displayName: row.actorName,
    },
    origin: toSafeActivityOrigin(row),
    isCreditReset: row.isCreditReset,
    reversalOfMovementId: row.reversalOfMovementId,
    reversalMovementId,
    reversalState,
    createdAt: toIso(row.createdAt),
  };
}

async function toSafeMovements(
  db: SelectDatabase,
  rows: HourMovementRow[],
): Promise<SafeHourMovement[]> {
  const originalIds = rows
    .filter((row) => row.reversalOfMovementId === null)
    .map((row) => row.id);
  const reversalByOriginal = new Map<string, string>();

  if (originalIds.length > 0) {
    const reversals = await db
      .select({
        id: hourMovement.id,
        reversalOfMovementId: hourMovement.reversalOfMovementId,
      })
      .from(hourMovement)
      .where(inArray(hourMovement.reversalOfMovementId, originalIds));

    for (const reversal of reversals) {
      if (reversal.reversalOfMovementId !== null) {
        reversalByOriginal.set(
          reversal.reversalOfMovementId,
          reversal.id,
        );
      }
    }
  }

  return rows.map((row) =>
    toSafeMovement(row, reversalByOriginal.get(row.id) ?? null),
  );
}

async function listHourCategoriesInternal(
  db: SelectDatabase,
  status: "ALL" | RecordStatus,
): Promise<SafeHourCategory[]> {
  const rows = await db
    .select(hourCategorySelection)
    .from(hourCategory)
    .where(status === "ALL" ? undefined : eq(hourCategory.status, status))
    .orderBy(asc(hourCategory.normalizedName), asc(hourCategory.id));

  return rows.map(toSafeCategory);
}

async function listEligibleHourTutorsInternal(
  db: SelectDatabase,
): Promise<SafeHourTutor[]> {
  const rows = await getTutorRows(db);
  return rows.filter((row) => row.status === "ACTIVE").map(toSafeTutor);
}

// The active period lists every Tutor; a cycle lists the Tutors of its own
// historical membership, so a closed period keeps the roster it had.
async function listHourBalancesInternal(
  db: SelectDatabase,
  scope: HourPeriodScope,
  options: { activeOnly?: boolean } = {},
): Promise<SafeHourBalance[]> {
  const conditions: SQL[] = [];

  if (scope.kind === "cycle") {
    conditions.push(
      inArray(
        tutor.id,
        db
          .select({ tutorId: tutorCycleMembership.tutorId })
          .from(tutorCycleMembership)
          .where(eq(tutorCycleMembership.cycleId, scope.cycleId)),
      ),
    );
  }

  if (options.activeOnly === true) {
    conditions.push(eq(tutor.status, "ACTIVE"));
  }

  const signedBalance = sql<string>`${signedHourMovementMinutesSql(
    hourMovement.direction,
    hourMovement.durationMinutes,
  )}::text`;
  const categoryIds = sql<string[]>`coalesce(
    array_agg(distinct ${hourMovement.categoryId}::text) filter (where ${hourMovement.categoryId} is not null),
    '{}'
  )`;

  const rows = await db
    .select({
      categoryIds,
      tutorId: tutor.id,
      tutorFirstName: tutor.firstName,
      tutorLastName: tutor.lastName,
      tutorStatus: tutor.status,
      careerName: career.name,
      signedBalance,
    })
    .from(tutor)
    .innerJoin(career, eq(tutor.primaryCareerId, career.id))
    .leftJoin(
      hourMovement,
      and(eq(hourMovement.tutorId, tutor.id), movementScopeCondition(scope)),
    )
    .where(conditions.length === 0 ? undefined : and(...conditions))
    .groupBy(
      tutor.id,
      tutor.firstName,
      tutor.lastName,
      tutor.status,
      career.name,
    )
    .orderBy(
      asc(sql`lower(${tutor.lastName})`),
      asc(sql`lower(${tutor.firstName})`),
      asc(tutor.id),
    );

  return rows.map((row) => {
    const signedBalanceMinutes = Number(row.signedBalance);

    return {
      tutor: toSafeTutor({
        id: row.tutorId,
        firstName: row.tutorFirstName,
        lastName: row.tutorLastName,
        careerName: row.careerName,
        status: row.tutorStatus,
      }),
      signedBalanceMinutes,
      state: deriveHourBalanceState(signedBalanceMinutes),
      categoryIds: row.categoryIds,
    };
  });
}

async function resolvePeriodScope(
  db: SelectDatabase,
  cycleId: string | undefined,
): Promise<HourPeriodScope> {
  if (cycleId === undefined) {
    return { kind: "active" };
  }

  await requireCycle(db, cycleId);
  return { kind: "cycle", cycleId };
}

async function listHourMovementsInternal(
  db: SelectDatabase,
  filters: ParsedHourMovementHistoryInput,
): Promise<SafeHourMovementPage> {
  const scope = await resolvePeriodScope(db, filters.cycleId);
  const conditions = movementFilterConditions(scope, filters);
  const pageConditions = [...conditions];

  if (filters.cursor !== undefined) {
    const [cursorMovement] = await db
      .select({ id: hourMovement.id })
      .from(hourMovement)
      .where(eq(hourMovement.id, filters.cursor))
      .limit(1);

    if (cursorMovement === undefined) {
      throw new HourServiceError(
        HOUR_ERROR_CODES.movementNotFound,
        "The hour movement was not found.",
        { details: { movementId: filters.cursor } },
      );
    }

    // Compared in PostgreSQL because the ISO value sent to the client loses the microseconds.
    pageConditions.push(
      sql`(${hourMovement.createdAt}, ${hourMovement.id}) < (select "created_at", "id" from "hour_movement" where "id" = ${filters.cursor})`,
    );
  }

  const [rows, total, filterOptions] = await Promise.all([
    getMovementRows(db, pageConditions, filters.limit + 1),
    countMovements(db, conditions),
    getMovementFilterOptions(db, scope),
  ]);
  const pageRows = rows.slice(0, filters.limit);

  return {
    movements: await toSafeMovements(db, pageRows),
    total,
    nextCursor: rows.length > filters.limit ? (pageRows.at(-1)?.id ?? null) : null,
    filterOptions,
  };
}

async function getOperationMovements(db: SelectDatabase, operationId: string) {
  return toSafeMovements(
    db,
    await getMovementRows(db, [eq(hourMovement.operationId, operationId)]),
  );
}

async function getMovementById(
  db: SelectDatabase,
  movementId: string,
): Promise<SafeHourMovement> {
  const rows = await getMovementRows(db, [eq(hourMovement.id, movementId)]);
  const [movement] = await toSafeMovements(db, rows);

  if (movement === undefined) {
    throw new HourServiceError(
      HOUR_ERROR_CODES.movementNotFound,
      "The hour movement was not found.",
      { details: { movementId } },
    );
  }

  return movement;
}

function createCategoryValues(name: string) {
  const displayName = name.normalize("NFKC").trim().replace(/\s+/g, " ");

  return {
    name: displayName,
    normalizedName: normalizeHourCategoryName(displayName),
  };
}

async function recordMovementAudit(
  db: MutationDatabase,
  movementId: string,
  input: {
    actorId: string;
    requestId?: string | null;
    ipAddress?: string | null;
    cycleId: string | null;
    tutorId: string;
    categoryId: string;
    direction: HourMovementDirection;
    durationMinutes: number;
    movementDate: string;
    activityId: string | null;
    reversalOfMovementId: string | null;
  },
) {
  await recordAuditEvent(db, {
    actorId: input.actorId,
    action: "hour_movement.created",
    entityType: "hour_movement",
    entityId: movementId,
    metadata: {
      cycleId: input.cycleId,
      tutorId: input.tutorId,
      categoryId: input.categoryId,
      direction: input.direction,
      durationMinutes: input.durationMinutes,
      movementDate: input.movementDate,
      activityId: input.activityId,
      reversalOfMovementId: input.reversalOfMovementId,
    },
    requestId: input.requestId ?? null,
    ipAddress: input.ipAddress ?? null,
  });
}

export async function listHourCategories(
  db: SelectDatabase,
  status: "ALL" | RecordStatus = "ALL",
): Promise<SafeHourCategory[]> {
  let parsedStatus: "ALL" | RecordStatus;

  try {
    parsedStatus = hourCategoryStatusSchema.parse(status);
  } catch (error) {
    if (error instanceof z.ZodError) {
      throw createValidationError(error);
    }

    throw error;
  }

  return runQuery(() => listHourCategoriesInternal(db, parsedStatus));
}

export async function getHourCategory(
  db: SelectDatabase,
  categoryId: string,
): Promise<SafeHourCategory> {
  const parsedCategoryId = parseIdentifier(categoryId, "categoryId");

  return runQuery(async () => {
    const row = await getCategoryRecord(db, parsedCategoryId);

    if (row === undefined) {
      throw new HourServiceError(
        HOUR_ERROR_CODES.categoryNotFound,
        "The hour category was not found.",
        { details: { categoryId: parsedCategoryId } },
      );
    }

    return toSafeCategory(row);
  });
}

export async function createHourCategory(
  db: Database,
  input: unknown,
  context: HourMutationContext = {},
): Promise<SafeHourCategory> {
  const parsed = parseServiceInput(parseCreateHourCategoryInput, input);

  return runMutation(db, async (transaction) => {
    const actor = await requireActor(transaction, context.actorId);
    const [created] = await transaction
      .insert(hourCategory)
      .values({
        ...createCategoryValues(parsed.name),
        status: "ACTIVE",
      })
      .returning({ id: hourCategory.id });

    if (created === undefined) {
      throw new HourServiceError(
        HOUR_ERROR_CODES.transactionFailed,
        "The hour category could not be created.",
      );
    }

    await recordAuditEvent(transaction, {
      actorId: actor.id,
      action: "hour_category.created",
      entityType: "hour_category",
      entityId: created.id,
      metadata: { status: "ACTIVE" },
      requestId: context.requestId ?? null,
      ipAddress: context.ipAddress ?? null,
    });

    return getHourCategory(transaction, created.id);
  });
}

export async function updateHourCategory(
  db: Database,
  categoryId: string,
  input: unknown,
  context: HourMutationContext = {},
): Promise<SafeHourCategory> {
  const parsedCategoryId = parseIdentifier(categoryId, "categoryId");
  const parsed = parseServiceInput(parseUpdateHourCategoryInput, input);

  return runMutation(db, async (transaction) => {
    const actor = await requireActor(transaction, context.actorId);
    const existing = await getCategoryRecord(transaction, parsedCategoryId);

    if (existing === undefined) {
      throw new HourServiceError(
        HOUR_ERROR_CODES.categoryNotFound,
        "The hour category was not found.",
        { details: { categoryId: parsedCategoryId } },
      );
    }

    await transaction
      .update(hourCategory)
      .set({ ...createCategoryValues(parsed.name), updatedAt: new Date() })
      .where(eq(hourCategory.id, parsedCategoryId));

    await recordAuditEvent(transaction, {
      actorId: actor.id,
      action: "hour_category.updated",
      entityType: "hour_category",
      entityId: parsedCategoryId,
      metadata: { changedFields: ["name"] },
      requestId: context.requestId ?? null,
      ipAddress: context.ipAddress ?? null,
    });

    return getHourCategory(transaction, parsedCategoryId);
  });
}

export async function transitionHourCategoryStatus(
  db: Database,
  categoryId: string,
  input: unknown,
  context: HourMutationContext = {},
): Promise<SafeHourCategory> {
  const parsedCategoryId = parseIdentifier(categoryId, "categoryId");
  const parsed = parseServiceInput(
    parseHourCategoryStatusTransitionInput,
    input,
  );

  return runMutation(db, async (transaction) => {
    const actor = await requireActor(transaction, context.actorId);
    const existing = await getCategoryRecord(transaction, parsedCategoryId);

    if (existing === undefined) {
      throw new HourServiceError(
        HOUR_ERROR_CODES.categoryNotFound,
        "The hour category was not found.",
        { details: { categoryId: parsedCategoryId } },
      );
    }

    if (existing.status === parsed.status) {
      throw new HourServiceError(
        HOUR_ERROR_CODES.statusAlreadySet,
        "The hour category already has the requested status.",
        { details: { categoryId: parsedCategoryId, status: parsed.status } },
      );
    }

    await transaction
      .update(hourCategory)
      .set({ status: parsed.status, updatedAt: new Date() })
      .where(eq(hourCategory.id, parsedCategoryId));

    await recordAuditEvent(transaction, {
      actorId: actor.id,
      action: "hour_category.status_changed",
      entityType: "hour_category",
      entityId: parsedCategoryId,
      metadata: {
        previousStatus: existing.status,
        status: parsed.status,
      },
      requestId: context.requestId ?? null,
      ipAddress: context.ipAddress ?? null,
    });

    return getHourCategory(transaction, parsedCategoryId);
  });
}

export const setHourCategoryStatus = transitionHourCategoryStatus;

export async function listHourBalances(
  db: SelectDatabase,
  scope: HourPeriodScope,
  options: { activeOnly?: boolean } = {},
): Promise<SafeHourBalance[]> {
  const parsedScope: HourPeriodScope =
    scope.kind === "active"
      ? scope
      : { kind: "cycle", cycleId: parseIdentifier(scope.cycleId, "cycleId") };

  return runQuery(async () => {
    if (parsedScope.kind === "cycle") {
      await requireCycle(db, parsedScope.cycleId);
    }

    return listHourBalancesInternal(db, parsedScope, options);
  });
}

export async function listEligibleHourTutors(
  db: SelectDatabase,
): Promise<SafeHourTutor[]> {
  return runQuery(() => listEligibleHourTutorsInternal(db));
}

export async function listHourMovements(
  db: SelectDatabase,
  input: unknown = {},
): Promise<SafeHourMovementPage> {
  const parsed = parseServiceInput(parseHourMovementHistoryInput, input);
  return runQuery(() => listHourMovementsInternal(db, parsed));
}

async function getPlannedMinutesByTutor(db: SelectDatabase, weekStart: string) {
  const plans = await db
    .select({
      id: schedulePlan.id,
      kind: schedulePlan.kind,
      status: schedulePlan.status,
      validFrom: schedulePlan.validFrom,
      validTo: schedulePlan.validTo,
      updatedAt: schedulePlan.updatedAt,
    })
    .from(schedulePlan)
    .where(
      and(
        isInActivePeriodSql(schedulePlan.cycleId),
        eq(schedulePlan.status, "ACTIVE"),
        lte(schedulePlan.validFrom, addCalendarDays(weekStart, 6)),
        gte(schedulePlan.validTo, weekStart),
      ),
    );
  const duties = await db
    .select({
      id: scheduleAssignment.id,
      planId: scheduleAssignment.planId,
      tutorId: scheduleAssignment.tutorId,
      pattern: scheduleAssignment.pattern,
      weekday: scheduleAssignment.weekday,
      assignmentDate: scheduleAssignment.assignmentDate,
      startMinutes: scheduleAssignment.startMinutes,
      endMinutes: scheduleAssignment.endMinutes,
    })
    .from(scheduleAssignment)
    .where(
      and(
        inArray(scheduleAssignment.planId, plans.map((plan) => plan.id)),
        eq(scheduleAssignment.status, "ACTIVE"),
        eq(scheduleAssignment.kind, "DUTY"),
      ),
    );

  return sumPlannedMinutesByTutor(plans, duties, weekStart);
}

/** `today` is the Argentina business date; its week is the one compared with the obligation. */
export async function getHourWorkspace(
  db: SelectDatabase,
  today: string,
): Promise<SafeHourWorkspace> {
  const weekStart = addCalendarDays(today, 1 - getIsoWeekday(today));

  return runQuery(async () => {
    const [categories, eligibleTutors, balances, obligations, plannedMinutes] = await Promise.all([
      listHourCategoriesInternal(db, "ACTIVE"),
      listEligibleHourTutorsInternal(db),
      listHourBalancesInternal(db, { kind: "active" }, { activeOnly: true }),
      db.select({ tutorId: tutor.id, minutes: tutor.weeklyRequiredMinutes }).from(tutor),
      // The comparison is informative: without a readable schedule the balances still load.
      getPlannedMinutesByTutor(db, weekStart).catch(() => null),
    ]);
    const requiredMinutes = new Map(obligations.map(({ tutorId, minutes }) => [tutorId, minutes]));

    return {
      categories,
      eligibleTutors,
      balances: balances.map((balance) => ({
        ...balance,
        weeklyLoad: {
          plannedMinutes: plannedMinutes === null ? null : plannedMinutes.get(balance.tutor.id) ?? 0,
          requiredMinutes: requiredMinutes.get(balance.tutor.id) ?? null,
        },
      })),
      weekStart,
    };
  });
}

export async function recordHourMovementInTransaction(
  db: HourMutationDatabase,
  parsed: ParsedRecordBulkHourMovementInput,
  context: HourMutationContext,
): Promise<HourBulkMovementOutcome> {
  const actorId = context.actorId?.trim();

  if (actorId === undefined || actorId.length === 0) {
    throw new HourServiceError(
      HOUR_ERROR_CODES.actorRequired,
      "An authenticated actor is required for hour changes.",
    );
  }

  const actor = await requireActor(db, actorId);
  await lockHourLedger(db, "shared");
  const operation = await claimHourOperation(db, {
    actorId: actor.id,
    kind: "MOVEMENT",
    clientKey: parsed.operationId,
    fingerprint: fingerprintInput({
      tutorIds: [...parsed.tutorIds].sort(),
      categoryId: parsed.categoryId,
      direction: parsed.direction,
      duration: parsed.duration,
      movementDate: parsed.movementDate,
      note: parsed.note,
    }),
  });

  if (operation.replayed) {
    return { movements: await getOperationMovements(db, operation.id), replayed: true };
  }

  const category = await requireActiveCategory(db, parsed.categoryId);

  await requireEligibleTutors(db, parsed.tutorIds);

  const createdMovements = await db
    .insert(hourMovement)
    .values(
      parsed.tutorIds.map((tutorId) => ({
        cycleId: null,
        tutorId,
        categoryId: category.id,
        direction: parsed.direction,
        durationMinutes: parsed.duration,
        movementDate: parsed.movementDate,
        note: parsed.note,
        activityId: null,
        reversalOfMovementId: null,
        operationId: operation.id,
        actorId: actor.id,
        createdAt: ledgerWriteTime,
      })),
    )
    .returning({ id: hourMovement.id, tutorId: hourMovement.tutorId });

  if (createdMovements.length !== parsed.tutorIds.length) {
    throw new HourServiceError(
      HOUR_ERROR_CODES.transactionFailed,
      "The requested hour movements could not be created.",
    );
  }

  for (const movement of createdMovements) {
    await recordMovementAudit(db, movement.id, {
      actorId: actor.id,
      requestId: context.requestId,
      ipAddress: context.ipAddress,
      cycleId: null,
      tutorId: movement.tutorId,
      categoryId: category.id,
      direction: parsed.direction,
      durationMinutes: parsed.duration,
      movementDate: parsed.movementDate,
      activityId: null,
      reversalOfMovementId: null,
    });
  }

  const movements = await getOperationMovements(db, operation.id);

  if (movements.length !== createdMovements.length) {
    throw new HourServiceError(
      HOUR_ERROR_CODES.transactionFailed,
      "The created hour movements could not be reloaded.",
    );
  }

  return { movements, replayed: false };
}

export async function recordBulkHourMovement(
  db: Database,
  input: unknown,
  context: HourMutationContext = {},
): Promise<HourBulkMovementOutcome> {
  const parsed = parseServiceInput(parseRecordBulkHourMovementInput, input);
  const actorId = context.actorId?.trim();

  if (actorId === undefined || actorId.length === 0) {
    throw new HourServiceError(
      HOUR_ERROR_CODES.actorRequired,
      "An authenticated actor is required for hour changes.",
    );
  }

  return runMutation(db, (transaction) =>
    recordHourMovementInTransaction(transaction, parsed, context),
  );
}

async function resetHourCreditsInTransaction(
  db: HourMutationDatabase,
  parsed: ParsedResetHourCreditsInput,
  context: HourMutationContext,
): Promise<HourCreditResetOutcome> {
  const actor = await requireActor(db, context.actorId);
  await lockHourLedger(db, "exclusive");
  const operation = await claimHourOperation(db, {
    actorId: actor.id,
    kind: "CREDIT_RESET",
    clientKey: parsed.operationId,
    fingerprint: fingerprintInput({
      categoryId: parsed.categoryId,
      movementDate: parsed.movementDate,
      note: parsed.note,
      expectedBalances: parsed.expectedBalances
        .map(({ tutorId, minutes }) => [tutorId, minutes] as const)
        .sort(([left], [right]) => (left < right ? -1 : 1)),
    }),
  });

  if (!operation.replayed) {
    const category = await requireActiveCategory(db, parsed.categoryId);
    const credits = (
      await listHourBalancesInternal(db, { kind: "active" }, { activeOnly: true })
    ).filter((balance) => balance.signedBalanceMinutes > 0);
    const expected = new Map(
      parsed.expectedBalances.map(({ tutorId, minutes }) => [tutorId, minutes]),
    );

    if (
      credits.length !== expected.size ||
      credits.some((credit) => expected.get(credit.tutor.id) !== credit.signedBalanceMinutes)
    ) {
      throw new HourServiceError(
        HOUR_ERROR_CODES.balancesChanged,
        "The positive balances differ from the confirmed ones.",
      );
    }

    const createdMovements = await db
      .insert(hourMovement)
      .values(
        credits.map((credit) => ({
          cycleId: null,
          tutorId: credit.tutor.id,
          categoryId: category.id,
          direction: "DEBIT" as const,
          durationMinutes: credit.signedBalanceMinutes,
          movementDate: parsed.movementDate,
          note: parsed.note,
          operationId: operation.id,
          actorId: actor.id,
          createdAt: ledgerWriteTime,
        })),
      )
      .returning({
        id: hourMovement.id,
        tutorId: hourMovement.tutorId,
        durationMinutes: hourMovement.durationMinutes,
      });

    for (const movement of createdMovements) {
      await recordMovementAudit(db, movement.id, {
        actorId: actor.id,
        requestId: context.requestId,
        ipAddress: context.ipAddress,
        cycleId: null,
        tutorId: movement.tutorId,
        categoryId: category.id,
        direction: "DEBIT",
        durationMinutes: movement.durationMinutes,
        movementDate: parsed.movementDate,
        activityId: null,
        reversalOfMovementId: null,
      });
    }

    await recordAuditEvent(db, {
      actorId: actor.id,
      action: "hour_credit_reset.created",
      entityType: "hour_operation",
      entityId: operation.id,
      metadata: {
        tutorCount: createdMovements.length,
        offsetMinutes: sumDurations(createdMovements),
        categoryId: category.id,
        movementDate: parsed.movementDate,
      },
      requestId: context.requestId ?? null,
      ipAddress: context.ipAddress ?? null,
    });
  }

  const movements = await getOperationMovements(db, operation.id);

  return {
    resetTutors: movements.length,
    offsetMinutes: sumDurations(movements),
    movements,
    replayed: operation.replayed,
  };
}

function sumDurations(movements: Array<{ durationMinutes: number }>) {
  return movements.reduce((total, movement) => total + movement.durationMinutes, 0);
}

/** Offsets every positive balance of the active period, only if they are the confirmed ones. */
export async function resetHourCredits(
  db: Database,
  input: unknown,
  context: HourMutationContext = {},
): Promise<HourCreditResetOutcome> {
  const parsed = parseServiceInput(parseResetHourCreditsInput, input);

  return runMutation(db, (transaction) =>
    resetHourCreditsInTransaction(transaction, parsed, context),
  );
}

/** Reversing a credit that a reset already offset would turn the balance into a debt. */
async function requireCreditNotReset(
  db: SelectDatabase,
  original: { id: string; tutorId: string },
) {
  const [reset] = await db
    .select({ id: hourMovement.id })
    .from(hourMovement)
    .innerJoin(hourOperation, eq(hourMovement.operationId, hourOperation.id))
    .where(
      and(
        eq(hourMovement.tutorId, original.tutorId),
        eq(hourOperation.kind, "CREDIT_RESET"),
        // Compared in PostgreSQL because a JavaScript date loses the microseconds.
        sql`${hourMovement.createdAt} >= (select "created_at" from "hour_movement" where "id" = ${original.id})`,
        sql`not ${isReversedSql}`,
      ),
    )
    .limit(1);

  if (reset !== undefined) {
    throw new HourServiceError(
      HOUR_ERROR_CODES.creditAlreadyReset,
      "The credit was already offset by a credit reset.",
      { details: { movementId: original.id, resetMovementId: reset.id } },
    );
  }
}

export async function reverseHourMovementInTransaction(
  db: HourMutationDatabase,
  parsedMovementId: string,
  context: HourMutationContext = {},
): Promise<SafeHourReversalResult> {
  const actorId = context.actorId?.trim();

  if (actorId === undefined || actorId.length === 0) {
    throw new HourServiceError(
      HOUR_ERROR_CODES.actorRequired,
      "An authenticated actor is required for hour changes.",
    );
  }

  const actor = await requireActor(db, actorId);
  await lockHourLedger(db, "shared");
  const [original] = await db
    .select({
      id: hourMovement.id,
      cycleId: hourMovement.cycleId,
      tutorId: hourMovement.tutorId,
      categoryId: hourMovement.categoryId,
      direction: hourMovement.direction,
      durationMinutes: hourMovement.durationMinutes,
      movementDate: hourMovement.movementDate,
      note: hourMovement.note,
      activityId: hourMovement.activityId,
      reversalOfMovementId: hourMovement.reversalOfMovementId,
    })
    .from(hourMovement)
    .where(eq(hourMovement.id, parsedMovementId))
    .limit(1)
    .for("update");

  if (original === undefined) {
    throw new HourServiceError(
      HOUR_ERROR_CODES.movementNotFound,
      "The hour movement was not found.",
      { details: { movementId: parsedMovementId } },
    );
  }

  if (original.reversalOfMovementId !== null) {
    throw new HourServiceError(
      HOUR_ERROR_CODES.reversalTargetInvalid,
      "A reversal movement cannot be reversed again.",
      { details: { movementId: parsedMovementId } },
    );
  }

  // A movement of a closed cycle stays history: its balance belongs to that
  // period, so it is never compensated from the active period.
  if (original.cycleId !== null) {
    const cycle = await requireCycle(db, original.cycleId, { lock: true });

    if (cycle.status !== "OPEN") {
      throw new HourServiceError(
        HOUR_ERROR_CODES.cycleNotOpen,
        "Movements of a closed administrative cycle cannot be reversed.",
        { details: { movementId: original.id, cycleId: cycle.id } },
      );
    }
  }

  const [existingReversal] = await db
    .select({ id: hourMovement.id })
    .from(hourMovement)
    .where(eq(hourMovement.reversalOfMovementId, original.id))
    .limit(1);

  if (existingReversal !== undefined) {
    throw new HourServiceError(
      HOUR_ERROR_CODES.movementAlreadyReversed,
      "The movement has already been reversed.",
      {
        details: {
          movementId: original.id,
          reversalMovementId: existingReversal.id,
        },
      },
    );
  }

  if (original.direction === "CREDIT") {
    await requireCreditNotReset(db, original);
  }

  const oppositeDirection: HourMovementDirection =
    original.direction === "CREDIT" ? "DEBIT" : "CREDIT";
  const [createdReversal] = await db
    .insert(hourMovement)
    .values({
      cycleId: original.cycleId,
      tutorId: original.tutorId,
      categoryId: original.categoryId,
      direction: oppositeDirection,
      durationMinutes: original.durationMinutes,
      movementDate: original.movementDate,
      note: original.note,
      activityId: original.activityId,
      reversalOfMovementId: original.id,
      actorId: actor.id,
      createdAt: ledgerWriteTime,
    })
    .returning({ id: hourMovement.id });

  if (createdReversal === undefined) {
    throw new HourServiceError(
      HOUR_ERROR_CODES.transactionFailed,
      "The movement reversal could not be created.",
    );
  }

  await recordAuditEvent(db, {
    actorId: actor.id,
    action: "hour_movement.reversed",
    entityType: "hour_movement",
    entityId: createdReversal.id,
    metadata: {
      reversalOfMovementId: original.id,
      cycleId: original.cycleId,
      tutorId: original.tutorId,
      categoryId: original.categoryId,
      direction: oppositeDirection,
      durationMinutes: original.durationMinutes,
    },
    requestId: context.requestId ?? null,
    ipAddress: context.ipAddress ?? null,
  });

  const safeOriginal = await getMovementById(db, original.id);
  const safeReversal = await getMovementById(db, createdReversal.id);

  return {
    original: safeOriginal,
    reversal: safeReversal,
  };
}

export async function reverseHourMovement(
  db: Database,
  movementId: string,
  context: HourMutationContext = {},
): Promise<SafeHourReversalResult> {
  const parsedMovementId = parseIdentifier(movementId, "movementId");
  const actorId = context.actorId?.trim();

  if (actorId === undefined || actorId.length === 0) {
    throw new HourServiceError(
      HOUR_ERROR_CODES.actorRequired,
      "An authenticated actor is required for hour changes.",
    );
  }

  return runMutation(db, (transaction) =>
    reverseHourMovementInTransaction(transaction, parsedMovementId, context),
  );
}
