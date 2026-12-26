import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TutorSummaryScreen } from "./tutor-summary-screen";
import {
  tutorSelfServiceRequiredAction,
  tutorSelfServiceSummaryEmpty,
  tutorSelfServiceSummaryReady,
} from "./tutor-self-service-screen.fixtures";

describe("TutorSummaryScreen", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("renders the owner-scoped summary without administrative controls", () => {
    render(<TutorSummaryScreen data={tutorSelfServiceSummaryReady} />);

    expect(screen.getByRole("heading", { level: 1, name: "Mi resumen" })).toBeInTheDocument();
    expect(screen.getByText("−1 h 15 min")).toBeInTheDocument();
    expect(screen.getByText("Debe horas").closest('[data-slot="status-badge"]')).toHaveAttribute(
      "data-variant",
      "danger",
    );
    expect(screen.getByText(/Estado actual de Marina Benítez/)).toBeInTheDocument();
    expect(screen.getByText("Arquitectura de Computadoras")).toBeInTheDocument();
    expect(screen.getByText("Ingeniería en Sistemas de Información")).toBeInTheDocument();
    expect(screen.getByText("1 materia asignada")).toBeInTheDocument();
    const academic = screen.getByRole("region", { name: "Información académica" });
    expect(within(academic).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Beca de acompañamiento",
      "Beca de investigación",
    ]);
    expect(screen.queryByText(/ciclo/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /administr/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /registrar|editar|revertir/i })).not.toBeInTheDocument();
  });

  it("exposes loading, empty, required-action, and error states", () => {
    render(
      <TutorSummaryScreen data={tutorSelfServiceSummaryReady} state="loading" />,
    );
    expect(screen.getByRole("status", { name: "Cargando sección" })).toBeInTheDocument();

    cleanup();
    render(
      <TutorSummaryScreen
        data={{ ...tutorSelfServiceSummaryReady, scholarshipReferences: [] }}
      />,
    );
    expect(
      within(screen.getByRole("region", { name: "Información académica" })).getByText(
        "Sin referencia registrada",
      ),
    ).toBeInTheDocument();

    cleanup();
    render(<TutorSummaryScreen data={tutorSelfServiceSummaryEmpty} state="empty" />);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Todavía no hay información de resumen",
    );

    cleanup();
    render(<TutorSummaryScreen data={tutorSelfServiceRequiredAction} />);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Completar la vinculación de la cuenta",
    );
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: "Completar la vinculación de la cuenta",
      }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();

    cleanup();
    render(
      <TutorSummaryScreen
        data={null}
        initialErrorMessage="No se pudo cargar el resumen."
        state="error"
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("No se pudo cargar el resumen.");
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: "No se pudo cargar el resumen.",
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeInTheDocument();
  });

  it("keeps its own error message when a retry fails without a specific reason", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn(async () =>
      Response.json({ error: "internal_server_error" }, { status: 500 }),
    ));
    render(<TutorSummaryScreen data={tutorSelfServiceSummaryEmpty} />);

    await user.click(screen.getByRole("button", { name: "Actualizar" }));

    const alert = await screen.findByRole("alert");
    expect(
      within(alert).getByRole("heading", {
        level: 2,
        name: "No se pudo cargar el resumen. Intentar nuevamente.",
      }),
    ).toBeInTheDocument();
    expect(alert).not.toHaveTextContent("No se pudo cargar la información.");
  });

  it("explains the specific reason when a retry returns one", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn(async () =>
      Response.json({ error: "unauthorized" }, { status: 401 }),
    ));
    render(<TutorSummaryScreen data={tutorSelfServiceSummaryEmpty} />);

    await user.click(screen.getByRole("button", { name: "Actualizar" }));

    const alert = await screen.findByRole("alert");
    expect(
      within(alert).getByRole("heading", { level: 2, name: "No se pudo cargar el resumen." }),
    ).toBeInTheDocument();
    expect(alert).toHaveTextContent(
      "La sesión expiró. Volver a iniciar sesión para continuar.",
    );
  });
});
