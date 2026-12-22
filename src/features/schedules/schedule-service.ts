import "server-only";

import {
  and,
  asc,
  between,
  eq,
  gte,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { z } from "zod";

import { isInActivePeriodSql } from "@/db/active-period";
import { recordAuditEvent } from "@/db/audit-core";
import type { Database } from "@/db/client-core";
import { formatFormalTutorNameSql, formatInformalTutorNameSql } from "@/db/tutor-name";
import {
  administrativeCycle,
  career,
  scheduleAssignment,
  schedulePlan,
  tutor,
  user,
  type AdministrativeCycleStatus,
  type RecordStatus,
  type ScheduleAssignmentKind,
  type ScheduleAssignmentPattern,
  type SchedulePlanKind,
} from "@/db/schema";
import { addCalendarDays } from "@/shared/argentina-business-time";
import type { CareerColor } from "@/shared/career-color";
import {
  MultipleActiveSpecialPlansError,
  selectEffectiveSchedulePlan,
} from "@/shared/effective-schedule";
import type { ScheduleModality } from "@/shared/schedule-modality";
import { formatTutorName } from "@/shared/tutor-name";

import { resolveDefaultOperationalDate } from "./schedule-date";

import {
  assignmentWindowsOverlap,
  copyScheduleWeekInputSchema,
  createScheduleAssignmentInputSchema,
  createSchedulePlanInputSchema,
  effectiveScheduleInputSchema,
  scheduleAssignmentListInputSchema,
  scheduleAssignmentStatusInputSchema,
  scheduleIdentifierSchema,
  schedulePlanListInputSchema,
  schedulePlanStatusInputSchema,
  scheduleWeekImageInputSchema,
  scheduleWorkspaceInputSchema,
  updateScheduleAssignmentInputSchema,
  updateSchedulePlanInputSchema,
  type ParsedCopyScheduleWeekInput,
  type ParsedCreateScheduleAssignmentInput,
  type ParsedScheduleAssignmentStatusInput,
  type ParsedSchedulePlanStatusInput,
  type ParsedUpdateScheduleAssignmentInput,
  type ParsedScheduleWeekImageInput,
  type ParsedScheduleWorkspaceInput,
} from "./schedule-validation";

export const SCHEDULE_ERROR_CODES = {
  validationError: "validation_error",
  queryFailed: "query_failed",
  transactionFailed: "transaction_failed",
  actorRequired: "actor_required",
  actorNotFound: "actor_not_found",
  cycleNotFound: "cycle_not_found",
  cycleNotOpen: "cycle_not_open",
  planNotFound: "plan_not_found",
  regularPlanConflict: "regular_plan_conflict",
  specialPlanOverlap: "special_plan_overlap",
  assignmentNotFound: "assignment_not_found",
  assignmentDateOutsidePlan: "assignment_date_outside_plan",
  tutorNotFound: "tutor_not_found",
  inactiveTutor: "inactive_tutor",
  assignmentConflict: "assignment_conflict",
  statusAlreadySet: "status_already_set",
} as const;

export type ScheduleServiceErrorCode =
  (typeof SCHEDULE_ERROR_CODES)[keyof typeof SCHEDULE_ERROR_CODES];

export type ScheduleValidationIssue = {
  code: string;
  path: Array<string | number>;
  message: string;
};

export type ScheduleServiceErrorDetails = Record<
  string,
  string | number | null | string[]
>;

export class ScheduleServiceError extends Error {
  readonly code: ScheduleServiceErrorCode;
  readonly details?: ScheduleServiceErrorDetails;
  readonly issues?: ScheduleValidationIssue[];

  constructor(
    code: ScheduleServiceErrorCode,
    message: string,
    options: {
      details?: ScheduleServiceErrorDetails;
      issues?: ScheduleValidationIssue[];
    } = {},
  ) {
    super(message);
    this.name = "ScheduleServiceError";
    this.code = code;
    this.details = options.details;
    this.issues = options.issues;
  }
}

export type ScheduleMutationContext = {
  actorId?: string | null;
  requestId?: string | null;
  ipAddress?: string | null;
};

export type SafeSchedulePlan = {
  id: string;
  cycleId: string | null;
  name: string;
  kind: SchedulePlanKind;
  validFrom: string;
  validTo: string;
  status: RecordStatus;
  createdAt: string;
  updatedAt: string;
};

export type ScheduleWeekCopy = {
  plan: SafeSchedulePlan;
  copiedAssignments: number;
  /** Assignments of the week left out because their Tutor is inactive. */
  skippedAssignments: number;
};

export type SafeScheduleAssignment = {
  id: string;
  planId: string;
  tutorId: string;
  /** Formal `Apellido, Nombre`, kept for identification and disambiguation. */
  tutorName: string;
  /** Preferred display name, falling back to the first name. */
  tutorDisplayName: string;
  careerName: string;
  careerColor: CareerColor;
  pattern: ScheduleAssignmentPattern;
  weekday: number | null;
  assignmentDate: string | null;
  startMinutes: number;
  endMinutes: number;
  kind: ScheduleAssignmentKind;
  modality: ScheduleModality;
  status: RecordStatus;
  createdAt: string;
  updatedAt: string;
};

export type SchedulePlanWeek = {
  plan: SafeSchedulePlan;
  /** Every active assignment of the plan, not only those of the requested week. */
  assignments: SafeScheduleAssignment[];
};

export type SafeScheduleTutor = {
  id: string;
  formalName: string;
  displayName: string;
  careerName: string;
  careerColor: CareerColor;
  status: RecordStatus;
};

export type SafeScheduleConflict = {
  assignmentId: string;
  conflictingAssignmentIds: string[];
};

export type SafeScheduleWorkspace = {
  plans: SafeSchedulePlan[];
  selectedPlan: SafeSchedulePlan | null;
  assignments: SafeScheduleAssignment[];
  eligibleTutors: SafeScheduleTutor[];
  conflicts: SafeScheduleConflict[];
  requestedDate: string | null;
  effective: {
    date: string;
  };
};

type SelectDatabase = Pick<Database, "select">;
export type ScheduleMutationDatabase = Pick<
  Database,
  "select" | "insert" | "update" | "execute"
>;
type MutationDatabase = ScheduleMutationDatabase;

type CycleRow = {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  status: AdministrativeCycleStatus;
};

type PlanRow = {
  id: string;
  cycleId: string | null;
  name: string;
  kind: SchedulePlanKind;
  validFrom: string;
  validTo: string;
  status: RecordStatus;
  createdAt: Date;
  updatedAt: Date;
};

type AssignmentRow = {
  id: string;
  planId: string;
  tutorId: string;
  tutorName: string;
  tutorDisplayName: string;
  careerName: string;
  careerColor: CareerColor;
  pattern: ScheduleAssignmentPattern;
  weekday: number | null;
  assignmentDate: string | null;
  startMinutes: number;
  endMinutes: number;
  kind: ScheduleAssignmentKind;
  modality: ScheduleModality;
  status: RecordStatus;
  createdAt: Date;
  updatedAt: Date;
};

const cycleSelection = {
  id: administrativeCycle.id,
  name: administrativeCycle.name,
  startDate: administrativeCycle.startDate,
  endDate: administrativeCycle.endDate,
  status: administrativeCycle.status,
};

const planSelection = {
  id: schedulePlan.id,
  cycleId: schedulePlan.cycleId,
  name: schedulePlan.name,
  kind: schedulePlan.kind,
  validFrom: schedulePlan.validFrom,
  validTo: schedulePlan.validTo,
  status: schedulePlan.status,
  createdAt: schedulePlan.createdAt,
  updatedAt: schedulePlan.updatedAt,
};

const assignmentSelection = {
  id: scheduleAssignment.id,
  planId: scheduleAssignment.planId,
  tutorId: scheduleAssignment.tutorId,
  tutorName: formatFormalTutorNameSql(tutor.lastName, tutor.firstName),
  tutorDisplayName: formatInformalTutorNameSql(tutor.preferredDisplayName, tutor.firstName),
  careerName: career.name,
  careerColor: career.color,
  pattern: scheduleAssignment.pattern,
  weekday: scheduleAssignment.weekday,
  assignmentDate: scheduleAssignment.assignmentDate,
  startMinutes: scheduleAssignment.startMinutes,
  endMinutes: scheduleAssignment.endMinutes,
  kind: scheduleAssignment.kind,
  modality: scheduleAssignment.modality,
  status: scheduleAssignment.status,
  createdAt: scheduleAssignment.createdAt,
  updatedAt: scheduleAssignment.updatedAt,
};

function toIso(value: Date) {
  return value.toISOString();
}

function toSafePlan(row: PlanRow): SafeSchedulePlan {
  return {
    id: row.id,
    cycleId: row.cycleId,
    name: row.name,
    kind: row.kind,
    validFrom: row.validFrom,
    validTo: row.validTo,
    status: row.status,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  };
}

function toSafeAssignment(row: AssignmentRow): SafeScheduleAssignment {
  return {
    id: row.id,
    planId: row.planId,
    tutorId: row.tutorId,
    tutorName: row.tutorName,
    tutorDisplayName: row.tutorDisplayName,
    careerName: row.careerName,
    careerColor: row.careerColor,
    pattern: row.pattern,
    weekday: row.weekday,
    assignmentDate: row.assignmentDate,
    startMinutes: row.startMinutes,
    endMinutes: row.endMinutes,
    kind: row.kind,
    modality: row.modality,
    status: row.status,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  };
}

function getDatabaseErrorProperty(
  error: unknown,
  property: "code" | "constraint",
) {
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

export function mapScheduleMutationError(error: unknown): ScheduleServiceError {
  if (error instanceof ScheduleServiceError) {
    return error;
  }

  const { code, constraint } = getDatabaseErrorInfo(error);
  const constraintName = constraint ?? "";

  if (code === "23505") {
    if (constraintName.includes("schedule_plan_active_regular")) {
      return new ScheduleServiceError(
        SCHEDULE_ERROR_CODES.regularPlanConflict,
        "An active regular plan already exists in the active period.",
      );
    }
  }

  if (code === "23503") {
    return new ScheduleServiceError(
      SCHEDULE_ERROR_CODES.transactionFailed,
      "The schedule operation references data that is no longer available.",
    );
  }

  if (code === "23514" || code === "22P02") {
    return new ScheduleServiceError(
      SCHEDULE_ERROR_CODES.validationError,
      "The schedule operation contains an invalid value.",
    );
  }

  return new ScheduleServiceError(
    SCHEDULE_ERROR_CODES.transactionFailed,
    "The schedule operation could not be completed.",
  );
}

function createValidationError(error: z.ZodError) {
  return new ScheduleServiceError(
    SCHEDULE_ERROR_CODES.validationError,
    "The schedule input is invalid.",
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

function parseServiceInput<T>(schema: z.ZodType<T>, input: unknown): T {
  try {
    return schema.parse(input);
  } catch (error) {
    if (error instanceof z.ZodError) {
      throw createValidationError(error);
    }

    throw error;
  }
}

function parseIdentifier(value: string, field: string) {
  try {
    return scheduleIdentifierSchema.parse(value);
  } catch {
    throw new ScheduleServiceError(
      SCHEDULE_ERROR_CODES.validationError,
      "The schedule identifier is invalid.",
      { details: { field } },
    );
  }
}

async function runMutation<T>(
  db: Database,
  operation: (transaction: MutationDatabase) => Promise<T>,
) {
  try {
    return await db.transaction((transaction) => operation(transaction));
  } catch (error) {
    throw mapScheduleMutationError(error);
  }
}

async function runQuery<T>(operation: () => Promise<T>) {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof ScheduleServiceError) {
      throw error;
    }

    throw new ScheduleServiceError(
      SCHEDULE_ERROR_CODES.queryFailed,
      "The schedule data could not be loaded.",
    );
  }
}

async function requireActor(
  db: SelectDatabase,
  actorId: string | null | undefined,
) {
  const normalizedActorId = actorId?.trim();

  if (normalizedActorId === undefined || normalizedActorId.length === 0) {
    throw new ScheduleServiceError(
      SCHEDULE_ERROR_CODES.actorRequired,
      "An authenticated actor is required for schedule changes.",
    );
  }

  const [actor] = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.id, normalizedActorId))
    .limit(1);

  if (actor === undefined) {
    throw new ScheduleServiceError(
      SCHEDULE_ERROR_CODES.actorNotFound,
      "The audit actor was not found.",
      { details: { actorId: normalizedActorId } },
    );
  }

  return actor;
}

