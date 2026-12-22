import { requireApiRole } from "@/auth/authorization";
import { getDatabase } from "@/db/client";
import { copyScheduleWeek } from "@/features/schedules/schedule-service";
import {
  getScheduleRequestContext,
  invalidScheduleRequestResponse,
  parseScheduleJsonBody,
  parseSchedulePathId,
  scheduleErrorResponse,
  scheduleJsonResponse,
  scheduleWeekCopyRequestSchema,
} from "@/features/schedules/schedule-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ScheduleWeekCopyRouteContext = {
  params: Promise<{ planId: string }>;
};

export async function POST(
  request: Request,
  context: ScheduleWeekCopyRouteContext,
) {
  const authorization = await requireApiRole("ADMIN");

  if (authorization instanceof Response) {
    return authorization;
  }

  const { planId } = await context.params;
  const parsedPlanId = parseSchedulePathId(planId);

  if (!parsedPlanId.success) {
    return invalidScheduleRequestResponse();
  }

  const parsedBody = await parseScheduleJsonBody(
    request,
    scheduleWeekCopyRequestSchema,
  );

  if (!parsedBody.success) {
    return invalidScheduleRequestResponse(parsedBody.error);
  }

  try {
    const copy = await copyScheduleWeek(
      getDatabase(),
      parsedPlanId.data,
      parsedBody.data,
      getScheduleRequestContext(request, authorization.id),
    );

    return scheduleJsonResponse(copy, 201);
  } catch (error) {
    return scheduleErrorResponse(error);
  }
}
