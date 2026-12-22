import { requireApiRole } from "@/auth/authorization";
import { getDatabase } from "@/db/client";
import {
  invalidScheduleRequestResponse,
  parseSchedulePathId,
  parseScheduleWeekImageQuery,
  scheduleErrorResponse,
} from "@/features/schedules/schedule-api";
import { getSchedulePlanForWeek } from "@/features/schedules/schedule-service";
import { renderScheduleWeekImage } from "@/features/schedules/schedule-week-image";
import { buildScheduleWeekImageModel } from "@/features/schedules/schedule-week-image-model";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ScheduleWeekImageRouteContext = {
  params: Promise<{ planId: string }>;
};

export async function GET(
  request: Request,
  context: ScheduleWeekImageRouteContext,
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

  const parsedQuery = parseScheduleWeekImageQuery(request);

  if (!parsedQuery.success) {
    return invalidScheduleRequestResponse(parsedQuery.error);
  }

  const { week } = parsedQuery.data;

  try {
    const { assignments, plan } = await getSchedulePlanForWeek(
      getDatabase(),
      parsedPlanId.data,
      parsedQuery.data,
    );
    const image = await renderScheduleWeekImage(
      buildScheduleWeekImageModel(plan, assignments, week),
    );

    return new Response(image, {
      headers: {
        "Cache-Control": "no-store",
        "Content-Disposition": `inline; filename="horario-${week}.png"`,
        "Content-Type": "image/png",
      },
    });
  } catch (error) {
    return scheduleErrorResponse(error);
  }
}