function assertActorProvided(actorId: string | null | undefined) {
  if (actorId?.trim() === undefined || actorId.trim().length === 0) {
    throw new ScheduleServiceError(
      SCHEDULE_ERROR_CODES.actorRequired,
      "An authenticated actor is required for schedule changes.",
    );
  }
}

async function getCycle(
  db: SelectDatabase,
  cycleId: string,
): Promise<CycleRow | undefined> {
  const [row] = await db
    .select(cycleSelection)
    .from(administrativeCycle)
    .where(eq(administrativeCycle.id, cycleId))
    .limit(1);

  return row;
}

async function requireCycle(
  db: SelectDatabase,
  cycleId: string,
): Promise<CycleRow> {
  const cycle = await getCycle(db, cycleId);

  if (cycle === undefined) {
    throw new ScheduleServiceError(
      SCHEDULE_ERROR_CODES.cycleNotFound,
      "The administrative cycle was not found.",
      { details: { cycleId } },
    );
  }

  return cycle;
}

async function lockOpenCycle(
  db: MutationDatabase,
  cycleId: string,
): Promise<CycleRow> {
  await db.execute(
    sql`SELECT id FROM "administrative_cycle" WHERE id = ${cycleId} FOR UPDATE`,
  );

  const cycle = await requireCycle(db, cycleId);

  if (cycle.status !== "OPEN") {
    throw new ScheduleServiceError(
      SCHEDULE_ERROR_CODES.cycleNotOpen,
      "The administrative cycle is not open.",
      { details: { cycleId } },
    );
  }

  return cycle;
}

