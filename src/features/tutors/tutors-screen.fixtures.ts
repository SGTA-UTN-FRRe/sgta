import { formatTutorName } from "@/shared/tutor-name";
import type { TutorsCatalogOptions, TutorsScreenData } from "./tutor-screen-types";

const utnScholarship = {
  id: "77777777-7777-4777-8777-777777777777",
  type: "Beca UTN",
  knownRequiredHours: null,
  notes: null,
  status: "ACTIVE" as const,
};

const tutoringScholarship = {
  id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  type: "Beca de tutoría",
  knownRequiredHours: 120,
  notes: null,
  status: "ACTIVE" as const,
};

const systemsCareer = {
  color: "BLUE" as const,
  id: "22222222-2222-4222-8222-222222222222",
  name: "Ingeniería en Sistemas de Información",
  status: "ACTIVE" as const,
};

const mechanicsCareer = {
  color: "BLUE" as const,
  id: "55555555-5555-4555-8555-555555555555",
  name: "Ingeniería Electromecánica",
  status: "ACTIVE" as const,
};

const chemistryCareer = {
  color: "BLUE" as const,
  id: "66666666-6666-4666-8666-666666666666",
  name: "Ingeniería Química",
  status: "ACTIVE" as const,
};

function createTutor(
  input: {
    id: string;
    firstName: string;
    lastName: string | null;
    institutionalIdentifier: string | null;
    career: {
      color: import("@/shared/career-color").CareerColor;
      id: string;
      name: string;
      status: "ACTIVE" | "INACTIVE";
    };
    status: "ACTIVE" | "INACTIVE";
    subjectCount: number;
    weeklyRequiredMinutes?: number;
    scholarshipReferences?: (typeof utnScholarship | typeof tutoringScholarship)[];
  },
) {
  return {
    id: input.id,
    formalName: formatTutorName(input),
    firstName: input.firstName,
    lastName: input.lastName,
    preferredDisplayName: null,
    institutionalIdentifier: input.institutionalIdentifier,
    primaryCareer: input.career,
    scholarshipReferences: input.scholarshipReferences ?? [],
    subjectCount: input.subjectCount,
    weeklyRequiredMinutes: input.weeklyRequiredMinutes ?? null,
    status: input.status,
    createdAt: "2026-09-17T00:00:00.000Z",
    updatedAt: "2026-09-17T00:00:00.000Z",
  };
}

export const tutorsScreenData = {
  description: "Gestionar perfiles, carrera, materias y estado.",
  searchPlaceholder: "Buscar tutor",
  careerFilterLabel: "Carrera",
  statusFilterLabel: "Estado",
  rows: [
    createTutor({
      id: "11111111-1111-4111-8111-111111111111",
      firstName: "Marina",
      lastName: "Benítez",
      institutionalIdentifier: "LEG-001",
      career: systemsCareer,
      status: "ACTIVE",
      subjectCount: 4,
      weeklyRequiredMinutes: 450,
      scholarshipReferences: [tutoringScholarship, utnScholarship],
    }),
    createTutor({
      id: "88888888-8888-4888-8888-888888888888",
      firstName: "Tomás",
      lastName: "Acosta",
      institutionalIdentifier: "LEG-002",
      career: mechanicsCareer,
      status: "ACTIVE",
      subjectCount: 3,
      scholarshipReferences: [tutoringScholarship],
    }),
    createTutor({
      id: "99999999-9999-4999-8999-999999999999",
      firstName: "Lucía",
      lastName: "Funes",
      institutionalIdentifier: "LEG-003",
      career: chemistryCareer,
      status: "ACTIVE",
      subjectCount: 2,
    }),
    createTutor({
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      firstName: "Diego",
      lastName: null,
      institutionalIdentifier: null,
      career: systemsCareer,
      status: "INACTIVE",
      subjectCount: 0,
      scholarshipReferences: [utnScholarship],
    }),
  ],
  emptyTitle: "Todavía no hay tutores",
  emptyAction: "Agregar tutor",
} satisfies TutorsScreenData;

export const tutorsCatalogOptions = {
  careers: [systemsCareer, mechanicsCareer, chemistryCareer],
  subjects: [
    {
      id: "44444444-4444-4444-8444-444444444444",
      name: "Álgebra",
      careerId: systemsCareer.id,
      careerName: systemsCareer.name,
      status: "ACTIVE" as const,
    },
  ],
  scholarshipReferences: [tutoringScholarship, utnScholarship],
} satisfies TutorsCatalogOptions;

export const tutorsStateFixtures = [
  {
    state: "loading",
    title: "Cargando tutores",
    description: "Estamos preparando la lista de tutores.",
  },
  {
    state: "empty",
    title: "Todavía no hay tutores",
    description: "Agregar el primer tutor para comenzar a organizar la cobertura.",
    actionLabel: "Agregar tutor",
  },
  {
    state: "search-empty",
    title: "No encontramos tutores",
    description: "Probar con otro nombre o limpiar los filtros.",
    actionLabel: "Limpiar filtros",
  },
  {
    state: "error",
    title: "No se pudo cargar la lista",
    description: "Reintentar para volver a consultar los tutores.",
    actionLabel: "Reintentar",
  },
  {
    state: "required-action",
    title: "Completar el catálogo académico",
    description:
      "Es necesario contar con al menos una carrera activa para gestionar tutores.",
    actionLabel: "Configurar carreras",
  },
] as const;
