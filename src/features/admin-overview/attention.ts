import type { AdminOverviewReadModel } from "./admin-overview-service";
import type { AdminOverviewScreenData, AdminOverviewState, AttentionItem, OverviewFailure } from "./admin-overview-types";

export const emptyScreenData = (currentDate: string): AdminOverviewScreenData => ({
  currentDate,
  attention: [],
  upcomingDuties: [],
  emptyAttentionLabel: "No hay acciones pendientes.",
});

export function overviewFailure(
  id: string,
  title: string,
  description: string,
  actionHref: string,
  actionLabel: string,
): OverviewFailure {
  return { id, title, description, actionHref, actionLabel };
}

export function buildAdminOverviewViewModel(model: AdminOverviewReadModel): { data: AdminOverviewScreenData; state: AdminOverviewState } {
  const attention: AttentionItem[] = [];
  const attentionFailures: OverviewFailure[] = [];

  if (model.negativeBalances.status === "ready") {
    if (model.negativeBalances.value > 0) {
      attention.push({
        id: "negative-balances",
        label: "Saldo negativo",
        count: model.negativeBalances.value,
        description: "Tutores activos con saldo de horas menor que cero.",
        href: "/admin/hours",
        tone: "danger",
      });
    }
  } else {
    attentionFailures.push(
      overviewFailure(
        "hours-read-failed",
        "No se pudieron cargar los saldos de horas",
        "Abrir Horas para volver a consultar los saldos del período actual.",
        "/admin/hours",
        "Abrir horas",
      ),
    );
  }

  const upcomingFailure =
    model.upcomingDuties.status === "error"
      ? overviewFailure(
          "upcoming-duties-read-failed",
          "No se pudieron cargar las guardias próximas",
          "Abrir Horarios para volver a consultar el cronograma vigente.",
          `/admin/schedules?date=${model.currentDate}`,
          "Abrir horarios",
        )
      : null;

  const data: AdminOverviewScreenData = {
    ...emptyScreenData(model.currentDate),
    attention,
    attentionFailures,
    upcomingFailure,
    upcomingDuties:
      model.upcomingDuties.status === "ready"
        ? model.upcomingDuties.value
        : [],
  };

  const state: AdminOverviewState =
    attention.length === 0 && attentionFailures.length === 0 ? "empty" : "default";

  return { data, state };
}