async function getPlan(
  db: SelectDatabase,
  planId: string,
): Promise<PlanRow | undefined> {
  const [row] = await db
    .select(planSelection)
    .from(schedulePlan)
    .where(eq(schedulePlan.id, planId))
    .limit(1);

  return row;
}

async function requirePlan(
  db: SelectDatabase,
  planId: string,
): Promise<PlanRow> {
  const plan = await getPlan(db, planId);

  if (plan === undefined) {
    throw new ScheduleServiceError(
      SCHEDULE_ERROR_CODES.planNotFound,
      "The schedule plan was not found.",
      { details: { planId } },
    );
  }

  return plan;
}

// Every plan create, update, and status change takes this lock first, because a
// plan without a cycle has no cycle row to serialize the active-period checks.
async function lockSchedulePlanWrites(db: MutationDatabase) {
  await db.execute(
    sql`select pg_advisory_xact_lock(hashtext('sgta.schedule-plans'))`,
  );
}

// Lock order: the plan-writes advisory lock (when taken), the plan row, then its
// cycle row. Plans of a closed cycle stay history and reject every write.
async function requirePlanForWrite(
  db: MutationDatabase,
  planId: string,
): Promise<PlanRow> {
  const [plan] = await db
    .select(planSelection)
    .from(schedulePlan)
    .where(eq(schedulePlan.id, planId))
    .limit(1)
    .for("update");

  if (plan === undefined) {
    throw new ScheduleServiceError(
      SCHEDULE_ERROR_CODES.planNotFound,
      "The schedule plan was not found.",
      { details: { planId } },
    );
  }

  if (plan.cycleId !== null) {
    await lockOpenCycle(db, plan.cycleId);
  }

  return plan;
}

// Stands in for the id of a plan that is checked before it is inserted.
const unsavedPlanId = "00000000-0000-4000-8000-000000000000";

const activePlanScope = isInActivePeriodSql(schedulePlan.cycleId);

async function findActiveSpecialOverlaps(
  db: SelectDatabase,
  validFrom: string,
  validTo: string,
  excludedPlanId?: string,
) {
  return db
    .select({
      id: schedulePlan.id,
      validFrom: schedulePlan.validFrom,
      validTo: schedulePlan.validTo,
    })
    .from(schedulePlan)
    .where(
      and(
        activePlanScope,
        eq(schedulePlan.kind, "SPECIAL"),
        eq(schedulePlan.status, "ACTIVE"),
        lte(schedulePlan.validFrom, validTo),
        gte(schedulePlan.validTo, validFrom),
        excludedPlanId === undefined
          ? undefined
          : ne(schedulePlan.id, excludedPlanId),
      ),
    )
    .orderBy(asc(schedulePlan.validFrom), asc(schedulePlan.id));
}

async function assertPlanCanBeActive(
  db: SelectDatabase,
  plan: Pick<PlanRow, "id" | "kind" | "validFrom" | "validTo">,
) {
  if (plan.kind === "REGULAR") {
    const [activeRegular] = await db
      .select({ id: schedulePlan.id })
      .from(schedulePlan)
      .where(
        and(
          activePlanScope,
          eq(schedulePlan.kind, "REGULAR"),
          eq(schedulePlan.status, "ACTIVE"),
          ne(schedulePlan.id, plan.id),
        ),
      )
      .limit(1);

    if (activeRegular !== undefined) {
      throw new ScheduleServiceError(
        SCHEDULE_ERROR_CODES.regularPlanConflict,
        "An active regular plan already exists in the active period.",
        { details: { planId: activeRegular.id } },
      );
    }

    return;
  }

  const overlaps = await findActiveSpecialOverlaps(
    db,
    plan.validFrom,
    plan.validTo,
    plan.id,
  );

  if (overlaps.length > 0) {
    throw new ScheduleServiceError(
      SCHEDULE_ERROR_CODES.specialPlanOverlap,
      "The special plan validity overlaps another active special plan.",
      {
        details: {
          planId: overlaps[0]!.id,
          conflictingPlanIds: overlaps.map((overlap) => overlap.id),
          validFrom: plan.validFrom,
          validTo: plan.validTo,
        },
      },
    );
  }
}

async function requireEligibleTutor(db: SelectDatabase, tutorId: string) {
  const [tutorRecord] = await db
    .select({ id: tutor.id, status: tutor.status })
    .from(tutor)
    .where(eq(tutor.id, tutorId))
    .limit(1);

  if (tutorRecord === undefined) {
    throw new ScheduleServiceError(
      SCHEDULE_ERROR_CODES.tutorNotFound,
      "The tutor was not found.",
      { details: { tutorId } },
    );
  }

  if (tutorRecord.status !== "ACTIVE") {
    throw new ScheduleServiceError(
      SCHEDULE_ERROR_CODES.inactiveTutor,
      "The selected tutor is inactive.",
      { details: { tutorId } },
    );
  }
}

function assertAssignmentDateWithinPlan(
  assignmentDate: string | null,
  plan: Pick<PlanRow, "id" | "validFrom" | "validTo">,
) {
  if (
    assignmentDate !== null &&
    (assignmentDate < plan.validFrom || assignmentDate > plan.validTo)
  ) {
    throw new ScheduleServiceError(
      SCHEDULE_ERROR_CODES.assignmentDateOutsidePlan,
      "The assignment date must fall within the plan validity.",
      {
        details: {
          planId: plan.id,
          assignmentDate,
          validFrom: plan.validFrom,
          validTo: plan.validTo,
        },
      },
    );
  }
}

