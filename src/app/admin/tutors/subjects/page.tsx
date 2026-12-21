import type { Metadata } from "next";

import { requireRole } from "@/auth/authorization";
import { getDatabase } from "@/db/client";
import { SubjectCoverageScreen, type SubjectCatalog } from "@/features/tutors/subject-coverage-screen";
import type { SafeSubjectCoverageResult } from "@/features/tutors/tutor-service";
import { listSubjectCoverage } from "@/features/tutors/tutor-service";

export const metadata: Metadata = {
  title: "Materias | SGTA",
  description: "Tutores disponibles por materia.",
};

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const emptyCoverage: SafeSubjectCoverageResult = { subjects: [] };

function readCatalog(value: string | string[] | undefined): SubjectCatalog | null {
  const catalog = Array.isArray(value) ? value[0] : value;
  return catalog === "careers" || catalog === "subjects" ? catalog : null;
}

export default async function AdminTutorSubjectsPage({ searchParams }: {
  searchParams?: Promise<{ manage?: string | string[] }>;
}) {
  await requireRole("ADMIN");

  const initialCatalog = readCatalog(((await searchParams) ?? {}).manage);

  let coverage = emptyCoverage;
  let loadError: string | undefined;

  try {
    coverage = await listSubjectCoverage(getDatabase());
  } catch {
    loadError = "Reintentar para volver a consultar las materias.";
  }

  return (
    <SubjectCoverageScreen
      data={coverage}
      errorMessage={loadError}
      initialCatalog={initialCatalog}
      state={loadError === undefined ? undefined : "error"}
    />
  );
}
