import { addCalendarDays } from "@/shared/argentina-business-time";
import { getCareerAbbreviation } from "@/shared/career-abbreviation";
import type { CareerColor } from "@/shared/career-color";
import { getIsoWeekday, selectAssignmentsForDate } from "@/shared/effective-schedule";
import { SCHEDULE_MODALITY_LABELS } from "@/shared/schedule-modality";

import type { SafeScheduleAssignment, SafeSchedulePlan } from "./schedule-service";
import {
  formatAssignmentTime,
  formatDate,
  toAssignmentView,
  WEEKDAY_LABELS,
  withDisplayNames,
  type AssignmentView,
} from "./schedule-view-model";

/**
 * Everything the shared image may show. The image leaves the application, so formal names,
 * identifiers, contacts, and assignment kinds must not be added here.
 */
export type ScheduleWeekImageModel = {
  title: string;
  period: string;
  days: ScheduleWeekImageDay[];
};

export type ScheduleWeekImageDay = {
  /** Column heading, such as `LUN 08/03`. */
  heading: string;
  timeRanges: ScheduleWeekImageTimeRange[];
};

export type ScheduleWeekImageTimeRange = {
  /** Such as `08:00–10:00`. */
  time: string;
  blocks: ScheduleWeekImageBlock[];
};

export type ScheduleWeekImageBlock = {
  displayName: string;
  careerColor: CareerColor;
  /** Career abbreviation, followed by the modality when it is virtual. */
  detail: string;
};

const FRIDAY = 5;

function toBlock(assignment: AssignmentView): ScheduleWeekImageBlock {
  const abbreviation = getCareerAbbreviation(assignment.careerName);

  return {
    displayName: assignment.displayName,
    careerColor: assignment.careerColor,
    detail:
      assignment.modality === "VIRTUAL"
        ? `${abbreviation} · ${SCHEDULE_MODALITY_LABELS.VIRTUAL}`
        : abbreviation,
  };
}

function groupByTimeRange(assignments: readonly AssignmentView[]): ScheduleWeekImageTimeRange[] {
  const ordered = [...assignments].sort(
    (left, right) =>
      left.startMinutes - right.startMinutes ||
      left.endMinutes - right.endMinutes ||
      left.displayName.localeCompare(right.displayName, "es-AR"),
  );
  const blocksByTime = new Map<string, ScheduleWeekImageBlock[]>();

  for (const assignment of ordered) {
    const time = formatAssignmentTime(assignment);
    blocksByTime.set(time, [...(blocksByTime.get(time) ?? []), toBlock(assignment)]);
  }

  return [...blocksByTime].map(([time, blocks]) => ({ time, blocks }));
}

/** The saved week of one plan, from its active assignments. `weekStart` is a Monday. */
export function buildScheduleWeekImageModel(
  plan: SafeSchedulePlan,
  assignments: readonly SafeScheduleAssignment[],
  weekStart: string,
): ScheduleWeekImageModel {
  // Names are told apart across the whole plan, so the image matches the calendar.
  const views = withDisplayNames(assignments.map((assignment) => toAssignmentView(assignment, plan)));
  const days = Array.from({ length: 7 }, (_, offset) => addCalendarDays(weekStart, offset))
    .map((date) => ({
      date,
      assignments:
        date >= plan.validFrom && date <= plan.validTo
          ? selectAssignmentsForDate(views, plan.id, date)
          : [],
    }))
    .filter((day) => getIsoWeekday(day.date) <= FRIDAY || day.assignments.length > 0);

  return {
    title: "Horario de Tutorías",
    period: `Semana del ${formatDate(days[0]!.date)} al ${formatDate(days.at(-1)!.date)}`,
    days: days.map((day) => ({
      heading: `${WEEKDAY_LABELS[getIsoWeekday(day.date)]} ${formatDate(day.date).slice(0, 5)}`,
      timeRanges: groupByTimeRange(day.assignments),
    })),
  };
}