function toAssignmentWindow(row: {
  pattern: ScheduleAssignmentPattern;
  weekday: number | null;
  assignmentDate: string | null;
  startMinutes: number;
  endMinutes: number;
}) {
  return {
    pattern: row.pattern,
    weekday: row.weekday,
    assignmentDate: row.assignmentDate,
    startMinutes: row.startMinutes,
    endMinutes: row.endMinutes,
  } as const;
}

type AssignmentConflictCandidate = {
  tutorId: string;
  pattern: ScheduleAssignmentPattern;
  weekday: number | null;
  assignmentDate: string | null;
  startMinutes: number;
  endMinutes: number;
  status: RecordStatus;
};

async function findAssignmentConflicts(
  db: SelectDatabase,
  plan: Pick<PlanRow, "id" | "validFrom" | "validTo">,
  candidate: Omit<AssignmentConflictCandidate, "status">,
  excludedAssignmentId?: string,
) {
  const assignments = await db
    .select({
      id: scheduleAssignment.id,
      pattern: scheduleAssignment.pattern,
      weekday: scheduleAssignment.weekday,
      assignmentDate: scheduleAssignment.assignmentDate,
      startMinutes: scheduleAssignment.startMinutes,
      endMinutes: scheduleAssignment.endMinutes,
    })
    .from(scheduleAssignment)
    .where(
      and(
        eq(scheduleAssignment.planId, plan.id),
        eq(scheduleAssignment.tutorId, candidate.tutorId),
        eq(scheduleAssignment.status, "ACTIVE"),
        excludedAssignmentId === undefined
          ? undefined
          : ne(scheduleAssignment.id, excludedAssignmentId),
      ),
    )
    .orderBy(asc(scheduleAssignment.id));

  const candidateWindow = toAssignmentWindow(candidate);

  return assignments.filter((assignment) =>
    assignmentWindowsOverlap(
      candidateWindow,
      toAssignmentWindow(assignment),
      plan.validFrom,
      plan.validTo,
    ),
  );
}

async function assertNoAssignmentConflicts(
  db: SelectDatabase,
  plan: Pick<PlanRow, "id" | "validFrom" | "validTo">,
  candidate: AssignmentConflictCandidate,
  excludedAssignmentId?: string,
) {
  if (candidate.status === "INACTIVE") {
    return;
  }

  const conflicts = await findAssignmentConflicts(
    db,
    plan,
    candidate,
    excludedAssignmentId,
  );

  if (conflicts.length > 0) {
    throw new ScheduleServiceError(
      SCHEDULE_ERROR_CODES.assignmentConflict,
      "The tutor already has an overlapping effective assignment.",
      {
        details: {
          planId: plan.id,
          tutorId: candidate.tutorId,
          conflictingAssignmentIds: conflicts.map((conflict) => conflict.id),
          assignmentDate: candidate.assignmentDate,
        },
      },
    );
  }
}

async function getAssignment(
  db: SelectDatabase,
  assignmentId: string,
): Promise<AssignmentRow | undefined> {
  const [row] = await db
    .select(assignmentSelection)
    .from(scheduleAssignment)
    .innerJoin(tutor, eq(scheduleAssignment.tutorId, tutor.id))
    .innerJoin(career, eq(tutor.primaryCareerId, career.id))
    .where(eq(scheduleAssignment.id, assignmentId))
    .limit(1);

  return row;
}

async function requireAssignment(
  db: SelectDatabase,
  assignmentId: string,
): Promise<AssignmentRow> {
  const assignment = await getAssignment(db, assignmentId);

  if (assignment === undefined) {
    throw new ScheduleServiceError(
      SCHEDULE_ERROR_CODES.assignmentNotFound,
      "The schedule assignment was not found.",
      { details: { assignmentId } },
    );
  }

  return assignment;
}

async function findEffectivePlan(db: SelectDatabase, date: string) {
  const candidatePlans = await db
    .select(planSelection)
    .from(schedulePlan)
    .where(
      and(
        activePlanScope,
        eq(schedulePlan.status, "ACTIVE"),
        lte(schedulePlan.validFrom, date),
        gte(schedulePlan.validTo, date),
      ),
    );

  try {
    return selectEffectiveSchedulePlan(candidatePlans, date) ?? undefined;
  } catch (error) {
    if (error instanceof MultipleActiveSpecialPlansError) {
      throw new ScheduleServiceError(
        SCHEDULE_ERROR_CODES.specialPlanOverlap,
        "More than one active special plan applies to the requested date.",
        {
          details: {
            date,
            conflictingPlanIds: [...error.conflictingPlanIds],
          },
        },
      );
    }

    throw error;
  }
}

function getSafeScheduleConflicts(
  assignments: SafeScheduleAssignment[],
  plan: Pick<PlanRow, "validFrom" | "validTo"> | null,
): SafeScheduleConflict[] {
  if (plan === null) {
    return [];
  }

  const conflictIds = new Map<string, Set<string>>();
  const activeAssignments = assignments.filter(
    (assignment) => assignment.status === "ACTIVE",
  );

  for (let leftIndex = 0; leftIndex < activeAssignments.length; leftIndex += 1) {
    const left = activeAssignments[leftIndex]!;

    for (
      let rightIndex = leftIndex + 1;
      rightIndex < activeAssignments.length;
      rightIndex += 1
    ) {
      const right = activeAssignments[rightIndex]!;

      if (
        left.tutorId !== right.tutorId ||
        !assignmentWindowsOverlap(
          toAssignmentWindow(left),
          toAssignmentWindow(right),
          plan.validFrom,
          plan.validTo,
        )
      ) {
        continue;
      }

      const leftConflicts = conflictIds.get(left.id) ?? new Set<string>();
      leftConflicts.add(right.id);
      conflictIds.set(left.id, leftConflicts);

      const rightConflicts = conflictIds.get(right.id) ?? new Set<string>();
      rightConflicts.add(left.id);
      conflictIds.set(right.id, rightConflicts);
    }
  }

  return [...conflictIds.entries()]
    .sort(([leftId], [rightId]) => leftId.localeCompare(rightId))
    .map(([assignmentId, conflictingAssignmentIds]) => ({
      assignmentId,
      conflictingAssignmentIds: [...conflictingAssignmentIds].sort(),
    }));
}

