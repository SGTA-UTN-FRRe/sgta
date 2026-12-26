import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SafeHourMovement } from "./hour-service";
import { closedCycle, hourMovements, hoursStateFixtures, movementPage, unknownOutcomes } from "./hours-screen.fixtures";
import { MovementHistoryScreen } from "./movement-history-screen";

const fetchMock = vi.fn();

vi.stubGlobal("fetch", fetchMock);

function renderHistory(overrides: Partial<React.ComponentProps<typeof MovementHistoryScreen>> = {}) {
  return render(
    <MovementHistoryScreen
      closedCycles={[]}
      dataDescription="Consultar movimientos persistidos."
      initialCycleId={null}
      initialPage={movementPage()}
      {...overrides}
    />,
  );
}

/** Many confirmed movements, newest first, with the server's order and identifiers. */
function manyMovements(count: number, first = 0): SafeHourMovement[] {
  return Array.from({ length: count }, (_, index) => ({
    ...hourMovements[1],
    id: `f0000000-0000-4000-8000-${String(9_999 - first - index).padStart(12, "0")}`,
    note: `Movimiento ${first + index}`,
    createdAt: new Date(Date.UTC(2026, 8, 15) - (first + index) * 60_000).toISOString(),
  }));
}

function requestedQuery(call: number) {
  const url = new URL(String(fetchMock.mock.calls[call]?.[0]), "http://localhost");
  return { path: url.pathname, ...Object.fromEntries(url.searchParams) };
}

function compactRows() {
  return within(screen.getByRole("list", { name: "Historial de movimientos" })).getAllByRole("listitem");
}

function reversalResult(target: SafeHourMovement) {
  const reversalId = "abababab-abab-4aba-8bab-abababababab";
  return {
    original: { ...target, reversalMovementId: reversalId, reversalState: "REVERSED" as const },
    reversal: {
      ...target,
      id: reversalId,
      direction: "DEBIT" as const,
      signedDurationMinutes: -target.durationMinutes,
      reversalOfMovementId: target.id,
      reversalMovementId: null,
      reversalState: "REVERSAL" as const,
      createdAt: "2026-09-16T13:00:00.000Z",
    },
  };
}

