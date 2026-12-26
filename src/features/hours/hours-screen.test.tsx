import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { hourMovements, hoursScreenData, hoursStateFixtures, movementPage, unknownOutcomes } from "./hours-screen.fixtures";
import { HoursScreen } from "./hours-screen";
import { categoriesRequiredStateDetail, emptyHoursScreenData } from "./hours-screen-utils";

const data = hoursScreenData;
const hourStates = hoursStateFixtures;
const fetchMock = vi.fn();

vi.stubGlobal("fetch", fetchMock);

function workspaceResponse(overrides: Partial<typeof data> = {}) {
  return {
    balances: overrides.balances ?? data.balances,
    weekStart: data.weekStart,
    eligibleTutors: overrides.eligibleTutors ?? data.eligibleTutors,
    categories: overrides.categories ?? data.categories,
  };
}

const everyTutor = data.eligibleTutors.map(({ id }) => id);

/** Opens the dialog and completes what has no default: the category and the Tutors. */
async function openCompleteDraft(user: ReturnType<typeof userEvent.setup>, trigger = screen.getAllByRole("button", { name: "Registrar movimiento" })[0]) {
  await user.click(trigger);
  const dialog = screen.getByRole("dialog", { name: "Registrar movimiento" });
  await user.selectOptions(within(dialog).getByLabelText("Categoría"), data.categories[0].id);
  await user.click(within(dialog).getByRole("checkbox", { name: "Seleccionar todos" }));
  return dialog;
}

function submittedBody(call: number) {
  return JSON.parse(fetchMock.mock.calls[call][1].body as string) as Record<string, unknown>;
}

