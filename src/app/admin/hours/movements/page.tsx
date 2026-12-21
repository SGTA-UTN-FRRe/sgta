import type { Metadata } from "next";

import { requireRole } from "@/auth/authorization";
import { getDatabase } from "@/db/client";
import {
  listAdministrativeCycles,
  type SafeAdministrativeCycle,
} from "@/features/cycles/cycle-service";
import {
  listHourMovements,
  type SafeHourMovement,
} from "@/features/hours/hour-service";
import {
  MovementHistoryScreen,
  type MovementHistoryScreenState,
} from "@/features/hours/movement-history-screen";
import type { HoursStateDetail } from "@/features/hours/hours-screen-types";
import { movementHistoryHref } from "@/features/hours/hour-navigation";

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

function firstSearchParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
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
  let movements: SafeHourMovement[] = [];
  let selectedCycleId: string | null = null;
  let state: MovementHistoryScreenState = "default";
  let stateDetail: HoursStateDetail | undefined;
  let initialErrorMessage: string | undefined;

  const params = await searchParams;
  const requestedCycleId = firstSearchParam(params.cycleId);
  const initialTutorId = firstSearchParam(params.tutorId);
  const initialCategoryId = firstSearchParam(params.categoryId);

  try {
    const database = getDatabase();
    closedCycles = (await listAdministrativeCycles(database)).filter(
      (cycle) => cycle.status === "CLOSED",
    );
    selectedCycleId =
      selectClosedCycle(closedCycles, requestedCycleId)?.id ?? null;
    movements = await listHourMovements(database, {
      ...(selectedCycleId === null ? {} : { cycleId: selectedCycleId }),
      limit: 200,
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
      initialMovements={movements}
      initialState={state}
      initialStateDetail={stateDetail}
      initialTutorId={initialTutorId}
    />
  );
}
