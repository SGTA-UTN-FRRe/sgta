import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { adminOverviewStateCopy } from "./admin-overview-copy";
import { adminOverviewScreenData } from "./admin-overview-screen.fixtures";
import { AdminOverviewScreen } from "./admin-overview-screen";

const data = adminOverviewScreenData;
const adminStates = adminOverviewStateCopy;

function expectUpcomingTutor() {
  expect(within(screen.getByRole("table", { name: "Guardias próximas" }))
    .getByRole("rowheader", { name: data.upcomingDuties[0].tutor })).toBeInTheDocument();
}

describe("AdminOverviewScreen", () => {
  it("connects the cycle context, attention destinations, and upcoming duties", () => {
    render(<AdminOverviewScreen data={data} />);

    expect(screen.getByRole("heading", { level: 1, name: "Inicio" })).toBeInTheDocument();
    expect(screen.getByText(data.cycle.name)).toBeInTheDocument();
    expect(screen.getByText(data.cycle.statusLabel)).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: "Necesita atención" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Consultas por revisar/i }),
    ).toHaveAttribute("href", data.attention[1].href);
    expect(
      screen.getByRole("heading", { level: 2, name: "Hoy" }),
    ).toBeInTheDocument();
    expectUpcomingTutor();
  });

  it("keeps the empty attention state useful while retaining today's list", () => {
    render(<AdminOverviewScreen data={data} state="empty" />);

    expect(screen.getByRole("status")).toHaveTextContent(
      data.emptyAttentionLabel,
    );
    expect(screen.getByText(/la operación del ciclo está al día/i)).toBeInTheDocument();
    expectUpcomingTutor();
  });

  it("preserves local consultation attention and internal operations when degraded", () => {
    const degraded = adminStates.find((item) => item.state === "degraded");

    render(<AdminOverviewScreen data={data} state="degraded" />);

    expect(degraded).toBeDefined();
    expect(screen.getByRole("status")).toHaveTextContent(degraded!.title);
    expect(screen.getByRole("link", { name: /Revisar consultas/i })).toHaveAttribute(
      "href",
      "/admin/consultations",
    );
    expect(screen.getByText(data.attention[0].label)).toBeInTheDocument();
    expect(screen.getByText(data.attention[1].label)).toBeInTheDocument();
    expectUpcomingTutor();
  });

  it("uses structural loading placeholders for both operational sections", () => {
    render(<AdminOverviewScreen data={data} state="loading" />);

    expect(screen.getByRole("status", { name: "Cargando atención" })).toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Cargando guardias" })).toBeInTheDocument();
  });

  it("makes the required cycle prerequisite explicit", () => {
    const requiredAction = adminStates.find((item) => item.state === "required-action");

    render(<AdminOverviewScreen data={data} state="required-action" />);

    expect(requiredAction).toBeDefined();
    expect(screen.getByRole("status")).toHaveTextContent(requiredAction!.title);
    expect(screen.getByRole("link", { name: /Configurar ciclo/i })).toHaveAttribute(
      "href",
      "/admin/settings",
    );
    expect(screen.queryByRole("heading", { name: "Hoy" })).not.toBeInTheDocument();
  });

  it("announces an attention error with a recovery destination", () => {
    const error = adminStates.find((item) => item.state === "error");

    render(<AdminOverviewScreen data={data} state="error" />);

    expect(error).toBeDefined();
    expect(screen.getByRole("alert")).toHaveTextContent(error!.title);
    expect(screen.getByRole("link", { name: /Reintentar/i })).toHaveAttribute(
      "href",
      "/admin",
    );
    expectUpcomingTutor();
  });

  it("retains dates, clock times, modalities, and schedule destinations in both layouts", () => {
    render(<AdminOverviewScreen data={data} />);
    for (const layout of [screen.getByRole("table", { name: "Guardias próximas" }), screen.getByRole("list", { name: "Guardias próximas" })]) {
      const duty = data.upcomingDuties[0];
      const action = within(layout).getByRole("link", { name: `Ver horarios de ${duty.tutor}` });
      expect(action).toHaveAttribute("href", `/admin/schedules?date=${duty.date}`);
      const row = action.closest("tr, li") as HTMLElement;
      expect(within(row).getByText(duty.time)).toBeInTheDocument();
      expect(within(row).getByText(duty.modality)).toBeInTheDocument();
      expect(row.querySelector("time")).toHaveAttribute("datetime", duty.date);
    }
  });

  it("isolates attention and schedule failures without hiding available attention", () => {
    const attentionFailure = { id: "hours", title: "No se pudieron cargar los saldos de horas", description: "Abrir Horas.", actionHref: "/admin/hours", actionLabel: "Abrir horas" };
    const upcomingFailure = { id: "schedules", title: "No se pudieron cargar las guardias próximas", description: "Abrir Horarios.", actionHref: "/admin/schedules", actionLabel: "Abrir horarios" };
    render(<AdminOverviewScreen data={{ ...data, attentionFailures: [attentionFailure], upcomingFailure }} />);
    expect(screen.getAllByRole("alert")).toHaveLength(2);
    expect(screen.getByRole("link", { name: /Consultas por revisar/ })).toHaveAttribute("href", data.attention[1].href);
    expect(screen.getByRole("link", { name: "Abrir horas" })).toHaveAttribute("href", "/admin/hours");
    expect(screen.getByRole("link", { name: "Abrir horarios" })).toHaveAttribute("href", "/admin/schedules");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
});
