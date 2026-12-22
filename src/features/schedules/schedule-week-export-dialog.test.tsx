import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SafeSchedulePlan } from "./schedule-service";
import { ScheduleWeekExportDialog } from "./schedule-week-export-dialog";

const regularPlan: SafeSchedulePlan = {
  createdAt: "2027-01-01T12:00:00.000Z",
  cycleId: null,
  id: "22222222-2222-4222-8222-222222222222",
  kind: "REGULAR",
  name: "Regular 2027",
  status: "ACTIVE",
  updatedAt: "2027-01-01T12:00:00.000Z",
  validFrom: "2027-03-02",
  validTo: "2027-07-30",
};
const imagePath = `/api/admin/schedules/plans/${regularPlan.id}/image`;
const generationError = "No se pudo generar la imagen. Intentar nuevamente.";

function renderDialog(plan = regularPlan) {
  render(<ScheduleWeekExportDialog onOpenChange={() => {}} open plan={plan} referenceDate="2027-03-10" />);
}

/** Present but hidden from assistive technology until it loads. */
const preview = () => screen.getByRole("img", { hidden: true });
const previewSource = () => preview().getAttribute("src");
const dateField = () => screen.getByLabelText("Semana del");
const shareButton = () => screen.getByRole("button", { name: "Compartir" });

function installSharing(share: (data: ShareData) => Promise<void>, fetchImage = async () => new Response("png")) {
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), {
    canShare: ({ files }: ShareData) => files?.[0]?.type === "image/png",
    share,
  }));
  const fetchMock = vi.fn(fetchImage);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ScheduleWeekExportDialog", () => {
  it("previews the reference week and offers it as a download", () => {
    renderDialog();

    expect(screen.getByRole("dialog", { name: "Exportar semana" })).toHaveAccessibleDescription(
      "La imagen incluye nombre, horario, carrera y modalidad de todas las asignaciones guardadas.",
    );
    expect(dateField()).toHaveValue("2027-03-08");
    expect(screen.getByRole("status")).toHaveTextContent("Generando imagen");
    expect(preview()).not.toBeVisible();
    expect(previewSource()).toMatch(`${imagePath}?week=2027-03-08&request=`);

    fireEvent.load(preview());

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Horario del 08/03/2027 al 14/03/2027" })).toBeVisible();
    const download = screen.getByRole("link", { name: "Descargar" });
    expect(download).toHaveAttribute("href", `${imagePath}?week=2027-03-08`);
    expect(download).toHaveAttribute("download", "horario-2027-03-08.png");
  });

  it("requests a new image every time it opens", () => {
    const dialog = (open: boolean) => (
      <ScheduleWeekExportDialog onOpenChange={() => {}} open={open} plan={regularPlan} referenceDate="2027-03-10" />
    );
    const { rerender } = render(dialog(true));
    const firstSource = previewSource();

    rerender(dialog(false));
    rerender(dialog(true));

    expect(previewSource()).toMatch(`${imagePath}?week=2027-03-08&request=`);
    expect(previewSource()).not.toBe(firstSource);
  });

  it("requests the whole week of any chosen day", () => {
    renderDialog();
    fireEvent.load(preview());

    fireEvent.change(dateField(), { target: { value: "2027-03-21" } });

    expect(screen.getByRole("status")).toHaveTextContent("Generando imagen");
    expect(previewSource()).toMatch(`${imagePath}?week=2027-03-15&request=`);
    expect(screen.getByRole("link", { name: "Descargar" })).toHaveAttribute("download", "horario-2027-03-15.png");
  });

  it.each(["", "2027-02-28", "2027-08-02"])("requests nothing for the date '%s' outside the plan", (value) => {
    renderDialog();

    fireEvent.change(dateField(), { target: { value } });

    expect(dateField()).toHaveAccessibleDescription("Seleccionar una fecha dentro de la vigencia del plan.");
    expect(screen.queryByRole("img", { hidden: true })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Descargar" })).toBeDisabled();
  });

  it("omits the date field for a plan of one week", () => {
    renderDialog({ ...regularPlan, validFrom: "2027-04-05", validTo: "2027-04-11" });

    expect(screen.queryByLabelText("Semana del")).not.toBeInTheDocument();
    expect(previewSource()).toMatch(`${imagePath}?week=2027-04-05&request=`);
  });

  it("requests the image again after an error", async () => {
    const user = userEvent.setup();
    renderDialog();
    const failedSource = previewSource();
    fireEvent.error(preview());

    expect(screen.getByRole("alert")).toHaveTextContent(generationError);
    expect(screen.getByRole("button", { name: "Descargar" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Reintentar" }));

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Generando imagen");
    expect(previewSource()).toMatch(`${imagePath}?week=2027-03-08&request=`);
    expect(previewSource()).not.toBe(failedSource);
  });

  it("hides sharing where the browser cannot share files", () => {
    renderDialog();
    fireEvent.load(preview());

    expect(screen.queryByRole("button", { name: "Compartir" })).not.toBeInTheDocument();
  });

  it("shares the prepared file and treats a closed share sheet as no error", async () => {
    const user = userEvent.setup();
    const share = vi.fn(async (data: ShareData) => {
      void data;
      throw new DOMException("closed", "AbortError");
    });
    const fetchMock = installSharing(share);
    renderDialog();
    expect(shareButton()).toBeDisabled();

    fireEvent.load(preview());
    await waitFor(() => expect(shareButton()).toBeEnabled());
    await user.click(shareButton());

    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(`${imagePath}?week=2027-03-08`, { cache: "no-store" });
    const file = share.mock.calls[0]?.[0].files?.[0];
    expect(file).toMatchObject({ name: "horario-2027-03-08.png", type: "image/png" });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("reports a failed share and allows another attempt", async () => {
    const user = userEvent.setup();
    const share = vi.fn(async () => {});
    share.mockRejectedValueOnce(new DOMException("denied", "NotAllowedError"));
    installSharing(share);
    renderDialog();
    fireEvent.load(preview());
    await waitFor(() => expect(shareButton()).toBeEnabled());

    await user.click(shareButton());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No se pudo compartir la imagen. Intentar nuevamente.",
    );

    await user.click(shareButton());
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });

  it("offers a retry when the file for sharing cannot be prepared", async () => {
    installSharing(async () => {}, async () => new Response(null, { status: 500 }));
    renderDialog();

    fireEvent.load(preview());

    expect(await screen.findByRole("alert")).toHaveTextContent(generationError);
    expect(shareButton()).toBeDisabled();
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeInTheDocument();
  });
});
