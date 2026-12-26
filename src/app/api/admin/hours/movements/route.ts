import { requireApiRole } from "@/auth/authorization";
import { getDatabase } from "@/db/client";
import {
  hourErrorResponse,
  hourJsonResponse,
  getHourRequestContext,
  parseHourJsonBody,
  parseHourMovementHistoryQuery,
  hourMovementRequestSchema,
  invalidHourRequestResponse,
} from "@/features/hours/hour-api";
import {
  listHourMovements,
  recordBulkHourMovement,
} from "@/features/hours/hour-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const authorization = await requireApiRole("ADMIN");

  if (authorization instanceof Response) {
    return authorization;
  }

  const parsedQuery = parseHourMovementHistoryQuery(request);

  if (!parsedQuery.success) {
    return invalidHourRequestResponse(parsedQuery.error);
  }

  try {
    return hourJsonResponse(await listHourMovements(getDatabase(), parsedQuery.data));
  } catch (error) {
    return hourErrorResponse(error);
  }
}

export async function POST(request: Request) {
  const authorization = await requireApiRole("ADMIN");

  if (authorization instanceof Response) {
    return authorization;
  }

  const parsedBody = await parseHourJsonBody(request, hourMovementRequestSchema);

  if (!parsedBody.success) {
    return invalidHourRequestResponse(parsedBody.error);
  }

  try {
    const { replayed, ...result } = await recordBulkHourMovement(
      getDatabase(),
      parsedBody.data,
      getHourRequestContext(request, authorization.id),
    );

    return hourJsonResponse(result, replayed ? 200 : 201);
  } catch (error) {
    return hourErrorResponse(error);
  }
}
