import type { ComponentProps } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SafeTutorDetail, SafeTutorListItem } from "./tutor-service";
import {
  tutorsCatalogOptions,
  tutorsScreenData,
  tutorsStateFixtures,
} from "./tutors-screen.fixtures";
import { TutorsScreen } from "./tutors-screen";
import { weeklyHoursErrorMessage } from "./tutor-screen-utils";

const data = tutorsScreenData;
const catalogOptions = tutorsCatalogOptions;
const tutorStates = tutorsStateFixtures;
const fetchMock = vi.fn();

vi.stubGlobal("fetch", fetchMock);

// jsdom has no layout geometry; browser tests cover collision positioning.
vi.mock("@/components/ui/dropdown-menu", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/ui/dropdown-menu")>();
  return {
    ...actual,
    DropdownMenuContent: (props: ComponentProps<typeof actual.DropdownMenuContent>) => (
      <actual.DropdownMenuContent {...props} avoidCollisions={false} />
    ),
  };
});

function detailFor(tutor: SafeTutorListItem = data.rows[0]): SafeTutorDetail {
  return {
    ...tutor,
    applicationAccount: null,
    subjects: tutor.id === data.rows[0].id ? catalogOptions.subjects : [],
    memberships: [],
  };
}

function renderScreen(state?: "default" | "loading" | "empty" | "search-empty" | "error" | "success" | "required-action") {
  return render(
    <TutorsScreen
      catalogOptions={catalogOptions}
      data={data}
      state={state}
    />,
  );
}

