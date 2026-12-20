import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { getAuditRequestContext } from "./audit-request-context";

describe("audit request context", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each(["203.0.113.12", "2001:db8::1"])(
    "records the single address %s set by the trusted proxy",
    (address) => {
      vi.stubEnv("VERCEL", "1");
      const request = new Request("http://localhost/api/admin/cycles", {
        headers: {
          "x-request-id": "admin-cycle-close-1",
          "x-forwarded-for": address,
        },
      });

      expect(getAuditRequestContext(request)).toEqual({
        requestId: "admin-cycle-close-1",
        ipAddress: address,
      });
    },
  );

  it.each([undefined, "", "0", "true"])(
    "omits client-supplied addresses when the platform marker is %j",
    (marker) => {
      vi.stubEnv("VERCEL", marker);
      const request = new Request("http://localhost/api/admin/cycles", {
        headers: {
          "x-request-id": "admin-cycle-close-1",
          "x-forwarded-for": "203.0.113.12",
          "x-real-ip": "203.0.113.12",
        },
      });

      expect(getAuditRequestContext(request)).toEqual({
        requestId: "admin-cycle-close-1",
      });
    },
  );

  it.each([
    ["multi-hop", "203.0.113.12, 10.0.0.1"],
    ["malformed", "authorization-token"],
    ["address with a port", "203.0.113.12:443"],
    ["scoped IPv6", "fe80::1%eth0"],
    ["empty", ""],
  ])("omits a %s forwarded value without falling back", (_case, forwardedFor) => {
    vi.stubEnv("VERCEL", "1");
    const request = new Request("http://localhost/api/admin/cycles", {
      headers: {
        "x-forwarded-for": forwardedFor,
        "x-real-ip": "203.0.113.13",
      },
    });

    expect(getAuditRequestContext(request)).toEqual({});
  });

  it("omits the address of a direct request without forwarding headers", () => {
    vi.stubEnv("VERCEL", "1");

    expect(
      getAuditRequestContext(new Request("http://localhost/api/admin/cycles")),
    ).toEqual({});
  });

  it("drops a sensitive request ID", () => {
    const request = new Request("http://localhost/api/admin/cycles", {
      headers: { "x-request-id": "student@example.test" },
    });

    expect(getAuditRequestContext(request)).toEqual({});
  });

  it.each([
    "Bearer.secret-token-value",
    "basic.credentials",
    "sk_live_privatevalue",
    "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyIn0.signature",
    "1234567890",
  ])("drops credential-like request ID %s", (requestId) => {
    const request = new Request("http://localhost/api/admin/cycles", {
      headers: { "x-request-id": requestId },
    });

    expect(getAuditRequestContext(request)).toEqual({});
  });
});
