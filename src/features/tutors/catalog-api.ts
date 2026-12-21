import type { SafeCareer, SafeScholarshipReference, SafeSubject } from "./tutor-service";
import {
  nextReferenceStatus,
  requestCatalogItem,
  requestCatalogJson,
  sortByName,
} from "@/shared/reference-catalog";
import type { CareerColor } from "@/shared/career-color";

export const careerCatalogMessages: Record<string, string> = {
  duplicate_career_name: "Ya existe una carrera con ese nombre.",
};

export const subjectCatalogMessages: Record<string, string> = {
  duplicate_subject_name: "Ya existe una materia con ese nombre dentro de la carrera seleccionada.",
  inactive_career: "Seleccionar una carrera activa para continuar.",
  career_subject_mismatch: "La materia seleccionada debe pertenecer a la carrera indicada.",
  catalog_conflict: "No se puede cambiar la carrera porque la materia conserva asignaciones.",
};

export const scholarshipCatalogMessages: Record<string, string> = {
  duplicate_scholarship_reference_type: "Ya existe una referencia de beca con ese tipo.",
};

export const INVALID_KNOWN_HOURS_MESSAGE = "Las horas requeridas deben ser un número entero no negativo.";

const careersPath = "/api/admin/settings/careers";
const subjectsPath = "/api/admin/settings/subjects";
const scholarshipReferencesPath = "/api/admin/settings/scholarship-references";

function itemPath(base: string, id: string) {
  return `${base}/${encodeURIComponent(id)}`;
}

export function sortSubjects(items: readonly SafeSubject[]) {
  return [...items].sort(
    (left, right) =>
      left.careerName.localeCompare(right.careerName, "es-AR", { sensitivity: "base" }) ||
      left.name.localeCompare(right.name, "es-AR", { sensitivity: "base" }),
  );
}

export function sortScholarshipReferences(items: readonly SafeScholarshipReference[]) {
  return [...items].sort((left, right) =>
    left.type.localeCompare(right.type, "es-AR", { sensitivity: "base" }),
  );
}

export async function loadCareerCatalog() {
  const { careers } = await requestCatalogJson<{ careers: SafeCareer[] }>(`${careersPath}?status=ALL`);
  return sortByName(careers);
}

export type SubjectCatalogData = { careers: SafeCareer[]; subjects: SafeSubject[] };

export async function loadSubjectCatalog(): Promise<SubjectCatalogData> {
  const [{ careers }, { subjects }] = await Promise.all([
    requestCatalogJson<{ careers: SafeCareer[] }>(`${careersPath}?status=ALL`),
    requestCatalogJson<{ subjects: SafeSubject[] }>(`${subjectsPath}?status=ALL`),
  ]);
  return { careers: sortByName(careers), subjects: sortSubjects(subjects) };
}

export async function loadScholarshipCatalog() {
  const { scholarshipReferences } = await requestCatalogJson<{
    scholarshipReferences: SafeScholarshipReference[];
  }>(`${scholarshipReferencesPath}?status=ALL`);
  return sortScholarshipReferences(scholarshipReferences);
}

export async function saveCareer(id: string | null, values: { name: string; color?: CareerColor }) {
  return requestCatalogItem<SafeCareer>(id === null ? careersPath : itemPath(careersPath, id), "career", {
    body: JSON.stringify(values),
    method: id === null ? "POST" : "PATCH",
  });
}

export async function toggleCareerStatus(career: SafeCareer) {
  return requestCatalogItem<SafeCareer>(`${itemPath(careersPath, career.id)}/status`, "career", {
    body: JSON.stringify({ status: nextReferenceStatus(career.status) }),
    method: "PATCH",
  });
}

export async function saveSubject(id: string | null, values: { name: string; careerId?: string }) {
  return requestCatalogItem<SafeSubject>(id === null ? subjectsPath : itemPath(subjectsPath, id), "subject", {
    body: JSON.stringify(values),
    method: id === null ? "POST" : "PATCH",
  });
}

export async function toggleSubjectStatus(subject: SafeSubject) {
  return requestCatalogItem<SafeSubject>(`${itemPath(subjectsPath, subject.id)}/status`, "subject", {
    body: JSON.stringify({ status: nextReferenceStatus(subject.status) }),
    method: "PATCH",
  });
}

export async function saveScholarshipReference(
  id: string | null,
  values: { type: string; knownRequiredHours: number | null; notes: string | null },
) {
  return requestCatalogItem<SafeScholarshipReference>(
    id === null ? scholarshipReferencesPath : itemPath(scholarshipReferencesPath, id),
    "scholarshipReference",
    { body: JSON.stringify(values), method: id === null ? "POST" : "PATCH" },
  );
}

export async function toggleScholarshipReferenceStatus(reference: SafeScholarshipReference) {
  return requestCatalogItem<SafeScholarshipReference>(
    `${itemPath(scholarshipReferencesPath, reference.id)}/status`,
    "scholarshipReference",
    { body: JSON.stringify({ status: nextReferenceStatus(reference.status) }), method: "PATCH" },
  );
}