describe("MovementHistoryScreen", () => {
  beforeEach(() => {
    fetchMock.mockReset();
  });

  it("preserves a tutor deep link when that tutor has no movements", () => {
    const tutorId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    renderHistory({ initialPage: movementPage([]), initialTutorId: tutorId });
    expect(screen.getByLabelText("Tutor")).toHaveValue(tutorId);
    expect(screen.getByRole("option", { name: "Tutor seleccionado" })).toBeInTheDocument();
    expect(new URL(window.location.href).searchParams.get("tutorId")).toBe(tutorId);
    expect(screen.queryByRole("list", { name: "Historial de movimientos" })).not.toBeInTheDocument();
  });

  it("renders newest-first movements with origins and visible reversal relationships", () => {
    renderHistory();

    const list = screen.getByRole("list", { name: "Historial de movimientos" });
    const rows = within(list).getAllByRole("listitem");

    expect(screen.getAllByText("Duración")).not.toHaveLength(0);
    expect(screen.queryByText("Duración firmada")).not.toBeInTheDocument();
    expect(rows[0]).toHaveAttribute(
      "data-movement-id",
      "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    );
    expect(rows[1]).toHaveAttribute(
      "data-movement-id",
      "88888888-8888-4888-8888-888888888888",
    );
    expect(within(rows[1]).getByText(/Origen registrado por/)).toBeInTheDocument();

    const original = document.getElementById(
      "movement-bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    );
    const reversal = document.getElementById(
      "movement-cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    );

    expect(original).not.toBeNull();
    expect(reversal).not.toBeNull();
    expect(within(original!).getAllByText("Ver reversión vinculada")[1]).toHaveAttribute(
      "href",
      "#movement-cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    );
    expect(within(reversal!).getAllByText("Ver movimiento original")[1]).toHaveAttribute(
      "href",
      "#movement-bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    );
    expect(within(original!).queryByRole("button", { name: /Revertir movimiento/ })).not.toBeInTheDocument();
    expect(within(reversal!).queryByRole("button", { name: /Revertir movimiento/ })).not.toBeInTheDocument();
  });

  it("sends every filter to the server and keeps the filters enabled and focused while results load", async () => {
    const user = userEvent.setup();
    const [reversal, meeting] = hourMovements;
    fetchMock.mockImplementation(async () => Response.json(movementPage([meeting], { total: 7 })));
    renderHistory();
    expect(screen.getByText("5 resultados")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Tutor"), meeting.tutor.id);
    await user.selectOptions(screen.getByLabelText("Categoría"), meeting.category.id);
    await user.selectOptions(screen.getByLabelText("Dirección"), "CREDIT");
    await user.selectOptions(screen.getByLabelText("Origen"), "MANUAL");
    await user.selectOptions(screen.getByLabelText("Estado"), "CONFIRMED");
    expect(await screen.findByText("7 resultados")).toBeInTheDocument();
    expect(requestedQuery(4)).toEqual({
      path: "/api/admin/hours/movements", limit: "50", tutorId: meeting.tutor.id,
      categoryId: meeting.category.id, direction: "CREDIT", source: "MANUAL", reversal: "CONFIRMED",
    });
    expect(Object.fromEntries(new URL(window.location.href).searchParams)).toEqual({
      tutorId: meeting.tutor.id, categoryId: meeting.category.id,
    });

    let finish!: (response: Response) => void;
    fetchMock.mockImplementation(() => new Promise<Response>((resolve) => { finish = resolve; }));
    const search = screen.getByRole("searchbox", { name: "Buscar" });
    await user.type(search, " cobertura");
    expect(screen.getByRole("status", { name: "Cargando movimientos" })).toBeInTheDocument();
    expect(search).toHaveFocus();
    expect(search).toBeEnabled();
    expect(search).toHaveAttribute("maxlength", "100");
    for (const filter of screen.getAllByRole("combobox")) expect(filter).toBeEnabled();
    expect(requestedQuery(fetchMock.mock.calls.length - 1)).toMatchObject({ search: "cobertura" });
    finish(Response.json(movementPage([reversal])));
    await waitFor(() => expect(compactRows()).toHaveLength(1));
    expect(search).toHaveFocus();
    expect(search).toHaveValue(" cobertura");
  });

  it("never lets a late response replace a newer one", async () => {
    const user = userEvent.setup();
    const responses: Array<(response: Response) => void> = [];
    fetchMock.mockImplementation(() => new Promise<Response>((resolve) => { responses.push(resolve); }));
    renderHistory();

    await user.selectOptions(screen.getByLabelText("Dirección"), "DEBIT");
    await user.selectOptions(screen.getByLabelText("Dirección"), "CREDIT");
    expect((fetchMock.mock.calls[0]?.[1] as RequestInit).signal?.aborted).toBe(true);
    responses[1](Response.json(movementPage([hourMovements[1]])));
    await waitFor(() => expect(compactRows()).toHaveLength(1));
    responses[0](Response.json(movementPage([])));
    await Promise.resolve();
    expect(compactRows()[0]).toHaveAttribute("data-movement-id", hourMovements[1].id);
  });

  it("clears every filter without changing the period and keeps the list when a read fails", async () => {
    const user = userEvent.setup();
    const movement = hourMovements[1];
    fetchMock.mockResolvedValueOnce(Response.json({ error: "internal_server_error" }, { status: 500 }));
    renderHistory({
      closedCycles: [closedCycle], initialCycleId: closedCycle.id,
      initialTutorId: movement.tutor.id, initialCategoryId: movement.category.id,
    });
    expect(screen.getByLabelText("Tutor")).toHaveValue(movement.tutor.id);
    expect(screen.getByLabelText("Categoría")).toHaveValue(movement.category.id);

    await user.click(screen.getByRole("button", { name: "Limpiar filtros" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo actualizar el historial");
    expect(compactRows()).toHaveLength(hourMovements.length);
    expect(screen.queryByText(/^Se muestran/)).not.toBeInTheDocument();
    expect(Object.fromEntries(new URL(window.location.href).searchParams)).toEqual({ cycleId: closedCycle.id });

    fetchMock.mockResolvedValueOnce(Response.json(movementPage([movement])));
    await user.click(screen.getByRole("button", { name: "Reintentar" }));
    await waitFor(() => expect(compactRows()).toHaveLength(1));
    expect(requestedQuery(1)).toEqual({ path: "/api/admin/hours/movements", limit: "50", cycleId: closedCycle.id });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("appends older pages from the cursor, retries a failed one, and moves focus after the last", async () => {
    const user = userEvent.setup();
    const all = manyMovements(60);
    renderHistory({ initialPage: movementPage(all.slice(0, 50), { total: 60, nextCursor: all[49].id }) });
    expect(screen.getByText("Se muestran 50 de 60 movimientos.")).toBeInTheDocument();

    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await user.click(screen.getByRole("button", { name: "Cargar más movimientos" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudieron cargar más movimientos.");
    expect(compactRows()).toHaveLength(50);

    let finish!: (response: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => { finish = resolve; }));
    await user.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(screen.getByRole("button", { name: "Cargando movimientos…" })).toBeDisabled();
    expect(requestedQuery(1)).toEqual({ path: "/api/admin/hours/movements", limit: "50", cursor: all[49].id });
    // Someone recorded a movement meanwhile: the server's total grows, and no row is repeated.
    finish(Response.json(movementPage(all.slice(49), { total: 61 })));

    const count = await screen.findByText("Se muestran 60 de 61 movimientos.");
    expect(compactRows().map((row) => row.dataset.movementId)).toEqual(all.map((movement) => movement.id));
    expect(screen.queryByRole("button", { name: /Cargar más/ })).not.toBeInTheDocument();
    await waitFor(() => expect(count).toHaveFocus());
  });

  it("discards a pending page when a filter changes", async () => {
    const user = userEvent.setup();
    const all = manyMovements(60);
    let finishMore!: (response: Response) => void;
    fetchMock
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { finishMore = resolve; }))
      .mockResolvedValueOnce(Response.json(movementPage([hourMovements[1]])));
    renderHistory({ initialPage: movementPage(all.slice(0, 50), { total: 60, nextCursor: all[49].id }) });

    await user.click(screen.getByRole("button", { name: "Cargar más movimientos" }));
    await user.selectOptions(screen.getByLabelText("Dirección"), "CREDIT");
    await waitFor(() => expect(compactRows()).toHaveLength(1));
    finishMore(Response.json(movementPage(all.slice(50), { total: 60 })));
    await Promise.resolve();
    expect(compactRows()).toHaveLength(1);
  });

  it("keeps both linked rows after a reversal that stops matching, without counting them", async () => {
    const user = userEvent.setup();
    const all = manyMovements(120);
    const target = all[10];
    const result = reversalResult(target);
    const matching = all.filter((movement) => movement.id !== target.id);
    fetchMock
      .mockResolvedValueOnce(Response.json(movementPage(all.slice(0, 50), { total: 120, nextCursor: all[49].id })))
      .mockResolvedValueOnce(Response.json(result, { status: 201 }))
      .mockResolvedValueOnce(Response.json(movementPage(matching.slice(0, 50), { total: 119, nextCursor: matching[49].id })))
      .mockResolvedValueOnce(Response.json(movementPage(matching.slice(50), { total: 119 })))
      .mockResolvedValueOnce(Response.json(movementPage(matching.slice(0, 50), { total: 119, nextCursor: matching[49].id })));
    renderHistory();
    await user.selectOptions(screen.getByLabelText("Estado"), "CONFIRMED");
    expect(await screen.findByText("Se muestran 50 de 120 movimientos.")).toBeInTheDocument();

    const row = compactRows().find((entry) => entry.dataset.movementId === target.id)!;
    await user.click(within(row).getByRole("button", { name: /Revertir movimiento/ }));
    await user.click(screen.getByRole("button", { name: "Confirmar reversión" }));
    expect(await screen.findByText("Se muestran 50 de 119 movimientos.")).toBeInTheDocument();
    expect(requestedQuery(2)).toEqual({ path: "/api/admin/hours/movements", limit: "50", reversal: "CONFIRMED" });
    expect(screen.getByText("Reversión registrada")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Cargar más movimientos" }));
    expect(await screen.findByText("Se muestran 119 de 119 movimientos.")).toBeInTheDocument();
    const ids = compactRows().map((entry) => entry.dataset.movementId);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual([...all.map((movement) => movement.id), result.reversal.id].sort());
    expect(ids[0]).toBe(result.reversal.id);
    expect(document.getElementById(`movement-${target.id}`)).toHaveAttribute("data-reversal-state", "REVERSED");

    await user.selectOptions(screen.getByLabelText("Dirección"), "CREDIT");
    await waitFor(() => expect(compactRows()).toHaveLength(50));
    expect(document.getElementById(`movement-${result.reversal.id}`)).toBeNull();
  });

  it("gives Wide and Compact relationships distinct anchors to their matching rows", () => {
    renderHistory();
    const table = screen.getByRole("table", { name: "Historial de movimientos" });
    const list = screen.getByRole("list", { name: "Historial de movimientos" });
    for (const [container, suffix] of [[table, "-table"], [list, ""]] as const) {
      const firstRow = container.querySelector(`[data-movement-id="${hourMovements[1].id}"]`);
      expect(firstRow).toHaveAttribute("id", `movement-${hourMovements[1].id}${suffix}`);
      for (const movement of hourMovements.filter((row) => row.reversalState !== "CONFIRMED")) {
        const row = container.querySelector(`[data-movement-id="${movement.id}"]`)!;
        const targetId = movement.reversalMovementId ?? movement.reversalOfMovementId;
        const href = `#movement-${targetId}${suffix}`;
        expect(row.querySelector(`a[href="${href}"]`)).toBeInTheDocument();
        expect(container.querySelector(`[id="${href.slice(1)}"]`)).toBeInTheDocument();
      }
    }
    const ids = [...document.querySelectorAll("[id]")].map((element) => element.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("replaces a relationship link with an explanation when the linked row is not loaded", () => {
    renderHistory({ initialPage: movementPage([hourMovements[0]]) });

    const list = screen.getByRole("list", { name: "Historial de movimientos" });
    expect(within(list).queryByText("Ver movimiento original")).not.toBeInTheDocument();
    expect(within(list).getByText("El movimiento vinculado no aparece con los filtros actuales o todavía no se cargó.")).toBeInTheDocument();
    expect(within(list).getByText("Esta fila compensa un movimiento anterior y no puede revertirse otra vez.")).toBeInTheDocument();
  });

  it("opens, cancels, and returns focus from the reversal dialog", async () => {
    const user = userEvent.setup();
    renderHistory();

    const trigger = within(screen.getByRole("list", { name: "Historial de movimientos" })).getByRole("button", {
      name: "Revertir movimiento de Benítez, Marina del 15/09/2026",
    });
    await user.click(trigger);

    const dialog = screen.getByRole("alertdialog", { name: "Revertir movimiento" });
    expect(within(dialog).getByText(/el original permanecerá visible como revertido/)).toBeInTheDocument();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        within(dialog).getByRole("button", {
          name: "Cancelar",
        }),
      ),
    );

    await user.click(within(dialog).getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("alertdialog", { name: "Revertir movimiento" })).not.toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).toBe(trigger));

    await user.click(trigger);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog", { name: "Revertir movimiento" })).not.toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("disables filters inside the Compact portal while a closed period is loading", async () => {
    const user = userEvent.setup();
    let finishRequest!: (response: Response) => void;
    fetchMock.mockReturnValue(new Promise<Response>((resolve) => { finishRequest = resolve; }));
    renderHistory({ closedCycles: [closedCycle] });
    await user.click(screen.getByRole("button", { name: "Filtros" }));
    const filters = within(screen.getByRole("dialog", { name: "Filtros" }));
    await user.selectOptions(filters.getByLabelText("Período"), closedCycle.id);
    for (const control of filters.getAllByRole("combobox")) expect(control).toBeDisabled();
    finishRequest(Response.json(movementPage([])));
    await waitFor(() => expect(filters.getByLabelText("Período")).toBeEnabled());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `/api/admin/hours/movements?limit=50&cycleId=${closedCycle.id}`,
    );
    expect(new URL(window.location.href).searchParams.get("cycleId")).toBe(closedCycle.id);
  });

  it("offers the active period first and labels each closed period", () => {
    renderHistory({ closedCycles: [closedCycle] });

    const period = screen.getByLabelText("Período");
    expect(period).toHaveValue("");
    expect(within(period).getAllByRole("option").map((option) => option.textContent)).toEqual([
      "Período actual",
      "1.º cuatrimestre 2026 (Cerrado)",
    ]);
    expect(screen.getAllByText(/Período actual · Administración/)).not.toHaveLength(0);
  });

  it("keeps closed-period movements readable without offering a reversal", () => {
    renderHistory({
      closedCycles: [closedCycle],
      initialCycleId: closedCycle.id,
      initialPage: movementPage(hourMovements.map((movement) => ({ ...movement, cycle: closedCycle }))),
    });

    expect(screen.getByLabelText("Período")).toHaveValue(closedCycle.id);
    expect(screen.queryByRole("button", { name: /Revertir movimiento de/ })).not.toBeInTheDocument();
    expect(
      screen.getAllByText("El período está cerrado; este movimiento permanece disponible sólo para consulta."),
    ).not.toHaveLength(0);
    expect(screen.getAllByText(/1\.º cuatrimestre 2026 · Cerrado/)).not.toHaveLength(0);
  });

  it("confirms a reversal and keeps its linked rows when the refresh fails", async () => {
    const user = userEvent.setup();
    const target = hourMovements.find((movement) => movement.id.startsWith("8888"))!;
    const result = reversalResult(target);
    const reversalId = result.reversal.id;
    fetchMock
      .mockResolvedValueOnce(Response.json(result, { status: 201 }))
      .mockRejectedValueOnce(new Error("refresh unavailable"));

    renderHistory();
    const trigger = within(screen.getByRole("list", { name: "Historial de movimientos" })).getByRole("button", {
      name: "Revertir movimiento de Benítez, Marina del 15/09/2026",
    });
    await user.click(trigger);
    await user.click(
      screen.getByRole("button", { name: "Confirmar reversión" }),
    );

    await waitFor(() =>
      expect(screen.getAllByRole("status").find((element) => element.textContent?.includes("Reversión registrada"))).toBeInTheDocument(),
    );
    expect(screen.queryByRole("alertdialog", { name: "Revertir movimiento" })).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/admin/hours/movements/${target.id}/reverse`,
      expect.objectContaining({ method: "POST" }),
    );
    expect(document.getElementById(`movement-${target.id}`)).toHaveAttribute(
      "data-reversal-state",
      "REVERSED",
    );
    expect(document.getElementById(`movement-${reversalId}`)).toHaveAttribute(
      "data-reversal-state",
      "REVERSAL",
    );
    // The refresh failed: the list stays, without a count the server did not confirm.
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText(/^Se muestran/)).not.toBeInTheDocument());
    expect(compactRows()).toHaveLength(hourMovements.length + 1);
    expect(screen.getByText("Reversión registrada")).toBeInTheDocument();
  });

  async function openReversalDialog(user: ReturnType<typeof userEvent.setup>) {
    await user.click(
      within(screen.getByRole("list", { name: "Historial de movimientos" })).getByRole("button", {
        name: "Revertir movimiento de Benítez, Marina del 15/09/2026",
      }),
    );
    return screen.getByRole("alertdialog", { name: "Revertir movimiento" });
  }

  const target = hourMovements.find((movement) => movement.id.startsWith("8888"))!;

  it.each(unknownOutcomes)("does not claim a result after %s and lets the reversal be confirmed again", async (_, respond) => {
    const user = userEvent.setup();
    fetchMock
      .mockImplementationOnce(respond)
      .mockResolvedValueOnce(Response.json({ error: "unauthorized" }, { status: 401 }))
      .mockResolvedValueOnce(Response.json(reversalResult(target), { status: 201 }))
      .mockResolvedValueOnce(Response.json(movementPage()));
    renderHistory();
    const dialog = await openReversalDialog(user);
    const confirm = within(dialog).getByRole("button", { name: "Confirmar reversión" });

    await user.click(confirm);
    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      "No se pudo confirmar la reversión. Intentar nuevamente: si ya se guardó, no se duplicará.",
    );
    expect(within(dialog).getByText("Benítez, Marina")).toBeInTheDocument();

    // The session expired before the server could look for the first attempt.
    await user.click(confirm);
    await waitFor(() => expect(within(dialog).getByRole("alert").textContent).toBe(
      "No se pudo confirmar la reversión. La sesión expiró. Volver a iniciar sesión para continuar.",
    ));

    await user.click(confirm);
    expect(await screen.findByText("Reversión registrada")).toBeInTheDocument();
  });

  it("states that nothing was recorded when the server rejects the reversal, and allows another attempt", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(async () => Response.json({ error: "cycle_not_open" }, { status: 409 }));
    renderHistory();
    const dialog = await openReversalDialog(user);
    const confirm = within(dialog).getByRole("button", { name: "Confirmar reversión" });

    await user.click(confirm);
    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      "No se registró la reversión. El movimiento pertenece a un período cerrado y no puede revertirse.",
    );
    expect(within(dialog).getByText("Benítez, Marina")).toBeInTheDocument();
    await user.click(confirm);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  it("labels credit resets, filters them, and explains why their credit cannot be reversed", async () => {
    const user = userEvent.setup();
    const reset = { ...hourMovements[2], direction: "DEBIT" as const, signedDurationMinutes: -120, isCreditReset: true };
    fetchMock
      .mockResolvedValueOnce(Response.json(movementPage([reset, target])))
      .mockResolvedValueOnce(Response.json({ error: "credit_already_reset" }, { status: 409 }));
    renderHistory();
    await user.selectOptions(screen.getByLabelText("Origen"), "Reinicio de créditos");
    await waitFor(() => expect(compactRows()).toHaveLength(2));
    expect(requestedQuery(0)).toMatchObject({ source: "CREDIT_RESET" });
    expect(within(compactRows()[0]).getByText("Reinicio de créditos")).toBeInTheDocument();
    expect(within(compactRows()[0]).queryByText("Carga manual")).not.toBeInTheDocument();

    const dialog = await openReversalDialog(user);
    await user.click(within(dialog).getByRole("button", { name: "Confirmar reversión" }));
    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      "No se registró la reversión. Este crédito ya se compensó en un reinicio. Revertir primero el movimiento de reinicio.",
    );
  });

  it("shows the stored reversal when the movement was already reversed", async () => {
    const user = userEvent.setup();
    const { original, reversal } = reversalResult(target);
    const stored = [reversal, ...hourMovements.map((movement) => (movement.id === original.id ? original : movement))];
    fetchMock
      .mockResolvedValueOnce(Response.json({ error: "movement_already_reversed" }, { status: 409 }))
      .mockResolvedValueOnce(Response.json(movementPage(stored)));
    renderHistory();
    const dialog = await openReversalDialog(user);

    await user.click(within(dialog).getByRole("button", { name: "Confirmar reversión" }));
    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      "El movimiento ya tiene una reversión registrada.",
    );
    await waitFor(() => expect(document.getElementById(`movement-${reversal.id}`)).toHaveAttribute("data-reversal-state", "REVERSAL"));
    expect(document.getElementById(`movement-${original.id}`)).toHaveAttribute("data-reversal-state", "REVERSED");
    expect(requestedQuery(1).path).toBe("/api/admin/hours/movements");

    await user.click(within(dialog).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.getByRole("heading", { level: 1, name: "Movimientos" })).toHaveFocus());
  });

  it("exposes loading, empty, and error states without requiring a cycle", () => {
    const error = hoursStateFixtures.find((fixture) => fixture.state === "error")!;
    const loadingView = renderHistory({ initialState: "loading" });

    expect(screen.getByRole("status", { name: "Cargando movimientos" })).toBeInTheDocument();

    loadingView.unmount();
    const emptyView = renderHistory({ initialPage: movementPage([]) });
    expect(screen.getByRole("heading", { name: "Todavía no hay movimientos" })).toBeInTheDocument();
    expect(
      screen.getByText("Los movimientos registrados en el período seleccionado aparecerán aquí."),
    ).toBeInTheDocument();

    emptyView.unmount();
    const errorView = render(
      <MovementHistoryScreen
        closedCycles={[]}
        dataDescription="Consultar movimientos persistidos."
        initialCycleId={null}
        initialErrorMessage="No se pudo cargar el historial."
        initialPage={null}
        initialState="error"
        initialStateDetail={error}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("No se pudo cargar el historial.");
    errorView.unmount();
  });
});
