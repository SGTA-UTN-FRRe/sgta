import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET as getAdminTutorDetail, PATCH as patchAdminTutorDetail } from "@/app/api/admin/tutors/[tutorId]/route";
import { PATCH as patchAdminTutorStatus } from "@/app/api/admin/tutors/[tutorId]/status/route";
import {
  GET as getAdminTutorCollection,
  POST as postAdminTutorCollection,
} from "@/app/api/admin/tutors/route";
import { GET as getAdminTutorSubjects } from "@/app/api/admin/tutors/subjects/route";
import AdminLayout from "@/app/admin/layout";
import { GET as getAdminCareerDetail, PATCH as patchAdminCareerDetail } from "@/app/api/admin/settings/careers/[careerId]/route";
import { PATCH as patchAdminCareerStatus } from "@/app/api/admin/settings/careers/[careerId]/status/route";
import { GET as getAdminCareers, POST as postAdminCareers } from "@/app/api/admin/settings/careers/route";
import { GET as getAdminScholarshipDetail, PATCH as patchAdminScholarshipDetail } from "@/app/api/admin/settings/scholarship-references/[scholarshipReferenceId]/route";
import { PATCH as patchAdminScholarshipStatus } from "@/app/api/admin/settings/scholarship-references/[scholarshipReferenceId]/status/route";
import { GET as getAdminScholarships, POST as postAdminScholarships } from "@/app/api/admin/settings/scholarship-references/route";
import { GET as getAdminSubjectDetail, PATCH as patchAdminSubjectDetail } from "@/app/api/admin/settings/subjects/[subjectId]/route";
import { PATCH as patchAdminSubjectStatus } from "@/app/api/admin/settings/subjects/[subjectId]/status/route";
import { GET as getAdminSubjects, POST as postAdminSubjects } from "@/app/api/admin/settings/subjects/route";
import { listAuditEvents } from "@/db/audit-core";
import {
  administrativeCycle,
  auditEvent,
  career,
  tutor,
  tutorCycleMembership,
  tutorSubject,
  user,
} from "@/db/schema";
import {
  closeAdministrativeCycle,
  createAdministrativeCycle,
} from "@/features/cycles/cycle-service";
import {
  createCareer,
  createScholarshipReference,
  createSubject,
  createTutor,
  getActiveCatalogOptions,
  getTutorDetail,
  listSubjectCoverage,
  listTutors,
  TUTOR_ERROR_CODES,
  transitionCareerStatus,
  transitionScholarshipReferenceStatus,
  transitionSubjectStatus,
  transitionTutorStatus,
  updateCareer,
  updateScholarshipReference,
  updateTutor,
} from "@/features/tutors/tutor-service";
import { getScheduleWorkspace } from "@/features/schedules/schedule-service";
import { provisionUser } from "@/auth/provisioning";

import { authMocks, resetAuthMocks } from "./auth-mocks";
import { makeJsonRequest, resetDatabase, seedIdentities } from "./fixtures";
import { getIntegrationDatabase } from "./setup";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", async () => ({
  headers: (await import("./auth-mocks")).authMocks.headers,
}));
vi.mock("next/navigation", async () => ({
  redirect: (await import("./auth-mocks")).authMocks.redirect,
}));
vi.mock("@/auth/index", async () => ({
  getAuth: (await import("./auth-mocks")).authMocks.getAuth,
}));
vi.mock("@/db/client", async () => ({
  getDatabase: (await import("./auth-mocks")).authMocks.getDatabase,
}));
// Node layout checks exercise server authorization; browser rendering has separate coverage.
vi.mock("@/shared/components/app-shell", () => ({ AppShell: () => null }));

beforeEach(async () => {
  await resetDatabase();
  resetAuthMocks();
});

