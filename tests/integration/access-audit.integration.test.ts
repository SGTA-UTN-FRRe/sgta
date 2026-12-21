import { and, eq, inArray } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { betterAuth } from "better-auth";

import { GET as getAdminCareers } from "@/app/api/admin/settings/careers/route";
import { POST as postAdminUser } from "@/app/api/admin/users/route";
import { requireApiRole, requireRole } from "@/auth/authorization";
import { createAuthOptions } from "@/auth/options";
import type { AuthEnvironment } from "@/auth/options";
import { recordAuditEvent } from "@/db/audit-core";
import type { AuditEventInput } from "@/db/audit-validation";
import { auditEvent, session, user } from "@/db/schema";
import { provisionUser } from "@/auth/provisioning";

import { authMocks, resetAuthMocks } from "./auth-mocks";
import {
  makeJsonRequest,
  resetDatabase,
  seedIdentities,
  waitForBlockedConnections,
} from "./fixtures";
import { getIntegrationDatabase } from "./setup";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", async () => ({
  headers: (await import("./auth-mocks")).authMocks.headers,
}));
vi.mock("next/navigation", async () => ({
  redirect: (await import("./auth-mocks")).authMocks.redirect,
}));
vi.mock("@/auth/index", async () => ({
  getAuth: (await import("./auth-mocks")).authMocks.getAuth,
}));
vi.mock("@/db/client", async () => ({
  getDatabase: (await import("./auth-mocks")).authMocks.getDatabase,
}));

const authEnvironment = {
  NODE_ENV: "test",
  DATABASE_URL: "postgresql://integration.invalid/sgta",
  BETTER_AUTH_URL: "http://localhost:3000",
  BETTER_AUTH_SECRET: "integration-only-secret-123456789012345",
  GOOGLE_CLIENT_ID: "integration-google-client-id",
  GOOGLE_CLIENT_SECRET: "integration-google-client-secret",
  GOOGLE_HOSTED_DOMAIN: undefined,
  TEST_DATABASE_URL: undefined,
} satisfies AuthEnvironment;

async function seedSession(userId: string, id: string) {
  await getIntegrationDatabase().insert(session).values({
    id,
    token: `${id}-token`,
    userId,
    expiresAt: new Date("2030-01-01T00:00:00.000Z"),
  });
}

async function readAccessState() {
  const database = getIntegrationDatabase();

  return {
    users: await database.select().from(user).orderBy(user.id),
    sessions: await database.select().from(session).orderBy(session.id),
    audits: await database.select().from(auditEvent).orderBy(auditEvent.id),
  };
}

beforeEach(async () => {
  await resetDatabase();
  resetAuthMocks();
});