describe("TutorsScreen", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    window.history.replaceState({}, "", "/admin/tutors");
  });

  it.each(["table", "list"])("opens detail from the tutor name in the %s layout and links to scoped hours", async (layout) => {
    const user = userEvent.setup();
    const detail = detailFor();
    fetchMock.mockResolvedValue(Response.json({ tutor: detail }));
    const { container } = renderScreen();
    const names = within(container.querySelector(layout === "table" ? "table" : "ul") as HTMLElement);
    const name = names.getByRole("button", { name: detail.formalName });
    await user.click(name);
    const dialog = await screen.findByRole("dialog", { name: `Detalle de ${detail.formalName}` });
    expect(within(dialog).getByRole("link", { name: `Ver movimientos de ${detail.formalName}` })).toHaveAttribute(
      "href", `/admin/hours/movements?tutorId=${detail.id}`,
    );
    expect(fetchMock).toHaveBeenCalledWith(`/api/admin/tutors/${detail.id}`, expect.anything());
    await user.keyboard("{Escape}");
    await waitFor(() => expect(name).toHaveFocus());
  });

  it("lists every scholarship reference and keeps an assigned inactive reference as history", async () => {
    const user = userEvent.setup();
    const [tutoring, utn] = catalogOptions.scholarshipReferences;
    const retired = {
      id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      type: "Beca histórica",
      knownRequiredHours: null,
      notes: null,
      status: "INACTIVE" as const,
    };
    const detail = detailFor({ ...data.rows[0], scholarshipReferences: [retired, utn] });
    fetchMock.mockImplementation(async (_input: RequestInfo | URL, init?: RequestInit) =>
      Response.json({ tutor: init?.method === undefined ? detail : { ...detail, scholarshipReferences: [retired, tutoring] } }),
    );
    renderScreen();

    expect(screen.getAllByText("Beca de tutoría, Beca UTN")).not.toHaveLength(0);
    expect(screen.getAllByText("Sin referencia")).not.toHaveLength(0);

    await user.click(screen.getAllByRole("button", { name: `Acciones para ${data.rows[0].formalName}` })[0]);
    await user.click(screen.getByRole("menuitem", { name: "Editar" }));
    const sheet = await screen.findByRole("dialog", { name: `Editar ${data.rows[0].formalName}` });
    const retiredOption = await within(sheet).findByRole("checkbox", { name: retired.type });
    expect(retiredOption).toBeChecked();
    expect(retiredOption).toBeDisabled();
    expect(within(sheet).getByText("Inactiva · se conserva como antecedente", { selector: "p" })).toBeInTheDocument();
    expect(within(sheet).getByText("2 referencias seleccionadas")).toBeInTheDocument();

    await user.click(within(sheet).getByRole("checkbox", { name: utn.type }));
    await user.click(within(sheet).getByRole("checkbox", { name: tutoring.type }));
    await user.click(within(sheet).getByRole("button", { name: "Guardar cambios" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/admin/tutors/${data.rows[0].id}`,
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ scholarshipReferenceIds: [retired.id, tutoring.id] }),
      }),
    );
  });

  it("honors a tutor search link on arrival", async () => {
    const tutor = data.rows[0];
    window.history.replaceState({}, "", `/admin/tutors?search=${encodeURIComponent(tutor.formalName)}`);
    fetchMock.mockResolvedValue(Response.json({ tutors: [tutor] }));
    renderScreen();
    expect(screen.getByRole("searchbox", { name: "Buscar tutor" })).toHaveValue(tutor.formalName);
    await waitFor(() => expect(screen.getAllByRole("button", { name: tutor.formalName })).toHaveLength(2));
    expect(screen.queryByText(data.rows[3].formalName)).not.toBeInTheDocument();
    expect(new URL(String(fetchMock.mock.calls[0][0]), "http://localhost").searchParams.get("search")).toBe(tutor.formalName);
  });

  it("initializes search from the server destination when cached browser state differs", async () => {
    const tutor = data.rows[3];
    fetchMock.mockResolvedValue(Response.json({ tutors: [tutor] }));
    render(<TutorsScreen catalogOptions={catalogOptions} data={data} initialSearch={tutor.formalName} />);
    expect(screen.getByRole("searchbox", { name: "Buscar tutor" })).toHaveValue(tutor.formalName);
    await waitFor(() => expect(screen.getAllByRole("button", { name: tutor.formalName })).toHaveLength(2));
    expect(screen.queryByText(data.rows[0].formalName)).not.toBeInTheDocument();
  });

  it("renders the operational hierarchy and accessible row actions", () => {
    renderScreen();

    expect(screen.getByRole("heading", { level: 1, name: "Tutores" })).toBeInTheDocument();
    expect(screen.getByText(data.description)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Agregar tutor" })).toBeInTheDocument();
    expect(screen.getByLabelText("Buscar tutor")).toHaveAttribute(
      "placeholder",
      data.searchPlaceholder,
    );
    expect(screen.getAllByRole("table")).toHaveLength(1);
    expect(
      screen.getAllByRole("button", {
        name: `Acciones para ${data.rows[0].formalName}`,
      }),
    ).toHaveLength(2);
    expect(screen.getAllByText(data.rows[0].formalName)).not.toHaveLength(0);
  });

  it("identifies incomplete tutor records and marks the surname field optional", async () => {
    const user = userEvent.setup();
    renderScreen();

    expect(screen.getAllByText("Datos incompletos")).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Agregar tutor" }));
    expect(screen.getByLabelText("Apellido (opcional)")).toBeInTheDocument();
  });

  it("asks the browser to confirm leaving while the sheet has unsaved changes", async () => {
    const user = userEvent.setup();
    renderScreen();

    await user.click(screen.getByRole("button", { name: "Agregar tutor" }));
    const pristine = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(pristine);
    expect(pristine.defaultPrevented).toBe(false);

    await user.type(screen.getByLabelText("Nombre"), "Ana");
    const dirty = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);
  });

  it("loads server-backed search and status filters", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), "http://localhost");
      const query = url.searchParams.get("search")?.toLowerCase() ?? "";
      const status = url.searchParams.get("status");
      const careerId = url.searchParams.get("careerId");
      const tutors = data.rows.filter((tutor) => {
        const matchesSearch =
          query === "" ||
          tutor.formalName.toLowerCase().includes(query) ||
          String(tutor.institutionalIdentifier ?? "").toLowerCase().includes(query);
        const matchesStatus = status === null || tutor.status === status;
        const matchesCareer = careerId === null || tutor.primaryCareer.id === careerId;

        return matchesSearch && matchesStatus && matchesCareer;
      });

      return Response.json({ tutors });
    });

    renderScreen();

    await user.type(screen.getByRole("searchbox", { name: "Buscar tutor" }), "Diego");

    await waitFor(() => {
      expect(screen.queryByText(data.rows[0].formalName)).not.toBeInTheDocument();
      expect(screen.getAllByText(data.rows[3].formalName)).not.toHaveLength(0);
    });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/api/admin/tutors?search=Diego"),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );

    await user.clear(screen.getByRole("searchbox", { name: "Buscar tutor" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Estado" }), "inactive");

    await waitFor(() => {
      expect(screen.queryByText(data.rows[0].formalName)).not.toBeInTheDocument();
      expect(screen.getAllByText(data.rows[3].formalName)).not.toHaveLength(0);
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      expect.stringContaining("status=INACTIVE"),
      expect.anything(),
    );
  });

  it("opens a named side sheet and returns focus after Escape", async () => {
    const user = userEvent.setup();
    renderScreen();

    const addButton = screen.getByRole("button", { name: "Agregar tutor" });
    await user.click(addButton);

    const sheet = screen.getByRole("dialog", { name: "Agregar tutor" });
    expect(sheet).toHaveAttribute("aria-modal", "true");
    expect(within(sheet).getByRole("heading", { name: "Identidad" })).toBeInTheDocument();
    expect(within(sheet).getByRole("heading", { name: "Materias" })).toBeInTheDocument();
    expect(document.activeElement).toBe(
      within(sheet).getByRole("button", { name: "Cerrar panel de tutor" }),
    );

    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(addButton);
  });

  it("keeps focus inside the side sheet when tabbing past its ends", async () => {
    const user = userEvent.setup();
    renderScreen();
    await user.click(screen.getByRole("button", { name: "Agregar tutor" }));

    const sheet = screen.getByRole("dialog", { name: "Agregar tutor" });
    const closeButton = within(sheet).getByRole("button", {
      name: "Cerrar panel de tutor",
    });
    const submitButton = within(sheet).getByRole("button", {
      name: "Agregar tutor",
    });

    submitButton.focus();
    await user.tab();
    expect(document.activeElement).toBe(closeButton);

    closeButton.focus();
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(submitButton);
  });

  it("preserves unsaved input when dismissal is canceled and discards only on confirmation", async () => {
    const user = userEvent.setup();
    renderScreen();
    const trigger = screen.getByRole("button", { name: "Agregar tutor" });
    await user.click(trigger);
    await user.type(screen.getByLabelText("Nombre"), "Marina");
    await user.keyboard("{Escape}");
    const confirmation = screen.getByRole("alertdialog", { name: "¿Cerrar la ficha?" });
    await user.click(within(confirmation).getByRole("button", { name: "Cancelar" }));
    expect(screen.getByLabelText("Nombre")).toHaveValue("Marina");
    expect(fetchMock).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cerrar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });

  it("returns focus to the row action that opened the tutor sheet", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(Response.json({ tutor: detailFor() }));
    renderScreen();

    const rowAction = screen.getAllByRole("button", {
      name: `Acciones para ${data.rows[0].formalName}`,
    })[0];
    await user.click(rowAction);
    await user.click(screen.getByRole("menuitem", { name: "Ver detalle" }));
    await waitFor(() => expect(screen.getByRole("dialog")).toBeInTheDocument());
    await user.keyboard("{Escape}");

    await waitFor(() => expect(document.activeElement).toBe(rowAction));
  });

  it("recovers from a failed detail request without losing the sheet context", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValueOnce(
      Response.json({ error: "internal_server_error" }, { status: 500 }),
    );
    renderScreen();

    await user.click(screen.getAllByRole("button", {
      name: `Acciones para ${data.rows[0].formalName}`,
    })[0]);
    await user.click(screen.getByRole("menuitem", { name: "Editar" }));

    await waitFor(() => expect(screen.getByRole("button", { name: "Reintentar" })).toBeInTheDocument());
    fetchMock.mockResolvedValueOnce(Response.json({ tutor: detailFor() }));
    await user.click(screen.getByRole("button", { name: "Reintentar" }));
    await waitFor(() => expect(screen.queryByText("No se pudo guardar el cambio. Intentar nuevamente.")).not.toBeInTheDocument());
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("creates a tutor with catalog selections and closes only after success", async () => {
    const user = userEvent.setup();
    const created = detailFor({
      ...data.rows[0],
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      firstName: "Ana",
      lastName: "Gómez",
      formalName: "Gómez, Ana",
      subjectCount: 1,
    });
    fetchMock.mockResolvedValue(Response.json({ tutor: created }, { status: 201 }));
    renderScreen();

    await user.click(screen.getByRole("button", { name: "Agregar tutor" }));
    expect(screen.getByText("Vincular una cuenta de Tutor habilitada. Dejar vacío para desvincular la cuenta actual.")).toBeInTheDocument();
    expect(screen.getByLabelText("Correo de la cuenta habilitada (opcional)")).toBeInTheDocument();
    expect(screen.getByText("Seleccionar las materias asociadas a la carrera del tutor.")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Nombre"), "Ana");
    await user.type(screen.getByLabelText("Apellido (opcional)"), "Gómez");
    const sheet = screen.getByRole("dialog", { name: "Agregar tutor" });
    await user.selectOptions(
      within(sheet).getByLabelText("Carrera"),
      catalogOptions.careers[0].id,
    );
    await user.click(screen.getByRole("checkbox", { name: catalogOptions.subjects[0].name }));
    expect(within(sheet).getByRole("heading", { name: "Referencias de beca (informativo)" })).toBeInTheDocument();
    expect(within(sheet).queryByLabelText(/Ciclo/)).not.toBeInTheDocument();
    await user.click(within(sheet).getByRole("checkbox", { name: catalogOptions.scholarshipReferences[0].type }));
    await user.click(within(sheet).getByRole("checkbox", { name: catalogOptions.scholarshipReferences[1].type }));
    await user.click(screen.getByRole("button", { name: "Agregar tutor" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText("Cambios guardados").closest('[role="status"]')).toHaveTextContent("Cambios guardados");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/admin/tutors",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          firstName: "Ana",
          lastName: "Gómez",
          preferredDisplayName: null,
          institutionalIdentifier: null,
          weeklyRequiredMinutes: null,
          applicationEmail: null,
          primaryCareerId: catalogOptions.careers[0].id,
          subjectIds: [catalogOptions.subjects[0].id],
          scholarshipReferenceIds: catalogOptions.scholarshipReferences.map((reference) => reference.id),
        }),
      }),
    );
  });

  it("preserves input and field errors when a mutation fails", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(
      Response.json(
        {
          error: "invalid_request",
          issues: [{ path: ["firstName"], message: "El nombre no es válido." }],
        },
        { status: 422 },
      ),
    );
    renderScreen();

    await user.click(screen.getByRole("button", { name: "Agregar tutor" }));
    await user.type(screen.getByLabelText("Nombre"), "Marina");
    await user.type(screen.getByLabelText("Apellido (opcional)"), "Benítez");
    const sheet = screen.getByRole("dialog", { name: "Agregar tutor" });
    await user.selectOptions(
      within(sheet).getByLabelText("Carrera"),
      catalogOptions.careers[0].id,
    );
    await user.click(screen.getByRole("button", { name: "Agregar tutor" }));

    await waitFor(() => expect(screen.getByText("El nombre no es válido.")).toBeInTheDocument());
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByLabelText("Nombre")).toHaveValue("Marina");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("edits a tutor through the persisted detail and update endpoints", async () => {
    const user = userEvent.setup();
    const detail = detailFor();
    const updated = { ...detail, lastName: "Pérez", formalName: "Pérez, Marina" };
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === undefined) {
        return Response.json({ tutor: detail });
      }

      return Response.json({ tutor: updated });
    });
    renderScreen();

    await user.click(screen.getAllByRole("button", {
      name: `Acciones para ${data.rows[0].formalName}`,
    })[0]);
    await user.click(screen.getByRole("menuitem", { name: "Editar" }));
    await waitFor(() => expect(screen.getByLabelText("Apellido (opcional)")).toHaveValue(data.rows[0].lastName));
    await user.clear(screen.getByLabelText("Apellido (opcional)"));
    await user.type(screen.getByLabelText("Apellido (opcional)"), "Pérez");
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText("Cambios guardados").closest('[role="status"]')).toHaveTextContent("Cambios guardados");
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/admin/tutors/${data.rows[0].id}`,
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ lastName: "Pérez" }),
      }),
    );
  });

  it("edits the weekly hours in half-hour steps and clears them", async () => {
    const user = userEvent.setup();
    const detail = detailFor();
    fetchMock.mockImplementation(async (_input: RequestInfo | URL, init?: RequestInit) =>
      Response.json({ tutor: init?.method === undefined
        ? detail
        : { ...detail, ...(JSON.parse(init.body as string) as object) } }));
    renderScreen();
    const openEditor = async () => {
      await user.click(screen.getAllByRole("button", { name: `Acciones para ${data.rows[0].formalName}` })[0]);
      await user.click(screen.getByRole("menuitem", { name: "Editar" }));
      const field = screen.getByLabelText("Horas semanales obligatorias (opcional)");
      await waitFor(() => expect(field).toBeEnabled());
      return field;
    };
    const updates = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "PATCH")
      .map(([, init]) => JSON.parse(init.body as string) as object);

    const field = await openEditor();
    expect(field).toHaveValue(7.5);
    expect(field).toHaveAccessibleDescription("Se compara con el horario planificado. No modifica el saldo.");
    for (const invalid of ["0.75", "0", "168.5"]) {
      await user.clear(field);
      await user.type(field, invalid);
      expect(screen.queryByText(weeklyHoursErrorMessage)).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Guardar cambios" }));
      expect(screen.getByText(weeklyHoursErrorMessage)).toBeInTheDocument();
      expect(field).toHaveFocus();
    }
    expect(updates()).toEqual([]);

    await user.clear(field);
    await user.type(field, "8.5");
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await user.clear(await openEditor());
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(updates()).toEqual([{ weeklyRequiredMinutes: 510 }, { weeklyRequiredMinutes: null }]);
  });

  it("requires confirmation and preserves the tutor when deactivating", async () => {
    const user = userEvent.setup();
    const inactive = detailFor({ ...data.rows[0], status: "INACTIVE" });
    fetchMock.mockResolvedValue(Response.json({ tutor: inactive }));
    renderScreen();

    await user.click(screen.getAllByRole("button", {
      name: `Acciones para ${data.rows[0].formalName}`,
    })[0]);
    await user.click(screen.getByRole("menuitem", { name: "Desactivar tutor" }));

    const confirmation = screen.getByRole("alertdialog", { name: "Desactivar tutor" });
    expect(confirmation).toHaveTextContent("Sus materias y antecedentes de ciclo se conservarán.");
    expect(fetchMock).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Desactivar tutor" }));

    await waitFor(() => expect(screen.getByText("Cambios guardados").closest('[role="status"]')).toHaveTextContent("Cambios guardados"));
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/admin/tutors/${data.rows[0].id}/status`,
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ status: "INACTIVE" }),
      }),
    );
    expect(screen.getAllByText("Inactivo")).not.toHaveLength(0);
  });

  it("exposes the empty, search-empty, error, success, and required states", async () => {
    const searchEmpty = tutorStates.find((state) => state.state === "search-empty");
    const error = tutorStates.find((state) => state.state === "error");
    const required = tutorStates.find((state) => state.state === "required-action");

    const { rerender } = renderScreen("empty");
    expect(screen.getByText(data.emptyTitle).closest('[role="status"]')).toHaveTextContent(data.emptyTitle);
    expect(screen.getAllByRole("button", { name: data.emptyAction })).toHaveLength(2);

    rerender(<TutorsScreen catalogOptions={catalogOptions} data={data} state="search-empty" />);
    await waitFor(() => expect(screen.getByText(searchEmpty!.title).closest('[role="status"]')).toHaveTextContent(searchEmpty!.title));

    rerender(<TutorsScreen catalogOptions={catalogOptions} data={data} state="error" />);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(error!.title));
    expect(screen.getByRole("button", { name: error!.actionLabel })).toBeInTheDocument();

    rerender(<TutorsScreen catalogOptions={catalogOptions} data={data} state="success" />);
    await waitFor(() => expect(screen.getByText("Cambios guardados").closest('[role="status"]')).toHaveTextContent("Cambios guardados"));

    rerender(<TutorsScreen catalogOptions={catalogOptions} data={data} state="required-action" />);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(required!.title));
    expect(screen.getAllByRole("link", { name: required!.actionLabel })).toHaveLength(2);
    expect(screen.getAllByRole("link", { name: required!.actionLabel })[0]).toHaveAttribute(
      "href",
      "/admin/tutors/subjects?manage=careers",
    );
  });

  it("manages scholarship references from the header and offers new ones in the Tutor form", async () => {
    const user = userEvent.setup();
    const created = {
      id: "reference-new",
      type: "Beca de investigación",
      knownRequiredHours: null,
      notes: null,
      status: "ACTIVE" as const,
    };
    fetchMock.mockImplementation(async (input: string) => {
      if (input === "/api/admin/settings/scholarship-references?status=ALL") {
        return Response.json({ scholarshipReferences: catalogOptions.scholarshipReferences });
      }
      if (input === "/api/admin/settings/scholarship-references") {
        return Response.json({ scholarshipReference: created }, { status: 201 });
      }
      throw new Error(`Unexpected request ${input}`);
    });
    renderScreen();

    const trigger = screen.getByRole("button", { name: "Referencias de beca" });
    await user.click(trigger);
    const sheet = await screen.findByRole("dialog", { name: /Referencias de beca/ });
    await user.type(await within(sheet).findByLabelText("Tipo de referencia"), created.type);
    await user.click(within(sheet).getByRole("button", { name: "Agregar referencia de beca" }));
    expect(await within(sheet).findByRole("status", { name: "Resultado del catálogo" })).toHaveTextContent(
      "La referencia de beca se creó correctamente.",
    );
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "Agregar tutor" }));
    const form = screen.getByRole("dialog", { name: "Agregar tutor" });
    expect(within(form).getByRole("checkbox", { name: created.type })).toBeEnabled();
  });
});
