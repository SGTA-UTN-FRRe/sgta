"use client";

import { CheckCircle2, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { SafeHourCycle, SafeHourMovement, SafeHourMovementPage, SafeHourReversalResult } from "./hour-service";
import type { HoursScreenState, HoursStateDetail } from "./hours-screen-types";
import { EmptyState } from "@/shared/components/empty-state";
import { PageHeader } from "@/shared/components/page-header";
import { SystemState } from "@/shared/components/system-state";
import { ActionLink, HoursNotice } from "./hours-notice";
import { HistoryFilters } from "./movement-history-filters";
import { MovementHistoryTable } from "./movement-history-table";
import { ReversalDialog } from "./movement-reversal-dialog";
import { movementHistoryHref } from "./hour-navigation";
import { getRejectionCode, requestJson } from "./hour-request";
import {
  defaultStateDetails, describeReversalFailure, emptyHistoryFilters, getErrorMessage, hasActiveHistoryFilters,
  insertLinkedMovements, mergeMovements, movementPageUrl, refreshLimit,
  type HistoryFilterValues,
} from "./movement-history-utils";

export type MovementHistoryScreenState = HoursScreenState;

export interface MovementHistoryScreenProps {
  /** Closed cycles whose history stays consultable; the active period is always offered. */
  closedCycles: Pick<SafeHourCycle, "id" | "name">[];
  dataDescription: string;
  initialCategoryId?: string;
  /** A closed cycle to open, or `null` for the active period. */
  initialCycleId: string | null;
  initialErrorMessage?: string;
  /** First page for the initial filters, or `null` when it could not be read. */
  initialPage: SafeHourMovementPage | null;
  initialState?: MovementHistoryScreenState;
  initialStateDetail?: HoursStateDetail;
  initialTutorId?: string;
}

/** The read in progress. Starting another one discards it. */
type HistoryRequest = "period" | "filters" | "more" | "refresh";

export function MovementHistoryScreen({
  closedCycles,
  dataDescription,
  initialCategoryId,
  initialCycleId,
  initialErrorMessage,
  initialPage,
  initialState = "default",
  initialStateDetail,
  initialTutorId,
}: MovementHistoryScreenProps) {
  const [page, setPage] = useState(initialPage);
  const [filters, setFilters] = useState<HistoryFilterValues>({
    ...emptyHistoryFilters,
    cycleId: initialCycleId ?? "",
    tutorId: initialTutorId ?? "",
    categoryId: initialCategoryId ?? "",
  });
  /** Both rows of each new reversal, kept until the filters change even when they stop matching. */
  const [linkedMovements, setLinkedMovements] = useState<SafeHourMovement[]>([]);
  const [countKnown, setCountKnown] = useState(true);
  const [request, setRequest] = useState<HistoryRequest | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [moreFailed, setMoreFailed] = useState(false);
  const [announcement, setAnnouncement] = useState<string | null>(null);
  const [mutationSuccess, setMutationSuccess] = useState(false);
  const [reversalTarget, setReversalTarget] = useState<SafeHourMovement | null>(null);
  const [reversalError, setReversalError] = useState<string | null>(null);
  const [reversingMovementId, setReversingMovementId] = useState<string | null>(null);
  const reversalTriggerRef = useRef<HTMLElement | null>(null);
  /** Movements with a reversal attempt whose outcome is unknown. */
  const unconfirmedReversalsRef = useRef(new Set<string>());
  const requestRef = useRef<AbortController | null>(null);
  const countRef = useRef<HTMLParagraphElement | null>(null);

  const movements = useMemo(
    () => insertLinkedMovements(page?.movements ?? [], linkedMovements),
    [linkedMovements, page],
  );
  const hasActiveFilters = hasActiveHistoryFilters(filters);
  const periodLoading = request === "period" || initialState === "loading";
  const listLoading = periodLoading || request === "filters";
  const screenState: MovementHistoryScreenState =
    initialState === "error" || initialState === "required-action"
      ? initialState
      : listLoading
        ? "loading"
        : mutationSuccess
          ? "success"
          : movements.length === 0 && requestError === null
            ? hasActiveFilters ? "search-empty" : "empty"
            : "default";
  const stateDetail =
    initialStateDetail ??
    defaultStateDetails[screenState] ??
    defaultStateDetails.error!;
  const backHref = filters.tutorId
    ? `/admin/hours#balance-${encodeURIComponent(filters.tutorId)}`
    : "/admin/hours";
  const countVisible = page !== null && countKnown && !listLoading && requestError === null;

  useEffect(() => {
    window.history.replaceState(
      null,
      "",
      movementHistoryHref(filters.cycleId, filters.tutorId, filters.categoryId),
    );
  }, [filters.categoryId, filters.cycleId, filters.tutorId]);

  useEffect(() => () => requestRef.current?.abort(), []);

  /** Aborts the previous read, so a late response never replaces a newer one. */
  const readPage = useCallback(async (
    kind: HistoryRequest,
    url: string,
    onPage: (next: SafeHourMovementPage) => void,
    onError: (error: unknown) => void,
  ) => {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setRequest(kind);

    try {
      const next = await requestJson<SafeHourMovementPage>(url, { signal: controller.signal });
      if (controller.signal.aborted) return;
      onPage(next);
    } catch (error) {
      if (controller.signal.aborted) return;
      onError(error);
    }

    setRequest(null);
  }, []);

  const replacePage = useCallback((next: SafeHourMovementPage) => {
    setPage(next);
    setCountKnown(true);
    setRequestError(null);
  }, []);

  const loadFilters = useCallback((next: HistoryFilterValues, kind: "period" | "filters") => {
    setFilters(next);
    setLinkedMovements([]);
    setRequestError(null);
    setMoreFailed(false);
    setMutationSuccess(false);
    setAnnouncement(null);
    void readPage(kind, movementPageUrl(next), replacePage, (error) =>
      setRequestError(getErrorMessage(error)),
    );
  }, [readPage, replacePage]);

  const clearFilters = useCallback(() => {
    loadFilters({ ...emptyHistoryFilters, cycleId: filters.cycleId }, "filters");
    setAnnouncement("Los filtros se limpiaron y el historial completo volvió a quedar visible.");
  }, [filters.cycleId, loadFilters]);

  const loadMore = useCallback(() => {
    if (!page?.nextCursor) return;

    setMoreFailed(false);
    void readPage(
      "more",
      movementPageUrl(filters, { cursor: page.nextCursor }),
      (next) => {
        setPage((current) => ({
          ...next,
          movements: mergeMovements(current?.movements ?? [], next.movements),
        }));
        // The last page removes the button that had the focus.
        if (next.nextCursor === null) {
          window.requestAnimationFrame(() => countRef.current?.focus());
        }
      },
      () => setMoreFailed(true),
    );
  }, [filters, page, readPage]);

  /** Reads the loaded rows again; the server is the only source of the total. */
  const refreshLoadedRows = useCallback(() => {
    setMoreFailed(false);
    void readPage(
      "refresh",
      movementPageUrl(filters, { limit: refreshLimit(page?.movements.length ?? 0) }),
      replacePage,
      () => setCountKnown(false),
    );
  }, [filters, page, readPage, replacePage]);

  const openReversal = useCallback(
    (movement: SafeHourMovement, trigger: HTMLElement) => {
      reversalTriggerRef.current = trigger;
      setMutationSuccess(false);
      setAnnouncement(null);
      setReversalError(null);
      setReversalTarget(movement);
    },
    [],
  );

  const closeReversal = useCallback(() => {
    setReversalTarget(null);
    setReversalError(null);
  }, []);

  const handleReverse = useCallback(async () => {
    if (reversalTarget === null || reversingMovementId !== null) {
      return;
    }

    const targetId = reversalTarget.id;
    setReversingMovementId(targetId);
    setReversalError(null);

    try {
      const { original, reversal } = await requestJson<SafeHourReversalResult>(
        `/api/admin/hours/movements/${encodeURIComponent(targetId)}/reverse`,
        { method: "POST" },
      );
      setPage((current) => current && {
        ...current,
        movements: current.movements.map((movement) => movement.id === original.id ? original : movement),
      });
      setLinkedMovements((current) => mergeMovements(current, [original, reversal]));
      setAnnouncement(
        "El movimiento fue revertido. El original permanece visible y la compensación quedó registrada.",
      );
      setMutationSuccess(true);
      setReversingMovementId(null);
      closeReversal();
      refreshLoadedRows();
    } catch (error) {
      const code = getRejectionCode(error);
      setReversalError(describeReversalFailure(error, unconfirmedReversalsRef.current.has(targetId)));
      setReversingMovementId(null);
      if (code === null) unconfirmedReversalsRef.current.add(targetId);
      // Another request stored the reversal: show it.
      if (code === "movement_already_reversed") refreshLoadedRows();
    }
  }, [closeReversal, refreshLoadedRows, reversalTarget, reversingMovementId]);

  return (
    <>
      <div data-slot="movement-history-screen" data-state={screenState}>
        <PageHeader
          breadcrumbs={[{ href: backHref, label: "Horas" }, { label: "Movimientos" }]}
          description={dataDescription}
          title="Movimientos"
        />
        {screenState === "success" && <HoursNotice
          title="Reversión registrada" tone="success"
          icon={<CheckCircle2 aria-hidden="true" className="size-5" />}
          description={announcement ?? "La reversión se registró y el historial se actualizó."}
        />}
        {announcement && screenState !== "success" && <p role="status" className="sr-only">{announcement}</p>}
        {(screenState === "error" || screenState === "required-action") ? (
          <SystemState
            variant={screenState} title={stateDetail.title}
            description={initialErrorMessage ?? stateDetail.description}
            action={<ActionLink href={stateDetail.actionHref ?? movementHistoryHref()} label={stateDetail.actionLabel ?? "Reintentar"} />}
          />
        ) : (
          <div className="space-y-4 pt-6">
            {requestError && <SystemState
              variant="error" headingLevel={2} title="No se pudo actualizar el historial" description={requestError}
              action={<Button onClick={() => loadFilters(filters, "filters")} variant="outline">Reintentar</Button>}
            />}
            <fieldset disabled={periodLoading} className="min-w-0">
              <legend className="sr-only">Filtros de movimientos</legend>
              <HistoryFilters
                closedCycles={closedCycles} disabled={periodLoading} filters={filters}
                options={page?.filterOptions ?? { tutors: [], categories: [] }}
                hasActiveFilters={hasActiveFilters} onClear={clearFilters}
                resultCount={countVisible ? page.total : undefined}
                onChange={(change) => loadFilters({ ...filters, ...change }, "filters")}
                onCycleChange={(cycleId) =>
                  loadFilters({ ...filters, cycleId, tutorId: "", categoryId: "" }, "period")}
              />
            </fieldset>
            <p aria-live="polite" className="sr-only">
              {listLoading ? "Consultando movimientos…" : screenState === "search-empty"
                ? "No hay resultados para los filtros actuales." : null}
            </p>
            {(listLoading || movements.length > 0 || requestError === null) && <MovementHistoryTable
              movements={movements} loading={listLoading}
              onReverse={openReversal} reverseDisabled={reversingMovementId !== null}
              empty={<EmptyState title={hasActiveFilters ? "No encontramos movimientos" : "Todavía no hay movimientos"}
                description={hasActiveFilters ? "Probar con otro filtro o limpiar la búsqueda actual." : "Los movimientos registrados en el período seleccionado aparecerán aquí."}
                action={hasActiveFilters ? <Button onClick={clearFilters} variant="outline">Limpiar filtros</Button> : undefined}
              />}
            />}
            {movements.length > 0 && !listLoading && <div className="flex flex-col items-start gap-3">
              {countVisible && <p ref={countRef} tabIndex={-1} aria-live="polite" className="text-sm text-muted-foreground tabular-nums">
                Se muestran {page.movements.length} de {page.total} movimientos.
              </p>}
              {moreFailed ? <SystemState
                variant="error" headingLevel={2} title="No se pudieron cargar más movimientos."
                action={<Button onClick={loadMore} variant="outline">Reintentar</Button>}
              /> : page?.nextCursor && requestError === null && <Button
                disabled={request !== null} onClick={loadMore} variant="outline"
              >
                {request === "more" && <RefreshCw aria-hidden="true" className="animate-spin" />}
                {request === "more" ? "Cargando movimientos…" : "Cargar más movimientos"}
              </Button>}
            </div>}
          </div>
        )}
      </div>
      <ReversalDialog
        error={reversalError} onClose={closeReversal}
        onConfirm={() => void handleReverse()} submitting={reversingMovementId !== null} target={reversalTarget}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const trigger = reversalTriggerRef.current;
          if (trigger?.isConnected) trigger.focus();
          else document.querySelector<HTMLElement>("h1")?.focus();
          reversalTriggerRef.current = null;
        }}
      />
    </>
  );
}
