export type EffectiveSchedulePlanKind = "REGULAR" | "SPECIAL";
export type EffectiveScheduleRecordStatus = "ACTIVE" | "INACTIVE";
export type EffectiveScheduleAssignmentPattern = "WEEKDAY" | "DATE";

export type EffectiveSchedulePlanCandidate = {
  id: string;
  kind: EffectiveSchedulePlanKind;
  status: EffectiveScheduleRecordStatus;
  validFrom: string;
  validTo: string;
  updatedAt: Date;
};

export type EffectiveScheduleAssignmentCandidate = {
  id: string;
  planId: string;
  pattern: EffectiveScheduleAssignmentPattern;
  weekday: number | null;
  assignmentDate: string | null;
  startMinutes: number;
};

export class MultipleActiveSpecialPlansError extends Error {
  readonly conflictingPlanIds: readonly string[];

  constructor(conflictingPlanIds: readonly string[]) {
    super("More than one active special plan applies to the requested date.");
    this.name = "MultipleActiveSpecialPlansError";
    this.conflictingPlanIds = [...conflictingPlanIds];
  }
}

export function getIsoWeekday(date: string): number {
  const weekday = new Date(`${date}T00:00:00.000Z`).getUTCDay();
  return weekday === 0 ? 7 : weekday;
}

export function selectEffectiveSchedulePlan<
  T extends EffectiveSchedulePlanCandidate,
>(plans: readonly T[], date: string): T | null {
  const applicablePlans = plans.filter(
    (plan) =>
      plan.status === "ACTIVE" &&
      plan.validFrom <= date &&
      plan.validTo >= date,
  );

  const specialPlans = applicablePlans
    .filter((plan) => plan.kind === "SPECIAL")
    .sort(
      (left, right) =>
        left.validFrom.localeCompare(right.validFrom) ||
        left.id.localeCompare(right.id),
    );

  if (specialPlans.length > 1) {
    throw new MultipleActiveSpecialPlansError(
      specialPlans.map((plan) => plan.id),
    );
  }

  if (specialPlans[0] !== undefined) {
    return specialPlans[0];
  }

  const regularPlans = applicablePlans
    .filter((plan) => plan.kind === "REGULAR")
    .sort(
      (left, right) =>
        right.updatedAt.getTime() - left.updatedAt.getTime() ||
        left.id.localeCompare(right.id),
    );

  return regularPlans[0] ?? null;
}

export function selectAssignmentsForDate<
  T extends EffectiveScheduleAssignmentCandidate,
>(assignments: readonly T[], planId: string, date: string): T[] {
  const weekday = getIsoWeekday(date);

  return assignments
    .filter(
      (assignment) =>
        assignment.planId === planId &&
        ((assignment.pattern === "WEEKDAY" && assignment.weekday === weekday) ||
          (assignment.pattern === "DATE" &&
            assignment.assignmentDate === date)),
    )
    .sort(
      (left, right) =>
        left.startMinutes - right.startMinutes ||
        left.id.localeCompare(right.id),
    );
}
