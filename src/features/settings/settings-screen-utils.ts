import type { SafeAdministrativeCycle } from "@/features/cycles/cycle-service";

export type SettingsState =
  | "default"
  | "loading"
  | "error"
  | "required-action"
  | "success";

export type Feedback = {
  kind: "error" | "success";
  message: string;
  description?: string;
  /** Load failures offer a retry; save failures keep the form for correction. */
  retry?: boolean;
};

export type PendingOperation = "refresh" | "save" | "create-cycle";

export const LOAD_ERROR_FEEDBACK: Feedback = {
  kind: "error",
  message: "No se pudo cargar la configuración.",
  description: "Reintentar para volver a consultar los datos.",
  retry: true,
};

export type CycleForm = {
  name: string;
  startDate: string;
  endDate: string;
};

type SettingsPayload = {
  currentCycle: SafeAdministrativeCycle | null;
  cycles: SafeAdministrativeCycle[];
};

export interface SettingsScreenProps {
  currentCycle: SafeAdministrativeCycle | null;
  cycles: SafeAdministrativeCycle[];
  initialErrorMessage?: string;
  initialState?: SettingsState;
}

export const EMPTY_CYCLE_FORM: CycleForm = {
  name: "",
  startDate: "",
  endDate: "",
};

const dateFormatter = new Intl.DateTimeFormat("es-AR", {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
  year: "numeric",
});

const settingsErrorMessages: Record<string, string> = {
  unauthorized: "La sesión expiró. Volver a iniciar sesión para continuar.",
  forbidden: "La cuenta no tiene permisos para administrar la configuración.",
  invalid_request: "Revisar los datos ingresados antes de guardar.",
  invalid_date_range:
    "La fecha de finalización debe ser posterior o igual a la de inicio.",
  open_cycle_exists:
    "Ya existe un ciclo abierto. Cerrar el ciclo actual antes de crear otro.",
  cycle_not_found: "No se encontró el ciclo solicitado.",
  cycle_already_closed: "El ciclo ya está cerrado y no puede modificarse.",
  internal_server_error:
    "No se pudo guardar la configuración. Intentar nuevamente.",
};

export class SettingsRequestError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(code);
    this.name = "SettingsRequestError";
    this.code = code;
  }
}

function formatCycleDate(value: string) {
  return dateFormatter.format(new Date(`${value}T00:00:00Z`));
}

export function formatCyclePeriod(cycle: SafeAdministrativeCycle) {
  return `${formatCycleDate(cycle.startDate)} — ${formatCycleDate(cycle.endDate)}`;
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

export async function requestJson<T>(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<T> {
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
    throw new SettingsRequestError("internal_server_error");
  }

  const body = await response.json().catch(() => null);

  if (!response.ok) {
    throw new SettingsRequestError(getErrorCode(body));
  }

  return body as T;
}

export function getFeedbackMessage(error: unknown) {
  if (error instanceof SettingsRequestError) {
    return (
      settingsErrorMessages[error.code] ??
      settingsErrorMessages.internal_server_error
    );
  }

  return settingsErrorMessages.internal_server_error;
}

export async function loadSettings(): Promise<SettingsPayload> {
  const [currentCycleResponse, cyclesResponse] = await Promise.all([
    requestJson<{ cycle: SafeAdministrativeCycle | null; }>("/api/admin/cycles/current"),
    requestJson<{ cycles: SafeAdministrativeCycle[]; }>("/api/admin/cycles"),
  ]);

  return {
    currentCycle: currentCycleResponse.cycle,
    cycles: cyclesResponse.cycles,
  };
}
