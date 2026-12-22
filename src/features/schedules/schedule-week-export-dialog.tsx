"use client";

import { Download, Share2 } from "lucide-react";
import { useState } from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { addCalendarDays } from "@/shared/argentina-business-time";
import { FormField } from "@/shared/components/form-field";

import { FormError } from "./schedule-plan-dialogs";
import type { SafeSchedulePlan } from "./schedule-service";
import { formatDate, getDefaultExportWeek, getPlanWeekBounds, getWeekStart } from "./schedule-view-model";

const PNG_TYPE = "image/png";

function canSharePng() {
  return (
    typeof navigator.canShare === "function" &&
    navigator.canShare({ files: [new File([], "horario.png", { type: PNG_TYPE })] })
  );
}

/** Preview and actions of one week. Mount it again to request the image again. */
function WeekImageExport({
  imageUrl,
  onClose,
  onRetry,
  week,
}: {
  imageUrl: string;
  onClose: () => void;
  onRetry: () => void;
  week: string;
}) {
  // Browsers reuse an image that this document already loaded from the same URL, even with
  // `no-store`, so without this the preview would miss a change saved since then.
  const [previewUrl] = useState(() => `${imageUrl}&request=${Math.random().toString(36).slice(2)}`);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [canShare] = useState(canSharePng);
  const [file, setFile] = useState<File | null>(null);
  const [shareFailed, setShareFailed] = useState(false);
  const filename = `horario-${week}.png`;

  // Browsers only open the share sheet right after a tap, so the file is ready beforehand.
  async function prepareFile() {
    try {
      const response = await fetch(imageUrl, { cache: "no-store" });

      if (!response.ok) {
        throw new Error("The schedule image request failed.");
      }

      setFile(new File([await response.blob()], filename, { type: PNG_TYPE }));
    } catch {
      setStatus("error");
    }
  }

  function handleLoad() {
    setStatus("ready");

    if (canShare) {
      void prepareFile();
    }
  }

  async function share(files: File[]) {
    setShareFailed(false);

    try {
      await navigator.share({ files });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        setShareFailed(true);
      }
    }
  }

  return (
    <>
      {status === "loading" && (
        <div role="status">
          <Skeleton className="aspect-video w-full" />
          <span className="sr-only">Generando imagen</span>
        </div>
      )}
      {status === "error" ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <FormError message="No se pudo generar la imagen. Intentar nuevamente." />
          <Button onClick={onRetry} size="sm" type="button" variant="outline">
            Reintentar
          </Button>
        </div>
      ) : (
        // The optimizer cannot send the Admin session that this private image requires.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          alt={`Horario del ${formatDate(week)} al ${formatDate(addCalendarDays(week, 6))}`}
          className="h-auto w-full rounded-md border border-border"
          hidden={status === "loading"}
          onError={() => setStatus("error")}
          onLoad={handleLoad}
          src={previewUrl}
        />
      )}
      {shareFailed && <FormError message="No se pudo compartir la imagen. Intentar nuevamente." />}
      <DialogFooter>
        <Button onClick={onClose} type="button" variant="outline">
          Cerrar
        </Button>
        {canShare && (
          <Button disabled={file === null} onClick={() => file && void share([file])} type="button" variant="outline">
            <Share2 aria-hidden="true" />
            Compartir
          </Button>
        )}
        {status === "error" ? (
          <DisabledDownload />
        ) : (
          <a className={buttonVariants()} download={filename} href={imageUrl}>
            <Download aria-hidden="true" />
            Descargar
          </a>
        )}
      </DialogFooter>
    </>
  );
}

function DisabledDownload() {
  return (
    <Button disabled type="button">
      <Download aria-hidden="true" />
      Descargar
    </Button>
  );
}

function WeekExportForm({
  onClose,
  plan,
  referenceDate,
}: {
  onClose: () => void;
  plan: SafeSchedulePlan;
  referenceDate: string;
}) {
  const [date, setDate] = useState(() => getDefaultExportWeek(plan, referenceDate));
  const [attempt, setAttempt] = useState(0);
  const { firstWeek, lastWeek } = getPlanWeekBounds(plan);
  const lastDate = addCalendarDays(lastWeek, 6);
  const week = date >= firstWeek && date <= lastDate ? getWeekStart(date) : null;

  return (
    <>
      {firstWeek !== lastWeek && (
        <FormField
          error={week ? undefined : "Seleccionar una fecha dentro de la vigencia del plan."}
          id="schedule-week-export-date"
          label="Semana del"
        >
          <Input
            max={lastDate}
            min={firstWeek}
            onChange={(event) => setDate(event.target.value)}
            required
            type="date"
            value={date}
          />
        </FormField>
      )}
      {week ? (
        <WeekImageExport
          imageUrl={`/api/admin/schedules/plans/${plan.id}/image?week=${week}`}
          key={`${week}-${attempt}`}
          onClose={onClose}
          onRetry={() => setAttempt((current) => current + 1)}
          week={week}
        />
      ) : (
        <DialogFooter>
          <Button onClick={onClose} type="button" variant="outline">
            Cerrar
          </Button>
          <DisabledDownload />
        </DialogFooter>
      )}
    </>
  );
}

export function ScheduleWeekExportDialog({
  onCloseAutoFocus,
  onOpenChange,
  open,
  plan,
  referenceDate,
}: {
  onCloseAutoFocus?: (event: Event) => void;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  plan: SafeSchedulePlan;
  referenceDate: string;
}) {
  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent compactLayout="fullscreen" onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader className="pr-10 text-left">
          <DialogTitle>Exportar semana</DialogTitle>
          <DialogDescription>
            La imagen incluye nombre, horario, carrera y modalidad de todas las asignaciones guardadas.
          </DialogDescription>
        </DialogHeader>
        <WeekExportForm onClose={() => onOpenChange(false)} plan={plan} referenceDate={referenceDate} />
      </DialogContent>
    </Dialog>
  );
}
