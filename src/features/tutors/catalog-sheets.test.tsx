import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CareerCatalogSheet, ScholarshipCatalogSheet, SubjectCatalogSheet } from "./catalog-sheets";
import type { SafeCareer, SafeScholarshipReference, SafeSubject } from "./tutor-service";

const activeCareer: SafeCareer = { color: "BLUE", id: "career-1", name: "Ingeniería en Sistemas", status: "ACTIVE" };
const inactiveCareer: SafeCareer = { color: "BLUE", id: "career-2", name: "Ingeniería Industrial", status: "INACTIVE" };
const activeSubject: SafeSubject = {
  id: "subject-1",
  name: "Álgebra",
  careerId: activeCareer.id,
  careerName: activeCareer.name,
  status: "ACTIVE",
};
const activeReference: SafeScholarshipReference = {
  id: "reference-1",
  type: "Beca institucional",
  knownRequiredHours: 120,
  notes: "Referencia orientativa",
  status: "ACTIVE",
};
const inactiveReference: SafeScholarshipReference = {
  id: "reference-2",
  type: "Beca histórica",
  knownRequiredHours: null,
  notes: null,
  status: "INACTIVE",
};

const lists: Record<string, unknown> = {};
const mutations: Response[] = [];
const fetchMock = vi.fn(async (input: string) => {
  if (input in lists) return Response.json(lists[input]);
  const response = mutations.shift();
  if (response === undefined) throw new Error(`Unexpected request ${input}`);
  return response;
});

vi.stubGlobal("fetch", fetchMock);

function serve({
  careers,
  subjects,
  references,
}: {
  careers?: SafeCareer[];
  subjects?: SafeSubject[];
  references?: SafeScholarshipReference[];
}) {
  for (const key of Object.keys(lists)) delete lists[key];
  if (careers) lists["/api/admin/settings/careers?status=ALL"] = { careers };
  if (subjects) lists["/api/admin/settings/subjects?status=ALL"] = { subjects };
  if (references) lists["/api/admin/settings/scholarship-references?status=ALL"] = { scholarshipReferences: references };
}

const sheetProps = (onChange = vi.fn()) => ({
  onChange,
  onOpenChange: vi.fn(),
  open: true,
  returnFocusRef: { current: null },
});

