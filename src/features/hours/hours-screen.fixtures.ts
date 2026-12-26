import type { SafeHourMovement, SafeHourMovementPage } from "./hour-service";
import type { HoursScreenData, HoursScreenState, HoursStateDetail } from "./hours-screen-types";

/** A historical period whose movements stay consultable but not reversible. */
export const closedCycle = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "1.º cuatrimestre 2026",
  startDate: "2026-03-01",
  endDate: "2026-07-31",
  status: "CLOSED" as const,
};

const categoryMeeting = {
  id: "33333333-3333-4333-8333-333333333333",
  name: "Reunión de equipo",
  status: "ACTIVE" as const,
  createdAt: "2026-08-01T00:00:00.000Z",
  updatedAt: "2026-08-01T00:00:00.000Z",
};

const categoryGuard = {
  ...categoryMeeting,
  id: "44444444-4444-4444-8444-444444444444",
  name: "Guardia",
};

const categoryExtraordinary = {
  ...categoryMeeting,
  id: "55555555-5555-4555-8555-555555555555",
  name: "Actividad extraordinaria",
};

const categoryRecovery = {
  ...categoryMeeting,
  id: "12121212-1212-4121-8121-121212121212",
  name: "Recuperación de guardia",
};

const tutorMarina = {
  id: "22222222-2222-4222-8222-222222222222",
  formalName: "Benítez, Marina",
  careerName: "Ingeniería en Sistemas de Información",
  status: "ACTIVE" as const,
};

const tutorTomas = {
  ...tutorMarina,
  id: "66666666-6666-4666-8666-666666666666",
  formalName: "Acosta, Tomás",
  careerName: "Ingeniería Electromecánica",
};

const tutorLucia = {
  ...tutorMarina,
  id: "77777777-7777-4777-8777-777777777777",
  formalName: "Funes, Lucía",
  careerName: "Ingeniería Química",
};

const movementMarinaMeeting = {
  id: "88888888-8888-4888-8888-888888888888",
  tutor: tutorMarina,
  category: categoryMeeting,
  cycle: null,
  direction: "CREDIT" as const,
  durationMinutes: 90,
  signedDurationMinutes: 90,
  movementDate: "2026-09-15",
  note: "Coordinación de la cobertura semanal.",
  actor: { id: "99999999-9999-4999-8999-999999999999", displayName: "Administración" },
  origin: {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    kind: "MEETING" as const,
    activityDate: "2026-09-15",
    durationMinutes: 90,
    note: "Coordinación de la cobertura semanal.",
    actor: { id: "99999999-9999-4999-8999-999999999999", displayName: "Administración" },
    createdAt: "2026-09-15T12:00:00.000Z",
  },
  isCreditReset: false,
  reversalOfMovementId: null,
  reversalMovementId: null,
  reversalState: "CONFIRMED" as const,
  createdAt: "2026-09-15T12:00:00.000Z",
};

const movementMarinaGuard = {
  ...movementMarinaMeeting,
  id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  category: categoryGuard,
  direction: "DEBIT" as const,
  durationMinutes: 45,
  signedDurationMinutes: -45,
  movementDate: "2026-09-10",
  note: "Movimiento revertido por corrección de carga.",
  origin: null,
  reversalState: "REVERSED" as const,
  reversalMovementId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  createdAt: "2026-09-10T12:00:00.000Z",
};

const movementMarinaGuardReversal = {
  ...movementMarinaGuard,
  id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  direction: "CREDIT" as const,
  signedDurationMinutes: 45,
  reversalOfMovementId: movementMarinaGuard.id,
  reversalMovementId: null,
  reversalState: "REVERSAL" as const,
  createdAt: "2026-09-16T12:00:00.000Z",
};

const movementTomasGuard = {
  ...movementMarinaMeeting,
  id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
  tutor: tutorTomas,
  category: categoryGuard,
  durationMinutes: 120,
  signedDurationMinutes: 120,
  movementDate: "2026-09-12",
  note: "Cobertura de mesa de consultas.",
  origin: null,
  createdAt: "2026-09-12T12:00:00.000Z",
};