async function listEligibleScheduleTutors(
  db: SelectDatabase,
): Promise<SafeScheduleTutor[]> {
  const rows = await db
    .select({
      id: tutor.id,
      firstName: tutor.firstName,
      lastName: tutor.lastName,
      preferredDisplayName: tutor.preferredDisplayName,
      careerName: career.name,
      careerColor: career.color,
      status: tutor.status,
    })
    .from(tutor)
    .innerJoin(career, eq(tutor.primaryCareerId, career.id))
    .where(eq(tutor.status, "ACTIVE"))
    .orderBy(asc(tutor.lastName), asc(tutor.firstName), asc(tutor.id));

  return rows.map((row) => ({
    id: row.id,
    formalName: formatTutorName(row),
    displayName: formatTutorName(row, "informal"),
    careerName: row.careerName,
    careerColor: row.careerColor,
    status: row.status,
  }));
}

export function parseCreateSchedulePlanInput(input: unknown) {
  return parseServiceInput(createSchedulePlanInputSchema, input);
}

export function parseUpdateSchedulePlanInput(input: unknown) {
  return parseServiceInput(updateSchedulePlanInputSchema, input);
}

export function parseSchedulePlanStatusInput(input: unknown) {
  return parseServiceInput(schedulePlanStatusInputSchema, input);
}

export function parseCopyScheduleWeekInput(input: unknown) {
  return parseServiceInput(copyScheduleWeekInputSchema, input);
}

export function parseCreateScheduleAssignmentInput(input: unknown) {
  return parseServiceInput(createScheduleAssignmentInputSchema, input);
}

export function parseUpdateScheduleAssignmentInput(input: unknown) {
  return parseServiceInput(updateScheduleAssignmentInputSchema, input);
}

export function parseScheduleAssignmentStatusInput(input: unknown) {
  return parseServiceInput(scheduleAssignmentStatusInputSchema, input);
}

export function parseEffectiveScheduleInput(input: unknown) {
  return parseServiceInput(effectiveScheduleInputSchema, input);
}

export function parseScheduleWorkspaceInput(input: unknown) {
  return parseServiceInput(scheduleWorkspaceInputSchema, input);
}

export async function getScheduleWorkspace(
  db: Database,
  input: unknown = {},
  context: ScheduleMutationContext = {},
): Promise<SafeScheduleWorkspace> {
  const parsed: ParsedScheduleWorkspaceInput = parseScheduleWorkspaceInput(input);
  assertActorProvided(context.actorId);

  return runQuery(async () => {
    await requireActor(db, context.actorId);

    const requestedDate = parsed.date ?? resolveDefaultOperationalDate();
    const planRows = await db
      .select(planSelection)
      .from(schedulePlan)
      .where(activePlanScope)
      .orderBy(asc(schedulePlan.kind), asc(schedulePlan.validFrom), asc(schedulePlan.name));
    const plans = planRows.map(toSafePlan);

    const selectedPlanRow =
      parsed.planId === undefined
        ? undefined
        : planRows.find((plan) => plan.id === parsed.planId);

    if (parsed.planId !== undefined && selectedPlanRow === undefined) {
      throw new ScheduleServiceError(
        SCHEDULE_ERROR_CODES.planNotFound,
        "The schedule plan was not found in the active period.",
        { details: { planId: parsed.planId } },
      );
    }

    const effectivePlanRow = await findEffectivePlan(db, requestedDate);
    const fallbackPlanRow = planRows.find((plan) => plan.status === "ACTIVE") ?? planRows[0];
    const selectedPlanRowForResponse =
      selectedPlanRow ?? effectivePlanRow ?? fallbackPlanRow;
    const selectedPlan =
      selectedPlanRowForResponse === undefined
        ? null
        : toSafePlan(selectedPlanRowForResponse);

    const assignments =
      selectedPlan === null
        ? []
        : (
            await db
              .select(assignmentSelection)
              .from(scheduleAssignment)
              .innerJoin(tutor, eq(scheduleAssignment.tutorId, tutor.id))
              .innerJoin(career, eq(tutor.primaryCareerId, career.id))
              .where(eq(scheduleAssignment.planId, selectedPlan.id))
              .orderBy(
                asc(scheduleAssignment.status),
                asc(scheduleAssignment.assignmentDate),
                asc(scheduleAssignment.weekday),
                asc(scheduleAssignment.startMinutes),
              )
          ).map(toSafeAssignment);

    return {
      plans,
      selectedPlan,
      assignments,
      eligibleTutors: await listEligibleScheduleTutors(db),
      conflicts: getSafeScheduleConflicts(
        assignments,
        selectedPlanRowForResponse ?? null,
      ),
      requestedDate: parsed.date ?? null,
      effective: {
        date: requestedDate,
      },
    };
  });
}

export async function listSchedulePlans(
  db: Database,
  input: unknown,
): Promise<SafeSchedulePlan[]> {
  const parsed = parseServiceInput(schedulePlanListInputSchema, input);

  return runQuery(async () => {
    if (parsed.cycleId !== undefined) {
      await requireCycle(db, parsed.cycleId);
    }

    const conditions = [
      parsed.cycleId === undefined
        ? activePlanScope
        : eq(schedulePlan.cycleId, parsed.cycleId),
    ];
    if (parsed.status !== undefined) {
      conditions.push(eq(schedulePlan.status, parsed.status));
    }

    const rows = await db
      .select(planSelection)
      .from(schedulePlan)
      .where(and(...conditions))
      .orderBy(asc(schedulePlan.kind), asc(schedulePlan.validFrom), asc(schedulePlan.name));

    return rows.map(toSafePlan);
  });
}

export async function getSchedulePlan(
  db: Database,
  planId: string,
): Promise<SafeSchedulePlan> {
  const parsedPlanId = parseIdentifier(planId, "planId");

  return runQuery(async () => toSafePlan(await requirePlan(db, parsedPlanId)));
}

/** The active plan and its active assignments, for a week inside the plan's validity. */
export async function getSchedulePlanForWeek(
  db: Database,
  planId: string,
  input: unknown,
): Promise<SchedulePlanWeek> {
  const parsedPlanId = parseIdentifier(planId, "planId");
  const { week }: ParsedScheduleWeekImageInput = parseServiceInput(
    scheduleWeekImageInputSchema,
    input,
  );

  return runQuery(async () => {
    const [plan] = await db
      .select(planSelection)
      .from(schedulePlan)
      .where(
        and(
          activePlanScope,
          eq(schedulePlan.id, parsedPlanId),
          eq(schedulePlan.status, "ACTIVE"),
        ),
      )
      .limit(1);

    if (plan === undefined) {
      throw new ScheduleServiceError(
        SCHEDULE_ERROR_CODES.planNotFound,
        "The schedule plan was not found in the active period.",
        { details: { planId: parsedPlanId } },
      );
    }

    if (week > plan.validTo || addCalendarDays(week, 6) < plan.validFrom) {
      throw new ScheduleServiceError(
        SCHEDULE_ERROR_CODES.validationError,
        "The week is outside the plan validity.",
        {
          details: {
            planId: plan.id,
            week,
            validFrom: plan.validFrom,
            validTo: plan.validTo,
          },
        },
      );
    }

    const assignments = await db
      .select(assignmentSelection)
      .from(scheduleAssignment)
      .innerJoin(tutor, eq(scheduleAssignment.tutorId, tutor.id))
      .innerJoin(career, eq(tutor.primaryCareerId, career.id))
      .where(
        and(
          eq(scheduleAssignment.planId, plan.id),
          eq(scheduleAssignment.status, "ACTIVE"),
        ),
      )
      .orderBy(asc(scheduleAssignment.startMinutes), asc(scheduleAssignment.id));

    return { plan: toSafePlan(plan), assignments: assignments.map(toSafeAssignment) };
  });
}