describe("CareerCatalogSheet", () => {
  beforeEach(() => {
    fetchMock.mockClear();
    mutations.length = 0;
  });

  it("loads the complete catalog on open and retries a failed read", async () => {
    const user = userEvent.setup();
    serve({});
    mutations.push(Response.json({ error: "internal_server_error" }, { status: 500 }));
    render(<CareerCatalogSheet {...sheetProps()} />);

    expect(screen.getByRole("status", { name: "Cargando catálogo" })).toBeInTheDocument();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("No se pudo cargar el catálogo.");
    expect(alert).toHaveTextContent("Reintentar para volver a consultar los datos.");

    serve({ careers: [activeCareer, inactiveCareer] });
    await user.click(screen.getByRole("button", { name: "Reintentar" }));

    const sheet = await screen.findByRole("dialog", { name: /Carreras/ });
    expect(await within(sheet).findByRole("list", { name: "Carreras registradas" })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenLastCalledWith("/api/admin/settings/careers?status=ALL", expect.anything());
    expect(within(sheet).getByText("1 activas")).toBeInTheDocument();
    const table = within(sheet).getByRole("columnheader", { name: "Color" }).closest("table")!;
    expect(within(table).getAllByText("Azul")).toHaveLength(2);
    expect(within(sheet).getAllByRole("button", { name: "Activar carrera Ingeniería Industrial" })).toHaveLength(2);
    expect(within(sheet).queryByRole("button", { name: /eliminar|borrar/i })).not.toBeInTheDocument();
  });

  it("creates and edits a career with its color", async () => {
    const user = userEvent.setup();
    const created: SafeCareer = { color: "EMERALD", id: "career-3", name: "Ciencias Económicas", status: "ACTIVE" };
    serve({ careers: [activeCareer] });
    mutations.push(
      Response.json({ career: created }, { status: 201 }),
      Response.json({ career: { ...activeCareer, color: "VIOLET" } }),
    );
    const onChange = vi.fn();
    render(<CareerCatalogSheet {...sheetProps(onChange)} />);

    await user.type(await screen.findByLabelText("Nombre de la carrera"), created.name);
    await user.click(screen.getByRole("button", { name: "Agregar carrera" }));
    expect(await screen.findByRole("status", { name: "Resultado del catálogo" })).toHaveTextContent(
      "La carrera se creó correctamente.",
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/admin/settings/careers",
      expect.objectContaining({ body: JSON.stringify({ name: created.name }), method: "POST" }),
    );
    expect(onChange).toHaveBeenLastCalledWith([created, activeCareer]);

    await user.click(screen.getAllByRole("button", { name: `Editar carrera ${activeCareer.name}` })[0]);
    expect(screen.getByRole("form", { name: `Editar carrera ${activeCareer.name}` })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Azul" })).toBeChecked();
    expect(screen.getByRole("radiogroup", { name: "Color en Horarios" })).toHaveAccessibleDescription(
      "Identifica a los tutores de esta carrera en la grilla de horarios.",
    );
    await user.click(screen.getByRole("radio", { name: "Violeta" }));
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));

    await waitFor(() =>
      expect(screen.getByRole("status", { name: "Resultado del catálogo" })).toHaveTextContent(
        "La carrera se actualizó correctamente.",
      ),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/admin/settings/careers/${activeCareer.id}`,
      expect.objectContaining({ body: JSON.stringify({ name: activeCareer.name, color: "VIOLET" }), method: "PATCH" }),
    );
  });

  it("preserves the input and focus on a duplicate conflict", async () => {
    const user = userEvent.setup();
    serve({ careers: [] });
    mutations.push(Response.json({ error: "duplicate_career_name" }, { status: 409 }));
    render(<CareerCatalogSheet {...sheetProps()} />);

    expect(await screen.findByText("Todavía no hay carreras registradas.")).toBeInTheDocument();
    const input = screen.getByLabelText("Nombre de la carrera");
    await user.type(input, "Ingeniería en Sistemas");
    await user.click(screen.getByRole("button", { name: "Agregar carrera" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Ya existe una carrera con ese nombre.");
    expect(input).toHaveValue("Ingeniería en Sistemas");
    await waitFor(() => expect(input).toHaveFocus());
  });

  it("inactivates a career while keeping it visible", async () => {
    const user = userEvent.setup();
    serve({ careers: [activeCareer] });
    mutations.push(Response.json({ career: { ...activeCareer, status: "INACTIVE" } }));
    render(<CareerCatalogSheet {...sheetProps()} />);

    await user.click((await screen.findAllByRole("button", { name: `Inactivar carrera ${activeCareer.name}` }))[0]);
    expect(await screen.findByRole("status", { name: "Resultado del catálogo" })).toHaveTextContent(
      "La carrera se inactivó y se conservaron sus relaciones.",
    );
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/admin/settings/careers/${activeCareer.id}/status`,
      expect.objectContaining({ body: JSON.stringify({ status: "INACTIVE" }), method: "PATCH" }),
    );
    expect(screen.getAllByText(activeCareer.name)).not.toHaveLength(0);
    expect(screen.getByText("0 activas")).toBeInTheDocument();
  });
});

