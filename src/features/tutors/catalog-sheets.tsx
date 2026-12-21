"use client";

import type { RefObject } from "react";
import { ReferenceCatalogPanel, ReferenceCatalogSheet } from "@/shared/components/reference-catalog-sheet";
import { useReferenceCatalog } from "@/shared/reference-catalog";
import { CareerCatalogSection } from "./career-catalog-section";
import {
  careerCatalogMessages,
  loadCareerCatalog,
  loadScholarshipCatalog,
  loadSubjectCatalog,
  scholarshipCatalogMessages,
  subjectCatalogMessages,
  type SubjectCatalogData,
} from "./catalog-api";
import { ScholarshipCatalogSection } from "./scholarship-catalog-section";
import { SubjectCatalogSection } from "./subject-catalog-section";
import type { SafeCareer, SafeScholarshipReference } from "./tutor-service";

interface CatalogSheetProps<TData> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocusRef: RefObject<HTMLElement | null>;
  /** Receives the updated catalog after every successful mutation. */
  onChange?: (data: TData) => void;
}

function countActive(items: readonly { status: "ACTIVE" | "INACTIVE" }[] | undefined) {
  return items === undefined ? null : items.filter((item) => item.status === "ACTIVE").length;
}

function CareerCatalogContent({ onChange }: { onChange?: (careers: SafeCareer[]) => void }) {
  const catalog = useReferenceCatalog({ load: loadCareerCatalog, messages: careerCatalogMessages, onChange });

  return (
    <ReferenceCatalogPanel
      activeCount={countActive(catalog.data ?? undefined)}
      catalog={catalog}
      description="Mantener las carreras disponibles para el contexto académico de los tutores."
      title="Carreras"
    >
      {(careers) => <CareerCatalogSection careers={careers} catalog={catalog} />}
    </ReferenceCatalogPanel>
  );
}

export function CareerCatalogSheet({ onChange, ...sheet }: CatalogSheetProps<SafeCareer[]>) {
  return (
    <ReferenceCatalogSheet {...sheet}>
      <CareerCatalogContent onChange={onChange} />
    </ReferenceCatalogSheet>
  );
}

function SubjectCatalogContent({ onChange }: { onChange?: (data: SubjectCatalogData) => void }) {
  const catalog = useReferenceCatalog({ load: loadSubjectCatalog, messages: subjectCatalogMessages, onChange });

  return (
    <ReferenceCatalogPanel
      activeCount={countActive(catalog.data?.subjects)}
      catalog={catalog}
      description="Administrar materias dentro de una carrera activa. Las relaciones históricas se conservan."
      title="Materias"
    >
      {(data) => <SubjectCatalogSection catalog={catalog} data={data} />}
    </ReferenceCatalogPanel>
  );
}

export function SubjectCatalogSheet({ onChange, ...sheet }: CatalogSheetProps<SubjectCatalogData>) {
  return (
    <ReferenceCatalogSheet {...sheet}>
      <SubjectCatalogContent onChange={onChange} />
    </ReferenceCatalogSheet>
  );
}

function ScholarshipCatalogContent({
  onChange,
}: {
  onChange?: (references: SafeScholarshipReference[]) => void;
}) {
  const catalog = useReferenceCatalog({
    load: loadScholarshipCatalog,
    messages: scholarshipCatalogMessages,
    onChange,
  });

  return (
    <ReferenceCatalogPanel
      activeCount={countActive(catalog.data ?? undefined)}
      catalog={catalog}
      description="Mantener tipos de referencia y datos conocidos. Esta información es orientativa y no certifica cumplimiento."
      title="Referencias de beca"
    >
      {(references) => <ScholarshipCatalogSection catalog={catalog} references={references} />}
    </ReferenceCatalogPanel>
  );
}

export function ScholarshipCatalogSheet({ onChange, ...sheet }: CatalogSheetProps<SafeScholarshipReference[]>) {
  return (
    <ReferenceCatalogSheet {...sheet}>
      <ScholarshipCatalogContent onChange={onChange} />
    </ReferenceCatalogSheet>
  );
}
