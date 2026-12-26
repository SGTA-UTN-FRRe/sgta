import type { SafeHourMovement } from "./hour-service";
import type { HoursStateDetail } from "./hours-screen-types";
import type { MovementHistoryScreenState } from "./movement-history-screen";
import type { StatusBadgeVariant } from "@/shared/components/status-badge";
import { movementHistoryHref } from "./hour-navigation";
import { HISTORY_PAGE_SIZE, MAX_HISTORY_PAGE_SIZE } from "./hour-history-limits";

export type ActivityKind = NonNullable<SafeHourMovement["category"]["activityKind"]>;
export type DirectionFilter = "ALL" | SafeHourMovement["direction"];
export type SourceFilter = "ALL" | "MANUAL" | ActivityKind;
export type ReversalFilter = "ALL" | SafeHourMovement["reversalState"];

export interface HistoryFilterValues {
  /** Selected closed cycle, or `""` for the active period. */
  cycleId: string;
  tutorId: string;
  categoryId: string;
  search: string;
  direction: DirectionFilter;
  source: SourceFilter;
  reversal: ReversalFilter;
}

export const emptyHistoryFilters: HistoryFilterValues = {
  cycleId: "",
  tutorId: "",
  categoryId: "",
  search: "",
  direction: "ALL",
  source: "ALL",
  reversal: "ALL",
};

/** The period is always applied, so it does not count as an active filter. */
export function hasActiveHistoryFilters(filters: HistoryFilterValues) {
  return Object.entries(filters).some(
    ([name, value]) => name !== "cycleId" && value !== "" && value !== "ALL",
  );
}

export function movementPageUrl(
  filters: HistoryFilterValues,
  { cursor, limit = HISTORY_PAGE_SIZE }: { cursor?: string; limit?: number } = {},
) {
  const query = new URLSearchParams({ limit: String(limit) });

  for (const [name, value] of Object.entries({ ...filters, search: filters.search.trim(), cursor })) {
    if (value && value !== "ALL") query.set(name, value);
  }

  return `/api/admin/hours/movements?${query.toString()}`;
}

/** A refresh reads the rows already loaded, within the limits of one request. */
export function refreshLimit(loadedRows: number) {
  return Math.min(Math.max(loadedRows, HISTORY_PAGE_SIZE), MAX_HISTORY_PAGE_SIZE);
}

export const directionLabels = {
  CREDIT: "Crédito",
  DEBIT: "Débito",
} as const;

export const activityKindLabels: Record<ActivityKind, string> = {
  MEETING: "Reunión",
  WORKSHOP: "Taller",
  EXTRAORDINARY: "Extraordinaria",
  RECOVERY: "Recuperación",
};

export const reversalLabels: Record<SafeHourMovement["reversalState"], string> = {
  CONFIRMED: "Confirmado",
  REVERSED: "Revertido",
  REVERSAL: "Reversión",
};

export const defaultStateDetails: Partial<
  Record<MovementHistoryScreenState, HoursStateDetail>
> = {
  empty: {
    description: "Los movimientos registrados en el período seleccionado aparecerán aquí.",
    title: "Todavía no hay movimientos",
  },
  error: {
    actionHref: movementHistoryHref(),
    actionLabel: "Reintentar",
    description:
      "Reintentar para volver a consultar el historial del período.",
    title: "No se pudo cargar el historial",
  },
  loading: {
    description: "Consultando los movimientos del período…",
    title: "Cargando movimientos",
  },
  "search-empty": {
    description: "Probar con otro filtro o limpiar la búsqueda actual.",
    title: "No encontramos movimientos",
  },
};

export const hoursErrorMessages: Record<string, string> = {
  cycle_not_found: "El período seleccionado ya no está disponible.",
  cycle_not_open: "El movimiento pertenece a un período cerrado y no puede revertirse.",
  forbidden: "La cuenta no tiene permisos para corregir movimientos de horas.",
  internal_server_error: "No se pudo completar la operación. Intentar nuevamente.",
  movement_already_reversed: "El movimiento ya tiene una reversión registrada.",
  movement_not_found: "El movimiento ya no está disponible en el historial.",
  reversal_target_invalid: "Las reversiones no pueden encadenarse sobre otra reversión.",
  unauthorized: "La sesión expiró. Volver a iniciar sesión para continuar.",
};

class MovementHistoryRequestError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(code);
    this.name = "MovementHistoryRequestError";
    this.code = code;
  }
}

export function getErrorCode(body: unknown) {
  if (typeof body === "object" && body !== null && "error" in body) {
    const code = (body as { error?: unknown }).error;

    if (typeof code === "string") {
      return code;
    }
  }

  return "internal_server_error";
}

export async function requestJson<T>(input: RequestInfo | URL, init?: RequestInit) {
  let response: Response;

  try {
    response = await fetch(input, {
      ...init,
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        ...init?.headers,
      },
    });
  } catch {
    throw new MovementHistoryRequestError("internal_server_error");
  }

  const body = await response.json().catch(() => null);

  if (!response.ok) {
    throw new MovementHistoryRequestError(getErrorCode(body));
  }

  return body as T;
}

export function getErrorMessage(error: unknown) {
  if (error instanceof MovementHistoryRequestError) {
    return hoursErrorMessages[error.code] ?? hoursErrorMessages.internal_server_error;
  }

  return hoursErrorMessages.internal_server_error;
}

export function formatDate(date: string) {
  const [year, month, day] = date.split("-");

  if (!year || !month || !day) {
    return date;
  }

  return `${day}/${month}/${year}`;
}

export function formatActivityKind(kind: ActivityKind) {
  return activityKindLabels[kind];
}

export function formatOrigin(movement: SafeHourMovement) {
  return movement.origin === null
    ? "Carga manual"
    : formatActivityKind(movement.origin.kind);
}

const activePeriodLabel = "Período actual";

/** Period line of a movement: the active period, or its cycle with its status. */
export function formatMovementPeriod(cycle: SafeHourMovement["cycle"]) {
  if (cycle === null) {
    return activePeriodLabel;
  }

  return `${cycle.name} · ${cycle.status === "OPEN" ? "Abierto" : "Cerrado"}`;
}

export function formatClosedPeriodLabel(name: string) {
  return `${name} (Cerrado)`;
}

export { activePeriodLabel };

/** Adds later rows after the loaded ones and replaces those already loaded. */
export function mergeMovements(loaded: SafeHourMovement[], next: SafeHourMovement[]) {
  return [...new Map([...loaded, ...next].map((movement) => [movement.id, movement])).values()];
}

/** Shows rows the current filters may exclude, at their place in the newest-first order. */
export function insertLinkedMovements(loaded: SafeHourMovement[], linked: SafeHourMovement[]) {
  const result = [...loaded];

  for (const movement of linked) {
    if (result.some((entry) => entry.id === movement.id)) continue;
    const index = result.findIndex((entry) => entry.createdAt < movement.createdAt);
    result.splice(index === -1 ? result.length : index, 0, movement);
  }

  return result;
}

export function getReversalVariant(
  state: SafeHourMovement["reversalState"],
): StatusBadgeVariant {
  if (state === "REVERSED") {
    return "warning";
  }

  if (state === "REVERSAL") {
    return "info";
  }

  return "success";
}
