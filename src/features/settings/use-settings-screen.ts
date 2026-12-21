import type { FormEvent } from "react";
import type { SafeAdministrativeCycle } from "@/features/cycles/cycle-service";

import { useRef, useState } from "react";
import {
  type SettingsScreenProps,
  SettingsState,
  Feedback,
  CycleForm,
  EMPTY_CYCLE_FORM,
  LOAD_ERROR_FEEDBACK,
  type PendingOperation,
  SettingsRequestError,
  requestJson,
  getFeedbackMessage,
  loadSettings,
} from "./settings-screen-utils";

export function useSettingsScreen({
  currentCycle: initialCurrentCycle,
  cycles: initialCycles,
  initialErrorMessage,
  initialState,
}: SettingsScreenProps) {
  const [currentCycle, setCurrentCycle] = useState(initialCurrentCycle);
  const [cycles, setCycles] = useState(initialCycles);
  const [cycleForm, setCycleForm] = useState<CycleForm>(EMPTY_CYCLE_FORM);
  const [state, setState] = useState<SettingsState>(initialState ?? "default");
  const [feedback, setFeedback] = useState<Feedback | null>(
    initialErrorMessage === undefined
      ? null
      : { ...LOAD_ERROR_FEEDBACK, message: initialErrorMessage },
  );
  const [dataLoaded, setDataLoaded] = useState(initialErrorMessage === undefined);
  const [pendingOperation, setPendingOperation] = useState<PendingOperation>("save");
  const [closeConfirmationOpen, setCloseConfirmationOpen] = useState(false);
  const closeCycleTriggerRef = useRef<HTMLButtonElement | null>(null);
  const closeCycleHistoryRef = useRef<HTMLElement | null>(null);

  const isLoading = state === "loading";
  const screenState =
    currentCycle === null && state === "default" ? "required-action" : state;

  const runSettingsAction = async <T,>(
    action: () => Promise<T>,
    successMessage: string,
    onSuccess: (value: T) => void,
    operation: PendingOperation = "save",
  ): Promise<boolean> => {
    setPendingOperation(operation);
    setState("loading");
    setFeedback(null);

    try {
      const value = await action();
      onSuccess(value);
      setState("success");
      setFeedback({ kind: "success", message: successMessage });
      return true;
    } catch (error) {
      setState("error");
      setFeedback({ kind: "error", message: getFeedbackMessage(error) });
      return false;
    }
  };

  const refreshSettings = async () => {
    setPendingOperation("refresh");
    setState("loading");
    setFeedback(null);

    try {
      const next = await loadSettings();
      setCurrentCycle(next.currentCycle);
      setCycles(next.cycles);
      setDataLoaded(true);
      setState("default");
    } catch (error) {
      setState("error");
      setFeedback({
        ...LOAD_ERROR_FEEDBACK,
        description:
          error instanceof SettingsRequestError && error.code !== "internal_server_error"
            ? getFeedbackMessage(error)
            : LOAD_ERROR_FEEDBACK.description,
      });
    }
  };

  const handleCreateCycle = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    await runSettingsAction(
      async () => {
        const response = await requestJson<{ cycle?: SafeAdministrativeCycle; }>(
          "/api/admin/cycles",
          { method: "POST", body: JSON.stringify(cycleForm) },
        );

        if (response.cycle === undefined) {
          throw new SettingsRequestError("internal_server_error");
        }

        return response.cycle;
      },
      "El ciclo se creó correctamente.",
      (cycle) => {
        setCurrentCycle(cycle);
        setCycles((previous) => [
          cycle,
          ...previous.filter((previousCycle) => previousCycle.id !== cycle.id),
        ]);
        setCycleForm(EMPTY_CYCLE_FORM);
      },
      "create-cycle",
    );
  };

  const handleCloseCycle = async () => {
    if (currentCycle === null) {
      return;
    }

    await runSettingsAction(
      async () => {
        const response = await requestJson<{ cycle?: SafeAdministrativeCycle; }>(
          `/api/admin/cycles/${encodeURIComponent(currentCycle.id)}/close`,
          { method: "POST" },
        );

        if (response.cycle === undefined) {
          throw new SettingsRequestError("internal_server_error");
        }

        return response.cycle;
      },
      "El ciclo se cerró correctamente. El historial se conserva.",
      (cycle) => {
        setCurrentCycle(null);
        setCycles((previous) =>
          previous.map((previousCycle) =>
            previousCycle.id === cycle.id ? cycle : previousCycle,
          ),
        );
        setCloseConfirmationOpen(false);
      },
    );
  };

  return {
    closeCycleTriggerRef,
    closeCycleHistoryRef,
    isLoading,
    pendingOperation,
    dataLoaded,
    screenState,
    refreshSettings,
    handleCreateCycle,
    handleCloseCycle,
    currentCycle,
    cycles,
    cycleForm,
    setCycleForm,
    state,
    feedback,
    closeConfirmationOpen,
    setCloseConfirmationOpen,
  };
}
