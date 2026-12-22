import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ScheduleRequestError, type WeekCopyDraft } from "./schedule-view-model";
import { ScheduleWeekCopyDialog } from "./schedule-week-copy-dialog";

function renderDialog(onCopy: (draft: WeekCopyDraft) => Promise<void> = async () => {}) {
  const onOpenChange = vi.fn();

  render(
    <ScheduleWeekCopyDialog
      onCopy={onCopy}
      onOpenChange={onOpenChange}
      open
      planName="Regular 2027"
      referenceDate="2027-03-03"
    />,
  );

  return { onOpenChange };
}

const dateField = () => screen.getByLabelText("Semana del");
const nameField = () => screen.getByLabelText("Nombre");
const submitButton = () => screen.getByRole("button", { name: "Copiar semana" });

describe("ScheduleWeekCopyDialog", () => {
  it("defaults to the week after the reference date", () => {
    renderDialog();

    expect(screen.getByRole("dialog", { name: "Copiar semana" })).toHaveAccessibleDescription(
      "Crear una semana editable a partir de Regular 2027. El plan original no cambia.",
    );
    expect(dateField()).toHaveValue("2027-03-08");
    expect(dateField()).toHaveAccessibleDescription("La semana va del lunes 08/03/2027 al domingo 14/03/2027.");
    expect(nameField()).toHaveValue("Semana del 08/03/2027");
  });

  it("sends the Monday of any chosen day and a name that follows it", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn(async () => {});
    renderDialog(onCopy);

    fireEvent.change(dateField(), { target: { value: "2027-03-21" } });
    expect(dateField()).toHaveValue("2027-03-21");
    expect(screen.getByText("La semana va del lunes 15/03/2027 al domingo 21/03/2027.")).toBeInTheDocument();
    expect(nameField()).toHaveValue("Semana del 15/03/2027");

    await user.click(submitButton());
    expect(onCopy).toHaveBeenCalledExactlyOnceWith({ name: "Semana del 15/03/2027", weekStart: "2027-03-15" });
  });

  it("keeps an edited name when the week changes", () => {
    renderDialog();

    fireEvent.change(nameField(), { target: { value: "Semana de mesas" } });
    fireEvent.change(dateField(), { target: { value: "2027-03-16" } });

    expect(nameField()).toHaveValue("Semana de mesas");
  });

  it("requires a week and a name", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn(async () => {});
    renderDialog(onCopy);
    const message = "Completar la semana y el nombre para continuar.";

    fireEvent.change(nameField(), { target: { value: "  " } });
    await user.click(submitButton());
    expect(screen.getByRole("alert")).toHaveTextContent(message);

    fireEvent.change(nameField(), { target: { value: "Semana de mesas" } });
    fireEvent.change(dateField(), { target: { value: "" } });
    expect(screen.queryByText(/La semana va del lunes/)).not.toBeInTheDocument();
    await user.click(submitButton());
    expect(screen.getByRole("alert")).toHaveTextContent(message);
    expect(onCopy).not.toHaveBeenCalled();
  });

  it("shows the pending state, then keeps the values after a server error", async () => {
    const user = userEvent.setup();
    let reject: (error: Error) => void = () => {};
    const { onOpenChange } = renderDialog(
      () => new Promise<void>((_, rejectCopy) => { reject = rejectCopy; }),
    );
    fireEvent.change(nameField(), { target: { value: "Semana de mesas" } });

    await user.click(submitButton());
    expect(screen.getByRole("button", { name: "Copiando..." })).toBeDisabled();
    expect(dateField()).toBeDisabled();

    reject(new ScheduleRequestError("special_plan_overlap", 409));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "La vigencia del plan especial se superpone con otro plan especial activo.",
      );
    });
    expect(dateField()).toHaveValue("2027-03-08");
    expect(nameField()).toHaveValue("Semana de mesas");
    expect(submitButton()).toBeEnabled();
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});
