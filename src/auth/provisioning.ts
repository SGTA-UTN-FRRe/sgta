import "server-only";

import { and, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";

import { recordAuditEvent } from "@/db/audit-core";
import type { Database } from "@/db/client-core";
import { session, user, type UserRole } from "@/db/schema";

import { normalizeEmail } from "./identity";

export const provisionUserInputSchema = z
  .object({
    email: z.string().trim().email().transform(normalizeEmail),
    name: z.string().trim().min(1).max(200),
    role: z.enum(["ADMIN", "TUTOR"]),
    enabled: z.boolean(),
  })
  .strict();

export type ProvisionUserInput = z.input<typeof provisionUserInputSchema>;
export type ParsedProvisionUserInput = z.output<typeof provisionUserInputSchema>;

export type ProvisioningContext = {
  actorId?: string | null;
  requestId?: string | null;
  ipAddress?: string | null;
  source?: "admin" | "bootstrap";
};

export type SafeProvisionedUser = {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  enabled: boolean;
};

export type ProvisionedUserResult = {
  user: SafeProvisionedUser;
  created: boolean;
};

export type ProvisioningErrorCode =
  | "forbidden"
  | "last_admin_protected"
  | "self_lockout_not_allowed";

export class ProvisioningError extends Error {
  readonly code: ProvisioningErrorCode;

  constructor(code: ProvisioningErrorCode, message: string) {
    super(message);
    this.name = "ProvisioningError";
    this.code = code;
  }
}

type ProvisioningTransaction = Pick<Database, "select">;
type AccessState = Pick<SafeProvisionedUser, "role" | "enabled">;

function isEnabledAdmin(identity: AccessState | undefined) {
  return identity?.role === "ADMIN" && identity.enabled;
}

async function assertActorIsEnabledAdmin(
  transaction: ProvisioningTransaction,
  actorId: string | null | undefined,
) {
  const [actor] = await transaction
    .select({ role: user.role, enabled: user.enabled })
    .from(user)
    .where(eq(user.id, actorId ?? ""));

  if (!isEnabledAdmin(actor)) {
    throw new ProvisioningError(
      "forbidden",
      "The acting user is no longer an enabled Admin.",
    );
  }
}

async function assertAdminAccessRemains(
  transaction: ProvisioningTransaction,
  target: AccessState & { id: string },
  next: AccessState,
  actorId: string | null | undefined,
) {
  if (!isEnabledAdmin(target) || isEnabledAdmin(next)) {
    return;
  }

  const [otherAdmin] = await transaction
    .select({ id: user.id })
    .from(user)
    .where(
      and(eq(user.role, "ADMIN"), eq(user.enabled, true), ne(user.id, target.id)),
    )
    .limit(1);

  if (otherAdmin === undefined) {
    throw new ProvisioningError(
      "last_admin_protected",
      "The last enabled Admin cannot be disabled or demoted.",
    );
  }

  if (target.id === actorId) {
    throw new ProvisioningError(
      "self_lockout_not_allowed",
      "Admins cannot disable or demote themselves.",
    );
  }
}

export function parseProvisionUserInput(
  input: ProvisionUserInput,
): ParsedProvisionUserInput {
  return provisionUserInputSchema.parse(input);
}

export function toSafeProvisionedUser(
  record: Pick<SafeProvisionedUser, "id" | "name" | "email" | "role" | "enabled">,
): SafeProvisionedUser {
  return {
    id: record.id,
    name: record.name,
    email: record.email,
    role: record.role,
    enabled: record.enabled,
  };
}

export async function provisionUser(
  db: Database,
  input: ProvisionUserInput,
  context: ProvisioningContext = {},
): Promise<ProvisionedUserResult> {
  const parsed = parseProvisionUserInput(input);
  const source = context.source ?? "admin";

  return db.transaction(async (transaction) => {
    // One lock for every provisioning write keeps the enabled Admin set stable
    // while it is checked, and makes competing creations of one email sequential.
    await transaction.execute(
      sql`select pg_advisory_xact_lock(hashtext('sgta.user-provisioning'))`,
    );

    if (source === "admin") {
      await assertActorIsEnabledAdmin(transaction, context.actorId);
    }

    // Inserting a session takes a key-share lock on its user, so this row lock
    // orders overlapping sign-ins before the revocation or after the commit.
    const [existing] = await transaction
      .select({ id: user.id, role: user.role, enabled: user.enabled })
      .from(user)
      .where(eq(user.email, parsed.email))
      .for("update");

    if (existing !== undefined) {
      await assertAdminAccessRemains(transaction, existing, parsed, context.actorId);
    }

    const values = {
      name: parsed.name,
      emailVerified: true,
      role: parsed.role,
      enabled: parsed.enabled,
    };
    const returning = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      enabled: user.enabled,
    };
    const [record] =
      existing === undefined
        ? await transaction
            .insert(user)
            .values({ id: crypto.randomUUID(), email: parsed.email, ...values })
            .returning(returning)
        : await transaction
            .update(user)
            .set({ ...values, updatedAt: new Date() })
            .where(eq(user.id, existing.id))
            .returning(returning);

    if (record === undefined) {
      throw new Error("The provisioned user could not be persisted.");
    }

    if (
      existing !== undefined &&
      (existing.role !== parsed.role || !existing.enabled || !parsed.enabled)
    ) {
      await transaction.delete(session).where(eq(session.userId, existing.id));
    }

    await recordAuditEvent(transaction, {
      actorId: context.actorId ?? null,
      action: existing === undefined ? "user.provisioned.created" : "user.provisioned.updated",
      entityType: "user",
      entityId: record.id,
      metadata: {
        enabled: record.enabled,
        role: record.role,
        source,
      },
      requestId: context.requestId ?? null,
      ipAddress: context.ipAddress ?? null,
    });

    return {
      user: toSafeProvisionedUser(record),
      created: existing === undefined,
    };
  });
}
