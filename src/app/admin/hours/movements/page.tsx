import type { Metadata } from "next";

import { requireRole } from "@/auth/authorization";
import { getDatabase } from "@/db/client";
import {
  listAdministrativeCycles,
  type SafeAdministrativeCycle,
} from "@/features/cycles/cycle-service";
import {
  listHourMovements,
  type SafeHourMovementPage,
} from "@/features/hours/hour-service";
import {
  MovementHistoryScreen,
  type MovementHistoryScreenState,
} from "@/features/hours/movement-history-screen";
import type { HoursStateDetail } from "@/features/hours/hours-screen-types";
import { movementHistoryHref } from "@/features/hours/hour-navigation";
import { hourIdSchema } from "@/features/hours/hour-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const pageDescription =
  "Consultar movimientos de horas y revertir movimientos confirmados.";

export const metadata: Metadata = {
  title: "Movimientos | SGTA",
  description: pageDescription,
};

const errorState: HoursStateDetail = {
  actionHref: movementHistoryHref(),
  actionLabel: "Reintentar",
  description:
    "Reintentar para volver a consultar el historial del período.",
  title: "No se pudo cargar el historial",
};

type HistorySearchParams = Promise<{
  categoryId?: string | string[];
  cycleId?: string | string[];
  tutorId?: string | string[];
}>;

// A malformed identifier in the URL is ignored instead of failing the whole view.
function firstIdParam(value: string | string[] | undefined) {
  return hourIdSchema.safeParse(Array.isArray(value) ? value[0] : value).data;
}

// Only closed cycles are separate periods; an open cycle's movements already
// belong to the active period, so any other request opens the active period.
function selectClosedCycle(
  closedCycles: SafeAdministrativeCycle[],
  requestedCycleId: string | undefined,
) {
  return closedCycles.find((cycle) => cycle.id === requestedCycleId) ?? null;
}

export default async function AdminHourMovementsPage({
  searchParams,
}: {
  searchParams: HistorySearchParams;
}) {
  await requireRole("ADMIN");

  let closedCycles: SafeAdministrativeCycle[] = [];
  let page: SafeHourMovementPage | null = null;
  let selectedCycleId: string | null = null;
  let state: MovementHistoryScreenState = "default";
  let stateDetail: HoursStateDetail | undefined;
  let initialErrorMessage: string | undefined;

  const params = await searchParams;
  const requestedCycleId = firstIdParam(params.cycleId);
  const initialTutorId = firstIdParam(params.tutorId);
  const initialCategoryId = firstIdParam(params.categoryId);

  try {
    const database = getDatabase();
    closedCycles = (await listAdministrativeCycles(database)).filter(
      (cycle) => cycle.status === "CLOSED",
    );
    selectedCycleId =
      selectClosedCycle(closedCycles, requestedCycleId)?.id ?? null;
    page = await listHourMovements(database, {
      cycleId: selectedCycleId ?? undefined,
      tutorId: initialTutorId,
      categoryId: initialCategoryId,
    });
  } catch {
    state = "error";
    stateDetail = errorState;
    initialErrorMessage =
      "Reintentar para volver a consultar los movimientos.";
  }

  return (
    <MovementHistoryScreen
      key={`${selectedCycleId}:${initialTutorId ?? ""}:${initialCategoryId ?? ""}`}
      closedCycles={closedCycles.map(({ id, name }) => ({ id, name }))}
      dataDescription={pageDescription}
      initialCategoryId={initialCategoryId}
      initialCycleId={selectedCycleId}
      initialErrorMessage={initialErrorMessage}
      initialPage={page}
      initialState={state}
      initialStateDetail={stateDetail}
      initialTutorId={initialTutorId}
    />
  );
}
