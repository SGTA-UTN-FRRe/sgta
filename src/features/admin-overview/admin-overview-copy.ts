import type { AdminOverviewStateCopy } from "./admin-overview-types";

export const adminOverviewStateCopy = [
  {
    state: "loading",
    title: "Cargando el inicio",
    description: "Estamos preparando la atención y las guardias.",
  },
  {
    state: "empty",
    title: "No hay acciones pendientes.",
    description: "La operación está al día.",
  },
  {
    state: "error",
    title: "No se pudo cargar la atención",
    description: "Reintentar para volver a consultar la información operativa.",
    actionLabel: "Reintentar",
  },
] satisfies AdminOverviewStateCopy[];