export async function createSchedulePlan(
  db: Database,
  input: unknown,
  context: ScheduleMutationContext = {},
): Promise<SafeSchedulePlan> {
  const parsed = parseCreateSchedulePlanInput(input);
  assertActorProvided(context.actorId);

  return runMutation(db, async (transaction) => {
    await lockSchedulePlanWrites(transaction);
    const actor = await requireActor(transaction, context.actorId);

    const candidate = {
      id: unsavedPlanId,
      kind: parsed.kind,
      validFrom: parsed.validFrom,
      validTo: parsed.validTo,
    } as const;

    if (parsed.status === "ACTIVE") {
      await assertPlanCanBeActive(transaction, candidate);
    }

    const [created] = await transaction
      .insert(schedulePlan)
      .values({
        cycleId: null,
        name: parsed.name,
        kind: parsed.kind,
        validFrom: parsed.validFrom,
        validTo: parsed.validTo,
        status: parsed.status,
      })
      .returning(planSelection);

    if (created === undefined) {
      throw new ScheduleServiceError(
        SCHEDULE_ERROR_CODES.transactionFailed,
        "The schedule plan could not be created.",
      );
    }

    await recordAuditEvent(transaction, {
      actorId: actor.id,
      action: "schedule_plan.created",
      entityType: "schedule_plan",
      entityId: created.id,
      metadata: {
        cycleId: created.cycleId,
        kind: created.kind,
        validFrom: created.validFrom,
        validTo: created.validTo,
        status: created.status,
      },
      requestId: context.requestId ?? null,
      ipAddress: context.ipAddress ?? null,
    });

    return toSafePlan(created);
  });
}

export async function copyScheduleWeek(
  db: Database,
  sourcePlanId: string,
  input: unknown,
  context: ScheduleMutationContext = {},
): Promise<ScheduleWeekCopy> {
  const parsedSourcePlanId = parseIdentifier(sourcePlanId, "sourcePlanId");
  const parsed: ParsedCopyScheduleWeekInput = parseCopyScheduleWeekInput(input);
  assertActorProvided(context.actorId);

  return runMutation(db, async (transaction) => {
    await lockSchedulePlanWrites(transaction);
    const actor = await requireActor(transaction, context.actorId);
    // The source row lock also blocks concurrent assignment writes to it.
    const source = await requirePlanForWrite(transaction, parsedSourcePlanId);

    if (source.status !== "ACTIVE") {
      throw new ScheduleServiceError(
        SCHEDULE_ERROR_CODES.planNotFound,
        "The schedule plan to copy is not active.",
        { details: { planId: source.id } },
      );
    }

    const validFrom = parsed.weekStart;
    const validTo = addCalendarDays(validFrom, 6);
    await assertPlanCanBeActive(transaction, {
      id: unsavedPlanId,
      kind: "SPECIAL",
      validFrom,
      validTo,
    });

    const [created] = await transaction
      .insert(schedulePlan)
      .values({
        cycleId: null,
        name: parsed.name,
        kind: "SPECIAL",
        validFrom,
        validTo,
        status: "ACTIVE",
      })
      .returning(planSelection);

    if (created === undefined) {
      throw new ScheduleServiceError(
        SCHEDULE_ERROR_CODES.transactionFailed,
        "The schedule plan could not be created.",
      );
    }

    const weekAssignments = await transaction
      .select({
        tutorId: scheduleAssignment.tutorId,
        tutorStatus: tutor.status,
        pattern: scheduleAssignment.pattern,
        weekday: scheduleAssignment.weekday,
        assignmentDate: scheduleAssignment.assignmentDate,
        startMinutes: scheduleAssignment.startMinutes,
        endMinutes: scheduleAssignment.endMinutes,
        kind: scheduleAssignment.kind,
        modality: scheduleAssignment.modality,
      })
      .from(scheduleAssignment)
      .innerJoin(tutor, eq(scheduleAssignment.tutorId, tutor.id))
      .where(
        and(
          eq(scheduleAssignment.planId, source.id),
          eq(scheduleAssignment.status, "ACTIVE"),
          or(
            eq(scheduleAssignment.pattern, "WEEKDAY"),
            between(scheduleAssignment.assignmentDate, validFrom, validTo),
          ),
        ),
      );
    const copies = weekAssignments
      .filter((assignment) => assignment.tutorStatus === "ACTIVE")
      .map((assignment) => ({
        planId: created.id,
        tutorId: assignment.tutorId,
        pattern: assignment.pattern,
        weekday: assignment.weekday,
        assignmentDate: assignment.assignmentDate,
        startMinutes: assignment.startMinutes,
        endMinutes: assignment.endMinutes,
        kind: assignment.kind,
        modality: assignment.modality,
      }));

    if (copies.length > 0) {
      await transaction.insert(scheduleAssignment).values(copies);
    }

    const copiedAssignments = copies.length;
    const skippedAssignments = weekAssignments.length - copies.length;

    await recordAuditEvent(transaction, {
      actorId: actor.id,
      action: "schedule_plan.created",
      entityType: "schedule_plan",
      entityId: created.id,
      metadata: {
        cycleId: created.cycleId,
        kind: created.kind,
        validFrom: created.validFrom,
        validTo: created.validTo,
        status: created.status,
        sourcePlanId: source.id,
        copiedAssignments,
        skippedAssignments,
      },
      requestId: context.requestId ?? null,
      ipAddress: context.ipAddress ?? null,
    });

    return { plan: toSafePlan(created), copiedAssignments, skippedAssignments };
  });
}

