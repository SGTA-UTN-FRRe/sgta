import type { Metadata } from "next";

import { requireRole } from "@/auth/authorization";
import { getDatabase } from "@/db/client";
import {
  getScheduleWorkspace,
  type SafeScheduleWorkspace,
} from "@/features/schedules/schedule-service";
import {
  deriveWorkspaceState,
  type SchedulesScreenState,
} from "@/features/schedules/schedule-view-model";
import { SchedulesScreen } from "@/features/schedules/schedules-screen";

const pageDescription = "Planificar guardias regulares y períodos especiales.";

export const metadata: Metadata = {
  title: "Horarios | SGTA",
  description: pageDescription,
};

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function firstSearchParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

type AdminSchedulesPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export default async function AdminSchedulesPage({
  searchParams,
}: AdminSchedulesPageProps) {
  const user = await requireRole("ADMIN");
  const query = (await searchParams) ?? {};
  let workspace: SafeScheduleWorkspace | null = null;
  let state: SchedulesScreenState = "default";
  const planId = firstSearchParam(query.planId);
  const date = firstSearchParam(query.date);
  const screenKey = [planId, date].join("|");

  try {
    workspace = await getScheduleWorkspace(
      getDatabase(),
      { planId, date },
      { actorId: user.id },
    );
    state = deriveWorkspaceState(workspace);
  } catch {
    state = "error";
  }

  return (
    <SchedulesScreen
      key={`${screenKey}|${state}`}
      state={state}
      workspace={workspace}
    />
  );
}
