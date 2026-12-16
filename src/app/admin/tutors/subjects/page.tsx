import type { Metadata } from "next";

import { requireRole } from "@/auth/authorization";
import { getDatabase } from "@/db/client";
import { SubjectCoverageScreen } from "@/features/tutors/subject-coverage-screen";
import type { SafeSubjectCoverageResult } from "@/features/tutors/tutor-service";
import { listSubjectCoverage } from "@/features/tutors/tutor-service";

export const metadata: Metadata = {
  title: "Materias | SGTA",
  description: "Tutores disponibles por materia.",
};

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const emptyCoverage: SafeSubjectCoverageResult = {
  currentCycle: null,
  subjects: [],
};

export default async function AdminTutorSubjectsPage() {
  await requireRole("ADMIN");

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
      state={loadError === undefined ? undefined : "error"}
    />
  );
}