describe("HoursScreen", () => {
  beforeEach(() => {
    fetchMock.mockReset();
  });

  it("renders signed balances with text statuses in a shared table and Compact list", () => {
    render(<HoursScreen data={data} />);

    expect(screen.getByRole("heading", { level: 1, name: "Horas" })).toBeInTheDocument();
    expect(screen.getByText(data.description)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Registrar movimiento" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ver movimientos" })).toHaveAttribute(
      "href", "/admin/hours/movements",
    );
    expect(screen.getByRole("searchbox", { name: "Buscar tutor" })).toHaveAttribute(
      "placeholder",
      data.searchPlaceholder,
    );
    expect(screen.getAllByRole("table")).toHaveLength(1);
    expect(screen.getAllByText("+2 h 30 min")).not.toHaveLength(0);
    expect(screen.getAllByText("−1 h 30 min")).not.toHaveLength(0);
    expect(screen.getAllByText("A favor", { selector: "[data-slot=status-badge] span" })).not.toHaveLength(0);
    expect(screen.getAllByText("Debe horas")).not.toHaveLength(0);
    const name = data.balances[0].tutor.formalName;
    const links = screen.getAllByRole("link", { name: `Ver tutor ${name}` });
    expect(links).toHaveLength(2);
    for (const link of links) {
      expect(link).toHaveAttribute("href", `/admin/tutors?search=${encodeURIComponent(name)}`);
    }
  });

  it("compares the planned week with the obligation as plain information", () => {
    const [marina, tomas, lucia] = data.balances;
    const withoutSchedule = { ...lucia, weeklyLoad: { plannedMinutes: null, requiredMinutes: 480 } };
    render(<HoursScreen data={{ ...data, balances: [marina, tomas, withoutSchedule] }} />);

    const table = screen.getByRole("table", { name: "Saldos de horas" });
    expect(within(table).getAllByRole("columnheader").map((header) => header.textContent)).toEqual([
      "Tutor", "Saldo", "Estado", "Semana", "Acciones",
    ]);
    const week = (name: string) =>
      within(within(table).getByRole("row", { name: new RegExp(name) })).getAllByRole("cell")
        .find((cell) => /de 8 h|Sin obligación|No disponible/.test(cell.textContent));
    expect(week(marina.tutor.formalName)).toHaveTextContent(/^6 h de 8 h$/);
    expect(week(tomas.tutor.formalName)).toHaveTextContent(/^3 h 30 min\s*Sin obligación cargada$/);
    expect(week(lucia.tutor.formalName)).toHaveTextContent(/^No disponible$/);
    expect(screen.getByText(
      "Semana compara las horas planificadas del 27/07/2026 al 02/08/2026 con la obligación semanal. No indica asistencia ni modifica el saldo.",
    )).toBeInTheDocument();
  });

  it("filters live balances by search, status, and category", async () => {
    const user = userEvent.setup();
    render(<HoursScreen data={data} />);

    await user.type(screen.getByRole("searchbox", { name: "Buscar tutor" }), "Lucía");

    expect(screen.queryByText("Benítez, Marina")).not.toBeInTheDocument();
    expect(screen.getAllByText("Funes, Lucía")).not.toHaveLength(0);

    await user.clear(screen.getByRole("searchbox", { name: "Buscar tutor" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Estado" }), "owes");

    expect(screen.queryByText("Benítez, Marina")).not.toBeInTheDocument();
    expect(screen.getAllByText("Acosta, Tomás")).not.toHaveLength(0);

    await user.selectOptions(screen.getByRole("combobox", { name: "Estado" }), "A favor");
    expect(screen.queryByText("Acosta, Tomás")).not.toBeInTheDocument();
    expect(screen.getAllByText("Benítez, Marina")).not.toHaveLength(0);
    await user.selectOptions(screen.getByRole("combobox", { name: "Estado" }), "Sin deuda registrada");
    expect(screen.getByRole("heading", { name: "No encontramos saldos" })).toBeInTheDocument();

    await user.selectOptions(screen.getByRole("combobox", { name: "Estado" }), "");
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Categoría" }),
      data.categories.find((category) => category.name === "Actividad extraordinaria")!.id,
    );

    expect(screen.queryByText("Acosta, Tomás")).not.toBeInTheDocument();
    expect(screen.getAllByText("Funes, Lucía")).not.toHaveLength(0);
  });

  it("starts without a category or Tutors and shows a complete summary once both are chosen", async () => {
    const user = userEvent.setup();
    render(<HoursScreen data={data} />);

    await user.click(screen.getByRole("button", { name: "Registrar movimiento" }));

    const dialog = screen.getByRole("dialog", { name: "Registrar movimiento" });
    const submit = within(dialog).getByRole("button", { name: "Registrar movimientos" });
    expect(within(dialog).getByText("Dirección")).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Categoría")).toHaveValue("");
    expect(within(dialog).getByRole("radio", { name: "1 h" })).toBeChecked();
    expect(within(dialog).queryByLabelText("Horas")).not.toBeInTheDocument();
    expect(within(dialog).getByLabelText("Fecha")).toHaveValue("2026-08-01");
    expect(within(dialog).getByLabelText("Nota")).toBeInTheDocument();
    for (const checkbox of within(dialog).getAllByRole("checkbox")) expect(checkbox).not.toBeChecked();

    await user.selectOptions(within(dialog).getByLabelText("Categoría"), data.categories[0].id);
    expect(within(dialog).getByRole("status")).toHaveTextContent("Seleccionar al menos un tutor.");
    expect(submit).toBeDisabled();

    await user.click(within(dialog).getByRole("checkbox", { name: "Seleccionar todos" }));
    expect(submit).toBeEnabled();
    expect(
      within(dialog).getByText("Registrar movimiento · Crédito · Reunión de equipo · 1 h · 3 tutores · 01/08/2026"),
    ).toBeInTheDocument();
  });

  it("offers quick durations and fills the typed one with the last choice", async () => {
    const user = userEvent.setup();
    render(<HoursScreen data={data} />);
    const dialog = await openCompleteDraft(user);

    await user.click(within(dialog).getByRole("radio", { name: "30 min" }));
    expect(within(dialog).getByText(/· 30 min · 3 tutores/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("radio", { name: "2 h" }));
    await user.click(within(dialog).getByRole("radio", { name: "Otra" }));
    expect(within(dialog).getByLabelText("Horas")).toHaveValue(2);
    expect(within(dialog).getByLabelText("Minutos")).toHaveValue(0);

    await user.clear(within(dialog).getByLabelText("Minutos"));
    await user.type(within(dialog).getByLabelText("Minutos"), "15");
    expect(within(dialog).getByText(/· 2 h 15 min · 3 tutores/)).toBeInTheDocument();
    await user.clear(within(dialog).getByLabelText("Horas"));
    await user.clear(within(dialog).getByLabelText("Minutos"));
    expect(within(dialog).getByRole("button", { name: "Registrar movimientos" })).toBeDisabled();
  });

  it("preselects the category only while it is the only active one", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<HoursScreen data={{ ...data, categories: [data.categories[1]] }} />);
    await user.click(screen.getByRole("button", { name: "Registrar movimiento" }));
    expect(screen.getByRole("dialog")).toContainElement(screen.getByDisplayValue(data.categories[1].name));
    unmount();
    render(<HoursScreen data={data} />);
    await user.click(screen.getByRole("button", { name: "Registrar movimiento" }));
    expect(within(screen.getByRole("dialog")).getByLabelText("Categoría")).toHaveValue("");
  });

  it("adjusts one Tutor from its row and keeps the rest of the draft", async () => {
    const user = userEvent.setup();
    const tomas = data.eligibleTutors[1];
    fetchMock
      .mockResolvedValueOnce(Response.json({ movements: [{ ...hourMovements[2], tutor: tomas }] }, { status: 201 }))
      .mockResolvedValueOnce(Response.json(workspaceResponse()));
    render(<HoursScreen data={data} />);

    let dialog = await openCompleteDraft(user);
    await user.type(within(dialog).getByLabelText("Nota"), "Cierre semanal");
    await user.keyboard("{Escape}");

    const adjust = screen.getAllByRole("button", { name: `Ajustar horas de ${tomas.formalName}` })[0];
    await user.click(adjust);
    dialog = screen.getByRole("dialog", { name: "Registrar movimiento" });
    expect(within(dialog).getByRole("checkbox", { name: `Seleccionar a ${tomas.formalName}` })).toBeChecked();
    expect(within(dialog).getByRole("status")).toHaveTextContent("1 de 3 tutores seleccionados.");
    expect(within(dialog).getByLabelText("Nota")).toHaveValue("Cierre semanal");

    await user.click(within(dialog).getByRole("radio", { name: "Débito" }));
    await user.click(within(dialog).getByRole("button", { name: "Registrar movimientos" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(JSON.parse(fetchMock.mock.calls[0][1].body as string)).toMatchObject({
      direction: "DEBIT", duration: { hours: 1, minutes: 0 }, note: "Cierre semanal", tutorIds: [tomas.id],
    });
    await waitFor(() => expect(adjust).toHaveFocus());

    await user.click(screen.getByRole("button", { name: "Registrar movimiento" }));
    dialog = screen.getByRole("dialog", { name: "Registrar movimiento" });
    expect(within(dialog).getByRole("status")).toHaveTextContent("Seleccionar al menos un tutor.");
    expect(within(dialog).getByLabelText("Nota")).toHaveValue("");
    expect(within(dialog).getByLabelText("Categoría")).toHaveValue("");
  });

  it("keeps the selection when the workspace is read again, without Tutors who are no longer eligible", async () => {
    const user = userEvent.setup();
    const category = data.categories[0];
    fetchMock.mockImplementation(async (input: string) => {
      if (input === "/api/admin/settings/hour-categories?status=ALL") return Response.json({ categories: data.categories });
      if (input === "/api/admin/hours") {
        return Response.json(workspaceResponse({
          categories: data.categories.slice(1), eligibleTutors: data.eligibleTutors.slice(1),
        }));
      }
      return Response.json({ category: { ...category, status: "INACTIVE" } });
    });
    render(<HoursScreen data={data} />);
    await openCompleteDraft(user);
    await user.click(screen.getByRole("checkbox", { name: "Seleccionar a Funes, Lucía" }));
    await user.keyboard("{Escape}");

    await user.click(screen.getByRole("button", { name: "Categorías" }));
    await user.click((await screen.findAllByRole("button", { name: `Inactivar categoría ${category.name}` }))[0]);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/admin/hours", expect.anything()));
    await user.keyboard("{Escape}");

    await user.click(screen.getByRole("button", { name: "Registrar movimiento" }));
    const dialog = screen.getByRole("dialog", { name: "Registrar movimiento" });
    expect(within(dialog).getByRole("status")).toHaveTextContent("1 de 2 tutores seleccionados.");
    expect(within(dialog).getByRole("checkbox", { name: "Seleccionar a Acosta, Tomás" })).toBeChecked();
    expect(within(dialog).getByLabelText("Categoría")).toHaveValue("");
  });

  it("keeps the movement draft after dismissal and guards reloads while the dialog has edits", async () => {
    const user = userEvent.setup();
    const reload = () => window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    render(<HoursScreen data={data} />);
    await user.click(screen.getByRole("button", { name: "Registrar movimiento" }));

    let dialog = screen.getByRole("dialog", { name: "Registrar movimiento" });
    expect(reload()).toBe(true);

    await user.type(within(dialog).getByLabelText("Nota"), "Reunión de cierre");
    expect(reload()).toBe(false);

    await user.click(within(dialog).getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("dialog", { name: "Registrar movimiento" })).not.toBeInTheDocument();
    expect(reload()).toBe(true);

    await user.click(screen.getByRole("button", { name: "Registrar movimiento" }));
    dialog = screen.getByRole("dialog", { name: "Registrar movimiento" });
    expect(within(dialog).getByLabelText("Nota")).toHaveValue("Reunión de cierre");
  });

  it("offers every active category by name, as a credit or a debit", async () => {
    const user = userEvent.setup();
    render(<HoursScreen data={data} />);
    await user.click(screen.getByRole("button", { name: "Registrar movimiento" }));

    const dialog = screen.getByRole("dialog", { name: "Registrar movimiento" });
    expect(within(dialog).queryByText("Tipo de registro")).not.toBeInTheDocument();
    const category = within(dialog).getByLabelText("Categoría");
    await user.click(within(dialog).getByRole("checkbox", { name: "Seleccionar todos" }));
    expect(within(category).getAllByRole("option").map((option) => option.textContent)).toEqual([
      "Seleccionar categoría", ...data.categories.map(({ name }) => name),
    ]);
    await user.click(within(dialog).getByRole("radio", { name: "Débito" }));
    for (const { id, name } of data.categories) {
      await user.selectOptions(category, id);
      expect(within(dialog).getByText(new RegExp(`^Registrar movimiento · Débito · ${name} · 1 h · 3 tutores`))).toBeInTheDocument();
      expect(within(dialog).getByRole("button", { name: "Registrar movimientos" })).toBeEnabled();
    }
  });

  it("announces mixed selection and keeps the bulk selection explicit", async () => {
    const user = userEvent.setup();
    render(<HoursScreen data={data} />);
    await user.click(screen.getByRole("button", { name: "Registrar movimiento" }));

    const dialog = screen.getByRole("dialog", { name: "Registrar movimiento" });
    const selectAll = within(dialog).getByRole("checkbox", {
      name: "Seleccionar todos",
    });
    const firstTutor = within(dialog).getByRole("checkbox", {
      name: "Seleccionar a Benítez, Marina",
    });

    expect(selectAll).not.toBeChecked();
    await user.click(selectAll);
    expect(selectAll).toBeChecked();
    await user.click(firstTutor);

    expect(selectAll).toHaveAttribute("aria-checked", "mixed");
    expect(within(dialog).getByText("2 de 3")).toBeInTheDocument();
    expect(within(dialog).getByText(/selección mixta/)).toBeInTheDocument();

    await user.click(selectAll);
    expect(selectAll).toBeChecked();
    expect(selectAll).toHaveAttribute("aria-checked", "true");
  });

  it("keeps hidden tutor selections explicit while searching and clearing the selector", async () => {
    const user = userEvent.setup();
    render(<HoursScreen data={data} />);
    await user.click(screen.getByRole("button", { name: "Registrar movimiento" }));
    const dialog = screen.getByRole("dialog", { name: "Registrar movimiento" });
    await user.click(within(dialog).getByRole("checkbox", { name: "Seleccionar todos" }));
    await user.type(within(dialog).getByRole("searchbox", { name: "Buscar tutor" }), "Marina");
    expect(within(dialog).queryByRole("checkbox", { name: "Seleccionar a Funes, Lucía" })).not.toBeInTheDocument();
    expect(within(dialog).getByRole("status")).toHaveTextContent("3 de 3 tutores seleccionados; la selección incluye los tutores ocultos por la búsqueda");
    await user.click(within(dialog).getByRole("checkbox", { name: "Seleccionar a Benítez, Marina" }));
    expect(within(dialog).getByRole("checkbox", { name: "Seleccionar todos" })).toHaveAttribute("aria-checked", "mixed");
    await user.clear(within(dialog).getByRole("searchbox", { name: "Buscar tutor" }));
    expect(within(dialog).getByRole("checkbox", { name: "Seleccionar a Funes, Lucía" })).toBeChecked();
    expect(within(dialog).getByRole("checkbox", { name: "Seleccionar a Benítez, Marina" })).not.toBeChecked();
    expect(within(dialog).getByRole("status")).toHaveTextContent("2 de 3 tutores seleccionados");
  });

  it("announces a successful atomic submission and refreshes balances and history", async () => {
    const user = userEvent.setup();
    const recordedMovement = {
      ...hourMovements[1],
      id: "abababab-abab-4aba-8bab-abababababab",
      movementDate: "2026-08-15",
    };
    const updatedBalances = data.balances.map((balance, index) =>
      index === 0 ? { ...balance, signedBalanceMinutes: 240 } : balance,
    );
    fetchMock
      .mockResolvedValueOnce(
        Response.json(
          { movements: [recordedMovement] },
          { status: 201 },
        ),
      )
      .mockResolvedValueOnce(
        Response.json(
          workspaceResponse({ balances: updatedBalances }),
          { status: 200 },
        ),
      );

    render(<HoursScreen data={data} />);
    await openCompleteDraft(user);
    await user.click(screen.getByRole("button", { name: "Registrar movimientos" }));

    await waitFor(() =>
      expect(screen.getAllByRole("status").find((element) => element.textContent?.includes("Categoría:"))).toHaveTextContent(
        "Se registraron movimientos para 1 tutor. Categoría: Reunión de equipo.",
      ),
    );
    expect(screen.queryByRole("dialog", { name: "Registrar movimiento" })).not.toBeInTheDocument();
    expect(screen.getAllByText("+4 h")).not.toHaveLength(0);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/admin/hours/movements",
      expect.objectContaining({ method: "POST" }),
    );
    expect(JSON.parse(fetchMock.mock.calls[0][1].body as string)).toEqual({
      categoryId: data.categories[0].id,
      direction: "CREDIT",
      duration: { hours: 1, minutes: 0 },
      movementDate: "2026-08-01",
      note: null,
      operationId: expect.stringMatching(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/),
      tutorIds: everyTutor,
    });
  });

  it("keeps the header and filters visible but disabled while balances load", () => {
    render(<HoursScreen data={emptyHoursScreenData} state="loading" />);

    expect(screen.getByRole("status", { name: "Cargando saldos" })).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("heading", { level: 1, name: "Horas" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Registrar movimiento" })).toBeDisabled();
    expect(screen.getByRole("searchbox", { name: "Buscar tutor" })).toBeDisabled();
    for (const filter of screen.getAllByRole("combobox")) expect(filter).toBeDisabled();
    expect(screen.queryByText("0 resultados")).not.toBeInTheDocument();
  });

  it("starts empty without movements and moves focus to the heading after the first one", async () => {
    const user = userEvent.setup();
    const movement = hourMovements[1];
    fetchMock
      .mockResolvedValueOnce(
        Response.json({ movements: [movement] }, { status: 201 }),
      )
      .mockResolvedValueOnce(Response.json(workspaceResponse()));
    const balances = data.balances.map((balance) => ({ ...balance, categoryIds: [] }));
    render(<HoursScreen data={{ ...data, balances }} />);

    expect(screen.getByRole("heading", { name: "Todavía no hay saldos" })).toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "Saldos de horas" })).not.toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: "Buscar tutor" })).toBeDisabled();

    const [, emptyAction] = screen.getAllByRole("button", { name: "Registrar movimiento" });
    await openCompleteDraft(user, emptyAction);
    await user.click(screen.getByRole("button", { name: "Registrar movimientos" }));

    expect(await screen.findByText("Movimiento registrado")).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "Saldos de horas" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("heading", { level: 1, name: "Horas" })).toHaveFocus());
  });

  it("keeps mutation feedback and balances visible when refresh fails", async () => {
    const user = userEvent.setup();
    const recordedMovement = {
      ...hourMovements[1],
      id: "abababab-abab-4aba-8bab-abababababac",
      tutor: data.eligibleTutors[0],
      durationMinutes: 90,
      signedDurationMinutes: 90,
    };
    fetchMock
      .mockResolvedValueOnce(
        Response.json(
          { movements: [recordedMovement] },
          { status: 201 },
        ),
      )
      .mockRejectedValueOnce(new Error("refresh unavailable"));

    render(<HoursScreen data={data} />);
    await openCompleteDraft(user);
    await user.click(screen.getByRole("button", { name: "Registrar movimientos" }));

    await waitFor(() =>
      expect(screen.getAllByRole("status").find((element) => element.textContent?.includes("Categoría:"))).toHaveTextContent(/Categoría: Reunión de equipo/),
    );
    expect(screen.getAllByRole("status").find((element) => element.textContent?.includes("Categoría:"))).toHaveTextContent(/No se pudo actualizar/);
    expect(screen.getAllByText("+4 h")).not.toHaveLength(0);
  });

  it("keeps valid transaction input and states that nothing was recorded on failure", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(
      Response.json({ error: "inactive_category" }, { status: 409 }),
    );

    render(<HoursScreen data={data} />);
    const dialog = await openCompleteDraft(user);
    const note = within(dialog).getByLabelText("Nota");
    await user.type(note, "Reintentar con el mismo contexto");
    await user.click(within(dialog).getByRole("button", { name: "Registrar movimientos" }));

    const alert = await within(dialog).findByRole("alert");
    expect(within(alert).getByText("No se registró ningún movimiento.")).toBeInTheDocument();
    expect(within(alert).getByText("La categoría seleccionada ya no está activa.")).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Nota")).toHaveValue(
      "Reintentar con el mismo contexto",
    );
    expect(screen.getByRole("dialog", { name: "Registrar movimiento" })).toBeInTheDocument();
  });

  it.each(unknownOutcomes)("does not claim a result after %s and retries with the same identifier", async (_, respond) => {
    const user = userEvent.setup();
    fetchMock
      .mockImplementationOnce(respond)
      .mockResolvedValueOnce(Response.json({ movements: [hourMovements[1]] }))
      .mockResolvedValueOnce(Response.json(workspaceResponse()));

    render(<HoursScreen data={data} />);
    const dialog = await openCompleteDraft(user);
    await user.type(within(dialog).getByLabelText("Nota"), "Reintento");
    await user.click(within(dialog).getByRole("button", { name: "Registrar movimientos" }));

    const alert = await within(dialog).findByRole("alert");
    expect(within(alert).getByText("No se pudo confirmar el registro.")).toBeInTheDocument();
    expect(within(alert).getByText(
      "Intentar nuevamente con los mismos datos: si el movimiento ya se guardó, no se duplicará.",
    )).toBeInTheDocument();
    expect(alert).not.toHaveTextContent("No se registró");
    expect(within(dialog).getByLabelText("Nota")).toHaveValue("Reintento");

    await user.click(within(dialog).getByRole("button", { name: "Registrar movimientos" }));
    expect(await screen.findByText("Movimiento registrado")).toBeInTheDocument();
    expect(submittedBody(1)).toEqual(submittedBody(0));
  });

  it("keeps the identifier through dismissal, edits, and rejections, and renews it after a success", async () => {
    const user = userEvent.setup();
    fetchMock
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(Response.json({ error: "unauthorized" }, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ movements: [hourMovements[1]] }, { status: 201 }))
      .mockResolvedValueOnce(Response.json(workspaceResponse()))
      .mockResolvedValueOnce(Response.json({ error: "unauthorized" }, { status: 401 }));

    render(<HoursScreen data={data} />);
    const trigger = screen.getAllByRole("button", { name: "Registrar movimiento" })[0];
    const submit = () => user.click(screen.getByRole("button", { name: "Registrar movimientos" }));
    await openCompleteDraft(user, trigger);
    await submit();
    await screen.findByText("No se pudo confirmar el registro.");
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    await user.click(trigger);
    await user.type(screen.getByLabelText("Nota"), "Editado");
    await submit();

    // The session expired before the server could look for the first attempt.
    expect(await screen.findByText("La sesión expiró. Volver a iniciar sesión para continuar.")).toBeInTheDocument();
    expect(screen.getByText("No se pudo confirmar el registro.")).toBeInTheDocument();
    await submit();
    expect(await screen.findByText("Movimiento registrado")).toBeInTheDocument();
    expect(submittedBody(1)).toMatchObject({ note: "Editado", operationId: submittedBody(0).operationId });
    expect(submittedBody(2).operationId).toBe(submittedBody(0).operationId);

    await openCompleteDraft(user, trigger);
    await submit();
    expect(await screen.findByText("No se registró ningún movimiento.")).toBeInTheDocument();
    expect(submittedBody(4).operationId).not.toBe(submittedBody(0).operationId);
  });

  it("explains a conflict, refreshes the balances, and submits the kept draft as a new operation", async () => {
    const user = userEvent.setup();
    const balances = data.balances.map((balance, index) =>
      index === 0 ? { ...balance, signedBalanceMinutes: 240 } : balance,
    );
    fetchMock
      .mockResolvedValueOnce(Response.json({ error: "operation_conflict" }, { status: 409 }))
      .mockResolvedValueOnce(Response.json(workspaceResponse({ balances })))
      .mockResolvedValueOnce(Response.json({ error: "operation_conflict" }, { status: 409 }))
      .mockRejectedValueOnce(new Error("refresh unavailable"));

    render(<HoursScreen data={data} />);
    const dialog = await openCompleteDraft(user);
    await user.type(within(dialog).getByLabelText("Nota"), "Otra nota");
    await user.click(within(dialog).getByRole("button", { name: "Registrar movimientos" }));

    const alert = await within(dialog).findByRole("alert");
    expect(within(alert).getByText("El envío anterior ya se registró con otros datos.")).toBeInTheDocument();
    expect(within(alert).getByText("Revisar los movimientos antes de registrar uno nuevo.")).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByText("+4 h")).not.toHaveLength(0));
    expect(within(dialog).getByLabelText("Nota")).toHaveValue("Otra nota");
    expect(within(dialog).getByRole("checkbox", { name: "Seleccionar todos" })).toBeChecked();

    await user.click(within(dialog).getByRole("button", { name: "Registrar movimientos" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
    expect(submittedBody(2)).toEqual({ ...submittedBody(0), operationId: expect.any(String) });
    expect(submittedBody(2).operationId).not.toBe(submittedBody(0).operationId);
    expect(await screen.findByText(/No se pudo actualizar la vista completa/)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Registrar movimientos" })).toBeEnabled();
  });

  it("loads persisted history and returns focus after closing the overlays", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(
      Response.json(movementPage()),
    );

    render(<HoursScreen data={data} />);

    const movementButton = screen.getByRole("button", { name: "Registrar movimiento" });
    await user.click(movementButton);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Registrar movimiento" })).not.toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).toBe(movementButton));

    const historyButton = screen.getAllByRole("button", {
      name: "Ver movimientos de Benítez, Marina",
    })[0];
    await user.click(historyButton);

    const history = await screen.findByRole("dialog", { name: "Benítez, Marina" });
    await waitFor(() => {
      expect(within(history).getByText("Revertido")).toBeInTheDocument();
      expect(within(history).getByText(/Origen registrado: Reunión/)).toBeInTheDocument();
      expect(within(history).getByText("Saldo", { selector: "p" })).toBeInTheDocument();
      expect(within(history).getByText(/El saldo se calcula a partir de los movimientos confirmados/)).toBeInTheDocument();
    });

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Benítez, Marina" })).not.toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).toBe(historyButton));
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `/api/admin/hours/movements?tutorId=${data.balances[0].tutor.id}`,
    );
  });

  it("shows the newest movements of a long history, its total, and a load failure with retry", async () => {
    const user = userEvent.setup();
    fetchMock.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(
      Response.json(movementPage(hourMovements, { total: 230, nextCursor: hourMovements.at(-1)!.id })),
    );
    render(<HoursScreen data={data} />);

    await user.click(screen.getAllByRole("button", { name: "Ver movimientos de Benítez, Marina" })[0]);
    const history = await screen.findByRole("dialog", { name: "Benítez, Marina" });
    expect(await within(history).findByRole("alert")).toHaveTextContent("No se pudo cargar el historial");
    expect(within(history).queryByText("Cargando movimientos…")).not.toBeInTheDocument();

    await user.click(within(history).getByRole("button", { name: "Reintentar" }));
    expect(await within(history).findByText("230 registros")).toBeInTheDocument();
    expect(
      within(history).getByText(`Se muestran los ${hourMovements.length} movimientos más recientes.`),
    ).toBeInTheDocument();
  });

  it("exposes loading, empty, search-empty, error, success, and required states", () => {
    const searchEmpty = hourStates.find((fixture) => fixture.state === "search-empty");
    const error = hourStates.find((fixture) => fixture.state === "error");
    const required = hourStates.find((fixture) => fixture.state === "required-action");

    const { rerender } = render(<HoursScreen data={data} state="loading" />);
    expect(screen.getByRole("status", { name: "Cargando saldos" })).toBeInTheDocument();

    rerender(<HoursScreen data={data} state="empty" />);
    expect(screen.getByRole("heading", { name: "Todavía no hay saldos" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Registrar movimiento" })).toHaveLength(2);

    rerender(<HoursScreen data={data} state="search-empty" />);
    expect(screen.getByRole("heading", { name: searchEmpty!.title })).toBeInTheDocument();

    rerender(
      <HoursScreen
        data={data}
        initialErrorMessage="No se pudieron cargar las horas."
        state="error"
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(error!.title);
    expect(screen.getByRole("alert")).toHaveTextContent("No se pudieron cargar las horas.");
    expect(screen.getByRole("link", { name: error!.actionLabel })).toHaveAttribute(
      "href",
      "/admin/hours",
    );

    rerender(<HoursScreen data={data} state="success" />);
    expect(screen.getByText("Movimiento registrado")).toBeInTheDocument();

    rerender(<HoursScreen data={data} state="required-action" />);
    expect(screen.getByRole("heading", { name: required!.title })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: required!.actionLabel })).toHaveLength(2);
    expect(screen.queryByRole("link", { name: required!.actionLabel })).not.toBeInTheDocument();
  });

  it("opens the category sheet from the missing-category notice and resolves it in place", async () => {
    const user = userEvent.setup();
    const category = data.categories[0];
    fetchMock.mockImplementation(async (input: string, init?: RequestInit) => {
      if (input === "/api/admin/settings/hour-categories?status=ALL") return Response.json({ categories: [] });
      if (input === "/api/admin/settings/hour-categories" && init?.method === "POST") {
        return Response.json({ category }, { status: 201 });
      }
      if (input === "/api/admin/hours") return Response.json(workspaceResponse());
      throw new Error(`Unexpected request ${input}`);
    });
    render(
      <HoursScreen
        data={{ ...data, categories: [] }}
        state="required-action"
        stateDetail={categoriesRequiredStateDetail}
      />,
    );

    expect(screen.queryByRole("link", { name: /Configurar/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Categorías" })).not.toBeInTheDocument();
    const trigger = within(screen.getByRole("status")).getByRole("button", { name: "Configurar categorías" });
    await user.click(trigger);

    const sheet = await screen.findByRole("dialog", { name: /Categorías de horas/ });
    await user.type(await within(sheet).findByLabelText("Nombre de categoría"), category.name);
    await user.click(within(sheet).getByRole("button", { name: "Agregar categoría de horas" }));
    expect(await within(sheet).findByRole("status", { name: "Resultado del catálogo" })).toHaveTextContent(
      "La categoría de horas se creó correctamente.",
    );

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByRole("heading", { name: categoriesRequiredStateDetail.title })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Registrar movimiento" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Categorías" })).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1, name: "Horas" }));
  });

  it("opens the category sheet from the header and returns focus to its trigger", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(async () => Response.json({ categories: data.categories }));
    render(<HoursScreen data={data} />);

    const trigger = screen.getByRole("button", { name: "Categorías" });
    await user.click(trigger);
    expect(await screen.findByRole("list", { name: "Categorías de horas registradas" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });
});
