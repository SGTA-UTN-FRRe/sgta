import { useRef, useState, type FormEvent, type RefObject } from "react";
import { RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/shared/components/form-field";
import { formatDuration } from "@/shared/format-duration";
import { BalanceValue } from "./balance-status";
import { getRejectionCode, requestJson } from "./hour-request";
import type { SafeHourBalance, SafeHourCategory, SafeHourCreditResetResult } from "./hour-service";
import { describeSubmissionFailure, refreshFailedMessage, type SubmissionFailure } from "./hours-screen-utils";
import { SubmissionFailureMessage } from "./submission-failure";

export function HourCreditResetDialog({ categories, credits, defaultDate, onClose, onRefresh, onReset, open, returnFocusRef }: {
  categories: SafeHourCategory[];
  /** Every positive balance of the workspace, regardless of the filters of the view. */
  credits: SafeHourBalance[];
  defaultDate: string;
  onClose: () => void;
  /** Reads the balances again after the server found that they were not the confirmed ones. */
  onRefresh: () => Promise<unknown>;
  onReset: (result: SafeHourCreditResetResult) => Promise<void>;
  open: boolean;
  returnFocusRef: RefObject<HTMLElement | null>;
}) {
  const [chosenCategoryId, setChosenCategoryId] = useState("");
  const [date, setDate] = useState(defaultDate);
  const [note, setNote] = useState("");
  const [failure, setFailure] = useState<SubmissionFailure | null>(null);
  const [submitting, setSubmitting] = useState(false);
  /** Identifies one submission until its result is known, so the server records it once. */
  const operationIdRef = useRef<string | null>(null);
  const unconfirmedRef = useRef(false);
  const offsetMinutes = credits.reduce((total, credit) => total + credit.signedBalanceMinutes, 0);
  const categoryId = categories.length === 1
    ? categories[0].id
    : categories.find((entry) => entry.id === chosenCategoryId)?.id ?? "";
  const canSubmit = Boolean(categoryId && date && credits.length > 0);

  function close() {
    setFailure(null);
    onClose();
  }

  /** The next confirmation is a new operation on the balances read here. */
  async function startOver(nextFailure: SubmissionFailure) {
    operationIdRef.current = null;
    unconfirmedRef.current = false;

    try {
      await onRefresh();
      setFailure(nextFailure);
    } catch {
      setFailure({ title: nextFailure.title, description: refreshFailedMessage });
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    setSubmitting(true);
    setFailure(null);
    operationIdRef.current ??= crypto.randomUUID();

    try {
      const result = await requestJson<SafeHourCreditResetResult>("/api/admin/hours/credit-resets", {
        method: "POST",
        body: JSON.stringify({
          operationId: operationIdRef.current,
          categoryId,
          movementDate: date,
          note: note.trim() || null,
          expectedBalances: credits.map((credit) => ({
            tutorId: credit.tutor.id, minutes: credit.signedBalanceMinutes,
          })),
        }),
      });
      operationIdRef.current = null;
      unconfirmedRef.current = false;
      await onReset(result);
      setChosenCategoryId("");
      setDate(defaultDate);
      setNote("");
    } catch (error) {
      const code = getRejectionCode(error);
      const described = describeSubmissionFailure(error, unconfirmedRef.current, "No se reinició ningún saldo.");

      if (code === "balances_changed") {
        await startOver({
          title: "Los saldos cambiaron desde que se abrió esta confirmación.",
          description: "Revisar la lista actualizada y confirmar nuevamente.",
        });
      } else if (code === "operation_conflict") {
        await startOver(described);
      } else {
        if (code === null) unconfirmedRef.current = true;
        setFailure(described);
      }
    }

    setSubmitting(false);
  }

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!nextOpen && !submitting) close(); }}>
      <DialogContent aria-busy={submitting} compactLayout="fullscreen" className="flex flex-col overflow-clip p-0"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          // Resetting the last positive balance removes the trigger.
          if (returnFocusRef.current?.isConnected) returnFocusRef.current.focus();
          else document.querySelector<HTMLElement>("h1")?.focus();
        }}>
        <DialogHeader className="shrink-0 border-b border-border px-6 py-5 pr-16 text-left">
          <DialogTitle>Reiniciar créditos</DialogTitle>
          <DialogDescription>Se registrará un débito por el saldo a favor de cada tutor. Las deudas y los saldos en cero no cambian.</DialogDescription>
        </DialogHeader>
        <form className="flex min-h-0 flex-1 flex-col" onSubmit={handleSubmit}>
          <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-6 pb-6">
            <SubmissionFailureMessage failure={failure} />
            <section aria-labelledby="credit-reset-balances-title" className="pt-4">
              <h3 className="font-display text-lg font-semibold" id="credit-reset-balances-title">Saldos a favor</h3>
              {credits.length === 0
                ? failure && <p className="mt-2 text-sm text-muted-foreground">No hay saldos a favor para reiniciar.</p>
                : <ul aria-labelledby="credit-reset-balances-title" className="mt-2 divide-y divide-border">
                  {credits.map((credit) => <li key={credit.tutor.id} className="flex items-center justify-between gap-4 py-3 text-sm">
                    <span className="min-w-0 break-words">{credit.tutor.formalName}</span>
                    <BalanceValue balance={credit} />
                  </li>)}
                </ul>}
            </section>
            <FormField id="credit-reset-category" label="Categoría">
              <NativeSelect value={categoryId} required disabled={submitting} onChange={(event) => setChosenCategoryId(event.target.value)}>
                <NativeSelectOption value="">Seleccionar categoría</NativeSelectOption>
                {categories.map((entry) => <NativeSelectOption key={entry.id} value={entry.id}>{entry.name}</NativeSelectOption>)}
              </NativeSelect>
            </FormField>
            <FormField id="credit-reset-date" label="Fecha">
              <Input type="date" value={date} required disabled={submitting} onChange={(event) => setDate(event.target.value)} />
            </FormField>
            <FormField id="credit-reset-note" label="Nota">
              <Textarea value={note} placeholder="Agregar contexto opcional" disabled={submitting} onChange={(event) => setNote(event.target.value)} />
            </FormField>
            {credits.length > 0 && <section aria-labelledby="credit-reset-summary-title" className="border-t border-border pt-4">
              <h3 className="font-display text-lg font-semibold" id="credit-reset-summary-title">Resumen</h3>
              <p className="mt-2 text-sm font-semibold leading-6">
                {credits.length === 1 ? "1 tutor quedará en 0 min." : `${credits.length} tutores quedarán en 0 min.`}
                {` Total a compensar: ${formatDuration(offsetMinutes)}.`}
              </p>
            </section>}
          </div>
          <div className="shrink-0 border-t border-border px-6 py-4">
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <Button disabled={submitting} onClick={close} type="button" variant="outline">Cancelar</Button>
              <Button disabled={submitting || !canSubmit} type="submit" variant="destructive">
                {submitting && <RefreshCw aria-hidden="true" className="animate-spin" />}
                {submitting ? "Reiniciando…" : "Confirmar reinicio"}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
