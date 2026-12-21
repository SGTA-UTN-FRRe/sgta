import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SafeHourCategory } from "./hour-service";
import { HourCategorySheet } from "./hour-category-sheet";

const activeCategory: SafeHourCategory = {
  id: "hour-category-1",
  name: "Tutoría individual",
  activityKind: "MEETING",
  status: "ACTIVE",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const inactiveCategory: SafeHourCategory = {
  ...activeCategory,
  id: "hour-category-2",
  name: "Recuperación histórica",
  activityKind: "RECOVERY",
  status: "INACTIVE",
};

const listPath = "/api/admin/settings/hour-categories?status=ALL";
const fetchMock = vi.fn();

vi.stubGlobal("fetch", fetchMock);

function respondWith(categories: SafeHourCategory[], mutation?: () => Response) {
  fetchMock.mockImplementation(async (input: string) =>
    input === listPath ? Response.json({ categories }) : mutation!(),
  );
}

function renderSheet(onChange = vi.fn()) {
  render(
    <HourCategorySheet onChange={onChange} onOpenChange={vi.fn()} open returnFocusRef={{ current: null }} />,
  );
  return onChange;
}

describe("HourCategorySheet", () => {
  beforeEach(() => {
    fetchMock.mockReset();
  });

  it("loads the complete catalog on open and keeps inactive categories without a deletion path", async () => {
    respondWith([activeCategory, inactiveCategory]);
    renderSheet();

    const sheet = screen.getByRole("dialog", { name: /Categorías de horas/ });
    expect(within(sheet).getByRole("status", { name: "Cargando catálogo" })).toBeInTheDocument();
    expect(await within(sheet).findByRole("list", { name: "Categorías de horas registradas" })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(listPath, expect.anything());
    expect(within(sheet).getByText("1 activas")).toBeInTheDocument();
    expect(within(sheet).getAllByText("Inactiva")).not.toHaveLength(0);
    expect(within(sheet).getAllByText("Reunión")).not.toHaveLength(0);
    expect(within(sheet).queryByRole("button", { name: /eliminar|borrar/i })).not.toBeInTheDocument();
  });

  it("retries a failed read and explains a permission failure", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValueOnce(Response.json({ error: "forbidden" }, { status: 403 }));
    renderSheet();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("No se pudo cargar el catálogo.");
    expect(alert).toHaveTextContent("La cuenta no tiene permisos para administrar este catálogo.");
    expect(screen.queryByRole("form")).not.toBeInTheDocument();

    respondWith([activeCategory]);
    await user.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByRole("form", { name: "Agregar categoría de horas" })).toBeInTheDocument();
  });

  it("creates and edits a category and reports each change to the host", async () => {
    const user = userEvent.setup();
    const created: SafeHourCategory = { ...activeCategory, id: "hour-category-3", name: "Taller de apoyo", activityKind: "WORKSHOP" };
    const updated: SafeHourCategory = { ...created, name: "Taller de apoyo avanzado", activityKind: "EXTRAORDINARY" };
    const mutations = [Response.json({ category: created }, { status: 201 }), Response.json({ category: updated })];
    respondWith([], () => mutations.shift()!);
    const onChange = renderSheet();

    expect(await screen.findByText("Todavía no hay categorías de horas registradas.")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Nombre de categoría"), created.name);
    await user.selectOptions(screen.getByRole("combobox", { name: "Origen de actividad (opcional)" }), "WORKSHOP");
    await user.click(screen.getByRole("button", { name: "Agregar categoría de horas" }));

    expect(await screen.findByRole("status", { name: "Resultado del catálogo" })).toHaveTextContent(
      "La categoría de horas se creó correctamente.",
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/admin/settings/hour-categories",
      expect.objectContaining({ body: JSON.stringify({ activityKind: "WORKSHOP", name: created.name }), method: "POST" }),
    );
    expect(onChange).toHaveBeenLastCalledWith([created]);

    await user.click(screen.getAllByRole("button", { name: `Editar categoría ${created.name}` })[0]);
    expect(screen.getByRole("form", { name: `Editar categoría ${created.name}` })).toBeInTheDocument();
    const name = screen.getByLabelText("Nombre de categoría");
    await user.clear(name);
    await user.type(name, updated.name);
    await user.selectOptions(screen.getByRole("combobox", { name: "Origen de actividad (opcional)" }), "EXTRAORDINARY");
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));

    expect(await screen.findByRole("status", { name: "Resultado del catálogo" })).toHaveTextContent(
      "La categoría de horas se actualizó correctamente.",
    );
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/admin/settings/hour-categories/${created.id}`,
      expect.objectContaining({ body: JSON.stringify({ activityKind: "EXTRAORDINARY", name: updated.name }), method: "PATCH" }),
    );
    expect(screen.getByRole("form", { name: "Agregar categoría de horas" })).toBeInTheDocument();
  });

  it("preserves the input and focus on a duplicate conflict", async () => {
    const user = userEvent.setup();
    respondWith([], () => Response.json({ error: "duplicate_category_name" }, { status: 409 }));
    const onChange = renderSheet();

    const input = await screen.findByLabelText("Nombre de categoría");
    await user.type(input, "Tutoría individual");
    await user.click(screen.getByRole("button", { name: "Agregar categoría de horas" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Ya existe una categoría de horas con ese nombre.");
    expect(input).toHaveValue("Tutoría individual");
    await waitFor(() => expect(input).toHaveFocus());
    expect(onChange).not.toHaveBeenCalled();
  });

  it("maps an unsupported activity kind and an unexpected failure to actionable feedback", async () => {
    const user = userEvent.setup();
    const responses = [
      Response.json({ error: "invalid_request", issues: [{ path: ["activityKind"] }] }, { status: 400 }),
      Response.json({ error: "internal_server_error" }, { status: 500 }),
    ];
    respondWith([], () => responses.shift()!);
    renderSheet();

    await user.type(await screen.findByLabelText("Nombre de categoría"), "Categoría inválida");
    await user.click(screen.getByRole("button", { name: "Agregar categoría de horas" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Seleccionar un origen de actividad válido para la categoría.");

    await user.click(screen.getByRole("button", { name: "Agregar categoría de horas" }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("No se pudieron guardar los cambios. Intentar nuevamente."),
    );
  });

  it("inactivates and activates a category while keeping its row visible", async () => {
    const user = userEvent.setup();
    const responses = [
      Response.json({ category: { ...activeCategory, status: "INACTIVE" } }),
      Response.json({ category: activeCategory }),
    ];
    respondWith([activeCategory], () => responses.shift()!);
    renderSheet();

    await user.click((await screen.findAllByRole("button", { name: `Inactivar categoría ${activeCategory.name}` }))[0]);
    expect(await screen.findByRole("status", { name: "Resultado del catálogo" })).toHaveTextContent(
      "La categoría de horas se inactivó y se conservaron sus movimientos.",
    );
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/admin/settings/hour-categories/${activeCategory.id}/status`,
      expect.objectContaining({ body: JSON.stringify({ status: "INACTIVE" }), method: "PATCH" }),
    );

    await user.click(screen.getAllByRole("button", { name: `Activar categoría ${activeCategory.name}` })[0]);
    await waitFor(() =>
      expect(screen.getByRole("status", { name: "Resultado del catálogo" })).toHaveTextContent(
        "La categoría de horas se activó correctamente.",
      ),
    );
    expect(screen.getAllByText(activeCategory.name)).not.toHaveLength(0);
  });
});
