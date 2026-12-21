import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SafeAdministrativeCycle } from "@/features/cycles/cycle-service";

import { SettingsScreen } from "./settings-screen";

const currentCycle: SafeAdministrativeCycle = {
  id: "cycle-1",
  name: "Ciclo 2026",
  startDate: "2026-01-01",
  endDate: "2026-12-31",
  status: "OPEN",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const closedCycle: SafeAdministrativeCycle = {
  ...currentCycle,
  status: "CLOSED",
  updatedAt: "2026-09-16T12:00:00.000Z",
};

const historicalCycle: SafeAdministrativeCycle = {
  ...closedCycle,
  id: "cycle-closed",
};

const fetchMock = vi.fn();

vi.stubGlobal("fetch", fetchMock);

describe("SettingsScreen", () => {
  beforeEach(() => {
    fetchMock.mockReset();
  });

  it("opens cycle history without a mutation and restores focus on dismissal", async () => {
    const user = userEvent.setup();
    render(<SettingsScreen currentCycle={currentCycle} cycles={[currentCycle, historicalCycle]} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const trigger = screen.getByRole("button", { name: "Historial de ciclos" });
    await user.click(trigger);
    const history = screen.getByRole("dialog", { name: "Historial de ciclos" });
    expect(within(history).getByText("Abierto")).toBeInTheDocument();
    expect(within(history).getByText("Cerrado")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });

  it("exposes initial loading and error states", () => {
    const { rerender } = render(
      <SettingsScreen currentCycle={null} cycles={[]} initialState="loading" />,
    );

    expect(screen.getByRole("status", { name: /Resultado de configuración|Guardando cambios de configuración/ })).toHaveTextContent(
      "Guardando cambios de configuración",
    );

    rerender(
      <SettingsScreen
        currentCycle={null}
        cycles={[]}
        initialErrorMessage="No se pudo cargar la configuración."
        initialState="error"
        key="error"
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "No se pudo cargar la configuración.",
    );
  });

  it("shows the required action state when no cycle is open", () => {
    render(<SettingsScreen currentCycle={null} cycles={[]} />);

    expect(document.querySelector('[data-slot="settings-screen"]')).toHaveAttribute(
      "data-state",
      "required-action",
    );
    expect(screen.getByText(/Todavía no hay un ciclo abierto/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Crear ciclo" })).toBeEnabled();
  });

  it("offers cycle creation only while no cycle is open", () => {
    render(<SettingsScreen currentCycle={currentCycle} cycles={[currentCycle]} />);

    expect(screen.queryByRole("form", { name: "Crear ciclo" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Fecha de inicio")).not.toBeInTheDocument();
    expect(
      screen.getByText("Para crear un ciclo nuevo, primero cerrar el ciclo actual."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cerrar ciclo" })).toBeEnabled();
  });

  it("replaces the workspace with one retry when the first load fails", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(async () =>
      Response.json({ error: "internal_server_error" }, { status: 500 }),
    );
    render(
      <SettingsScreen
        currentCycle={null}
        cycles={[]}
        initialErrorMessage="No se pudo cargar la configuración."
        initialState="error"
      />,
    );

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("No se pudo cargar la configuración.");
    expect(alert).toHaveTextContent("Reintentar para volver a consultar los datos.");
    expect(screen.queryByRole("heading", { name: "Ciclo actual" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Actualizar" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Reintentar" })).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "Reintentar" }));

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("No se pudo cargar la configuración."),
    );
    expect(screen.queryByRole("heading", { name: "Ciclo actual" })).not.toBeInTheDocument();
  });

  it("creates a cycle and announces success", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(
      Response.json({ cycle: currentCycle }, { status: 201 }),
    );

    render(<SettingsScreen currentCycle={null} cycles={[]} />);

    await user.type(screen.getByLabelText("Nombre"), "Ciclo 2026");
    await user.type(screen.getByLabelText("Fecha de inicio"), "2026-01-01");
    await user.type(
      screen.getByLabelText("Fecha de finalización"),
      "2026-12-31",
    );
    await user.click(screen.getByRole("button", { name: "Crear ciclo" }));

    await waitFor(() =>
      expect(screen.getByRole("status", { name: /Resultado de configuración|Guardando cambios de configuración/ })).toHaveTextContent(
        "El ciclo se creó correctamente.",
      ),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/admin/cycles",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          name: "Ciclo 2026",
          startDate: "2026-01-01",
          endDate: "2026-12-31",
        }),
      }),
    );
    expect(screen.getByRole("button", { name: "Cerrar ciclo" })).toBeInTheDocument();
  });

  it("requires confirmation before closing and preserves the history", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(
      Response.json({ cycle: closedCycle }, { status: 200 }),
    );

    render(<SettingsScreen currentCycle={currentCycle} cycles={[currentCycle]} />);

    const closeCycleTrigger = screen.getByRole("button", { name: "Cerrar ciclo" });
    await user.click(closeCycleTrigger);

    const confirmation = screen.getByRole("alertdialog", {
      name: "Confirmar cierre del ciclo",
    });
    expect(confirmation).toHaveTextContent("El historial permanecerá disponible");
    expect(confirmation).toHaveTextContent("saldo de horas cero");
    expect(fetchMock).not.toHaveBeenCalled();

    const cancelButton = within(confirmation).getByRole("button", { name: "Cancelar" });
    const confirmButton = within(confirmation).getByRole("button", {
      name: "Confirmar cierre",
    });
    expect(cancelButton).toHaveFocus();
    await user.tab();
    expect(confirmButton).toHaveFocus();
    await user.tab();
    expect(cancelButton).toHaveFocus();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(closeCycleTrigger).toHaveFocus();

    await user.click(closeCycleTrigger);
    const reopenedConfirmation = screen.getByRole("alertdialog", {
      name: "Confirmar cierre del ciclo",
    });

    await user.click(
      within(reopenedConfirmation).getByRole("button", { name: "Confirmar cierre" }),
    );

    await waitFor(() =>
      expect(screen.getByRole("status", { name: /Resultado de configuración|Guardando cambios de configuración/ })).toHaveTextContent(
        "El ciclo se cerró correctamente.",
      ),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/admin/cycles/cycle-1/close",
      expect.objectContaining({ method: "POST" }),
    );
    expect(screen.queryByRole("button", { name: "Cerrar ciclo" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Historial de ciclos" }));
    const history = screen.getByRole("dialog", { name: "Historial de ciclos" });
    expect(within(history).getByText("Cerrado")).toBeInTheDocument();
  });

  it("maps API conflicts to actionable recovery copy", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(
      Response.json({ error: "open_cycle_exists" }, { status: 409 }),
    );

    render(<SettingsScreen currentCycle={null} cycles={[]} />);

    await user.type(screen.getByLabelText("Nombre"), "Ciclo 2027");
    await user.type(screen.getByLabelText("Fecha de inicio"), "2027-01-01");
    await user.type(
      screen.getByLabelText("Fecha de finalización"),
      "2027-12-31",
    );
    await user.click(screen.getByRole("button", { name: "Crear ciclo" }));

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Ya existe un ciclo abierto.",
      ),
    );
    expect(screen.getByLabelText("Nombre")).toHaveValue("Ciclo 2027");
    expect(screen.queryByRole("button", { name: "Reintentar" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Actualizar" })).toBeEnabled();
  });
});
