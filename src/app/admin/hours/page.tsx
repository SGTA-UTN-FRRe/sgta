import type { Metadata } from "next";
import { Suspense } from "react";

import { requireRole } from "@/auth/authorization";
import { getServerNow } from "@/config/clock";
import { getDatabase } from "@/db/client";
import { getHourWorkspace } from "@/features/hours/hour-service";
import { HoursScreen } from "@/features/hours/hours-screen";
import {
  categoriesRequiredStateDetail,
  emptyHoursScreenData,
  tutorsRequiredStateDetail,
} from "@/features/hours/hours-screen-utils";
import type { HoursStateDetail } from "@/features/hours/hours-screen-types";
import { getArgentinaBusinessDate } from "@/shared/argentina-business-time";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Horas | SGTA",
  description: emptyHoursScreenData.description,
};

async function HoursWorkspace() {
  let data = emptyHoursScreenData;
  let state: "default" | "error" | "required-action" = "default";
  let stateDetail: HoursStateDetail | undefined;
  let initialErrorMessage: string | undefined;

  try {
    const today = getArgentinaBusinessDate(getServerNow());
    const workspace = await getHourWorkspace(getDatabase(), today);

    data = {
      ...emptyHoursScreenData,
      defaultMovementDate: today,
      balances: workspace.balances,
      weekStart: workspace.weekStart,
      eligibleTutors: workspace.eligibleTutors,
      categories: workspace.categories,
    };

    if (workspace.categories.length === 0) {
      state = "required-action";
      stateDetail = categoriesRequiredStateDetail;
    } else if (workspace.eligibleTutors.length === 0) {
      state = "required-action";
      stateDetail = tutorsRequiredStateDetail;
    }
  } catch {
    state = "error";
    initialErrorMessage = "Reintentar para volver a consultar los saldos.";
  }

  return (
    <HoursScreen
      data={data}
      initialErrorMessage={initialErrorMessage}
      state={state}
      stateDetail={stateDetail}
    />
  );
}

export default async function AdminHoursPage() {
  await requireRole("ADMIN");

  return (
    <Suspense fallback={<HoursScreen data={emptyHoursScreenData} state="loading" />}>
      <HoursWorkspace />
    </Suspense>
  );
}
