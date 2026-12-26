"use client";

import { CheckCircle2, Plus } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/shared/components/empty-state";
import { PageHeader } from "@/shared/components/page-header";
import { SystemState } from "@/shared/components/system-state";
import type { SafeHourBalance, SafeHourBulkMovementResult, SafeHourMovementPage } from "./hour-service";
import type { HoursScreenData, HoursScreenState, HoursStateDetail } from "./hours-screen-types";
import { ActionLink, HoursNotice } from "./hours-notice";
import { HoursFilters } from "./hours-filters";
import { BalanceList } from "./hours-table";
import { MovementDialog } from "./movement-dialog";
import { MovementHistorySheet } from "./movement-history-sheet";
import { HourCategorySheet } from "./hour-category-sheet";
import { movementHistoryHref } from "./hour-navigation";
import { getRejectionCode, requestJson } from "./hour-request";
import {
  applyMovementsToBalances, defaultStateDetails, describeMovementFailure, filterBalances, formatTutorCount, getHoursErrorMessage,
  isMovementDraftDirty, newMovementDraft, reconcileMovementDraft, type MovementDraft, type MovementFailure,
  tutorsRequiredStateDetail, type BalanceFilter, type HourWorkspaceResponse,
} from "./hours-screen-utils";

const refreshFailedMessage =
  "No se pudo actualizar la vista completa; volver a cargar Horas para consultar el saldo actualizado.";

export interface HoursScreenProps {
  data: HoursScreenData;
  initialErrorMessage?: string;
  state?: HoursScreenState;
  stateDetail?: HoursStateDetail;
}

