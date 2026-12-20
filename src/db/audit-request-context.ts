import "server-only";

import { isIP } from "node:net";

import { getServerEnv } from "@/config/env";

import { isSafeAuditRequestId } from "./audit-validation";

export type AuditRequestContext = {
  requestId?: string;
  ipAddress?: string;
};

function getHeader(request: Request, name: string, maxLength: number) {
  const value = request.headers.get(name)?.trim();
  return value !== undefined && value.length > 0 && value.length <= maxLength
    ? value
    : undefined;
}

// Vercel overwrites X-Forwarded-For with the client address. Any other server
// passes the header through from the client, so its value proves nothing there.
function getTrustedClientAddress(request: Request) {
  if (getServerEnv().VERCEL !== "1") {
    return undefined;
  }

  const address = getHeader(request, "x-forwarded-for", 45);
  return address !== undefined && !address.includes("%") && isIP(address) !== 0
    ? address
    : undefined;
}

export function getAuditRequestContext(request: Request): AuditRequestContext {
  const suppliedRequestId = getHeader(request, "x-request-id", 255);
  const ipAddress = getTrustedClientAddress(request);

  return {
    ...(isSafeAuditRequestId(suppliedRequestId)
      ? { requestId: suppliedRequestId.trim() }
      : {}),
    ...(ipAddress === undefined ? {} : { ipAddress }),
  };
}