describe("SubjectCatalogSheet", () => {
  beforeEach(() => {
    fetchMock.mockClear();
    mutations.length = 0;
  });

  it("explains the missing active career and the empty catalog", async () => {
    serve({ careers: [inactiveCareer], subjects: [] });
    render(<SubjectCatalogSheet {...sheetProps()} />);

    expect(await screen.findByText("Todavía no hay materias registradas.")).toBeInTheDocument();
    expect(screen.getByText("Crear o activar una carrera antes de agregar materias.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Agregar materia" })).toBeDisabled();
  });

  it("keeps inactive careers out of new subjects, creates one, and edits its name only", async () => {
    const user = userEvent.setup();
    const created: SafeSubject = { ...activeSubject, id: "subject-3", name: "Geometría" };
    serve({ careers: [activeCareer, inactiveCareer], subjects: [] });
    mutations.push(
      Response.json({ subject: created }, { status: 201 }),
      Response.json({ subject: { ...created, name: "Geometría analítica" } }),
    );
    const onChange = vi.fn();
    render(<SubjectCatalogSheet {...sheetProps(onChange)} />);

    const careerSelect = await screen.findByRole("combobox", { name: "Carrera" });
    expect(careerSelect).not.toHaveTextContent(inactiveCareer.name);
    await user.type(screen.getByLabelText("Nombre de la materia"), created.name);
    await user.selectOptions(careerSelect, activeCareer.id);
    await user.click(screen.getByRole("button", { name: "Agregar materia" }));

    expect(await screen.findByRole("status", { name: "Resultado del catálogo" })).toHaveTextContent(
      "La materia se creó correctamente.",
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/admin/settings/subjects",
      expect.objectContaining({ body: JSON.stringify({ careerId: activeCareer.id, name: created.name }), method: "POST" }),
    );
    expect(onChange).toHaveBeenLastCalledWith({ careers: [activeCareer, inactiveCareer], subjects: [created] });

    await user.click(screen.getAllByRole("button", { name: `Editar materia ${created.name}` })[0]);
    const name = screen.getByLabelText("Nombre de la materia");
    await user.clear(name);
    await user.type(name, "Geometría analítica");
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));

    await waitFor(() =>
      expect(screen.getByRole("status", { name: "Resultado del catálogo" })).toHaveTextContent(
        "La materia se actualizó correctamente.",
      ),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/admin/settings/subjects/${created.id}`,
      expect.objectContaining({ body: JSON.stringify({ name: "Geometría analítica" }), method: "PATCH" }),
    );
  });
});

describe("ScholarshipCatalogSheet", () => {
  beforeEach(() => {
    fetchMock.mockClear();
    mutations.length = 0;
  });

  it("creates and edits informational scholarship references", async () => {
    const user = userEvent.setup();
    const created: SafeScholarshipReference = {
      id: "reference-3",
      type: "Beca de ayuda",
      knownRequiredHours: 96,
      notes: "Solo como referencia",
      status: "ACTIVE",
    };
    serve({ references: [activeReference, inactiveReference] });
    mutations.push(
      Response.json({ scholarshipReference: created }, { status: 201 }),
      Response.json({ scholarshipReference: { ...created, type: "Beca de ayuda actualizada" } }),
    );
    render(<ScholarshipCatalogSheet {...sheetProps()} />);

    expect(await screen.findByText(/no certifica cumplimiento/i)).toBeInTheDocument();
    expect(screen.getAllByText("Sin dato")).not.toHaveLength(0);
    expect(screen.getAllByText("Sin notas")).not.toHaveLength(0);
    await user.type(screen.getByLabelText("Tipo de referencia"), created.type);
    await user.type(screen.getByRole("spinbutton", { name: "Horas requeridas conocidas (informativo)" }), "96");
    await user.type(screen.getByLabelText("Notas"), created.notes!);
    await user.click(screen.getByRole("button", { name: "Agregar referencia de beca" }));

    expect(await screen.findByRole("status", { name: "Resultado del catálogo" })).toHaveTextContent(
      "La referencia de beca se creó correctamente.",
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/admin/settings/scholarship-references",
      expect.objectContaining({
        body: JSON.stringify({ knownRequiredHours: 96, notes: created.notes, type: created.type }),
        method: "POST",
      }),
    );

    await user.click(screen.getAllByRole("button", { name: `Editar referencia ${created.type}` })[0]);
    const type = screen.getByLabelText("Tipo de referencia");
    await user.clear(type);
    await user.type(type, "Beca de ayuda actualizada");
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));

    await waitFor(() =>
      expect(screen.getByRole("status", { name: "Resultado del catálogo" })).toHaveTextContent(
        "La referencia de beca se actualizó correctamente.",
      ),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/admin/settings/scholarship-references/${created.id}`,
      expect.objectContaining({
        body: JSON.stringify({ knownRequiredHours: 96, notes: created.notes, type: "Beca de ayuda actualizada" }),
        method: "PATCH",
      }),
    );
  });

  it("rejects invalid known hours without a request and activates an inactive reference", async () => {
    const user = userEvent.setup();
    serve({ references: [inactiveReference] });
    mutations.push(Response.json({ scholarshipReference: { ...inactiveReference, status: "ACTIVE" } }));
    render(<ScholarshipCatalogSheet {...sheetProps()} />);

    await user.type(await screen.findByLabelText("Tipo de referencia"), "Beca parcial");
    await user.type(screen.getByRole("spinbutton", { name: "Horas requeridas conocidas (informativo)" }), "1.5");
    // Native step validation blocks the click in browsers; the form guards a direct submission too.
    fireEvent.submit(screen.getByRole("form", { name: "Agregar referencia de beca" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Las horas requeridas deben ser un número entero no negativo.");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await user.click(screen.getAllByRole("button", { name: `Activar referencia ${inactiveReference.type}` })[0]);
    expect(await screen.findByRole("status", { name: "Resultado del catálogo" })).toHaveTextContent(
      "La referencia de beca se activó correctamente.",
    );
  });
});
