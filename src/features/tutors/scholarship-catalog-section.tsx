"use client";

import { type FormEvent, useState } from "react";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { DataTable } from "@/shared/components/data-table";
import { FormField } from "@/shared/components/form-field";
import {
  CatalogEmptyLine,
  CatalogStatusAction,
  CatalogStatusBadge,
  focusCatalogField,
} from "@/shared/components/reference-catalog-sheet";
import { upsertById, type ReferenceCatalog } from "@/shared/reference-catalog";
import {
  INVALID_KNOWN_HOURS_MESSAGE,
  saveScholarshipReference,
  sortScholarshipReferences,
  toggleScholarshipReferenceStatus,
} from "./catalog-api";
import type { SafeScholarshipReference } from "./tutor-service";

type ScholarshipForm = { id: string | null; type: string; knownRequiredHours: string; notes: string };

const EMPTY_FORM: ScholarshipForm = { id: null, type: "", knownRequiredHours: "", notes: "" };
const typeFieldId = "scholarship-catalog-type";

export function ScholarshipCatalogSection({
  catalog,
  references,
}: {
  catalog: ReferenceCatalog<SafeScholarshipReference[]>;
  references: SafeScholarshipReference[];
}) {
  const [form, setForm] = useState<ScholarshipForm>(EMPTY_FORM);
  const disabled = catalog.pending;
  const editingReference =
    form.id === null ? null : references.find((reference) => reference.id === form.id) ?? null;

  const updateReferences = (current: SafeScholarshipReference[], reference: SafeScholarshipReference) =>
    sortScholarshipReferences(upsertById(current, reference));

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const hours = form.knownRequiredHours.trim();

    if (hours !== "" && (!Number.isInteger(Number(hours)) || Number(hours) < 0)) {
      catalog.reportError(INVALID_KNOWN_HOURS_MESSAGE);
      return;
    }

    const saved = await catalog.run(
      () =>
        saveScholarshipReference(form.id, {
          knownRequiredHours: hours === "" ? null : Number(hours),
          notes: form.notes.trim() === "" ? null : form.notes,
          type: form.type,
        }),
      form.id === null
        ? "La referencia de beca se creó correctamente."
        : "La referencia de beca se actualizó correctamente.",
      updateReferences,
    );
    if (saved) setForm(EMPTY_FORM);
    else focusCatalogField(typeFieldId);
  };

  const handleStatusChange = (reference: SafeScholarshipReference) =>
    void catalog.run(
      () => toggleScholarshipReferenceStatus(reference),
      reference.status === "ACTIVE"
        ? "La referencia de beca se inactivó y se conservaron sus relaciones."
        : "La referencia de beca se activó correctamente.",
      updateReferences,
    );

  return (
    <>
      <form
        aria-label={
          editingReference === null ? "Agregar referencia de beca" : `Editar referencia ${editingReference.type}`
        }
        className="border-b border-border pb-5"
        onSubmit={(event) => void handleSubmit(event)}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id={typeFieldId} label="Tipo de referencia">
            <Input
              disabled={disabled}
              onChange={(event) => setForm((previous) => ({ ...previous, type: event.target.value }))}
              placeholder="Beca institucional"
              required
              value={form.type}
            />
          </FormField>
          <FormField id="scholarship-catalog-hours" label="Horas requeridas conocidas (informativo)">
            <Input
              disabled={disabled}
              min="0"
              onChange={(event) =>
                setForm((previous) => ({ ...previous, knownRequiredHours: event.target.value }))
              }
              placeholder="Sin dato"
              step="1"
              type="number"
              value={form.knownRequiredHours}
            />
          </FormField>
          <div className="sm:col-span-2">
            <FormField id="scholarship-catalog-notes" label="Notas">
              <Textarea
                disabled={disabled}
                onChange={(event) => setForm((previous) => ({ ...previous, notes: event.target.value }))}
                placeholder="Contexto de referencia, sin resultado de cumplimiento"
                value={form.notes}
              />
            </FormField>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button disabled={disabled} size="sm" type="submit">
            {editingReference === null ? "Agregar referencia de beca" : "Guardar cambios"}
          </Button>
          {editingReference !== null && (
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

      {references.length === 0 ? (
        <CatalogEmptyLine>Todavía no hay referencias de beca registradas.</CatalogEmptyLine>
      ) : (
        <DataTable
          columns={[
            {
              id: "hours",
              header: "Horas conocidas",
              cell: (reference) =>
                reference.knownRequiredHours === null ? "Sin dato" : `${reference.knownRequiredHours} horas`,
              numeric: true,
            },
            { id: "notes", header: "Notas", cell: (reference) => reference.notes ?? "Sin notas" },
            {
              id: "status",
              header: "Estado",
              cell: (reference) => <CatalogStatusBadge status={reference.status} />,
            },
          ]}
          getRowKey={(reference) => reference.id}
          identityColumn={{ id: "type", header: "Tipo", cell: (reference) => reference.type }}
          label="Referencias de beca registradas"
          rowActions={(reference) => (
            <div className="flex flex-nowrap items-center gap-2">
              <Button
                aria-label={`Editar referencia ${reference.type}`}
                disabled={disabled}
                onClick={() => {
                  setForm({
                    id: reference.id,
                    type: reference.type,
                    knownRequiredHours:
                      reference.knownRequiredHours === null ? "" : String(reference.knownRequiredHours),
                    notes: reference.notes ?? "",
                  });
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
                entityLabel={`referencia ${reference.type}`}
                onClick={() => handleStatusChange(reference)}
                status={reference.status}
              />
            </div>
          )}
          rows={references}
        />
      )}
    </>
  );
}