describe("access and audit integration", () => {
  it("persists provisioned roles and applies Google and session gates to real rows", async () => {
    const database = getIntegrationDatabase();
    const { admin, disabled } = await seedIdentities();
    const options = createAuthOptions(authEnvironment, database);
    const google = options.socialProviders?.google;
    const validateUserInfo = options.user?.validateUserInfo;
    const sessionBefore = options.databaseHooks?.session?.create?.before;

    expect(google).toMatchObject({
      disableImplicitSignUp: true,
      disableSignUp: true,
    });
    expect(options.emailAndPassword).toMatchObject({
      enabled: false,
      disableSignUp: true,
    });

    const unknownResult = await validateUserInfo?.({
      user: { email: "unknown.integration@example.test" },
      source: {
        action: "create-user",
        method: "oauth",
        oauth: { providerId: "google" },
      },
    } as never);
    const disabledResult = await validateUserInfo?.({
      user: { email: disabled.email },
      source: {
        action: "create-user",
        method: "oauth",
        oauth: { providerId: "google" },
      },
    } as never);
    const enabledResult = await validateUserInfo?.({
      user: { email: admin.email },
      source: {
        action: "create-user",
        method: "oauth",
        oauth: { providerId: "google" },
      },
    } as never);

    expect(unknownResult?.error).toBe("identity_not_provisioned");
    expect(disabledResult?.error).toBe("identity_not_provisioned");
    expect(enabledResult).toBeUndefined();
    await expect(sessionBefore?.({ userId: admin.id } as never)).resolves.toBe(true);
    await expect(sessionBefore?.({ userId: disabled.id } as never)).resolves.toBe(false);

    const persistedUsers = await database
      .select({ email: user.email, role: user.role, enabled: user.enabled })
      .from(user)
      .orderBy(user.email);
    expect(persistedUsers).toEqual([
      { email: "admin.integration@example.test", role: "ADMIN", enabled: true },
      { email: "disabled.integration@example.test", role: "TUTOR", enabled: false },
      { email: "tutor.integration@example.test", role: "TUTOR", enabled: true },
    ]);
  });

  it("records a post-creation session audit with no credential metadata", async () => {
    const database = getIntegrationDatabase();
    const { admin } = await seedIdentities();
    const options = createAuthOptions(authEnvironment, database);
    const sessionId = "integration-session";

    await database.insert(session).values({
      id: sessionId,
      token: "integration-session-token",
      userId: admin.id,
      expiresAt: new Date("2030-01-01T00:00:00.000Z"),
    });
    await options.databaseHooks?.session?.create?.after?.({
      id: sessionId,
      userId: admin.id,
    } as never);

    const [event] = await database
      .select({
        actorId: auditEvent.actorId,
        action: auditEvent.action,
        entityType: auditEvent.entityType,
        entityId: auditEvent.entityId,
        metadata: auditEvent.metadata,
        createdAt: auditEvent.createdAt,
      })
      .from(auditEvent)
      .where(
        and(
          eq(auditEvent.action, "session.created"),
          eq(auditEvent.entityId, sessionId),
        ),
      )
      .limit(1);

    expect(event).toMatchObject({
      actorId: admin.id,
      action: "session.created",
      entityType: "session",
      entityId: sessionId,
      metadata: {},
    });
    expect(event?.createdAt).toBeInstanceOf(Date);
    expect(JSON.stringify(event?.metadata)).not.toContain("integration-session-token");
  });

  it("protects the last enabled Admin before self-lockout without side effects", async () => {
    const database = getIntegrationDatabase();
    const { admin, tutor } = await seedIdentities();
    await seedSession(admin.id, "admin-session");
    authMocks.getSession.mockResolvedValue({ user: { id: admin.id } });
    const submit = (role: "ADMIN" | "TUTOR", enabled: boolean) =>
      postAdminUser(
        makeJsonRequest("http://localhost/api/admin/users", "POST", {
          email: admin.email,
          name: "Changed Name",
          role,
          enabled,
        }),
      );
    const expectRejections = async (code: string) => {
      const before = await readAccessState();
      for (const response of [
        await submit("ADMIN", false),
        await submit("TUTOR", true),
      ]) {
        expect(response.status).toBe(409);
        await expect(response.json()).resolves.toEqual({ error: code });
      }
      await expect(readAccessState()).resolves.toEqual(before);
    };

    await expectRejections("last_admin_protected");

    // A disabled Admin does not count as remaining access.
    await provisionUser(
      database,
      { email: "spare@example.test", name: "Spare", role: "ADMIN", enabled: false },
      { actorId: admin.id },
    );
    await expectRejections("last_admin_protected");

    await provisionUser(
      database,
      { email: "spare@example.test", name: "Spare", role: "ADMIN", enabled: true },
      { actorId: admin.id },
    );
    await expectRejections("self_lockout_not_allowed");

    const before = await readAccessState();
    for (const actorId of [tutor.id, null]) {
      await expect(
        provisionUser(
          database,
          { email: admin.email, name: "Changed", role: "ADMIN", enabled: true },
          { actorId },
        ),
      ).rejects.toMatchObject({ code: "forbidden" });
    }
    await expect(readAccessState()).resolves.toEqual(before);
  });

  it("revokes only the target's sessions when provisioning changes access", async () => {
    const database = getIntegrationDatabase();
    const { admin, tutor } = await seedIdentities();
    await seedSession(admin.id, "admin-session");
    const listSessionIds = async () =>
      (await database.select({ id: session.id }).from(session).orderBy(session.id)).map(
        ({ id }) => id,
      );
    const update = (changes: {
      name?: string;
      role?: "ADMIN" | "TUTOR";
      enabled?: boolean;
    }) =>
      provisionUser(
        database,
        {
          email: tutor.email,
          name: tutor.name,
          role: "TUTOR",
          enabled: true,
          ...changes,
        },
        { actorId: admin.id },
      );

    await seedSession(tutor.id, "tutor-session-1");
    await seedSession(tutor.id, "tutor-session-2");
    await expect(update({ name: "Renamed Tutor" })).resolves.toEqual({
      user: { ...tutor, name: "Renamed Tutor" },
      created: false,
    });
    await expect(listSessionIds()).resolves.toEqual([
      "admin-session",
      "tutor-session-1",
      "tutor-session-2",
    ]);

    await update({ enabled: false });
    await expect(listSessionIds()).resolves.toEqual(["admin-session"]);
    await update({ enabled: true });
    await expect(listSessionIds()).resolves.toEqual(["admin-session"]);

    await seedSession(tutor.id, "tutor-session-3");
    await update({ role: "ADMIN" });
    await expect(listSessionIds()).resolves.toEqual(["admin-session"]);
  });

  it("restores identity and sessions when the provisioning audit fails", async () => {
    const database = getIntegrationDatabase();
    const { admin, tutor } = await seedIdentities();
    await seedSession(tutor.id, "tutor-session");
    const before = await readAccessState();

    await expect(
      provisionUser(
        database,
        { email: tutor.email, name: tutor.name, role: "TUTOR", enabled: false },
        { actorId: admin.id, requestId: "x".repeat(10_000) },
      ),
    ).rejects.toThrow();
    await expect(readAccessState()).resolves.toEqual(before);
  });

  it("keeps one enabled Admin when two Admins disable each other", async () => {
    const database = getIntegrationDatabase();
    const { admin } = await seedIdentities();
    const { user: secondAdmin } = await provisionUser(
      database,
      { email: "second.admin@example.test", name: "Second", role: "ADMIN", enabled: true },
      { actorId: admin.id },
    );
    await seedSession(admin.id, "first-admin-session");
    await seedSession(secondAdmin.id, "second-admin-session");
    const disable = (target: typeof admin, actorId: string) =>
      provisionUser(
        database,
        { email: target.email, name: target.name, role: "ADMIN", enabled: false },
        { actorId },
      );

    let competing: Promise<PromiseSettledResult<unknown>[]> | undefined;
    await database.transaction(async (transaction) => {
      await transaction
        .select({ id: user.id })
        .from(user)
        .where(inArray(user.id, [admin.id, secondAdmin.id]))
        .for("update");
      competing = Promise.allSettled([
        disable(secondAdmin, admin.id),
        disable(admin, secondAdmin.id),
      ]);
      await waitForBlockedConnections(2);
    });

    const results = (await competing) ?? [];
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    expect(results.find(({ status }) => status === "rejected")).toMatchObject({
      reason: { code: "forbidden" },
    });

    const enabledAdmins = await database
      .select({ id: user.id })
      .from(user)
      .where(and(eq(user.role, "ADMIN"), eq(user.enabled, true)));
    expect(enabledAdmins).toHaveLength(1);
    await expect(
      database.select({ userId: session.userId }).from(session),
    ).resolves.toEqual([{ userId: enabledAdmins[0]?.id }]);
    await expect(
      database
        .select({ id: auditEvent.id })
        .from(auditEvent)
        .where(eq(auditEvent.action, "user.provisioned.updated")),
    ).resolves.toHaveLength(1);
  });

  it("leaves no session when a sign-in overlaps a disable", async () => {
    const database = getIntegrationDatabase();
    const { admin, tutor } = await seedIdentities();
    const options = createAuthOptions(authEnvironment, database);
    const sessionHooks = options.databaseHooks.session.create;
    let reportChecked = () => {};
    const checked = new Promise<void>((resolve) => {
      reportChecked = resolve;
    });
    let continueSignIn = () => {};
    const disabled = new Promise<void>((resolve) => {
      continueSignIn = resolve;
    });
    const auth = betterAuth({
      ...options,
      databaseHooks: {
        ...options.databaseHooks,
        session: {
          create: {
            ...sessionHooks,
            before: async (data) => {
              const allowed = await sessionHooks.before(data);
              reportChecked();
              await disabled;
              return allowed;
            },
          },
        },
      },
    });
    const { internalAdapter } = await auth.$context;

    const signIn = Promise.allSettled([internalAdapter.createSession(tutor.id)]);
    await checked;
    await provisionUser(
      database,
      { email: tutor.email, name: tutor.name, role: "TUTOR", enabled: false },
      { actorId: admin.id },
    );
    continueSignIn();

    await expect(signIn).resolves.toMatchObject([
      { status: "rejected", reason: { body: { code: "identity_not_provisioned" } } },
    ]);
    await expect(database.select().from(session)).resolves.toEqual([]);
    await expect(
      database
        .select()
        .from(auditEvent)
        .where(eq(auditEvent.action, "session.created")),
    ).resolves.toEqual([]);

    // The same path still stores and audits a session for an enabled identity.
    await expect(internalAdapter.createSession(admin.id)).resolves.toMatchObject({
      userId: admin.id,
    });
    await expect(
      database.select({ userId: session.userId }).from(session),
    ).resolves.toEqual([{ userId: admin.id }]);
  });

  it("makes a session insert wait for a disable that holds the identity", async () => {
    const database = getIntegrationDatabase();
    const { admin, tutor } = await seedIdentities();
    await seedSession(tutor.id, "existing-session");
    const after = createAuthOptions(authEnvironment, database).databaseHooks.session
      .create.after;

    let disable: Promise<unknown> | undefined;
    let signIn: Promise<PromiseSettledResult<unknown>[]> | undefined;
    await database.transaction(async (transaction) => {
      // Holding a session row pauses the disable after it locks the identity.
      await transaction
        .select({ id: session.id })
        .from(session)
        .where(eq(session.id, "existing-session"))
        .for("update");
      disable = provisionUser(
        database,
        { email: tutor.email, name: tutor.name, role: "TUTOR", enabled: false },
        { actorId: admin.id },
      );
      await waitForBlockedConnections(1);
      signIn = Promise.allSettled([
        seedSession(tutor.id, "overlapping-session").then(() =>
          after({ id: "overlapping-session", userId: tutor.id } as never),
        ),
      ]);
      await waitForBlockedConnections(2);
    });

    await disable;
    await expect(signIn).resolves.toMatchObject([{ status: "rejected" }]);
    await expect(database.select().from(session)).resolves.toEqual([]);
  });

  it("enforces DB-backed page and API role authorization", async () => {
    const { admin, tutor } = await seedIdentities();

    authMocks.getSession.mockResolvedValue({
      user: { id: admin.id, role: "TUTOR" },
    });
    await expect(requireRole("ADMIN")).resolves.toMatchObject({
      id: admin.id,
      role: "ADMIN",
    });
    const adminResponse = await getAdminCareers(
      new Request("http://localhost/api/admin/settings/careers"),
    );
    expect(adminResponse.status).toBe(200);

    authMocks.getSession.mockResolvedValue({
      user: { id: tutor.id, role: "ADMIN" },
    });
    await expect(requireRole("TUTOR")).resolves.toMatchObject({
      id: tutor.id,
      role: "TUTOR",
    });
    await expect(requireRole("ADMIN")).rejects.toThrow("redirect:/forbidden");

    const tutorApiResponse = await requireApiRole("ADMIN");
    expect(tutorApiResponse).toBeInstanceOf(Response);
    expect(tutorApiResponse).toHaveProperty("status", 403);
    await expect((tutorApiResponse as Response).json()).resolves.toEqual({
      error: "forbidden",
    });
    const tutorCareersResponse = await getAdminCareers(
      new Request("http://localhost/api/admin/settings/careers"),
    );
    expect(tutorCareersResponse.status).toBe(403);
  });

  it("rejects sensitive audit metadata before it reaches PostgreSQL", async () => {
    const database = getIntegrationDatabase();
    const invalidAuditContexts: Array<
      Pick<AuditEventInput, "metadata" | "requestId" | "ipAddress">
    > = [
      { metadata: { authorization: "Bearer synthetic-token" } },
      { metadata: { studentContact: "student@example.test" } },
      { requestId: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyIn0.signature" },
      { ipAddress: "student@example.test" },
    ];

    for (const [index, context] of invalidAuditContexts.entries()) {
      await expect(
        recordAuditEvent(database, {
          action: "sensitive.integration.test",
          entityType: "test",
          entityId: `sensitive-${index + 1}`,
          ...context,
        }),
      ).rejects.toThrow();
    }

    await expect(
      database
        .select({ id: auditEvent.id })
        .from(auditEvent)
        .where(eq(auditEvent.action, "sensitive.integration.test")),
    ).resolves.toEqual([]);
  });
});
