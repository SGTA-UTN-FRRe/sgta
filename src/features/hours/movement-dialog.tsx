import { useEffect, useRef, type FormEvent, type RefObject } from "react";
import { Check, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/shared/components/form-field";
import { SystemState } from "@/shared/components/system-state";
import { formatDuration } from "@/shared/format-duration";
import { BulkTutorSelector } from "./bulk-tutor-selector";
import type { HoursScreenData } from "./hours-screen-types";
import { directionLabels, durationDraft, formatDate, formatTutorCount, parseDurationMinutes, quickDurations, type DurationChoice, type MovementDirection, type MovementDraft } from "./hours-screen-utils";

export function MovementDialog({ data, draft, errorMessage, onChange, onClose, onSubmit, open, submitting, returnFocusRef }: {
  data: HoursScreenData;
  draft: MovementDraft;
  errorMessage: string | null;
  onChange: (change: Partial<MovementDraft>) => void;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  open: boolean;
  submitting: boolean;
  returnFocusRef: RefObject<HTMLElement | null>;
}) {
  const { categoryId, date, direction, durationChoice, hours, minutes, note, tutorIds } = draft;
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const summary = errorRef.current;
    const region = summary?.parentElement;
    if (!errorMessage || !summary || !region) return;
    const summaryBounds = summary.getBoundingClientRect();
    const regionBounds = region.getBoundingClientRect();
    if (summaryBounds.top < regionBounds.top || summaryBounds.bottom > regionBounds.bottom) {
      summary.focus();
    }
  }, [errorMessage]);
  const selectedCategory = data.categories.find((entry) => entry.id === categoryId);
  const durationTotal = parseDurationMinutes(hours, minutes);
  const canSubmit = Boolean(categoryId && date && tutorIds.length > 0 && durationTotal > 0);
  const summary = `Registrar movimiento · ${directionLabels[direction]} · ${selectedCategory?.name ?? "Sin categoría"} · ${formatDuration(durationTotal)} · ${formatTutorCount(tutorIds.length)} · ${date ? formatDate(date) : "Sin fecha"}`;
  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!nextOpen && !submitting) onClose(); }}>
      <DialogContent compactLayout="fullscreen" className="flex flex-col overflow-clip p-0"
        onCloseAutoFocus={(event) => { event.preventDefault(); returnFocusRef.current?.focus(); }}>
        <DialogHeader className="shrink-0 border-b border-border px-6 py-5 pr-16 text-left">
          <DialogTitle>Registrar movimiento</DialogTitle>
          <DialogDescription>Revisar el resumen antes de registrar el mismo movimiento para todos los tutores seleccionados.</DialogDescription>
        </DialogHeader>
        <form className="flex min-h-0 flex-1 flex-col" onSubmit={onSubmit}>
          <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-6 pb-6">
            {errorMessage && <div ref={errorRef} tabIndex={-1}>
              <SystemState variant="error" title="No se pudo completar la operación. Intentar nuevamente." description={errorMessage} />
            </div>}
            <FormField id="movement-direction" label="Dirección">
              <RadioGroup aria-labelledby="movement-direction-label" className="grid-cols-2" value={direction}
                disabled={submitting} onValueChange={(value) => onChange({ direction: value as MovementDirection })}>
                <RadioGroupItem variant="segment" value="CREDIT">Crédito</RadioGroupItem>
                <RadioGroupItem variant="segment" value="DEBIT">Débito</RadioGroupItem>
              </RadioGroup>
            </FormField>
            <FormField id="movement-category" label="Categoría">
              <NativeSelect value={categoryId} onChange={(event) => onChange({ categoryId: event.target.value })} required
                disabled={submitting || !data.categories.length}>
                <NativeSelectOption value="">Seleccionar categoría</NativeSelectOption>
                {data.categories.map((entry) => <NativeSelectOption key={entry.id} value={entry.id}>{entry.name}</NativeSelectOption>)}
              </NativeSelect>
            </FormField>
            {!data.categories.length && <SystemState variant="required-action" title="No hay categorías activas disponibles para registrar movimientos." />}
            <FormField id="movement-duration" label="Duración">
              <RadioGroup aria-labelledby="movement-duration-label" className="grid-cols-2 sm:grid-cols-4" value={durationChoice}
                disabled={submitting} onValueChange={(value) => onChange(durationDraft(value as DurationChoice))}>
                {quickDurations.map((total) => <RadioGroupItem key={total} variant="segment" value={String(total)}>{formatDuration(total)}</RadioGroupItem>)}
                <RadioGroupItem variant="segment" value="other">Otra</RadioGroupItem>
              </RadioGroup>
            </FormField>
            {durationChoice === "other" && <div className="grid grid-cols-2 gap-3">
              <FormField id="movement-hours" label="Horas">
                <Input type="number" inputMode="numeric" min="0" max="1666" value={hours} disabled={submitting}
                  onChange={(event) => onChange({ hours: event.target.value })} />
              </FormField>
              <FormField id="movement-minutes" label="Minutos">
                <Input type="number" inputMode="numeric" min="0" max="59" value={minutes} disabled={submitting}
                  onChange={(event) => onChange({ minutes: event.target.value })} />
              </FormField>
            </div>}
            <FormField id="movement-date" label="Fecha">
              <Input type="date" value={date} required disabled={submitting} onChange={(event) => onChange({ date: event.target.value })} />
            </FormField>
            <FormField id="movement-note" label="Nota">
              <Textarea value={note} placeholder="Agregar contexto opcional" disabled={submitting} onChange={(event) => onChange({ note: event.target.value })} />
            </FormField>
            <BulkTutorSelector tutors={data.eligibleTutors} selectedTutorIds={tutorIds} submitting={submitting}
              onChange={(nextTutorIds) => onChange({ tutorIds: nextTutorIds })} />
            <section aria-labelledby="movement-summary-title" className="border-t border-border pt-4">
              <h3 className="font-display text-lg font-semibold" id="movement-summary-title">Resumen</h3>
              <p className="mt-2 text-sm font-semibold leading-6">{summary}</p>
            </section>
          </div>
          <div className="shrink-0 border-t border-border px-6 py-4">
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <Button disabled={submitting} onClick={onClose} type="button" variant="outline">Cancelar</Button>
              <Button disabled={submitting || !canSubmit} type="submit">
                {submitting ? <RefreshCw aria-hidden="true" className="animate-spin" /> : <Check aria-hidden="true" />}
                Registrar movimientos
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
