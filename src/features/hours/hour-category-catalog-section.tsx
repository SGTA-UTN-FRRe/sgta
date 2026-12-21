"use client";

import { type FormEvent, useState } from "react";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { DataTable } from "@/shared/components/data-table";
import { FormField } from "@/shared/components/form-field";
import {
  CatalogEmptyLine,
  CatalogStatusAction,
  CatalogStatusBadge,
  focusCatalogField,
} from "@/shared/components/reference-catalog-sheet";
import { sortByName, upsertById, type ReferenceCatalog } from "@/shared/reference-catalog";
import { saveHourCategory, toggleHourCategoryStatus } from "./hour-category-api";
import type { SafeHourCategory } from "./hour-service";
import { activityKinds, formatActivityKind, type ActivityKind } from "./hours-screen-utils";

type HourCategoryForm = { id: string | null; name: string; activityKind: ActivityKind | "" };

const EMPTY_FORM: HourCategoryForm = { id: null, name: "", activityKind: "" };
const nameFieldId = "hour-category-catalog-name";

export function HourCategoryCatalogSection({
  catalog,
  categories,
}: {
  catalog: ReferenceCatalog<SafeHourCategory[]>;
  categories: SafeHourCategory[];
}) {
  const [form, setForm] = useState<HourCategoryForm>(EMPTY_FORM);
  const disabled = catalog.pending;
  const editingCategory =
    form.id === null ? null : categories.find((category) => category.id === form.id) ?? null;

  const updateCategories = (current: SafeHourCategory[], category: SafeHourCategory) =>
    sortByName(upsertById(current, category));

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const saved = await catalog.run(
      () =>
        saveHourCategory(form.id, {
          activityKind: form.activityKind === "" ? null : form.activityKind,
          name: form.name,
        }),
      form.id === null
        ? "La categoría de horas se creó correctamente."
        : "La categoría de horas se actualizó correctamente.",
      updateCategories,
    );
    if (saved) setForm(EMPTY_FORM);
    else focusCatalogField(nameFieldId);
  };

  const handleStatusChange = (category: SafeHourCategory) =>
    void catalog.run(
      () => toggleHourCategoryStatus(category),
      category.status === "ACTIVE"
        ? "La categoría de horas se inactivó y se conservaron sus movimientos."
        : "La categoría de horas se activó correctamente.",
      updateCategories,
    );

  return (
    <>
      <form
        aria-label={editingCategory === null ? "Agregar categoría de horas" : `Editar categoría ${editingCategory.name}`}
        className="border-b border-border pb-5"
        onSubmit={(event) => void handleSubmit(event)}
      >
        <div className="grid gap-4 sm:grid-cols-2 sm:items-end">
          <FormField id={nameFieldId} label="Nombre de categoría">
            <Input
              disabled={disabled}
              onChange={(event) => setForm((previous) => ({ ...previous, name: event.target.value }))}
              placeholder="Tutoría individual"
              required
              value={form.name}
            />
          </FormField>
          <FormField id="hour-category-catalog-origin" label="Origen de actividad (opcional)">
            <NativeSelect
              disabled={disabled}
              onChange={(event) =>
                setForm((previous) => ({ ...previous, activityKind: event.target.value as ActivityKind | "" }))
              }
              value={form.activityKind}
            >
              <option value="">Sin origen de actividad</option>
              {activityKinds.map((activityKind) => (
                <option key={activityKind} value={activityKind}>
                  {formatActivityKind(activityKind)}
                </option>
              ))}
            </NativeSelect>
          </FormField>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button disabled={disabled} size="sm" type="submit">
            {editingCategory === null ? "Agregar categoría de horas" : "Guardar cambios"}
          </Button>
          {editingCategory !== null && (
            <Button
              disabled={disabled}
              onClick={() => {
                setForm(EMPTY_FORM);
                catalog.clearFeedback();
              }}
              size="sm"
              type="button"
              variant="ghost"
            >
              Cancelar
            </Button>
          )}
        </div>
      </form>

      {categories.length === 0 ? (
        <CatalogEmptyLine>Todavía no hay categorías de horas registradas.</CatalogEmptyLine>
      ) : (
        <DataTable
          columns={[
            {
              id: "origin",
              header: "Origen de actividad",
              cell: (category) =>
                category.activityKind === null ? "Sin origen de actividad" : formatActivityKind(category.activityKind),
            },
            { id: "status", header: "Estado", cell: (category) => <CatalogStatusBadge status={category.status} /> },
          ]}
          getRowKey={(category) => category.id}
          identityColumn={{ id: "name", header: "Categoría", cell: (category) => category.name }}
          label="Categorías de horas registradas"
          rowActions={(category) => (
            <div className="flex flex-nowrap items-center gap-2">
              <Button
                aria-label={`Editar categoría ${category.name}`}
                disabled={disabled}
                onClick={() => {
                  setForm({ id: category.id, name: category.name, activityKind: category.activityKind ?? "" });
                  catalog.clearFeedback();
                }}
                size="sm"
                type="button"
                variant="ghost"
              >
                <Pencil aria-hidden="true" />
                <span className="md:max-lg:hidden">Editar</span>
              </Button>
              <CatalogStatusAction
                disabled={disabled}
                entityLabel={`categoría ${category.name}`}
                onClick={() => handleStatusChange(category)}
                status={category.status}
              />
            </div>
          )}
          rows={categories}
        />
      )}
    </>
  );
}
