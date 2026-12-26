import type {
  SafeHourBalance,
  SafeHourCategory,
  SafeHourMovement,
} from "@/features/hours/hour-service";
import type {
  HoursScreenData,
  HoursScreenState,
  HoursStateDetail,
} from "@/features/hours/hours-screen-types";
import { deriveHourBalanceState } from "@/shared/hour-balance";

export type BalanceFilter = SafeHourBalance["state"] | "all";
export type ActivityKind = NonNullable<SafeHourCategory["activityKind"]>;
export type MovementDirection = "CREDIT" | "DEBIT";
export type HourWorkspaceResponse = Pick<
  HoursScreenData,
  "balances" | "eligibleTutors" | "categories"
>;

export const directionLabels = {
  CREDIT: "Crédito",
  DEBIT: "Débito",
} as const;

const activityKindLabels: Record<ActivityKind, string> = {
  MEETING: "Reunión",
  WORKSHOP: "Taller",
  EXTRAORDINARY: "Extraordinaria",
  RECOVERY: "Recuperación",
};

export const emptyHoursScreenData: HoursScreenData = {
  description: "Consultar saldos y registrar movimientos de horas.",
  searchPlaceholder: "Buscar tutor",
  statusFilterLabel: "Estado",
  categoryFilterLabel: "Categoría",
  defaultMovementDate: "",
  balances: [],
  eligibleTutors: [],
  categories: [],
};

export const categoriesRequiredStateDetail: HoursStateDetail = {
  actionLabel: "Configurar categorías",
  description: "Crear o activar una categoría de horas antes de registrar movimientos.",
  opensCategoryCatalog: true,
  title: "Configurar categorías de horas",
};

export const tutorsRequiredStateDetail: HoursStateDetail = {
  actionHref: "/admin/tutors",
  actionLabel: "Revisar tutores",
  description: "Se necesita al menos un tutor activo para registrar movimientos.",
  title: "No hay tutores elegibles",
};

export const defaultStateDetails: Partial<Record<HoursScreenState, HoursStateDetail>> = {
  empty: {
    actionLabel: "Registrar movimiento",
    description: "Todavía no hay saldos cargados.",
    title: "Todavía no hay saldos",
  },
  error: {
    actionHref: "/admin/hours",
    actionLabel: "Reintentar",
    description: "Reintentar para volver a consultar los saldos.",
    title: "No se pudieron cargar las horas",
  },
  loading: {
    description: "Preparando los saldos del período actual.",
    title: "Cargando saldos",
  },
  "search-empty": {
    actionLabel: "Limpiar filtros",
    description: "No hay resultados para la búsqueda actual.",
    title: "No encontramos saldos",
  },
  "required-action": categoriesRequiredStateDetail,
};

const hoursErrorMessages: Record<string, string> = {
  activity_credit_required:
    "Las actividades y recuperaciones sólo pueden registrarse como crédito.",
  forbidden: "La cuenta no tiene permisos para registrar movimientos de horas.",
  inactive_category: "La categoría seleccionada ya no está activa.",
  inactive_tutor: "Uno de los tutores seleccionados ya no está activo.",
  invalid_request: "Revisar los datos del movimiento antes de intentar nuevamente.",
  no_active_categories: "No hay categorías activas disponibles para registrar movimientos.",
  no_eligible_tutors: "No hay tutores elegibles disponibles para registrar movimientos.",
  recovery_category_required:
    "Seleccionar una categoría activa configurada para recuperación.",
  unauthorized: "La sesión expiró. Volver a iniciar sesión para continuar.",
  internal_server_error:
    "No se pudo completar la operación. Intentar nuevamente.",
};

class HoursRequestError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(code);
    this.name = "HoursRequestError";
    this.code = code;
  }
}

function getErrorCode(body: unknown) {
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
    throw new HoursRequestError("internal_server_error");
  }

  const body = await response.json().catch(() => null);

  if (!response.ok) {
    throw new HoursRequestError(getErrorCode(body));
  }

  return body as T;
}

export function getHoursErrorMessage(error: unknown) {
  if (error instanceof HoursRequestError) {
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

export function formatTutorCount(count: number) {
  return `${count} ${count === 1 ? "tutor" : "tutores"}`;
}

export function parseDurationMinutes(hours: string, minutes: string) {
  const parsedHours = Number(hours);
  const parsedMinutes = Number(minutes);

  if (
    !Number.isInteger(parsedHours) ||
    !Number.isInteger(parsedMinutes) ||
    parsedHours < 0 ||
    parsedMinutes < 0 ||
    parsedMinutes > 59
  ) {
    return 0;
  }

  return parsedHours * 60 + parsedMinutes;
}

export const activityKinds = Object.keys(activityKindLabels) as ActivityKind[];

export function formatActivityKind(kind: ActivityKind) {
  return activityKindLabels[kind];
}

export function firstMovementCategoryId(categories: SafeHourCategory[]) {
  return categories.find((category) => category.activityKind !== "RECOVERY")?.id ?? "";
}

export function formatMovementOrigin(movement: SafeHourMovement) {
  return movement.origin === null
    ? "Carga manual"
    : formatActivityKind(movement.origin.kind);
}

export function applyMovementsToBalances(
  balances: SafeHourBalance[],
  movements: SafeHourMovement[],
) {
  return balances.map((balance) => {
    const own = movements.filter((movement) => movement.tutor.id === balance.tutor.id);

    if (own.length === 0) {
      return balance;
    }

    const signedBalanceMinutes = own.reduce(
      (total, movement) => total + movement.signedDurationMinutes,
      balance.signedBalanceMinutes,
    );

    return {
      ...balance,
      signedBalanceMinutes,
      state: deriveHourBalanceState(signedBalanceMinutes),
      categoryIds: [...new Set([...balance.categoryIds, ...own.map((movement) => movement.category.id)])],
    };
  });
}

function normalizeSearchValue(value: string) {
  return value
    .toLocaleLowerCase("es-AR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function filterBalances(
  balances: SafeHourBalance[],
  { category, search, status }: { category: string; search: string; status: BalanceFilter },
) {
  const normalizedSearch = normalizeSearchValue(search.trim());

  return balances.filter((balance) => {
    const searchText = normalizeSearchValue(
      [balance.tutor.formalName, balance.tutor.careerName].join(" "),
    );
    const matchesSearch = !normalizedSearch || searchText.includes(normalizedSearch);
    const matchesStatus = status === "all" || balance.state === status;
    const matchesCategory = !category || balance.categoryIds.includes(category);

    return matchesSearch && matchesStatus && matchesCategory;
  });
}
