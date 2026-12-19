import { beforeEach, describe, expect, it, vi } from "vitest";

import AdminConsultationsPage from "./consultations/page";
import AdminHourMovementsPage from "./hours/movements/page";
import AdminHoursPage from "./hours/page";
import AdminOverviewPage from "./page";
import AdminReportsPage from "./reports/page";
import AdminSchedulesPage from "./schedules/page";
import AdminSettingsPage from "./settings/page";
import AdminTutorsPage from "./tutors/page";
import AdminTutorSubjectsPage from "./tutors/subjects/page";

const mocks = vi.hoisted(() => ({
  findAuthorizedUserById: vi.fn(),
  getDatabase: vi.fn(),
  getSession: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.mock("@/auth/index", () => ({
  getAuth: () => ({ api: { getSession: mocks.getSession } }),
}));
vi.mock("@/auth/policy", () => ({
  findAuthorizedUserById: mocks.findAuthorizedUserById,
}));
vi.mock("@/db/client", () => ({ getDatabase: mocks.getDatabase }));

const database = {};
const tutor = {
  id: "tutor-user",
  name: "Tutor",
  email: "tutor@example.test",
  role: "TUTOR",
  enabled: true,
};

describe.each([
  ["/admin", AdminOverviewPage],
  ["/admin/consultations", () => AdminConsultationsPage({})],
  ["/admin/hours", AdminHoursPage],
  ["/admin/hours/movements", () => AdminHourMovementsPage({ searchParams: Promise.resolve({}) })],
  ["/admin/reports", () => AdminReportsPage({})],
  ["/admin/schedules", () => AdminSchedulesPage({})],
  ["/admin/settings", AdminSettingsPage],
  ["/admin/tutors", () => AdminTutorsPage({})],
  ["/admin/tutors/subjects", AdminTutorSubjectsPage],
] as const)("%s page authorization", (_path, loadPage) => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getDatabase.mockReturnValue(database);
  });

  it("redirects a request without a session before accessing the database", async () => {
    mocks.getSession.mockResolvedValue(null);

    await expect(loadPage()).rejects.toThrow("redirect:/login");
    expect(mocks.getDatabase).not.toHaveBeenCalled();
  });

  it("redirects a Tutor after reading their identity and before loading Admin data", async () => {
    mocks.getSession.mockResolvedValue({ user: { id: tutor.id } });
    mocks.findAuthorizedUserById.mockResolvedValue(tutor);

    await expect(loadPage()).rejects.toThrow("redirect:/forbidden");
    expect(mocks.findAuthorizedUserById).toHaveBeenCalledExactlyOnceWith(database, tutor.id);
    expect(mocks.getDatabase).toHaveBeenCalledTimes(1);
  });
});