export async function updateSchedulePlan(
  db: Database,
  planId: string,
  input: unknown,
  context: ScheduleMutationContext = {},
): Promise<SafeSchedulePlan> {
  const parsedPlanId = parseIdentifier(planId, "planId");
  const parsed = parseUpdateSchedulePlanInput(input);
  assertActorProvided(context.actorId);

  return runMutation(db, async (transaction) => {
    await lockSchedulePlanWrites(transaction);
    const actor = await requireActor(transaction, context.actorId);
    const existing = await requirePlanForWrite(transaction, parsedPlanId);
    const validFrom = parsed.validFrom ?? existing.validFrom;
    const validTo = parsed.validTo ?? existing.validTo;

    if (validFrom > validTo) {
      throw new ScheduleServiceError(
        SCHEDULE_ERROR_CODES.validationError,
        "The plan validity must end on or after its start.",
        { details: { validFrom, validTo } },
      );
    }

    const candidate = {
      id: existing.id,
      kind: existing.kind,
      validFrom,
      validTo,
    };
    if (existing.status === "ACTIVE") {
      await assertPlanCanBeActive(transaction, candidate);
    }

    const changedFields: string[] = [];
    if (parsed.name !== undefined && parsed.name !== existing.name) {
      changedFields.push("name");
    }
    if (validFrom !== existing.validFrom) {
      changedFields.push("validFrom");
    }
    if (validTo !== existing.validTo) {
      changedFields.push("validTo");
    }

    const [updated] = await transaction
      .update(schedulePlan)
      .set({
        ...(parsed.name === undefined ? {} : { name: parsed.name }),
        validFrom,
        validTo,
        updatedAt: new Date(),
      })
      .where(eq(schedulePlan.id, existing.id))
      .returning(planSelection);

    if (updated === undefined) {
      throw new ScheduleServiceError(
        SCHEDULE_ERROR_CODES.planNotFound,
        "The schedule plan was not found.",
        { details: { planId: existing.id } },
      );
    }

    await recordAuditEvent(transaction, {
      actorId: actor.id,
      action: "schedule_plan.updated",
      entityType: "schedule_plan",
      entityId: updated.id,
      metadata: { changedFields },
      requestId: context.requestId ?? null,
      ipAddress: context.ipAddress ?? null,
    });

    return toSafePlan(updated);
  });
}

export async function transitionSchedulePlanStatus(
  db: Database,
  planId: string,
  input: unknown,
  context: ScheduleMutationContext = {},
): Promise<SafeSchedulePlan> {
  const parsedPlanId = parseIdentifier(planId, "planId");
  const parsed: ParsedSchedulePlanStatusInput = parseSchedulePlanStatusInput(input);
  assertActorProvided(context.actorId);

  return runMutation(db, async (transaction) => {
    await lockSchedulePlanWrites(transaction);
    const actor = await requireActor(transaction, context.actorId);
    const existing = await requirePlanForWrite(transaction, parsedPlanId);

    if (existing.status === parsed.status) {
      throw new ScheduleServiceError(
        SCHEDULE_ERROR_CODES.statusAlreadySet,
        "The schedule plan already has the requested status.",
        { details: { planId: existing.id, status: parsed.status } },
      );
    }

    if (parsed.status === "ACTIVE") {
      await assertPlanCanBeActive(transaction, existing);
    }

    const [updated] = await transaction
      .update(schedulePlan)
      .set({ status: parsed.status, updatedAt: new Date() })
      .where(eq(schedulePlan.id, existing.id))
      .returning(planSelection);

    if (updated === undefined) {
      throw new ScheduleServiceError(
        SCHEDULE_ERROR_CODES.planNotFound,
        "The schedule plan was not found.",
        { details: { planId: existing.id } },
      );
    }

    await recordAuditEvent(transaction, {
      actorId: actor.id,
      action: "schedule_plan.status_changed",
      entityType: "schedule_plan",
      entityId: updated.id,
      metadata: {
        previousStatus: existing.status,
        status: updated.status,
      },
      requestId: context.requestId ?? null,
      ipAddress: context.ipAddress ?? null,
    });

    return toSafePlan(updated);
  });
}

export const setSchedulePlanStatus = transitionSchedulePlanStatus;

export async function resolveEffectivePlan(
  db: Database,
  input: unknown,
): Promise<SafeSchedulePlan | null> {
  const parsed = parseEffectiveScheduleInput(input);

  return runQuery(async () => {
    const plan = await findEffectivePlan(db, parsed.date);

    return plan === undefined ? null : toSafePlan(plan);
  });
}

export async function listScheduleAssignments(
  db: Database,
  input: unknown,
): Promise<SafeScheduleAssignment[]> {
  const parsed = parseServiceInput(scheduleAssignmentListInputSchema, input);

  return runQuery(async () => {
    await requirePlan(db, parsed.planId);
    const conditions = [eq(scheduleAssignment.planId, parsed.planId)];
    if (parsed.status !== undefined) {
      conditions.push(eq(scheduleAssignment.status, parsed.status));
    }

    const rows = await db
      .select(assignmentSelection)
      .from(scheduleAssignment)
      .innerJoin(tutor, eq(scheduleAssignment.tutorId, tutor.id))
      .innerJoin(career, eq(tutor.primaryCareerId, career.id))
      .where(and(...conditions))
      .orderBy(
        asc(scheduleAssignment.status),
        asc(scheduleAssignment.assignmentDate),
        asc(scheduleAssignment.weekday),
        asc(scheduleAssignment.startMinutes),
      );

    return rows.map(toSafeAssignment);
  });
}

export async function createScheduleAssignment(
  db: Database,
  input: unknown,
  context: ScheduleMutationContext = {},
): Promise<SafeScheduleAssignment> {
  const parsed: ParsedCreateScheduleAssignmentInput =
    parseCreateScheduleAssignmentInput(input);
  assertActorProvided(context.actorId);

  return runMutation(db, async (transaction) => {
    const actor = await requireActor(transaction, context.actorId);
    const plan = await requirePlanForWrite(transaction, parsed.planId);
    await requireEligibleTutor(transaction, parsed.tutorId);
    assertAssignmentDateWithinPlan(parsed.assignmentDate ?? null, plan);

    const candidate = {
      ...parsed,
      weekday: parsed.weekday ?? null,
      assignmentDate: parsed.assignmentDate ?? null,
      modality: parsed.modality,
      status: "ACTIVE" as const,
    };
    await assertNoAssignmentConflicts(transaction, plan, candidate);

    const [created] = await transaction
      .insert(scheduleAssignment)
      .values({
        planId: parsed.planId,
        tutorId: parsed.tutorId,
        pattern: parsed.pattern,
        weekday: parsed.weekday ?? null,
        assignmentDate: parsed.assignmentDate ?? null,
        startMinutes: parsed.startMinutes,
        endMinutes: parsed.endMinutes,
        kind: parsed.kind,
        modality: parsed.modality,
        status: "ACTIVE",
      })
      .returning({ id: scheduleAssignment.id });

    if (created === undefined) {
      throw new ScheduleServiceError(
        SCHEDULE_ERROR_CODES.transactionFailed,
        "The schedule assignment could not be created.",
      );
    }

    await recordAuditEvent(transaction, {
      actorId: actor.id,
      action: "schedule_assignment.created",
      entityType: "schedule_assignment",
      entityId: created.id,
      metadata: {
        planId: parsed.planId,
        tutorId: parsed.tutorId,
        pattern: parsed.pattern,
        assignmentDate: parsed.assignmentDate ?? null,
        weekday: parsed.weekday ?? null,
        startMinutes: parsed.startMinutes,
        endMinutes: parsed.endMinutes,
        kind: parsed.kind,
      },
      requestId: context.requestId ?? null,
      ipAddress: context.ipAddress ?? null,
    });

    return toSafeAssignment(await requireAssignment(transaction, created.id));
  });
}

