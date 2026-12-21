import type {
  TutorSelfServiceRequiredActionReason,
} from "./tutor-self-service-service";

const longDateFormatter = new Intl.DateTimeFormat("es-AR", {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
  weekday: "long",
  year: "numeric",
});

const shortDateFormatter = new Intl.DateTimeFormat("es-AR", {
  day: "2-digit",
  month: "2-digit",
  timeZone: "UTC",
  year: "numeric",
});

export class TutorSelfServiceRequestError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(code);
    this.name = "TutorSelfServiceRequestError";
    this.code = code;
  }
}

export function focusTutorPageTitle() {
  document.getElementById("tutor-page-title")?.focus();
}

export function formatLongDate(date: string) {
  const label = longDateFormatter.format(new Date(`${date}T00:00:00Z`));
  return `${label.charAt(0).toUpperCase()}${label.slice(1)}`;
}

export function formatShortDate(date: string) {
  return shortDateFormatter.format(new Date(`${date}T00:00:00Z`));
}

export function formatTime(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

export function formatTimeRange(startMinutes: number, endMinutes: number) {
  return `${formatTime(startMinutes)} a ${formatTime(endMinutes)}`;
}

export function getBalanceLabel(state: "current" | "owes") {
  return state === "current" ? "Al d\u00eda" : "Debe horas";
}

export function getMovementDirectionLabel(direction: "CREDIT" | "DEBIT") {
  return direction === "CREDIT" ? "Cr\u00e9dito" : "D\u00e9bito";
}

export function getAssignmentKindLabel(kind: "DUTY" | "RECOVERY") {
  return kind === "DUTY" ? "Guardia" : "Recuperaci\u00f3n";
}

export function getPlanKindLabel(kind: "REGULAR" | "SPECIAL") {
  return kind === "REGULAR" ? "Regular" : "Especial";
}

const requiredActionCopy = {
  ACCOUNT_NOT_LINKED: {
    description:
      "La cuenta todavía no está vinculada a un perfil de Tutor. Contactar a la administración de Tutorías para solicitar acceso.",
    title: "Completar la vinculación de la cuenta",
  },
} satisfies Record<
  TutorSelfServiceRequiredActionReason,
  { description: string; title: string }
>;

export function getRequiredActionCopy(reason: TutorSelfServiceRequiredActionReason) {
  return requiredActionCopy[reason];
}

/** Explains a specific reason; a code without one keeps the view's own message. */
export function getTutorSelfServiceErrorMessage(code: string, genericMessage: string) {
  const messages: Record<string, string> = {
    account_not_linked:
      "La cuenta todavía no está vinculada a un perfil de Tutor.",
    forbidden: "La cuenta no tiene permisos para consultar esta información.",
    invalid_request: "Revisar la fecha seleccionada antes de intentar nuevamente.",
    special_plan_overlap:
      "No se pudo resolver el horario especial para la fecha seleccionada.",
    unauthorized: "La sesión expiró. Volver a iniciar sesión para continuar.",
  };

  return messages[code] ?? genericMessage;
}

export async function requestTutorSelfService<T>(input: RequestInfo | URL) {
  let response: Response;

  try {
    response = await fetch(input, {
      headers: { accept: "application/json" },
    });
  } catch {
    throw new TutorSelfServiceRequestError("internal_server_error");
  }

  const body = await response.json().catch(() => null);

  if (!response.ok) {
    const code =
      typeof body === "object" &&
      body !== null &&
      "error" in body &&
      typeof (body as { error?: unknown }).error === "string"
        ? (body as { error: string }).error
        : "internal_server_error";
    throw new TutorSelfServiceRequestError(code);
  }

  return body as T;
}
