import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SafeSubjectCoverageResult } from "./tutor-service";
import { SubjectCoverageScreen } from "./subject-coverage-screen";

const coverage: SafeSubjectCoverageResult = {
  subjects: [
    {
      subject: {
        id: "44444444-4444-4444-8444-444444444444",
        name: "Álgebra",
        status: "ACTIVE",
      },
      career: {
        color: "BLUE",
        id: "22222222-2222-4222-8222-222222222222",
        name: "Ingeniería en Sistemas",
        status: "ACTIVE",
      },
      tutors: [
        {
          id: "11111111-1111-4111-8111-111111111111",
          formalName: "Benítez, Marina",
          firstName: "Marina",
          lastName: "Benítez",
          preferredDisplayName: null,
          institutionalIdentifier: null,
          status: "ACTIVE",
        },
        {
          id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          formalName: "Sosa, Diego",
          firstName: "Diego",
          lastName: "Sosa",
          preferredDisplayName: null,
          institutionalIdentifier: null,
          status: "INACTIVE",
        },
      ],
    },
  ],
};

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

describe("SubjectCoverageScreen", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    window.history.replaceState({}, "", "/admin/tutors/subjects");
  });

  it("renders responsive derived coverage with cycle context and historical status", () => {
    render(<SubjectCoverageScreen data={coverage} />);

    expect(document.querySelector('[data-slot="subject-coverage-screen"]')).toHaveAttribute(
      "data-state",
      "default",
    );
    expect(screen.getByRole("heading", { name: "Materias" })).toBeInTheDocument();
    expect(screen.getByText("Tutores disponibles por materia.")).toBeInTheDocument();
    expect(screen.getAllByRole("table")).toHaveLength(1);
    const coverageTable = screen.getByRole("table", { name: "Cobertura de materias" });
    const coverageList = screen.getByRole("list", { name: "Cobertura de materias" });
    expect(within(coverageTable).getAllByText("Álgebra").length).toBeGreaterThan(0);
    expect(within(coverageList).getAllByText("Álgebra").length).toBeGreaterThan(0);
    for (const layout of [coverageTable, coverageList]) {
      expect(
        within(layout).getAllByRole("link", { name: "Ver tutor Benítez, Marina" }).length,
      ).toBeGreaterThan(0);
      expect(within(layout).getAllByText("Inactivo").length).toBeGreaterThan(0);
      expect(within(layout).getAllByText("Relación histórica").length).toBeGreaterThan(0);
      expect(within(layout).getAllByText("Ingeniería en Sistemas").length).toBeGreaterThan(0);
      expect(within(layout).getAllByText("1 tutor activo").length).toBeGreaterThan(0);
      expect(within(layout).getAllByText("+ 1 histórico").length).toBeGreaterThan(0);
    }
    expect(screen.queryByText("Activo")).not.toBeInTheDocument();
    expect(screen.queryByText("Activa")).not.toBeInTheDocument();
    expect(screen.getByText("Solo tutores activos con asignación vigente.")).toBeInTheDocument();
    expect(screen.queryByText("Ciclo vigente")).not.toBeInTheDocument();
    expect(screen.getByText(/No disponibles en esta vista/)).toBeInTheDocument();
    expect(screen.queryByText(/horas planificadas.*0/i)).not.toBeInTheDocument();
    const tutorNavigationLinks = screen.getAllByRole("link", { name: "Ver tutores" });
    expect(tutorNavigationLinks.length).toBeGreaterThan(0);
    tutorNavigationLinks.forEach((link) => {
      expect(link).toHaveAttribute("href", "/admin/tutors");
    });
    screen.getAllByRole("link", { name: "Ver tutor Benítez, Marina" }).forEach((link) => {
      expect(link).toHaveAttribute(
        "href",
        "/admin/tutors?search=Ben%C3%ADtez%2C%20Marina",
      );
    });
  });

  it("supports search-empty recovery without changing the canonical data", async () => {
    const user = userEvent.setup();
    render(<SubjectCoverageScreen data={coverage} />);

    await user.type(
      screen.getByRole("searchbox", { name: "Buscar materia, carrera o tutor" }),
      "Química",
    );

    await waitFor(() => {
      expect(document.querySelector('[data-slot="subject-coverage-screen"]')).toHaveAttribute(
        "data-state",
        "search-empty",
      );
    });
    expect(screen.getByRole("status")).toHaveTextContent("No encontramos cobertura");
    expect(screen.queryByText("Álgebra")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Limpiar filtros" }));

    await waitFor(() => {
      expect(document.querySelector('[data-slot="subject-coverage-screen"]')).toHaveAttribute(
        "data-state",
        "default",
      );
    });
    expect(
      within(screen.getByRole("table", { name: "Cobertura de materias" })).getAllByText("Álgebra").length,
    ).toBeGreaterThan(0);
    expect(
      within(screen.getByRole("list", { name: "Cobertura de materias" })).getAllByText("Álgebra").length,
    ).toBeGreaterThan(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps search in the URL while preserving other parameters and the fragment", async () => {
    const user = userEvent.setup();
    window.history.replaceState(
      {},
      "",
      "/admin/tutors/subjects?cycleId=cycle-2026&view=compact&search=Ben%C3%ADtez#coverage",
    );
    render(<SubjectCoverageScreen data={coverage} />);

    const search = screen.getByRole("searchbox", {
      name: "Buscar materia, carrera o tutor",
    });
    expect(search).toHaveValue("Benítez");
    expect(new URLSearchParams(window.location.search).get("search")).toBe("Benítez");

    await user.clear(search);
    await user.type(search, "Sosa");

    expect(new URLSearchParams(window.location.search).get("search")).toBe("Sosa");
    expect(new URLSearchParams(window.location.search).get("cycleId")).toBe("cycle-2026");
    expect(new URLSearchParams(window.location.search).get("view")).toBe("compact");
    expect(window.location.hash).toBe("#coverage");

    await user.clear(search);

    expect(new URLSearchParams(window.location.search).has("search")).toBe(false);
    expect(new URLSearchParams(window.location.search).get("cycleId")).toBe("cycle-2026");
    expect(window.location.hash).toBe("#coverage");
  });

  it("renders the empty state with navigation to the canonical tutor workflow", () => {
    render(<SubjectCoverageScreen data={{ subjects: [] }} />);

    expect(document.querySelector('[data-slot="subject-coverage-screen"]')).toHaveAttribute(
      "data-state",
      "empty",
    );
    expect(screen.getByRole("status")).toHaveTextContent("Todavía no hay cobertura");
    expect(screen.getByRole("button", { name: "Actualizar" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Configurar/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Gestionar tutores" })).toHaveAttribute(
      "href",
      "/admin/tutors",
    );
  });

  it("shows a loading skeleton and recovers from a server error", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <SubjectCoverageScreen data={coverage} state="loading" key="loading" />,
    );

    expect(screen.getByRole("status", { name: "Cargando cobertura de materias" })).toBeInTheDocument();

    fetchMock.mockResolvedValue(
      Response.json({ error: "internal_server_error" }, { status: 500 }),
    );
    rerender(
      <SubjectCoverageScreen
        data={coverage}
        errorMessage="Reintentar para volver a consultar las materias."
        state="error"
        key="error"
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("No se pudo cargar la cobertura");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Reintentar para volver a consultar las materias.",
    );
    expect(screen.getAllByText(/No se pudo cargar la cobertura/)).toHaveLength(1);

    fetchMock.mockResolvedValueOnce(Response.json({ coverage }));
    await user.click(screen.getByRole("button", { name: "Reintentar" }));

    await waitFor(() => {
      expect(document.querySelector('[data-slot="subject-coverage-screen"]')).toHaveAttribute(
        "data-state",
        "default",
      );
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/admin/tutors/subjects",
      expect.objectContaining({ headers: { accept: "application/json" } }),
    );
  });

  it("remains read-only and exposes no Materias mutation controls", () => {
    render(<SubjectCoverageScreen data={coverage} />);

    expect(screen.queryByRole("button", { name: /agregar materia/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /editar/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /eliminar/i })).not.toBeInTheDocument();
  });

  it("manages Careers and Subjects in sheets and refreshes the coverage after a change", async () => {
    const user = userEvent.setup();
    const career = coverage.subjects[0].career;
    fetchMock.mockImplementation(async (input: string) => {
      if (input === "/api/admin/settings/careers?status=ALL") return Response.json({ careers: [career] });
      if (input === "/api/admin/settings/subjects?status=ALL") return Response.json({ subjects: [] });
      if (input === `/api/admin/settings/careers/${career.id}/status`) {
        return Response.json({ career: { ...career, status: "INACTIVE" } });
      }
      if (input === "/api/admin/tutors/subjects") return Response.json({ coverage: { subjects: [] } });
      throw new Error(`Unexpected request ${input}`);
    });
    render(<SubjectCoverageScreen data={coverage} />);

    const subjectsTrigger = screen.getByRole("button", { name: "Gestionar materias" });
    await user.click(subjectsTrigger);
    expect(await screen.findByRole("dialog", { name: /Materias/ })).toBeInTheDocument();
    expect(await screen.findByText("Todavía no hay materias registradas.")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(subjectsTrigger).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "Gestionar carreras" }));
    const sheet = await screen.findByRole("dialog", { name: /Carreras/ });
    await user.click((await within(sheet).findAllByRole("button", { name: `Inactivar carrera ${career.name}` }))[0]);

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith("/api/admin/tutors/subjects", expect.anything()),
    );
    await user.keyboard("{Escape}");
    expect(await screen.findByText("Todavía no hay cobertura")).toBeInTheDocument();
  });

  it("opens the requested catalog on arrival and removes the parameter on close", async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, "", "/admin/tutors/subjects?manage=careers&search=Alg#lista");
    fetchMock.mockImplementation(async () => Response.json({ careers: [] }));
    render(<SubjectCoverageScreen data={coverage} initialCatalog="careers" />);

    expect(await screen.findByRole("dialog", { name: /Carreras/ })).toBeInTheDocument();
    expect(await screen.findByText("Todavía no hay carreras registradas.")).toBeInTheDocument();
    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(`${window.location.pathname}${window.location.search}${window.location.hash}`).toBe(
      "/admin/tutors/subjects?search=Alg#lista",
    );
    expect(screen.getByRole("heading", { level: 1, name: "Materias" })).toHaveFocus();
  });
});
