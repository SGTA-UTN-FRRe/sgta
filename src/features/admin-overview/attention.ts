import type { AdminOverviewReadModel } from "./admin-overview-service";
import type { AdminOverviewScreenData, AdminOverviewState, AttentionItem, OverviewFailure } from "./admin-overview-types";

export const emptyScreenData = (currentDate: string): AdminOverviewScreenData => ({
  cycle: null,
  currentDate,
  attention: [],
  upcomingDuties: [],
  emptyAttentionLabel: "No hay acciones pendientes.",
  requiredCycleAction: "Abrir un ciclo para comenzar a operar.",
});

function formatCyclePeriod(startDate: string, endDate: string) {
  const formatter = new Intl.DateTimeFormat("es-AR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const start = formatter.format(new Date(`${startDate}T00:00:00.000Z`));
  const end = formatter.format(new Date(`${endDate}T00:00:00.000Z`));

  return start === end
    ? start
    : `${start} — ${end}`;
}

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
  let state: AdminOverviewState = "default";
  let data = emptyScreenData(model.currentDate);

  if (model.cycle === null) {
    state = "required-action";
    data = { ...emptyScreenData(model.currentDate) };
  } else {
    const cycle = model.cycle;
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
          "Abrir Horas para volver a consultar los saldos del ciclo.",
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
            `/admin/schedules?cycleId=${encodeURIComponent(cycle.id)}&date=${model.currentDate}`,
            "Abrir horarios",
          )
        : null;

    data = {
      cycle: {
        name: cycle.name,
        period: formatCyclePeriod(cycle.startDate, cycle.endDate),
        status: cycle.status === "OPEN" ? "open" : "closed",
        statusLabel: cycle.status === "OPEN" ? "Ciclo abierto" : "Ciclo cerrado",
      },
      currentDate: model.currentDate,
      attention,
      attentionFailures,
      upcomingFailure,
      upcomingDuties:
        model.upcomingDuties.status === "ready"
          ? model.upcomingDuties.value
          : [],
      emptyAttentionLabel: "No hay acciones pendientes.",
      requiredCycleAction: "Abrir un ciclo para comenzar a operar.",
    };

    if (attention.length === 0 && attentionFailures.length === 0) {
      state = "empty";
    }
  }
  return { data, state };
}