describe("tutors and academic catalogs integration", () => {
  it("allocates least-used active career colors, preserves explicit choices, and audits color edits", async () => {
    const database = getIntegrationDatabase();
    const { admin } = await seedIdentities();
    const context = { actorId: admin.id };
    const blue = await createCareer(database, { name: "First Career" }, context);
    expect(blue.color).toBe("BLUE");
    const inactive = await createCareer(database, { name: "Inactive Career", color: "EMERALD" }, context);
    await transitionCareerStatus(database, inactive.id, { status: "INACTIVE" }, context);
    const emerald = await createCareer(database, { name: "Second Career" }, context);
    expect(emerald.color).toBe("EMERALD");
    const chosen = await createCareer(database, { name: "Chosen Career", color: "GRAPHITE" }, context);
    expect(chosen.color).toBe("GRAPHITE");
    const changed = await updateCareer(database, blue.id, { color: "MAGENTA" }, context);
    expect(changed).toMatchObject({ name: blue.name, color: "MAGENTA" });
    const renamed = await updateCareer(database, blue.id, { name: "Renamed Career" }, context);
    expect(renamed).toMatchObject({ color: "MAGENTA" });
    await updateCareer(database, blue.id, { name: "Renamed Career", color: "MAGENTA" }, context);
    const audits = await database.select().from(auditEvent).where(and(eq(auditEvent.entityId, blue.id), eq(auditEvent.action, "career.updated")));
    expect(audits).toEqual(expect.arrayContaining([
      expect.objectContaining({ metadata: { changedFields: ["color"], previousColor: "BLUE", color: "MAGENTA" } }),
      expect.objectContaining({ metadata: { changedFields: ["name"] } }),
      expect.objectContaining({ metadata: { changedFields: [] } }),
    ]));
    const cycle = await createAdministrativeCycle(database, { name: "Color Cycle", startDate: "2027-01-01", endDate: "2027-12-31" }, context);
    const tutorRecord = await createTutor(database, { firstName: "Synthetic", primaryCareerId: blue.id, cycleId: cycle.id }, context);
    expect((await getScheduleWorkspace(database, {}, context)).eligibleTutors).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: tutorRecord.id, careerName: renamed.name, careerColor: "MAGENTA" }),
    ]));
  });

  it("rejects invalid career colors on both Admin mutation routes without persisting changes", async () => {
    const database = getIntegrationDatabase();
    const { admin } = await seedIdentities();
    authMocks.getSession.mockResolvedValue({ user: { id: admin.id } });
    const existing = await createCareer(database, { name: "API Career", color: "CYAN" }, { actorId: admin.id });
    const responses = [
      await postAdminCareers(makeJsonRequest("http://localhost/api/admin/settings/careers", "POST", { name: "Invalid Career", color: "ORANGE" })),
      await patchAdminCareerDetail(makeJsonRequest("http://localhost/api/admin/settings/careers/detail", "PATCH", { color: "ORANGE" }), { params: Promise.resolve({ careerId: existing.id }) }),
    ];
    for (const response of responses) {
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: "invalid_request", issues: [expect.objectContaining({ path: ["color"] })] });
    }
    expect(await database.select({ name: career.name, color: career.color }).from(career)).toEqual([{ name: "API Career", color: "CYAN" }]);
  });

  it("runs tutor mutations transactionally and derives current coverage from canonical rows", async () => {
    const database = getIntegrationDatabase();
    const { admin } = await seedIdentities();
    const auditContext = { actorId: admin.id, requestId: "tutor-service-test" };

    const createdCareer = await createCareer(
      database,
      { name: "Computer Science" },
      auditContext,
    );
    const secondaryCareer = await createCareer(
      database,
      { name: "Business" },
      auditContext,
    );
    const firstSubject = await createSubject(
      database,
      { name: "Algorithms", careerId: createdCareer.id },
      auditContext,
    );
    const secondSubject = await createSubject(
      database,
      { name: "Data Structures", careerId: createdCareer.id },
      auditContext,
    );
    const secondarySubject = await createSubject(
      database,
      { name: "Accounting", careerId: secondaryCareer.id },
      auditContext,
    );
    const scholarship = await createScholarshipReference(
      database,
      {
        type: "Institutional Scholarship",
        knownRequiredHours: 120,
        notes: "Reference only",
      },
      auditContext,
    );
    await expect(
      updateScholarshipReference(
        database,
        scholarship.id,
        { knownRequiredHours: 144, notes: "Updated reference" },
        auditContext,
      ),
    ).resolves.toMatchObject({
      id: scholarship.id,
      knownRequiredHours: 144,
      notes: "Updated reference",
    });
    const openCycle = await createAdministrativeCycle(
      database,
      {
        name: "2027",
        startDate: "2027-01-01",
        endDate: "2027-12-31",
      },
      auditContext,
    );
    const [closedCycle] = await database
      .insert(administrativeCycle)
      .values({
        name: "2026",
        startDate: "2026-01-01",
        endDate: "2026-12-31",
        status: "CLOSED",
      })
      .returning({ id: administrativeCycle.id });

    const createdTutor = await createTutor(
      database,
      {
        firstName: " Ada ",
        lastName: " Lovelace ",
        preferredDisplayName: "Ada",
        institutionalIdentifier: "LEG-001",
        primaryCareerId: createdCareer.id,
        subjectIds: [firstSubject.id],
        cycleId: openCycle.id,
        scholarshipReferenceId: scholarship.id,
      },
      auditContext,
    );

    await expect(
      createTutor(
        database,
        {
          firstName: "Grace",
          lastName: "Hopper",
          institutionalIdentifier: " leg-001 ",
          primaryCareerId: createdCareer.id,
          cycleId: openCycle.id,
        },
        auditContext,
      ),
    ).rejects.toMatchObject({
      code: TUTOR_ERROR_CODES.duplicateInstitutionalIdentifier,
    });

    await database.insert(tutorCycleMembership).values({
      tutorId: createdTutor.id,
      cycleId: closedCycle!.id,
    });

    expect(createdTutor).toMatchObject({
      formalName: "Lovelace, Ada",
      currentCycle: { id: openCycle.id, name: "2027", status: "OPEN" },
      currentCycleLabel: "2027",
      scholarshipReference: { id: scholarship.id, type: "Institutional Scholarship" },
      subjects: [{ id: firstSubject.id, careerId: createdCareer.id }],
      memberships: [{ cycle: { id: openCycle.id } }],
    });

    const updatedTutor = await updateTutor(
      database,
      createdTutor.id,
      {
        subjectIds: [secondSubject.id],
        cycleId: openCycle.id,
        scholarshipReferenceId: null,
      },
      auditContext,
    );

    expect(updatedTutor).toMatchObject({
      scholarshipReference: null,
      subjects: [{ id: secondSubject.id }],
    });
    expect(updatedTutor.memberships.map((membership) => membership.cycle.id)).toEqual([
      openCycle.id,
      closedCycle!.id,
    ]);
    expect(
      updatedTutor.memberships.find(
        (membership) => membership.cycle.id === closedCycle!.id,
      ),
    ).toMatchObject({ cycle: { status: "CLOSED" }, scholarshipReference: null });

    await expect(
      createTutor(
        database,
        {
          firstName: "Grace",
          lastName: "Hopper",
          primaryCareerId: createdCareer.id,
          subjectIds: [secondarySubject.id],
          cycleId: openCycle.id,
        },
        auditContext,
      ),
    ).rejects.toMatchObject({ code: TUTOR_ERROR_CODES.careerSubjectMismatch });
    await expect(
      createTutor(
        database,
        {
          firstName: "Katherine",
          lastName: "Johnson",
          primaryCareerId: createdCareer.id,
          cycleId: closedCycle!.id,
        },
        auditContext,
      ),
    ).rejects.toMatchObject({ code: TUTOR_ERROR_CODES.cycleNotOpen });

    const tutorList = await listTutors(database, {
      search: "ada",
      status: "ACTIVE",
      limit: 25,
      offset: 0,
    });
    expect(tutorList).toHaveLength(1);
    expect(tutorList[0]).toMatchObject({
      id: createdTutor.id,
      formalName: "Lovelace, Ada",
      subjectCount: 1,
      currentCycleLabel: "2027",
    });

    const catalogOptions = await getActiveCatalogOptions(database);
    expect(catalogOptions).toMatchObject({
      currentCycle: { id: openCycle.id },
      careers: expect.arrayContaining([
        expect.objectContaining({ id: createdCareer.id, status: "ACTIVE" }),
      ]),
      scholarshipReferences: expect.arrayContaining([
        expect.objectContaining({ id: scholarship.id, status: "ACTIVE" }),
      ]),
    });

    const activeCoverage = await listSubjectCoverage(database);
    expect(activeCoverage).toMatchObject({
      currentCycle: { id: openCycle.id },
      subjects: [
        {
          subject: { id: secondSubject.id, name: "Data Structures" },
          tutors: [{ id: createdTutor.id, formalName: "Lovelace, Ada" }],
        },
      ],
    });
    expect(activeCoverage).not.toHaveProperty("plannedHours");
    expect(activeCoverage.subjects[0]?.tutors[0]).not.toHaveProperty("plannedHours");

    const inactiveTutor = await transitionTutorStatus(
      database,
      createdTutor.id,
      { status: "INACTIVE" },
      auditContext,
    );
    expect(inactiveTutor.status).toBe("INACTIVE");
    await expect(
      transitionTutorStatus(
        database,
        createdTutor.id,
        { status: "INACTIVE" },
        auditContext,
      ),
    ).rejects.toMatchObject({ code: TUTOR_ERROR_CODES.statusAlreadySet });
    await expect(listSubjectCoverage(database)).resolves.toMatchObject({
      currentCycle: { id: openCycle.id },
      subjects: [],
    });

    const reactivatedTutor = await transitionTutorStatus(
      database,
      createdTutor.id,
      { status: "ACTIVE" },
      auditContext,
    );
    expect(reactivatedTutor.status).toBe("ACTIVE");
    const reactivatedCoverage = await listSubjectCoverage(database);
    expect(reactivatedCoverage.subjects).toHaveLength(1);
    expect(reactivatedCoverage.subjects[0]?.subject.id).toBe(secondSubject.id);
    expect(reactivatedCoverage.subjects[0]?.tutors).toEqual([
      expect.objectContaining({ id: createdTutor.id }),
    ]);

    const inactiveSubjectRecord = await transitionSubjectStatus(
      database,
      secondSubject.id,
      { status: "INACTIVE" },
      auditContext,
    );
    expect(inactiveSubjectRecord.status).toBe("INACTIVE");
    await expect(
      database
        .select({ subjectId: tutorSubject.subjectId })
        .from(tutorSubject)
        .where(eq(tutorSubject.subjectId, secondSubject.id)),
    ).resolves.toEqual([{ subjectId: secondSubject.id }]);
    await expect(
      createTutor(
        database,
        {
          firstName: "Katherine",
          lastName: "Johnson",
          primaryCareerId: createdCareer.id,
          subjectIds: [secondSubject.id],
          cycleId: openCycle.id,
        },
        auditContext,
      ),
    ).rejects.toMatchObject({ code: TUTOR_ERROR_CODES.inactiveSubject });
    await expect(
      transitionSubjectStatus(
        database,
        secondSubject.id,
        { status: "ACTIVE" },
        auditContext,
      ),
    ).resolves.toMatchObject({ id: secondSubject.id, status: "ACTIVE" });

    await transitionCareerStatus(
      database,
      secondaryCareer.id,
      { status: "INACTIVE" },
      auditContext,
    );
    await expect(
      createSubject(
        database,
        { name: "Inactive Career Subject", careerId: secondaryCareer.id },
        auditContext,
      ),
    ).rejects.toMatchObject({ code: TUTOR_ERROR_CODES.inactiveCareer });
    await expect(
      transitionCareerStatus(
        database,
        secondaryCareer.id,
        { status: "ACTIVE" },
        auditContext,
      ),
    ).resolves.toMatchObject({ id: secondaryCareer.id, status: "ACTIVE" });

    await transitionScholarshipReferenceStatus(
      database,
      scholarship.id,
      { status: "INACTIVE" },
      auditContext,
    );
    await expect(
      createTutor(
        database,
        {
          firstName: "Katherine",
          lastName: "Johnson",
          primaryCareerId: createdCareer.id,
          cycleId: openCycle.id,
          scholarshipReferenceId: scholarship.id,
        },
        auditContext,
      ),
    ).rejects.toMatchObject({
      code: TUTOR_ERROR_CODES.inactiveScholarshipReference,
    });
    await expect(
      transitionScholarshipReferenceStatus(
        database,
        scholarship.id,
        { status: "ACTIVE" },
        auditContext,
      ),
    ).resolves.toMatchObject({
      id: scholarship.id,
      status: "ACTIVE",
    });

    const tutorEvents = (await listAuditEvents(database, 100)).filter(
      (event) => event.entityId === createdTutor.id,
    );
    expect(tutorEvents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          actorId: admin.id,
          action: "tutor.created",
          entityType: "tutor",
          metadata: expect.objectContaining({
            primaryCareerId: createdCareer.id,
            cycleId: openCycle.id,
            subjectIds: [firstSubject.id],
          }),
        }),
        expect.objectContaining({
          action: "tutor.updated",
          metadata: expect.objectContaining({
            addedSubjectIds: [secondSubject.id],
            removedSubjectIds: [firstSubject.id],
            cycleId: openCycle.id,
            scholarshipReferenceId: null,
          }),
        }),
        expect.objectContaining({
          action: "tutor.status_changed",
          metadata: { previousStatus: "ACTIVE", status: "INACTIVE" },
        }),
      ]),
    );
    expect(JSON.stringify(tutorEvents)).not.toContain("password");
    expect(JSON.stringify(tutorEvents)).not.toContain("token");

    await closeAdministrativeCycle(database, openCycle.id, auditContext);
    await expect(listSubjectCoverage(database)).resolves.toEqual({
      currentCycle: null,
      subjects: [],
    });
  });

  it("enforces one-to-one Tutor account ownership without deleting Tutor history", async () => {
    const database = getIntegrationDatabase();
    const { admin, tutor: tutorIdentity, disabled } = await seedIdentities();
    const { user: replacementIdentity } = await provisionUser(
      database,
      {
        email: "replacement.integration@example.test",
        name: "Replacement Tutor",
        role: "TUTOR",
        enabled: true,
      },
      { actorId: admin.id, source: "admin" },
    );
    const careerRecord = await createCareer(
      database,
      { name: "Account Ownership Engineering" },
      { actorId: admin.id },
    );
    const cycle = await createAdministrativeCycle(
      database,
      {
        name: "Account Ownership Cycle 2027",
        startDate: "2027-01-01",
        endDate: "2027-12-31",
      },
      { actorId: admin.id },
    );
    const auditContext = { actorId: admin.id, requestId: "account-ownership-test" };

    const linkedTutor = await createTutor(
      database,
      {
        firstName: "Ada",
        lastName: "Lovelace",
        primaryCareerId: careerRecord.id,
        cycleId: cycle.id,
        applicationEmail: ` ${tutorIdentity.email.toUpperCase()} `,
      },
      auditContext,
    );

    expect(linkedTutor.applicationAccount).toEqual({
      email: tutorIdentity.email,
      enabled: true,
    });
    await expect(
      database
        .select({ applicationUserId: tutor.applicationUserId })
        .from(tutor)
        .where(eq(tutor.id, linkedTutor.id)),
    ).resolves.toEqual([{ applicationUserId: tutorIdentity.id }]);

    await expect(
      createTutor(
        database,
        {
          firstName: "Grace",
          lastName: "Hopper",
          primaryCareerId: careerRecord.id,
          cycleId: cycle.id,
          applicationEmail: tutorIdentity.email,
        },
        auditContext,
      ),
    ).rejects.toMatchObject({
      code: TUTOR_ERROR_CODES.applicationAccountAlreadyLinked,
    });
    await expect(
      database.insert(tutor).values({
        firstName: "Invalid",
        lastName: "Foreign Key",
        primaryCareerId: careerRecord.id,
        applicationUserId: "missing-application-user",
      }),
    ).rejects.toMatchObject({ cause: { code: "23503" } });
    await expect(
      database.insert(tutor).values({
        firstName: "Duplicate",
        lastName: "Application Account",
        primaryCareerId: careerRecord.id,
        applicationUserId: tutorIdentity.id,
      }),
    ).rejects.toMatchObject({ cause: { code: "23505" } });

    await expect(
      updateTutor(
        database,
        linkedTutor.id,
        { applicationEmail: "unknown.integration@example.test" },
        auditContext,
      ),
    ).rejects.toMatchObject({ code: TUTOR_ERROR_CODES.applicationAccountNotFound });
    await expect(
      updateTutor(
        database,
        linkedTutor.id,
        { applicationEmail: admin.email },
        auditContext,
      ),
    ).rejects.toMatchObject({ code: TUTOR_ERROR_CODES.applicationAccountNotTutor });
    await expect(
      updateTutor(
        database,
        linkedTutor.id,
        { applicationEmail: disabled.email },
        auditContext,
      ),
    ).rejects.toMatchObject({ code: TUTOR_ERROR_CODES.applicationAccountDisabled });

    await database.delete(user).where(eq(user.id, tutorIdentity.id));

    await expect(getTutorDetail(database, linkedTutor.id)).resolves.toMatchObject({
      id: linkedTutor.id,
      applicationAccount: null,
      memberships: [{ cycle: { id: cycle.id } }],
    });

    authMocks.getSession.mockResolvedValue(null);
    const unauthorizedLink = await patchAdminTutorDetail(
      makeJsonRequest(
        `http://localhost/api/admin/tutors/${linkedTutor.id}`,
        "PATCH",
        { applicationEmail: replacementIdentity.email },
      ),
      { params: Promise.resolve({ tutorId: linkedTutor.id }) },
    );
    expect(unauthorizedLink.status).toBe(401);

    authMocks.getSession.mockResolvedValue({
      user: { id: replacementIdentity.id, role: "TUTOR" },
    });
    const forbiddenLink = await patchAdminTutorDetail(
      makeJsonRequest(
        `http://localhost/api/admin/tutors/${linkedTutor.id}`,
        "PATCH",
        { applicationEmail: replacementIdentity.email },
      ),
      { params: Promise.resolve({ tutorId: linkedTutor.id }) },
    );
    expect(forbiddenLink.status).toBe(403);

    authMocks.getSession.mockResolvedValue({
      user: { id: admin.id, role: "ADMIN" },
    });
    const authorizedLink = await patchAdminTutorDetail(
      makeJsonRequest(
        `http://localhost/api/admin/tutors/${linkedTutor.id}`,
        "PATCH",
        { applicationEmail: ` ${replacementIdentity.email.toUpperCase()} ` },
      ),
      { params: Promise.resolve({ tutorId: linkedTutor.id }) },
    );
    expect(authorizedLink.status).toBe(200);
    await expect(authorizedLink.json()).resolves.toMatchObject({
      tutor: {
        id: linkedTutor.id,
        applicationAccount: {
          email: replacementIdentity.email,
          enabled: true,
        },
      },
    });

    const clearedTutor = await updateTutor(
      database,
      linkedTutor.id,
      { applicationEmail: null },
      auditContext,
    );
    expect(clearedTutor.applicationAccount).toBeNull();
    await expect(
      database
        .select({ applicationUserId: tutor.applicationUserId })
        .from(tutor)
        .where(eq(tutor.id, linkedTutor.id)),
    ).resolves.toEqual([{ applicationUserId: null }]);
    await expect(
      database
        .select({ tutorId: tutorCycleMembership.tutorId })
        .from(tutorCycleMembership)
        .where(eq(tutorCycleMembership.tutorId, linkedTutor.id)),
    ).resolves.toEqual([{ tutorId: linkedTutor.id }]);

    const accountEvents = (await listAuditEvents(database, 100)).filter(
      (event) => event.entityId === linkedTutor.id,
    );
    expect(accountEvents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          actorId: admin.id,
          action: "tutor.application_account_linked",
          metadata: { applicationUserId: tutorIdentity.id },
        }),
        expect.objectContaining({
          actorId: admin.id,
          action: "tutor.application_account_linked",
          metadata: { applicationUserId: replacementIdentity.id },
        }),
        expect.objectContaining({
          actorId: admin.id,
          action: "tutor.application_account_unlinked",
          metadata: { applicationUserId: replacementIdentity.id },
        }),
      ]),
    );
    expect(JSON.stringify(accountEvents)).not.toContain(tutorIdentity.email);
    expect(JSON.stringify(accountEvents)).not.toContain(replacementIdentity.email);
    expect(JSON.stringify(accountEvents)).not.toContain("token");
    expect(JSON.stringify(accountEvents)).not.toContain("password");
  });

  it("rolls back a tutor write when its audit event cannot be recorded", async () => {
    const database = getIntegrationDatabase();
    const { admin } = await seedIdentities();
    const careerRecord = await createCareer(
      database,
      { name: "Computer Science" },
      { actorId: admin.id },
    );
    const cycle = await createAdministrativeCycle(
      database,
      {
        name: "2027",
        startDate: "2027-01-01",
        endDate: "2027-12-31",
      },
      { actorId: admin.id },
    );

    await expect(
      createTutor(
        database,
        {
          firstName: "Grace",
          lastName: "Hopper",
          institutionalIdentifier: "LEG-ROLLBACK",
          primaryCareerId: careerRecord.id,
          cycleId: cycle.id,
        },
        { actorId: admin.id, requestId: "x".repeat(256) },
      ),
    ).rejects.toMatchObject({ code: TUTOR_ERROR_CODES.transactionFailed });

    await expect(
      database
        .select({ id: tutor.id })
        .from(tutor)
        .where(eq(tutor.institutionalIdentifier, "LEG-ROLLBACK")),
    ).resolves.toEqual([]);
    await expect(
      database
        .select({ id: auditEvent.id })
        .from(auditEvent)
        .where(eq(auditEvent.entityType, "tutor")),
    ).resolves.toEqual([]);
  });

  it("enforces Admin authorization on tutor and catalog route handlers", async () => {
    const { admin, tutor } = await seedIdentities();

    authMocks.getSession.mockResolvedValue(null);
    const unauthenticatedResponse = await getAdminTutorCollection(
      new Request("http://localhost/api/admin/tutors"),
    );
    expect(unauthenticatedResponse.status).toBe(401);

    authMocks.getSession.mockResolvedValue({
      user: { id: tutor.id, role: "ADMIN" },
    });
    const tutorListResponse = await getAdminTutorCollection(
      new Request("http://localhost/api/admin/tutors"),
    );
    const tutorReferenceMutationResponse = await postAdminCareers(
      new Request("http://localhost/api/admin/settings/careers", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Denied Career" }),
      }),
    );
    expect(tutorListResponse.status).toBe(403);
    expect(tutorReferenceMutationResponse.status).toBe(403);

    authMocks.getSession.mockResolvedValue({
      user: { id: admin.id, role: "TUTOR" },
    });
    const adminListResponse = await getAdminTutorCollection(
      new Request("http://localhost/api/admin/tutors"),
    );
    const adminReferenceMutationResponse = await postAdminCareers(
      new Request("http://localhost/api/admin/settings/careers", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Integration Career" }),
      }),
    );
    expect(adminListResponse.status).toBe(200);
    expect(adminReferenceMutationResponse.status).toBe(201);
  });

  it("protects every tutor and academic API boundary and the Admin page shell", async () => {
    const { admin, tutor } = await seedIdentities();
    const routeId = "77777777-7777-4777-8777-777777777777";
    const routeContext = {
      params: Promise.resolve({ tutorId: routeId }),
    };
    const careerContext = {
      params: Promise.resolve({ careerId: routeId }),
    };
    const subjectContext = {
      params: Promise.resolve({ subjectId: routeId }),
    };
    const scholarshipContext = {
      params: Promise.resolve({ scholarshipReferenceId: routeId }),
    };
    const apiBoundaries = [
      {
        name: "tutor collection GET",
        invoke: () =>
          getAdminTutorCollection(
            makeJsonRequest("http://localhost/api/admin/tutors"),
          ),
      },
      {
        name: "tutor collection POST",
        invoke: () =>
          postAdminTutorCollection(
            makeJsonRequest("http://localhost/api/admin/tutors", "POST", {}),
          ),
      },
      {
        name: "tutor detail GET",
        invoke: () =>
          getAdminTutorDetail(
            makeJsonRequest("http://localhost/api/admin/tutors/detail"),
            routeContext,
          ),
      },
      {
        name: "tutor detail PATCH",
        invoke: () =>
          patchAdminTutorDetail(
            makeJsonRequest("http://localhost/api/admin/tutors/detail", "PATCH", {}),
            routeContext,
          ),
      },
      {
        name: "tutor status PATCH",
        invoke: () =>
          patchAdminTutorStatus(
            makeJsonRequest("http://localhost/api/admin/tutors/status", "PATCH", {}),
            routeContext,
          ),
      },
      {
        name: "subject coverage GET",
        invoke: () => getAdminTutorSubjects(),
      },
      {
        name: "career collection GET",
        invoke: () =>
          getAdminCareers(makeJsonRequest("http://localhost/api/admin/settings/careers")),
      },
      {
        name: "career collection POST",
        invoke: () =>
          postAdminCareers(
            makeJsonRequest("http://localhost/api/admin/settings/careers", "POST", {}),
          ),
      },
      {
        name: "career detail GET",
        invoke: () =>
          getAdminCareerDetail(
            makeJsonRequest("http://localhost/api/admin/settings/careers/detail"),
            careerContext,
          ),
      },
      {
        name: "career detail PATCH",
        invoke: () =>
          patchAdminCareerDetail(
            makeJsonRequest("http://localhost/api/admin/settings/careers/detail", "PATCH", {}),
            careerContext,
          ),
      },
      {
        name: "career status PATCH",
        invoke: () =>
          patchAdminCareerStatus(
            makeJsonRequest("http://localhost/api/admin/settings/careers/status", "PATCH", {}),
            careerContext,
          ),
      },
      {
        name: "subject collection GET",
        invoke: () =>
          getAdminSubjects(makeJsonRequest("http://localhost/api/admin/settings/subjects")),
      },
      {
        name: "subject collection POST",
        invoke: () =>
          postAdminSubjects(
            makeJsonRequest("http://localhost/api/admin/settings/subjects", "POST", {}),
          ),
      },
      {
        name: "subject detail GET",
        invoke: () =>
          getAdminSubjectDetail(
            makeJsonRequest("http://localhost/api/admin/settings/subjects/detail"),
            subjectContext,
          ),
      },
      {
        name: "subject detail PATCH",
        invoke: () =>
          patchAdminSubjectDetail(
            makeJsonRequest("http://localhost/api/admin/settings/subjects/detail", "PATCH", {}),
            subjectContext,
          ),
      },
      {
        name: "subject status PATCH",
        invoke: () =>
          patchAdminSubjectStatus(
            makeJsonRequest("http://localhost/api/admin/settings/subjects/status", "PATCH", {}),
            subjectContext,
          ),
      },
      {
        name: "scholarship collection GET",
        invoke: () =>
          getAdminScholarships(
            makeJsonRequest("http://localhost/api/admin/settings/scholarship-references"),
          ),
      },
      {
        name: "scholarship collection POST",
        invoke: () =>
          postAdminScholarships(
            makeJsonRequest(
              "http://localhost/api/admin/settings/scholarship-references",
              "POST",
              {},
            ),
          ),
      },
      {
        name: "scholarship detail GET",
        invoke: () =>
          getAdminScholarshipDetail(
            makeJsonRequest(
              "http://localhost/api/admin/settings/scholarship-references/detail",
            ),
            scholarshipContext,
          ),
      },
      {
        name: "scholarship detail PATCH",
        invoke: () =>
          patchAdminScholarshipDetail(
            makeJsonRequest(
              "http://localhost/api/admin/settings/scholarship-references/detail",
              "PATCH",
              {},
            ),
            scholarshipContext,
          ),
      },
      {
        name: "scholarship status PATCH",
        invoke: () =>
          patchAdminScholarshipStatus(
            makeJsonRequest(
              "http://localhost/api/admin/settings/scholarship-references/status",
              "PATCH",
              {},
            ),
            scholarshipContext,
          ),
      },
    ];

    authMocks.getSession.mockResolvedValue({
      user: { id: tutor.id, role: "ADMIN" },
    });

    for (const boundary of apiBoundaries) {
      await expect(boundary.invoke(), boundary.name).resolves.toMatchObject({
        status: 403,
      });
    }

    await expect(AdminLayout({ children: null })).rejects.toThrow(
      "redirect:/forbidden",
    );

    authMocks.getSession.mockResolvedValue({
      user: { id: admin.id, role: "TUTOR" },
    });

    for (const boundary of apiBoundaries) {
      const response = await boundary.invoke();
      expect(response.status, boundary.name).not.toBe(401);
      expect(response.status, boundary.name).not.toBe(403);
    }

    await expect(AdminLayout({ children: null })).resolves.toBeDefined();
  });
});
