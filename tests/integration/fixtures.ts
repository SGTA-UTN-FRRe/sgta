import { sql } from "drizzle-orm";
import { expect, vi } from "vitest";

import { provisionUser } from "@/auth/provisioning";

import { getIntegrationDatabase } from "./setup";

export async function resetDatabase() {
  await getIntegrationDatabase().execute(
    sql`TRUNCATE TABLE "consultation_duplicate_candidate", "consultation", "consultation_staging", "consultation_import_run", "hour_movement", "hour_operation", "activity", "schedule_assignment", "schedule_plan", "hour_category", "tutor_scholarship_reference", "tutor_cycle_membership", "tutor_subject", "tutor", "scholarship_reference", "subject", "career", "audit_event", "session", "account", "verification", "administrative_cycle", "user" CASCADE`,
  );
}

export async function seedIdentities() {
  const database = getIntegrationDatabase();
  const { user: admin } = await provisionUser(
    database,
    {
      email: "admin.integration@example.test",
      name: "Integration Admin",
      role: "ADMIN",
      enabled: true,
    },
    { source: "bootstrap" },
  );
  const { user: tutor } = await provisionUser(
    database,
    {
      email: "tutor.integration@example.test",
      name: "Integration Tutor",
      role: "TUTOR",
      enabled: true,
    },
    { actorId: admin.id, source: "admin" },
  );
  const { user: disabled } = await provisionUser(
    database,
    {
      email: "disabled.integration@example.test",
      name: "Disabled Identity",
      role: "TUTOR",
      enabled: false,
    },
    { actorId: admin.id, source: "admin" },
  );

  return { admin, tutor, disabled };
}

export function getRows<T>(result: { rows: unknown[] }) {
  return result.rows as T[];
}

export function makeJsonRequest(
  url: string,
  method: "GET" | "PATCH" | "POST" = "GET",
  body?: unknown,
) {
  return new Request(url, {
    method,
    ...(body === undefined
      ? {}
      : {
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
  });
}

export async function waitForBlockedConnections(count: number) {
  await vi.waitFor(async () => {
    const [activity] = getRows<{ blocked: number }>(
      await getIntegrationDatabase().execute(sql`
        select count(*)::int as blocked from pg_stat_activity
        where datname = current_database() and wait_event_type = 'Lock'
      `),
    );
    expect(activity?.blocked).toBe(count);
  });
}