export function HoursScreen({
  data,
  initialErrorMessage,
  state = "default",
  stateDetail,
}: HoursScreenProps) {
  const [workspace, setWorkspace] = useState<HourWorkspaceResponse>({
    balances: data.balances,
    eligibleTutors: data.eligibleTutors,
    categories: data.categories,
  });
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<BalanceFilter>("all");
  const [category, setCategory] = useState("");
  const [announcement, setAnnouncement] = useState<string | null>(null);
  const [movementFailure, setMovementFailure] = useState<MovementFailure | null>(null);
  const [movementDialogOpen, setMovementDialogOpen] = useState(false);
  const [historyBalance, setHistoryBalance] = useState<SafeHourBalance | null>(null);
  const [historyPage, setHistoryPage] = useState<SafeHourMovementPage | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [mutationSuccess, setMutationSuccess] = useState(false);
  const [draft, setDraft] = useState(() => newMovementDraft(data.categories, data.defaultMovementDate));
  const [categoryCatalogOpen, setCategoryCatalogOpen] = useState(false);
  const [categoryCatalogChanged, setCategoryCatalogChanged] = useState(false);
  /** Identifies one submission until its result is known, so the server records it once. */
  const operationIdRef = useRef<string | null>(null);
  const unconfirmedRef = useRef(false);
  const movementTriggerRef = useRef<HTMLElement | null>(null);
  const categoryTriggerRef = useRef<HTMLElement | null>(null);
  const historyTriggerRef = useRef<HTMLElement | null>(null);
  const historyRequestRef = useRef<AbortController | null>(null);

  const withoutMovements = workspace.balances.every((balance) => balance.categoryIds.length === 0);
  // Activating the first category from the sheet resolves the missing-category notice in place.
  const categoriesResolved =
    categoryCatalogChanged &&
    state === "required-action" &&
    (stateDetail ?? defaultStateDetails["required-action"])?.opensCategoryCatalog === true &&
    workspace.categories.length > 0;
  const tutorsMissing = categoriesResolved && workspace.eligibleTutors.length === 0;
  const baseState = categoriesResolved && !tutorsMissing ? "default" : state;
  const baseStateDetail = categoriesResolved ? (tutorsMissing ? tutorsRequiredStateDetail : undefined) : stateDetail;
  const screenState =
    baseState !== "default" ? baseState : mutationSuccess ? "success" : withoutMovements ? "empty" : "default";
  const stateData = baseStateDetail ?? defaultStateDetails[screenState];
  const filteredBalances = useMemo(
    () => filterBalances(workspace.balances, { category, search, status }),
    [category, search, status, workspace.balances],
  );
  const hasActiveFilters = Boolean(search || category || status !== "all");
  const movementDraftDirty = isMovementDraftDirty(draft, workspace.categories, data.defaultMovementDate);

  useEffect(() => {
    if (!movementDialogOpen || !movementDraftDirty) {
      return;
    }

    // Dismissing the dialog keeps the draft; reloading or leaving the site asks for confirmation.
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [movementDialogOpen, movementDraftDirty]);
  const shouldShowSearchEmpty =
    screenState === "search-empty" ||
    (screenState === "default" && hasActiveFilters && filteredBalances.length === 0);

  const updateDraft = useCallback(
    (change: Partial<MovementDraft>) => setDraft((current) => ({ ...current, ...change })),
    [],
  );

  const openMovementDialog = useCallback((trigger: HTMLElement) => {
    movementTriggerRef.current = trigger;
    setAnnouncement(null);
    setMutationSuccess(false);
    setMovementFailure(null);
    setMovementDialogOpen(true);
  }, []);

  const closeMovementDialog = useCallback(() => {
    setMovementDialogOpen(false);
    setMovementFailure(null);
    const trigger = movementTriggerRef.current;

    if (trigger) {
      window.requestAnimationFrame(() => {
        // Registering the first movement removes the empty state and its trigger.
        if (trigger.isConnected) trigger.focus();
        else document.querySelector<HTMLElement>("h1")?.focus();
        movementTriggerRef.current = null;
      });
    }
  }, []);

  const loadHistory = useCallback(async (balance: SafeHourBalance) => {
    historyRequestRef.current?.abort();
    const controller = new AbortController();
    historyRequestRef.current = controller;
    setHistoryPage(null);
    setHistoryError(null);

    try {
      const page = await requestJson<SafeHourMovementPage>(
        `/api/admin/hours/movements?tutorId=${encodeURIComponent(balance.tutor.id)}`,
        { signal: controller.signal },
      );
      if (!controller.signal.aborted) setHistoryPage(page);
    } catch (error) {
      if (!controller.signal.aborted) setHistoryError(getHoursErrorMessage(error));
    }
  }, []);

  const openHistory = useCallback(
    (balance: SafeHourBalance, trigger: HTMLElement) => {
      historyTriggerRef.current = trigger;
      setHistoryBalance(balance);
      void loadHistory(balance);
    },
    [loadHistory],
  );

  const closeHistory = useCallback(() => {
    historyRequestRef.current?.abort();
    setHistoryBalance(null);
    setHistoryError(null);
    const trigger = historyTriggerRef.current;

    if (trigger) {
      window.requestAnimationFrame(() => {
        trigger.focus();
        historyTriggerRef.current = null;
      });
    }
  }, []);

  const clearFilters = useCallback(() => {
    setSearch("");
    setStatus("all");
    setCategory("");
    setAnnouncement("Se limpiaron la búsqueda y los filtros.");
  }, []);

  const openAdjustment = useCallback((balance: SafeHourBalance, trigger: HTMLElement) => {
    updateDraft({ tutorIds: [balance.tutor.id] });
    openMovementDialog(trigger);
  }, [openMovementDialog, updateDraft]);

  const refreshWorkspace = useCallback(async () => {
    const nextWorkspace = await requestJson<HourWorkspaceResponse>("/api/admin/hours");
    setWorkspace(nextWorkspace);
    setDraft((current) => reconcileMovementDraft(current, workspace.categories, nextWorkspace));
    return nextWorkspace;
  }, [workspace.categories]);

  const openCategoryCatalog = useCallback((trigger: HTMLElement) => {
    categoryTriggerRef.current = trigger;
    setCategoryCatalogOpen(true);
  }, []);

  const handleCategoryCatalogChange = useCallback(async () => {
    setCategoryCatalogChanged(true);

    try {
      await refreshWorkspace();
    } catch {
      setAnnouncement(
        "No se pudo actualizar la vista completa; volver a cargar Horas para consultar las categorías actualizadas.",
      );
    }
  }, [refreshWorkspace]);

  const handleMovementSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();

      if (submitting) {
        return;
      }

      setSubmitting(true);
      setMovementFailure(null);

      operationIdRef.current ??= crypto.randomUUID();
      const payload = {
        operationId: operationIdRef.current,
        categoryId: draft.categoryId,
        direction: draft.direction,
        duration: { hours: Number(draft.hours), minutes: Number(draft.minutes) },
        movementDate: draft.date,
        note: draft.note.trim() || null,
        tutorIds: draft.tutorIds,
      };

      let result: SafeHourBulkMovementResult;

      try {
        result = await requestJson<SafeHourBulkMovementResult>(
          "/api/admin/hours/movements",
          {
            body: JSON.stringify(payload),
            method: "POST",
          },
        );
      } catch (error) {
        const code = getRejectionCode(error);
        setMovementFailure(describeMovementFailure(error, unconfirmedRef.current));
        setSubmitting(false);

        if (code === null) {
          unconfirmedRef.current = true;
        } else if (code === "operation_conflict") {
          operationIdRef.current = null;
          unconfirmedRef.current = false;

          try {
            await refreshWorkspace();
          } catch {
            setAnnouncement(refreshFailedMessage);
          }
        }
        return;
      }

      setWorkspace((current) => ({
        ...current,
        balances: applyMovementsToBalances(current.balances, result.movements),
      }));

      let refreshWarning: string | null = null;
      let categories = workspace.categories;

      try {
        ({ categories } = await refreshWorkspace());
      } catch {
        refreshWarning = refreshFailedMessage;
      }

      const categoryName = workspace.categories.find((option) => option.id === draft.categoryId)?.name;
      const mutationAnnouncement = `Se registraron movimientos para ${formatTutorCount(result.movements.length)}. Categoría: ${categoryName}.`;

      setAnnouncement(
        refreshWarning === null
          ? mutationAnnouncement
          : `${mutationAnnouncement} ${refreshWarning}`,
      );
      setMutationSuccess(true);
      operationIdRef.current = null;
      unconfirmedRef.current = false;
      setDraft(newMovementDraft(categories, data.defaultMovementDate));
      setSubmitting(false);
      closeMovementDialog();
    },
    [closeMovementDialog, data.defaultMovementDate, draft, refreshWorkspace, submitting, workspace.categories],
  );

  const headerStateDetail = stateData ?? defaultStateDetails.error!;
  const requiredAction = headerStateDetail.opensCategoryCatalog ? (
    <Button
      aria-haspopup="dialog"
      onClick={(event) => openCategoryCatalog(event.currentTarget)}
      size="sm"
      type="button"
      variant="outline"
    >
      {headerStateDetail.actionLabel ?? "Configurar categorías"}
    </Button>
  ) : (
    <ActionLink
      href={headerStateDetail.actionHref ?? "/admin/tutors"}
      label={headerStateDetail.actionLabel ?? "Revisar tutores"}
    />
  );
  const headerAction =
    screenState === "required-action" ? requiredAction : (
      <Button
        disabled={screenState === "loading" || workspace.categories.length === 0 || workspace.eligibleTutors.length === 0}
        onClick={(event) => openMovementDialog(event.currentTarget)}
        type="button"
      >
        <Plus aria-hidden="true" />
        Registrar movimiento
      </Button>
    );
  const categoryCatalogAction = (
    <Button aria-haspopup="dialog" onClick={(event) => openCategoryCatalog(event.currentTarget)} type="button" variant="outline">
      Categorías
    </Button>
  );
  const headerSecondaryActions =
    screenState === "required-action" ? (
      headerStateDetail.opensCategoryCatalog ? null : categoryCatalogAction
    ) : (
      <>
        {categoryCatalogAction}
        <ActionLink href={movementHistoryHref()} label="Ver movimientos" size="default" />
      </>
    );

  return (
    <>
      <div
        aria-busy={screenState === "loading" || undefined}
        data-slot="hours-screen"
        data-state={screenState}
      >
        <PageHeader
          action={headerAction}
          actionsBelowUntilWide
          description={data.description}
          secondaryActions={headerSecondaryActions}
          title="Horas"
        />

        {screenState === "success" && (
          <HoursNotice
            description={
              announcement ?? "La transacción se completó y el saldo se actualizó."
            }
            icon={<CheckCircle2 aria-hidden="true" className="h-5 w-5" />}
            title="Movimiento registrado"
            tone="success"
          />
        )}

        {announcement && screenState !== "success" && (
          <div
            aria-live="polite"
            className="mt-6 flex items-start gap-3 rounded-md border border-info/30 bg-muted/60 p-4"
            role="status"
          >
            <CheckCircle2 aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-info" />
            <p className="text-sm leading-6 text-foreground">{announcement}</p>
          </div>
        )}

        {screenState === "error" && (
          <SystemState
            action={
              <ActionLink
                href={headerStateDetail.actionHref ?? "/admin/hours"}
                label={headerStateDetail.actionLabel ?? "Reintentar"}
              />
            }
            description={initialErrorMessage ?? headerStateDetail.description}
            title={headerStateDetail.title}
            variant="error"
          />
        )}

        {screenState === "required-action" && (
          <SystemState
            action={requiredAction}
            description={headerStateDetail.description}
            title={headerStateDetail.title}
            variant="required-action"
          />
        )}

        {screenState !== "error" && screenState !== "required-action" && (
          <>
            <HoursFilters
              categories={workspace.categories}
              category={category}
              categoryLabel={data.categoryFilterLabel}
              disabled={screenState === "loading" || screenState === "empty"}
              resultCount={screenState === "loading" || screenState === "empty" ? undefined : filteredBalances.length}
              onCategoryChange={setCategory}
              onClear={clearFilters}
              onSearchChange={setSearch}
              onStatusChange={setStatus}
              search={search}
              searchPlaceholder={data.searchPlaceholder}
              status={status}
              statusLabel={data.statusFilterLabel}
            />

            <p aria-live="polite" className="sr-only">
              {screenState === "loading"
                ? "Preparando los saldos…"
                : screenState === "empty"
                  ? "Todavía no hay saldos cargados."
                  : shouldShowSearchEmpty
                    ? "No hay resultados para la búsqueda actual."
                    : null}
            </p>

            {screenState === "loading" && <BalanceList balances={[]} loading onAdjust={openAdjustment} onHistory={openHistory} />}

            {screenState === "empty" && (
              <div className="mt-4">
                <EmptyState
                  action={
                    <Button
                      onClick={(event) => openMovementDialog(event.currentTarget)}
                      type="button"
                    >
                      <Plus aria-hidden="true" />
                      {stateData?.actionLabel ?? "Registrar movimiento"}
                    </Button>
                  }
                  description={stateData?.description ?? "Todavía no hay saldos cargados."}
                  title={stateData?.title ?? "Todavía no hay saldos"}
                />
              </div>
            )}

            {shouldShowSearchEmpty && (
              <div className="mt-4">
                <EmptyState
                  action={
                    <Button onClick={clearFilters} type="button" variant="outline">
                      Limpiar filtros
                    </Button>
                  }
                  description={stateData?.description ?? "No hay resultados para la búsqueda actual."}
                  title={stateData?.title ?? "No encontramos saldos"}
                />
              </div>
            )}

            {screenState !== "loading" &&
              screenState !== "empty" &&
              !shouldShowSearchEmpty && (
                <BalanceList balances={filteredBalances} onAdjust={openAdjustment} onHistory={openHistory} />
              )}
          </>
        )}
      </div>

      <MovementDialog
        data={{ ...data, ...workspace }}
        draft={draft}
        failure={movementFailure}
        onChange={updateDraft}
        onClose={closeMovementDialog}
        onSubmit={handleMovementSubmit}
        open={movementDialogOpen}
        returnFocusRef={movementTriggerRef}
        submitting={submitting}
      />

      <HourCategorySheet
        onChange={() => void handleCategoryCatalogChange()}
        onOpenChange={setCategoryCatalogOpen}
        open={categoryCatalogOpen}
        returnFocusRef={categoryTriggerRef}
      />

      <MovementHistorySheet
        balance={historyBalance}
        error={historyError}
        page={historyPage}
        onClose={closeHistory}
        onRetry={() => {
          if (historyBalance) {
            void loadHistory(historyBalance);
          }
        }}
        returnFocusRef={historyTriggerRef}
        open={Boolean(historyBalance)}
      />
    </>
  );
}
