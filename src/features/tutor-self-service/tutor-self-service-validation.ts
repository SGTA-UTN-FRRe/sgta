import { z } from "zod";

import { dateOnlySchema } from "@/features/schedules/schedule-validation";
import { addCalendarDays } from "@/shared/argentina-business-time";

/** The longest schedule window one read covers, in days. */
const maxScheduleWindowDays = 7;

export const applicationUserIdSchema = z.string().trim().min(1).max(255);

export const tutorSelfServiceScheduleQuerySchema = z
  .object({
    date: dateOnlySchema.optional(),
    weekStart: dateOnlySchema.optional(),
    weekEnd: dateOnlySchema.optional(),
  })
  .strict()
  .superRefine((input, context) => {
    const hasWeekStart = input.weekStart !== undefined;
    const hasWeekEnd = input.weekEnd !== undefined;

    if (hasWeekStart !== hasWeekEnd) {
      context.addIssue({
        code: "custom",
        path: [hasWeekStart ? "weekEnd" : "weekStart"],
        message: "weekStart and weekEnd must be provided together",
      });
    }

    if (
      input.weekStart !== undefined &&
      input.weekEnd !== undefined &&
      input.weekStart > input.weekEnd
    ) {
      context.addIssue({
        code: "custom",
        path: ["weekEnd"],
        message: "weekEnd must be on or after weekStart",
      });
    }

    if (
      input.weekStart !== undefined &&
      input.weekEnd !== undefined &&
      input.weekEnd > addCalendarDays(input.weekStart, maxScheduleWindowDays - 1)
    ) {
      context.addIssue({
        code: "custom",
        path: ["weekEnd"],
        message: `the week window must span at most ${maxScheduleWindowDays} days`,
      });
    }

    if (
      input.date !== undefined &&
      (input.weekStart !== undefined || input.weekEnd !== undefined)
    ) {
      context.addIssue({
        code: "custom",
        path: ["date"],
        message: "date cannot be combined with a week window",
      });
    }
  });

export const tutorSelfServiceHoursQuerySchema = z.object({}).strict();
export const tutorSelfServiceSummaryQuerySchema = z.object({}).strict();

export type TutorSelfServiceScheduleQuery = z.output<
  typeof tutorSelfServiceScheduleQuerySchema
>;
export type TutorSelfServiceHoursQuery = z.output<
  typeof tutorSelfServiceHoursQuerySchema
>;
