import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { HoursScreen } from "./hours-screen";
import { hourMovements, hoursScreenData, unknownOutcomes } from "./hours-screen.fixtures";

const fetchMock = vi.fn();

vi.stubGlobal("fetch", fetchMock);

const [first, second, third] = hoursScreenData.balances;
const withMinutes = (minutes: number[]) => [first, second, third].map((balance, index) => ({
  ...balance,
  signedBalanceMinutes: minutes[index],
  state: minutes[index] > 0 ? "inFavor" as const : minutes[index] < 0 ? "owes" as const : "settled" as const,
}));
const data = { ...hoursScreenData, balances: withMinutes([90, 30, -60]) };
const workspace = (minutes: number[]) => Response.json({
  balances: withMinutes(minutes), weekStart: data.weekStart, eligibleTutors: data.eligibleTutors, categories: data.categories,
});
const resetResult = {
  resetTutors: 2,
  offsetMinutes: 120,
  movements: [first, second].map((balance, index) => ({
    ...hourMovements[1], id: `reset-${index}`, tutor: balance.tutor, direction: "DEBIT",
    signedDurationMinutes: index === 0 ? -90 : -30, isCreditReset: true,
  })),
};

function submittedBody(call: number) {
  return JSON.parse(fetchMock.mock.calls[call][1].body as string) as Record<string, unknown>;
}

async function openReset(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Reiniciar créditos" }));
  const dialog = screen.getByRole("dialog", { name: "Reiniciar créditos" });
  await user.selectOptions(within(dialog).getByLabelText("Categoría"), data.categories[0].id);
  return { dialog, confirm: within(dialog).getByRole("button", { name: "Confirmar reinicio" }) };
}

const listed = (dialog: HTMLElement) =>
  within(within(dialog).getByRole("list", { name: "Saldos a favor" })).getAllByRole("listitem").map((item) => item.textContent);

