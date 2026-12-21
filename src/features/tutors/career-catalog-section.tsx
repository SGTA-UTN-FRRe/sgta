"use client";

import { type FormEvent, useState } from "react";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CAREER_COLOR_LABELS, type CareerColor } from "@/shared/career-color";
import { CareerBadge } from "@/shared/components/career-badge";
import { DataTable } from "@/shared/components/data-table";
import { FormField } from "@/shared/components/form-field";
import {
  CatalogEmptyLine,
  CatalogStatusAction,
  CatalogStatusBadge,
  focusCatalogField,
} from "@/shared/components/reference-catalog-sheet";
import { sortByName, upsertById, type ReferenceCatalog } from "@/shared/reference-catalog";
import { CareerColorField } from "./career-color-field";
import { saveCareer, toggleCareerStatus } from "./catalog-api";
import type { SafeCareer } from "./tutor-service";

type CareerForm = { id: string | null; name: string; color?: CareerColor };

const EMPTY_FORM: CareerForm = { id: null, name: "" };
const nameFieldId = "career-catalog-name";

export function CareerCatalogSection({
  careers,
  catalog,
}: {
  careers: SafeCareer[];
  catalog: ReferenceCatalog<SafeCareer[]>;
}) {
  const [form, setForm] = useState<CareerForm>(EMPTY_FORM);
  const disabled = catalog.pending;
  const editingCareer = form.id === null ? null : careers.find((career) => career.id === form.id) ?? null;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const saved = await catalog.run(
      () => saveCareer(form.id, { name: form.name, color: form.color }),
      form.id === null ? "La carrera se creó correctamente." : "La carrera se actualizó correctamente.",
      (current, career) => sortByName(upsertById(current, career)),
    );
    if (saved) setForm(EMPTY_FORM);
    else focusCatalogField(nameFieldId);
  };

  const handleStatusChange = (career: SafeCareer) =>
    void catalog.run(
      () => toggleCareerStatus(career),
      career.status === "ACTIVE"
        ? "La carrera se inactivó y se conservaron sus relaciones."
        : "La carrera se activó correctamente.",
      (current, next) => sortByName(upsertById(current, next)),
    );

  return (
    <>
      <form
        aria-label={editingCareer === null ? "Agregar carrera" : `Editar carrera ${editingCareer.name}`}
        className="grid gap-4 border-b border-border pb-5"
        onSubmit={(event) => void handleSubmit(event)}
      >
        <FormField id={nameFieldId} label="Nombre de la carrera">
          <Input
            disabled={disabled}
            onChange={(event) => setForm((previous) => ({ ...previous, name: event.target.value }))}
            placeholder="Ingeniería en Sistemas"
            required
            value={form.name}
          />
        </FormField>
        <CareerColorField
          disabled={disabled}
          mode={editingCareer === null ? "create" : "edit"}
          name={form.name}
          onChange={(color) => setForm((previous) => ({ ...previous, color }))}
          value={form.color}
        />
        <div className="flex flex-wrap gap-2">
          <Button disabled={disabled} size="sm" type="submit">
            {editingCareer === null ? "Agregar carrera" : "Guardar cambios"}
          </Button>
          {editingCareer !== null && (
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

      {careers.length === 0 ? (
        <CatalogEmptyLine>Todavía no hay carreras registradas.</CatalogEmptyLine>
      ) : (
        <DataTable
          columns={[
            {
              id: "color",
              header: "Color",
              cell: (career) => (
                <div className="flex items-center gap-2">
                  <CareerBadge color={career.color} name={career.name} size="sm" />
                  <span>{CAREER_COLOR_LABELS[career.color]}</span>
                </div>
              ),
            },
            { id: "status", header: "Estado", cell: (career) => <CatalogStatusBadge status={career.status} /> },
          ]}
          getRowKey={(career) => career.id}
          identityColumn={{ id: "name", header: "Carrera", cell: (career) => career.name }}
          label="Carreras registradas"
          rowActions={(career) => (
            <div className="flex flex-nowrap items-center gap-2">
              <Button
                aria-label={`Editar carrera ${career.name}`}
                disabled={disabled}
                onClick={() => {
                  setForm({ id: career.id, name: career.name, color: career.color });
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
                entityLabel={`carrera ${career.name}`}
                onClick={() => handleStatusChange(career)}
                status={career.status}
              />
            </div>
          )}
          rows={careers}
        />
      )}
    </>
  );
}
