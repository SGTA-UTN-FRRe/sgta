"use client";

import { CheckCircle2, Plus } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/shared/components/empty-state";
import { PageHeader } from "@/shared/components/page-header";
import { SystemState } from "@/shared/components/system-state";
import type { SafeHourBalance, SafeHourMovement, SafeHourBulkMovementResult } from "./hour-service";
import type { HourMovementOperation, HoursScreenData, HoursScreenState, HoursStateDetail } from "./hours-screen-types";
import { ActionLink, HoursNotice } from "./hours-notice";
import { HoursFilters } from "./hours-filters";
import { BalanceList } from "./hours-table";
import { MovementDialog } from "./movement-dialog";
import { MovementHistorySheet } from "./movement-history-sheet";
import { HourCategorySheet } from "./hour-category-sheet";
import { movementHistoryHref } from "./hour-navigation";
import {
  applyMovementsToBalances, defaultStateDetails, filterBalances, firstMovementCategoryId,
  formatActivityKind, formatTutorCount, getHoursErrorMessage, historyByTutor, mergeHistory,
  requestJson, sortMovements, tutorsRequiredStateDetail, type BalanceFilter, type HourWorkspaceResponse,
} from "./hours-screen-utils";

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
  const [historyCache, setHistoryCache] = useState<Record<string, SafeHourMovement[]>>(() =>
    historyByTutor(data.history),
  );
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<BalanceFilter>("all");
  const [category, setCategory] = useState("");
  const [announcement, setAnnouncement] = useState<string | null>(null);
  const [operationError, setOperationError] = useState<string | null>(null);
  const [movementDialogOpen, setMovementDialogOpen] = useState(false);
  const [historyBalance, setHistoryBalance] = useState<SafeHourBalance | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [mutationSuccess, setMutationSuccess] = useState(false);
  const [selectedTutorIds, setSelectedTutorIds] = useState<string[]>(() =>
    data.eligibleTutors.map((tutor) => tutor.id),
  );
  const [operation, setOperation] = useState<HourMovementOperation>("MOVEMENT");
  const [direction, setDirection] = useState<"CREDIT" | "DEBIT">("CREDIT");
  const [movementCategory, setMovementCategory] = useState(() =>
    firstMovementCategoryId(data.categories),
  );
  const [durationHours, setDurationHours] = useState("01");
  const [durationMinutes, setDurationMinutes] = useState("30");
  const [movementDate, setMovementDate] = useState(data.defaultMovementDate);
  const [movementNote, setMovementNote] = useState("");
  const [categoryCatalogOpen, setCategoryCatalogOpen] = useState(false);
  const [categoryCatalogChanged, setCategoryCatalogChanged] = useState(false);
  const movementTriggerRef = useRef<HTMLElement | null>(null);
  const categoryTriggerRef = useRef<HTMLElement | null>(null);
  const historyTriggerRef = useRef<HTMLElement | null>(null);

  const history = useMemo(
    () => Object.values(historyCache).flatMap((entries) => entries),
    [historyCache],
  );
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
    baseState !== "default" ? baseState : mutationSuccess ? "success" : history.length === 0 ? "empty" : "default";
  const stateData = baseStateDetail ?? defaultStateDetails[screenState];
  const filteredBalances = useMemo(
    () => filterBalances(workspace.balances, history, { category, search, status }),
    [category, history, search, status, workspace.balances],
  );
  const hasActiveFilters = Boolean(search || category || status !== "all");
  const movementDraftDirty =
    operation !== "MOVEMENT" ||
    direction !== "CREDIT" ||
    movementCategory !== firstMovementCategoryId(workspace.categories) ||
    durationHours !== "01" ||
    durationMinutes !== "30" ||
    movementDate !== data.defaultMovementDate ||
    movementNote !== "" ||
    selectedTutorIds.length !== workspace.eligibleTutors.length;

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

  const openMovementDialog = useCallback((trigger: HTMLElement) => {
    movementTriggerRef.current = trigger;
    setAnnouncement(null);
    setMutationSuccess(false);
    setOperationError(null);
    setMovementDialogOpen(true);
  }, []);

  const closeMovementDialog = useCallback(() => {
    setMovementDialogOpen(false);
    setOperationError(null);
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
    setHistoryLoading(true);
    setHistoryError(null);

    try {
      const response = await requestJson<{ movements: SafeHourMovement[] }>(
        `/api/admin/hours/movements?tutorId=${encodeURIComponent(balance.tutor.id)}&limit=200`,
      );
      setHistoryCache((current) => ({
        ...current,
        [balance.tutor.id]: sortMovements(response.movements),
      }));
    } catch (error) {
      setHistoryError(getHoursErrorMessage(error));
    } finally {
      setHistoryLoading(false);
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

  const handleToggleAll = useCallback(() => {
    setSelectedTutorIds((currentSelection) => {
      const eligibleIds = workspace.eligibleTutors.map((tutor) => tutor.id);
      const allSelected =
        eligibleIds.length > 0 && currentSelection.length === eligibleIds.length;

      return allSelected ? [] : eligibleIds;
    });
  }, [workspace.eligibleTutors]);

  const handleToggleTutor = useCallback((tutorId: string) => {
    setSelectedTutorIds((currentSelection) =>
      currentSelection.includes(tutorId)
        ? currentSelection.filter((selectedId) => selectedId !== tutorId)
        : [...currentSelection, tutorId],
    );
  }, []);

  const handleOperationChange = useCallback(
    (nextOperation: HourMovementOperation) => {
      setOperation(nextOperation);

      if (nextOperation === "RECOVERY") {
        setDirection("CREDIT");
        setMovementCategory(
          workspace.categories.find((option) => option.activityKind === "RECOVERY")?.id ?? "",
        );
        return;
      }

      const currentCategory = workspace.categories.find(
        (option) => option.id === movementCategory,
      );
      setMovementCategory(
        currentCategory?.activityKind === "RECOVERY"
          ? firstMovementCategoryId(workspace.categories)
          : movementCategory,
      );
    },
    [movementCategory, workspace.categories],
  );

  const handleCategoryChange = useCallback(
    (nextCategory: string) => {
      setMovementCategory(nextCategory);
      const selected = workspace.categories.find((option) => option.id === nextCategory);

      if (selected?.activityKind) {
        setDirection("CREDIT");
      }
    },
    [workspace.categories],
  );

  const refreshWorkspaceAndHistory = useCallback(async () => {
    const nextWorkspace = await requestJson<HourWorkspaceResponse>("/api/admin/hours");
    const nextHistory = await requestJson<{ movements: SafeHourMovement[] }>(
      "/api/admin/hours/movements?limit=200",
    );
    setWorkspace(nextWorkspace);
    setHistoryCache(historyByTutor(nextHistory.movements));
    setSelectedTutorIds(nextWorkspace.eligibleTutors.map((tutor) => tutor.id));
  }, []);

  const openCategoryCatalog = useCallback((trigger: HTMLElement) => {
    categoryTriggerRef.current = trigger;
    setCategoryCatalogOpen(true);
  }, []);

  const handleCategoryCatalogChange = useCallback(async () => {
    setCategoryCatalogChanged(true);

    try {
      const nextWorkspace = await requestJson<HourWorkspaceResponse>("/api/admin/hours");
      setWorkspace(nextWorkspace);
      setSelectedTutorIds(nextWorkspace.eligibleTutors.map((tutor) => tutor.id));
      setMovementCategory((current) =>
        nextWorkspace.categories.some((option) => option.id === current)
          ? current
          : firstMovementCategoryId(nextWorkspace.categories),
      );
    } catch {
      setAnnouncement(
        "No se pudo actualizar la vista completa; volver a cargar Horas para consultar las categorías actualizadas.",
      );
    }
  }, []);

  const handleMovementSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();

      if (submitting) {
        return;
      }

      setSubmitting(true);
      setOperationError(null);

      const payload = {
        categoryId: movementCategory,
        direction: operation === "RECOVERY" ? "CREDIT" : direction,
        duration: {
          hours: Number(durationHours),
          minutes: Number(durationMinutes),
        },
        movementDate,
        note: movementNote.trim() === "" ? null : movementNote.trim(),
        operation,
        tutorIds: selectedTutorIds,
      } as const;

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
        setOperationError(`No se registró ningún movimiento. ${getHoursErrorMessage(error)}`);
        setSubmitting(false);
        return;
      }

      setHistoryCache((current) => mergeHistory(current, result.movements));
      setWorkspace((current) => ({
        ...current,
        balances: applyMovementsToBalances(current.balances, result.movements),
      }));

      let refreshWarning: string | null = null;

      try {
        await refreshWorkspaceAndHistory();
      } catch {
        refreshWarning =
          "No se pudo actualizar la vista completa; volver a cargar Horas para consultar el saldo actualizado.";
      }

      const selectedCategory = workspace.categories.find(
        (option) => option.id === movementCategory,
      );
      const origin = result.origin
        ? formatActivityKind(result.origin.kind)
        : selectedCategory?.activityKind
          ? formatActivityKind(selectedCategory.activityKind)
          : "Carga manual";
      const affectedCount = result.movements.length;
      const mutationAnnouncement = `Se registraron movimientos para ${formatTutorCount(affectedCount)}. Origen: ${origin}.`;

      setAnnouncement(
        refreshWarning === null
          ? mutationAnnouncement
          : `${mutationAnnouncement} ${refreshWarning}`,
      );
      setMutationSuccess(true);
      setOperation("MOVEMENT");
      setDirection("CREDIT");
      setMovementCategory(firstMovementCategoryId(workspace.categories));
      setDurationHours("01");
      setDurationMinutes("30");
      setMovementDate(data.defaultMovementDate);
      setMovementNote("");
      setSubmitting(false);
      closeMovementDialog();
    },
    [
      closeMovementDialog,
      data.defaultMovementDate,
      direction,
      durationHours,
      durationMinutes,
      movementCategory,
      movementDate,
      movementNote,
      operation,
      refreshWorkspaceAndHistory,
      selectedTutorIds,
      submitting,
      workspace.categories,
    ],
  );

  const currentHistoryEntries = historyBalance
    ? historyCache[historyBalance.tutor.id] ?? []
    : [];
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

            {screenState === "loading" && <BalanceList balances={[]} loading onHistory={openHistory} />}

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
                <BalanceList balances={filteredBalances} onHistory={openHistory} />
              )}
          </>
        )}
      </div>

      <MovementDialog
        category={movementCategory}
        data={{ ...data, ...workspace, history: history }}
        date={movementDate}
        direction={direction}
        durationHours={durationHours}
        durationMinutes={durationMinutes}
        errorMessage={operationError}
        note={movementNote}
        onCategoryChange={handleCategoryChange}
        onClose={closeMovementDialog}
        onDateChange={setMovementDate}
        onDirectionChange={setDirection}
        onDurationHoursChange={setDurationHours}
        onDurationMinutesChange={setDurationMinutes}
        onNoteChange={setMovementNote}
        onOperationChange={handleOperationChange}
        onSubmit={handleMovementSubmit}
        onToggleAll={handleToggleAll}
        onToggleTutor={handleToggleTutor}
        open={movementDialogOpen}
        operation={operation}
        selectedTutorIds={selectedTutorIds}
        submitting={submitting}
        returnFocusRef={movementTriggerRef}
      />

      <HourCategorySheet
        onChange={() => void handleCategoryCatalogChange()}
        onOpenChange={setCategoryCatalogOpen}
        open={categoryCatalogOpen}
        returnFocusRef={categoryTriggerRef}
      />

      <MovementHistorySheet
        balance={historyBalance}
        entries={currentHistoryEntries}
        error={historyError}
        loading={historyLoading}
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
