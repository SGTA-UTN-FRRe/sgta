import type { Metadata } from "next";
import { Suspense } from "react";

import { requireRole } from "@/auth/authorization";
import { getServerNow } from "@/config/clock";
import { getDatabase } from "@/db/client";
import {
  getHourWorkspace,
  listHourMovements,
} from "@/features/hours/hour-service";
import { HoursScreen } from "@/features/hours/hours-screen";
import { emptyHoursScreenData } from "@/features/hours/hours-screen-utils";
import type { HoursStateDetail } from "@/features/hours/hours-screen-types";
import { getArgentinaBusinessDate } from "@/shared/argentina-business-time";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Horas | SGTA",
  description: emptyHoursScreenData.description,
};

const categoriesRequiredState: HoursStateDetail = {
  actionHref: "/admin/settings",
  actionLabel: "Configurar categorías",
  description:
    "Crear o activar una categoría de horas antes de registrar movimientos.",
  title: "Configurar categorías de horas",
};

const tutorsRequiredState: HoursStateDetail = {
  actionHref: "/admin/tutors",
  actionLabel: "Revisar tutores",
  description:
    "Se necesita al menos un tutor activo para registrar movimientos.",
  title: "No hay tutores elegibles",
};

async function HoursWorkspace() {
  let data = emptyHoursScreenData;
  let state: "default" | "error" | "required-action" = "default";
  let stateDetail: HoursStateDetail | undefined;
  let initialErrorMessage: string | undefined;

  try {
    const database = getDatabase();
    const workspace = await getHourWorkspace(database);
    const history = await listHourMovements(database, { limit: 200 });

    data = {
      ...emptyHoursScreenData,
      defaultMovementDate: getArgentinaBusinessDate(getServerNow()),
      balances: workspace.balances,
      eligibleTutors: workspace.eligibleTutors,
      categories: workspace.categories,
      history,
    };

    if (workspace.categories.length === 0) {
      state = "required-action";
      stateDetail = categoriesRequiredState;
    } else if (workspace.eligibleTutors.length === 0) {
      state = "required-action";
      stateDetail = tutorsRequiredState;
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
