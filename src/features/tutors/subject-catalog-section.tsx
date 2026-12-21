"use client";

import { type FormEvent, useState } from "react";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { CareerBadge } from "@/shared/components/career-badge";
import { DataTable } from "@/shared/components/data-table";
import { FormField } from "@/shared/components/form-field";
import {
  CatalogEmptyLine,
  CatalogStatusAction,
  CatalogStatusBadge,
  focusCatalogField,
} from "@/shared/components/reference-catalog-sheet";
import { upsertById, type ReferenceCatalog } from "@/shared/reference-catalog";
import { saveSubject, sortSubjects, toggleSubjectStatus, type SubjectCatalogData } from "./catalog-api";
import type { SafeSubject } from "./tutor-service";

type SubjectForm = { id: string | null; name: string; careerId: string };

const EMPTY_FORM: SubjectForm = { id: null, name: "", careerId: "" };
const nameFieldId = "subject-catalog-name";

export function SubjectCatalogSection({
  catalog,
  data: { careers, subjects },
}: {
  catalog: ReferenceCatalog<SubjectCatalogData>;
  data: SubjectCatalogData;
}) {
  const [form, setForm] = useState<SubjectForm>(EMPTY_FORM);
  const disabled = catalog.pending;
  const editingSubject = form.id === null ? null : subjects.find((subject) => subject.id === form.id) ?? null;
  const activeCareers = careers.filter((career) => career.status === "ACTIVE");
  const selectedCareer = careers.find((career) => career.id === form.careerId);
  // An edited Subject of an inactive Career keeps showing that Career, disabled.
  const careerOptions =
    selectedCareer?.status === "INACTIVE"
      ? [selectedCareer, ...activeCareers]
      : activeCareers;

  const updateSubjects = (current: SubjectCatalogData, subject: SafeSubject) => ({
    ...current,
    subjects: sortSubjects(upsertById(current.subjects, subject)),
  });

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const careerUnchanged = editingSubject !== null && editingSubject.careerId === form.careerId;
    const saved = await catalog.run(
      () =>
        saveSubject(
          form.id,
          careerUnchanged ? { name: form.name } : { careerId: form.careerId, name: form.name },
        ),
      form.id === null ? "La materia se creó correctamente." : "La materia se actualizó correctamente.",
      updateSubjects,
    );
    if (saved) setForm(EMPTY_FORM);
    else focusCatalogField(nameFieldId);
  };

  const handleStatusChange = (subject: SafeSubject) =>
    void catalog.run(
      () => toggleSubjectStatus(subject),
      subject.status === "ACTIVE"
        ? "La materia se inactivó y se conservaron sus relaciones."
        : "La materia se activó correctamente.",
      updateSubjects,
    );

  return (
    <>
      <form
        aria-label={editingSubject === null ? "Agregar materia" : `Editar materia ${editingSubject.name}`}
        className="border-b border-border pb-5"
        onSubmit={(event) => void handleSubmit(event)}
      >
        <div className="grid gap-4 sm:grid-cols-2 sm:items-end">
          <FormField id={nameFieldId} label="Nombre de la materia">
            <Input
              disabled={disabled}
              onChange={(event) => setForm((previous) => ({ ...previous, name: event.target.value }))}
              placeholder="Álgebra"
              required
              value={form.name}
            />
          </FormField>
          <FormField id="subject-catalog-career" label="Carrera">
            <NativeSelect
              disabled={disabled || activeCareers.length === 0}
              onChange={(event) => setForm((previous) => ({ ...previous, careerId: event.target.value }))}
              required
              value={form.careerId}
            >
              <option value="">Seleccionar una carrera activa</option>
              {careerOptions.map((career) => (
                <option disabled={career.status === "INACTIVE"} key={career.id} value={career.id}>
                  {career.name}
                  {career.status === "INACTIVE" ? " · inactiva" : ""}
                </option>
              ))}
            </NativeSelect>
          </FormField>
        </div>
        {activeCareers.length === 0 && (
          <p className="mt-3 text-sm text-warning">Crear o activar una carrera antes de agregar materias.</p>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button disabled={disabled || activeCareers.length === 0} size="sm" type="submit">
            {editingSubject === null ? "Agregar materia" : "Guardar cambios"}
          </Button>
          {editingSubject !== null && (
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

      {subjects.length === 0 ? (
        <CatalogEmptyLine>Todavía no hay materias registradas.</CatalogEmptyLine>
      ) : (
        <DataTable
          columns={[
            {
              id: "career",
              header: "Carrera",
              cell: (subject) => {
                const career = careers.find((item) => item.id === subject.careerId);
                return (
                  <div className="flex flex-wrap items-center gap-2">
                    {career && <CareerBadge color={career.color} name={career.name} size="sm" />}
                    <span className="md:max-lg:hidden">{subject.careerName}</span>
                  </div>
                );
              },
            },
            { id: "status", header: "Estado", cell: (subject) => <CatalogStatusBadge status={subject.status} /> },
          ]}
          getRowKey={(subject) => subject.id}
          identityColumn={{ id: "name", header: "Materia", cell: (subject) => subject.name }}
          label="Materias registradas"
          rowActions={(subject) => (
            <div className="flex flex-nowrap items-center gap-2">
              <Button
                aria-label={`Editar materia ${subject.name}`}
                disabled={disabled}
                onClick={() => {
                  setForm({ id: subject.id, name: subject.name, careerId: subject.careerId });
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
                entityLabel={`materia ${subject.name}`}
                onClick={() => handleStatusChange(subject)}
                status={subject.status}
              />
            </div>
          )}
          rows={subjects}
        />
      )}
    </>
  );
}