export async function updateScheduleAssignment(
  db: Database,
  assignmentId: string,
  input: unknown,
  context: ScheduleMutationContext = {},
): Promise<SafeScheduleAssignment> {
  const parsedAssignmentId = parseIdentifier(assignmentId, "assignmentId");
  const parsed: ParsedUpdateScheduleAssignmentInput =
    parseUpdateScheduleAssignmentInput(input);
  assertActorProvided(context.actorId);

  return runMutation(db, async (transaction) => {
    const actor = await requireActor(transaction, context.actorId);
    const existing = await requireAssignment(transaction, parsedAssignmentId);
    const plan = await requirePlanForWrite(transaction, existing.planId);
    const tutorId = parsed.tutorId ?? existing.tutorId;
    await requireEligibleTutor(transaction, tutorId);
    assertAssignmentDateWithinPlan(parsed.assignmentDate ?? null, plan);

    const candidate = {
      tutorId,
      pattern: parsed.pattern,
      weekday: parsed.weekday ?? null,
      assignmentDate: parsed.assignmentDate ?? null,
      startMinutes: parsed.startMinutes,
      endMinutes: parsed.endMinutes,
      status: existing.status,
    };
    await assertNoAssignmentConflicts(
      transaction,
      plan,
      candidate,
      existing.id,
    );

    const changedFields: string[] = [];
    if (tutorId !== existing.tutorId) changedFields.push("tutorId");
    if (candidate.pattern !== existing.pattern) changedFields.push("pattern");
    if (candidate.weekday !== existing.weekday) changedFields.push("weekday");
    if (candidate.assignmentDate !== existing.assignmentDate) {
      changedFields.push("assignmentDate");
    }
    if (candidate.startMinutes !== existing.startMinutes) {
      changedFields.push("startMinutes");
    }
    if (candidate.endMinutes !== existing.endMinutes) changedFields.push("endMinutes");
    if (parsed.kind !== existing.kind) changedFields.push("kind");
    if (parsed.modality !== existing.modality) changedFields.push("modality");

    const [updated] = await transaction
      .update(scheduleAssignment)
      .set({
        tutorId,
        pattern: parsed.pattern,
        weekday: parsed.weekday ?? null,
        assignmentDate: parsed.assignmentDate ?? null,
        startMinutes: parsed.startMinutes,
        endMinutes: parsed.endMinutes,
        kind: parsed.kind,
        modality: parsed.modality,
        updatedAt: new Date(),
      })
      .where(eq(scheduleAssignment.id, existing.id))
      .returning({ id: scheduleAssignment.id });

    if (updated === undefined) {
      throw new ScheduleServiceError(
        SCHEDULE_ERROR_CODES.assignmentNotFound,
        "The schedule assignment was not found.",
        { details: { assignmentId: existing.id } },
      );
    }

    await recordAuditEvent(transaction, {
      actorId: actor.id,
      action: "schedule_assignment.updated",
      entityType: "schedule_assignment",
      entityId: updated.id,
      metadata: { changedFields },
      requestId: context.requestId ?? null,
      ipAddress: context.ipAddress ?? null,
    });

    return toSafeAssignment(await requireAssignment(transaction, updated.id));
  });
}

export async function transitionScheduleAssignmentStatus(
  db: Database,
  assignmentId: string,
  input: unknown,
  context: ScheduleMutationContext = {},
): Promise<SafeScheduleAssignment> {
  const parsedAssignmentId = parseIdentifier(assignmentId, "assignmentId");
  const parsed: ParsedScheduleAssignmentStatusInput =
    parseScheduleAssignmentStatusInput(input);
  assertActorProvided(context.actorId);

  return runMutation(db, async (transaction) => {
    const actor = await requireActor(transaction, context.actorId);
    const existing = await requireAssignment(transaction, parsedAssignmentId);
    const plan = await requirePlanForWrite(transaction, existing.planId);

    if (existing.status === parsed.status) {
      throw new ScheduleServiceError(
        SCHEDULE_ERROR_CODES.statusAlreadySet,
        "The schedule assignment already has the requested status.",
        { details: { assignmentId: existing.id, status: parsed.status } },
      );
    }

    await requireEligibleTutor(transaction, existing.tutorId);
    await assertNoAssignmentConflicts(
      transaction,
      plan,
      {
        tutorId: existing.tutorId,
        pattern: existing.pattern,
        weekday: existing.weekday,
        assignmentDate: existing.assignmentDate,
        startMinutes: existing.startMinutes,
        endMinutes: existing.endMinutes,
        status: parsed.status,
      },
      existing.id,
    );

    const [updated] = await transaction
      .update(scheduleAssignment)
      .set({ status: parsed.status, updatedAt: new Date() })
      .where(eq(scheduleAssignment.id, existing.id))
      .returning({ id: scheduleAssignment.id });

    if (updated === undefined) {
      throw new ScheduleServiceError(
        SCHEDULE_ERROR_CODES.assignmentNotFound,
        "The schedule assignment was not found.",
        { details: { assignmentId: existing.id } },
      );
    }

    await recordAuditEvent(transaction, {
      actorId: actor.id,
      action: "schedule_assignment.status_changed",
      entityType: "schedule_assignment",
      entityId: updated.id,
      metadata: { previousStatus: existing.status, status: parsed.status },
      requestId: context.requestId ?? null,
      ipAddress: context.ipAddress ?? null,
    });

    return toSafeAssignment(await requireAssignment(transaction, updated.id));
  });
}

export const setScheduleAssignmentStatus = transitionScheduleAssignmentStatus;