describe("HourCreditResetDialog", () => {
  beforeEach(() => fetchMock.mockReset());

  it("offers the reset only while a balance is above zero, regardless of the filters", () => {
    const { unmount } = render(<HoursScreen data={data} />);
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar tutor" }), { target: { value: "sin resultados" } });
    expect(screen.getByRole("button", { name: "Reiniciar créditos" })).toBeInTheDocument();
    unmount();

    render(<HoursScreen data={{ ...data, balances: withMinutes([0, 0, -60]) }} />);
    expect(screen.queryByRole("button", { name: "Reiniciar créditos" })).not.toBeInTheDocument();
  });

  it("lists every positive balance, submits exactly those, and moves focus to the title", async () => {
    const user = userEvent.setup();
    let finish!: (response: Response) => void;
    fetchMock
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { finish = resolve; }))
      .mockResolvedValueOnce(workspace([0, 0, -60]));
    render(<HoursScreen data={data} />);
    await user.type(screen.getByRole("searchbox", { name: "Buscar tutor" }), first.tutor.formalName);
    const { dialog, confirm } = await openReset(user);

    expect(listed(dialog)).toEqual([`${first.tutor.formalName}+1 h 30 min`, `${second.tutor.formalName}+30 min`]);
    expect(within(dialog).getByText("2 tutores quedarán en 0 min. Total a compensar: 2 h.")).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Fecha")).toHaveValue(data.defaultMovementDate);
    await user.type(within(dialog).getByLabelText("Nota"), "Cierre");
    await user.click(confirm);

    expect(within(dialog).getByRole("button", { name: "Reiniciando…" })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "Cancelar" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(dialog).toBeInTheDocument();
    finish(Response.json(resetResult, { status: 201 }));

    expect(await screen.findByText("Créditos reiniciados")).toBeInTheDocument();
    expect(screen.getByText("Se compensaron 2 h de 2 tutores.")).toBeInTheDocument();
    expect(fetchMock.mock.calls[0][0]).toBe("/api/admin/hours/credit-resets");
    expect(submittedBody(0)).toEqual({
      operationId: expect.any(String),
      categoryId: data.categories[0].id,
      movementDate: data.defaultMovementDate,
      note: "Cierre",
      expectedBalances: [
        { tutorId: first.tutor.id, minutes: 90 }, { tutorId: second.tutor.id, minutes: 30 },
      ],
    });
    await waitFor(() => expect(screen.getByRole("heading", { level: 1, name: "Horas" })).toHaveFocus());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reiniciar créditos" })).not.toBeInTheDocument();
  });

  it("returns focus to its action after a dismissal and uses the singular for one Tutor", async () => {
    const user = userEvent.setup();
    render(<HoursScreen data={{ ...data, balances: withMinutes([90, 0, -60]) }} />);
    const { dialog } = await openReset(user);
    expect(within(dialog).getByText("1 tutor quedará en 0 min. Total a compensar: 1 h 30 min.")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Reiniciar créditos" })).toHaveFocus());
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows the changed balances and asks for a new confirmation of them", async () => {
    const user = userEvent.setup();
    fetchMock
      .mockResolvedValueOnce(Response.json({ error: "balances_changed" }, { status: 409 }))
      .mockResolvedValueOnce(workspace([120, 0, -60]))
      .mockResolvedValueOnce(Response.json({ error: "balances_changed" }, { status: 409 }))
      .mockResolvedValueOnce(workspace([0, 0, -60]));
    render(<HoursScreen data={data} />);
    const { dialog, confirm } = await openReset(user);
    await user.click(confirm);

    const alert = await within(dialog).findByRole("alert");
    expect(within(alert).getByText("Los saldos cambiaron desde que se abrió esta confirmación.")).toBeInTheDocument();
    expect(within(alert).getByText("Revisar la lista actualizada y confirmar nuevamente.")).toBeInTheDocument();
    expect(listed(dialog)).toEqual([`${first.tutor.formalName}+2 h`]);

    await user.click(confirm);
    expect(await within(dialog).findByText("No hay saldos a favor para reiniciar.")).toBeInTheDocument();
    expect(submittedBody(2).expectedBalances).toEqual([{ tutorId: first.tutor.id, minutes: 120 }]);
    expect(submittedBody(2).operationId).not.toBe(submittedBody(0).operationId);
    expect(confirm).toBeDisabled();
    await user.click(within(dialog).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.getByRole("heading", { level: 1, name: "Horas" })).toHaveFocus());
  });

  it("does not point to an updated list when it could not be read", async () => {
    const user = userEvent.setup();
    fetchMock
      .mockResolvedValueOnce(Response.json({ error: "balances_changed" }, { status: 409 }))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));
    render(<HoursScreen data={data} />);
    const { dialog, confirm } = await openReset(user);
    await user.click(confirm);

    const alert = await within(dialog).findByRole("alert");
    expect(alert).toHaveTextContent("No se pudo actualizar la vista completa");
    expect(alert).not.toHaveTextContent("Revisar la lista actualizada");
    expect(confirm).toBeEnabled();
  });

  it.each(unknownOutcomes)("does not claim a result after %s and repeats the same operation", async (_, respond) => {
    const user = userEvent.setup();
    fetchMock
      .mockImplementationOnce(respond)
      .mockResolvedValueOnce(Response.json(resetResult))
      .mockResolvedValueOnce(workspace([0, 0, -60]));
    render(<HoursScreen data={data} />);
    const { dialog, confirm } = await openReset(user);
    await user.click(confirm);

    expect(await within(dialog).findByText("No se pudo confirmar el registro.")).toBeInTheDocument();
    expect(within(dialog).queryByText("No se reinició ningún saldo.")).not.toBeInTheDocument();
    await user.click(confirm);
    expect(await screen.findByText("Créditos reiniciados")).toBeInTheDocument();
    expect(submittedBody(1)).toEqual(submittedBody(0));
  });

  it("states a rejection with its reason and explains a conflict on the refreshed list", async () => {
    const user = userEvent.setup();
    fetchMock
      .mockResolvedValueOnce(Response.json({ error: "inactive_category" }, { status: 409 }))
      .mockResolvedValueOnce(Response.json({ error: "operation_conflict" }, { status: 409 }))
      .mockResolvedValueOnce(workspace([0, 30, -60]));
    render(<HoursScreen data={data} />);
    const { dialog, confirm } = await openReset(user);
    await user.click(confirm);
    expect(await within(dialog).findByText("No se reinició ningún saldo.")).toBeInTheDocument();
    expect(within(dialog).getByText("La categoría seleccionada ya no está activa.")).toBeInTheDocument();

    await user.click(confirm);
    expect(await within(dialog).findByText("El envío anterior ya se registró con otros datos.")).toBeInTheDocument();
    expect(submittedBody(1).operationId).toBe(submittedBody(0).operationId);
    expect(listed(dialog)).toEqual([`${second.tutor.formalName}+30 min`]);
    expect(confirm).toBeEnabled();
  });
});
