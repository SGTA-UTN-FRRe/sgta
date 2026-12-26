/** `rejectionCode` is `null` when the server may have applied the request anyway. */
export class HourRequestError extends Error {
  readonly rejectionCode: string | null;

  constructor(rejectionCode: string | null) {
    super(rejectionCode ?? "unknown_outcome");
    this.name = "HourRequestError";
    this.rejectionCode = rejectionCode;
  }
}

function getErrorCode(body: unknown) {
  if (typeof body === "object" && body !== null && "error" in body && typeof body.error === "string") {
    return body.error;
  }

  return null;
}

/**
 * Only a 4xx with an error code proves that the server rejected the request.
 * A lost response, a 5xx, or an unreadable body leaves the outcome unknown.
 */
export async function requestJson<T>(input: RequestInfo | URL, init?: RequestInit) {
  let response: Response;

  try {
    response = await fetch(input, {
      ...init,
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        ...init?.headers,
      },
    });
  } catch {
    throw new HourRequestError(null);
  }

  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const rejected = response.status >= 400 && response.status < 500;
    throw new HourRequestError(rejected ? getErrorCode(body) : null);
  }

  if (body === null) {
    throw new HourRequestError(null);
  }

  return body as T;
}

export function getRejectionCode(error: unknown) {
  return error instanceof HourRequestError ? error.rejectionCode : null;
}

const codesBeforeLedgerRead = new Set(["unauthorized", "forbidden", "invalid_request"]);

/** These rejections say nothing about an earlier attempt whose outcome is unknown. */
export function isRejectedBeforeLedgerRead(code: string) {
  return codesBeforeLedgerRead.has(code);
}