const movementLuciaExtraordinary = {
  ...movementMarinaMeeting,
  id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
  tutor: tutorLucia,
  category: categoryExtraordinary,
  durationMinutes: 45,
  signedDurationMinutes: 45,
  movementDate: "2026-09-11",
  note: "Acompañamiento en actividad institucional.",
  origin: {
    ...movementMarinaMeeting.origin!,
    id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
    kind: "EXTRAORDINARY" as const,
  },
  createdAt: "2026-09-11T12:00:00.000Z",
};

export const hoursScreenData = {
  description: "Consultar saldos y registrar movimientos de horas.",
  searchPlaceholder: "Buscar tutor",
  statusFilterLabel: "Estado",
  categoryFilterLabel: "Categoría",
  defaultMovementDate: "2026-08-01",
  weekStart: "2026-07-27",
  balances: [
    {
      tutor: tutorMarina,
      signedBalanceMinutes: 150,
      state: "inFavor" as const,
      categoryIds: [categoryMeeting.id, categoryGuard.id],
      weeklyLoad: { plannedMinutes: 360, requiredMinutes: 480 },
    },
    {
      tutor: tutorTomas,
      signedBalanceMinutes: -90,
      state: "owes" as const,
      categoryIds: [categoryGuard.id],
      weeklyLoad: { plannedMinutes: 210, requiredMinutes: null },
    },
    {
      tutor: tutorLucia,
      signedBalanceMinutes: 45,
      state: "inFavor" as const,
      categoryIds: [categoryExtraordinary.id],
      weeklyLoad: { plannedMinutes: 0, requiredMinutes: 480 },
    },
  ],
  eligibleTutors: [tutorMarina, tutorTomas, tutorLucia],
  categories: [categoryMeeting, categoryGuard, categoryExtraordinary, categoryRecovery],
} satisfies HoursScreenData;

/** Newest first, as the server returns them. */
export const hourMovements: SafeHourMovement[] = [
  movementMarinaGuardReversal,
  movementMarinaMeeting,
  movementTomasGuard,
  movementLuciaExtraordinary,
  movementMarinaGuard,
];

export function movementPage(
  movements: SafeHourMovement[] = hourMovements,
  overrides: Partial<SafeHourMovementPage> = {},
): SafeHourMovementPage {
  return {
    movements,
    total: movements.length,
    nextCursor: null,
    filterOptions: {
      tutors: hoursScreenData.eligibleTutors.map(({ id, formalName }) => ({ id, formalName })),
      categories: hoursScreenData.categories.map(({ id, name }) => ({ id, name })),
    },
    ...overrides,
  };
}

export const hoursStateFixtures = [
  {
    state: "loading",
    title: "Cargando saldos",
    description: "Preparando los saldos del período actual.",
  },
  {
    state: "empty",
    title: "Todavía no hay saldos",
    description: "Los movimientos del período aparecerán cuando se registren.",
    actionLabel: "Registrar movimiento",
  },
  {
    state: "search-empty",
    title: "No encontramos saldos",
    description: "No hay resultados para la búsqueda actual.",
    actionLabel: "Limpiar filtros",
  },
  {
    state: "error",
    title: "No se pudieron cargar las horas",
    description: "Reintentar para volver a consultar los saldos.",
    actionLabel: "Reintentar",
  },
  {
    state: "required-action",
    title: "Configurar categorías de horas",
    description:
      "Crear o activar una categoría de horas antes de registrar movimientos.",
    actionLabel: "Configurar categorías",
  },
] satisfies Array<HoursStateDetail & { state: HoursScreenState }>;

/** Responses that do not say whether the server applied a mutation. */
export const unknownOutcomes: Array<[string, () => Promise<Response>]> = [
  ["a request that never answered", () => Promise.reject(new TypeError("Failed to fetch"))],
  ["a 500 with a code", async () => Response.json({ error: "internal_server_error" }, { status: 500 })],
  ["a 502 with HTML", async () => new Response("<h1>Bad gateway</h1>", { status: 502 })],
  ["a 201 with an unreadable body", async () => new Response("{", { status: 201 })],
];
