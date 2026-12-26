import { requireApiRole } from "@/auth/authorization";
import { getDatabase } from "@/db/client";
import {
  getHourRequestContext,
  hourErrorResponse,
  hourJsonResponse,
  invalidHourRequestResponse,
  parseHourJsonBody,
} from "@/features/hours/hour-api";
import { resetHourCredits } from "@/features/hours/hour-service";
import { resetHourCreditsInputSchema } from "@/features/hours/hour-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const authorization = await requireApiRole("ADMIN");

  if (authorization instanceof Response) {
    return authorization;
  }

  const parsedBody = await parseHourJsonBody(request, resetHourCreditsInputSchema);

  if (!parsedBody.success) {
    return invalidHourRequestResponse(parsedBody.error);
  }

  try {
    const { replayed, ...result } = await resetHourCredits(
      getDatabase(),
      parsedBody.data,
      getHourRequestContext(request, authorization.id),
    );

    return hourJsonResponse(result, replayed ? 200 : 201);
  } catch (error) {
    return hourErrorResponse(error);
  }
}
