"use client";

import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { addCalendarDays } from "@/shared/argentina-business-time";
import { FormField } from "@/shared/components/form-field";

import { FormError } from "./schedule-plan-dialogs";
import {
  formatDate,
  getNextWeekStart,
  getScheduleErrorMessage,
  getWeekStart,
  type WeekCopyDraft,
} from "./schedule-view-model";

function WeekCopyForm({
  onCancel,
  onCopy,
  referenceDate,
}: {
  onCancel: () => void;
  onCopy: (draft: WeekCopyDraft) => Promise<void>;
  referenceDate: string;
}) {
  const [date, setDate] = useState(() => getNextWeekStart(referenceDate));
  // Null until the user edits the name; until then it follows the selected week.
  const [editedName, setEditedName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const weekStart = getWeekStart(date);
  const name = editedName ?? (weekStart ? `Semana del ${formatDate(weekStart)}` : "");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!weekStart || !name.trim()) {
      setError("Completar la semana y el nombre para continuar.");
      return;
    }

    setSaving(true);

    try {
      await onCopy({ name: name.trim(), weekStart });
    } catch (copyError) {
      setError(getScheduleErrorMessage(copyError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="space-y-5" noValidate onSubmit={handleSubmit}>
      {error && <FormError message={error} />}
      <FormField
        description={
          weekStart
            ? `La semana va del lunes ${formatDate(weekStart)} al domingo ${formatDate(addCalendarDays(weekStart, 6))}.`
            : undefined
        }
        id="schedule-week-copy-date"
        label="Semana del"
      >
        <Input
          disabled={saving}
          onChange={(event) => setDate(event.target.value)}
          required
          type="date"
          value={date}
        />
      </FormField>
      <FormField id="schedule-week-copy-name" label="Nombre">
        <Input disabled={saving} onChange={(event) => setEditedName(event.target.value)} required value={name} />
      </FormField>
      <DialogFooter className="pt-2">
        <Button disabled={saving} onClick={onCancel} type="button" variant="outline">
          Cancelar
        </Button>
        <Button disabled={saving} type="submit">
          {saving ? "Copiando..." : "Copiar semana"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function ScheduleWeekCopyDialog({
  onCloseAutoFocus,
  onCopy,
  onOpenChange,
  open,
  planName,
  referenceDate,
}: {
  onCloseAutoFocus?: (event: Event) => void;
  onCopy: (draft: WeekCopyDraft) => Promise<void>;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  planName: string;
  referenceDate: string;
}) {
  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent compactLayout="fullscreen" onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader className="pr-10 text-left">
          <DialogTitle>Copiar semana</DialogTitle>
          <DialogDescription>
            {`Crear una semana editable a partir de ${planName}. El plan original no cambia.`}
          </DialogDescription>
        </DialogHeader>
        <WeekCopyForm onCancel={() => onOpenChange(false)} onCopy={onCopy} referenceDate={referenceDate} />
      </DialogContent>
    </Dialog>
  );
}
