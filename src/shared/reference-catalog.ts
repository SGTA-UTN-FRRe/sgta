"use client";

import { useCallback, useEffect, useState } from "react";

export type ReferenceStatus = "ACTIVE" | "INACTIVE";

export type CatalogFeedback = { kind: "error" | "success"; message: string };

export type CatalogLoadState = "loading" | "ready" | "error";

export const CATALOG_LOAD_ERROR_TITLE = "No se pudo cargar el catálogo.";
const CATALOG_LOAD_ERROR_DESCRIPTION = "Reintentar para volver a consultar los datos.";

const sharedCatalogMessages: Record<string, string> = {
  unauthorized: "La sesión expiró. Volver a iniciar sesión para continuar.",
  forbidden: "La cuenta no tiene permisos para administrar este catálogo.",
  invalid_request: "Revisar los datos ingresados antes de guardar.",
  status_already_set: "El estado seleccionado ya está aplicado.",
  internal_server_error: "No se pudieron guardar los cambios. Intentar nuevamente.",
};

export class CatalogRequestError extends Error {
  readonly code: string;
  /** Request fields named by validation issues, such as `activityKind`. */
  readonly issuePaths: readonly string[];

  constructor(code: string, issuePaths: readonly string[] = []) {
    super(code);
    this.name = "CatalogRequestError";
    this.code = code;
    this.issuePaths = issuePaths;
  }
}

function readIssuePaths(issues: unknown) {
  if (!Array.isArray(issues)) return [];

  return issues.flatMap((issue) => {
    if (typeof issue !== "object" || issue === null || !("path" in issue)) return [];
    const path = (issue as { path?: unknown }).path;
    return Array.isArray(path) ? path.filter((part): part is string => typeof part === "string") : [];
  });
}

/** Reads a JSON catalog endpoint and raises the API error code as a `CatalogRequestError`. */
export async function requestCatalogJson<T>(input: string, init?: RequestInit): Promise<T> {
  let response: Response;

  try {
    response = await fetch(input, {
      ...init,
      headers: { accept: "application/json", "content-type": "application/json", ...init?.headers },
    });
  } catch {
    throw new CatalogRequestError("internal_server_error");
  }

  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const error = typeof body === "object" && body !== null ? (body as { error?: unknown; issues?: unknown }) : {};
    throw new CatalogRequestError(
      typeof error.error === "string" ? error.error : "internal_server_error",
      readIssuePaths(error.issues),
    );
  }

  return body as T;
}

/** Reads the one catalog value a mutation returns under `key`. */
export async function requestCatalogItem<T>(input: string, key: string, init?: RequestInit): Promise<T> {
  const body = await requestCatalogJson<Record<string, unknown> | null>(input, init);
  const item = body?.[key];

  if (item === undefined || item === null) {
    throw new CatalogRequestError("internal_server_error");
  }

  return item as T;
}

export function catalogErrorMessage(error: unknown, messages: Record<string, string>) {
  const code = error instanceof CatalogRequestError ? error.code : "internal_server_error";
  return messages[code] ?? sharedCatalogMessages[code] ?? sharedCatalogMessages.internal_server_error;
}

function catalogLoadErrorDescription(error: unknown) {
  if (error instanceof CatalogRequestError && (error.code === "unauthorized" || error.code === "forbidden")) {
    return sharedCatalogMessages[error.code];
  }

  return CATALOG_LOAD_ERROR_DESCRIPTION;
}

export function sortByName<T extends { name: string }>(items: readonly T[]) {
  return [...items].sort((left, right) =>
    left.name.localeCompare(right.name, "es-AR", { sensitivity: "base" }),
  );
}

export function upsertById<T extends { id: string }>(items: readonly T[], next: T) {
  return items.some((item) => item.id === next.id)
    ? items.map((item) => (item.id === next.id ? next : item))
    : [...items, next];
}

export function nextReferenceStatus(status: ReferenceStatus): ReferenceStatus {
  return status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
}

export interface ReferenceCatalog<TData> {
  data: TData | null;
  loadState: CatalogLoadState;
  loadErrorDescription: string;
  retry: () => void;
  pending: boolean;
  feedback: CatalogFeedback | null;
  clearFeedback: () => void;
  reportError: (message: string) => void;
  /** Runs one mutation; resolves `false` when it failed and its reason is in `feedback`. */
  run: <R>(
    action: () => Promise<R>,
    successMessage: string,
    update: (data: TData, result: R) => TData,
  ) => Promise<boolean>;
}

/**
 * State, reads, and feedback of one catalog sheet. Mount it inside the sheet content so every
 * opening reads the complete catalog again. `load` must be stable across renders.
 */
export function useReferenceCatalog<TData>({
  load,
  messages,
  onChange,
}: {
  load: () => Promise<TData>;
  messages: Record<string, string>;
  /** Called with the updated catalog after every successful mutation. */
  onChange?: (data: TData) => void;
}): ReferenceCatalog<TData> {
  const [data, setData] = useState<TData | null>(null);
  const [loadState, setLoadState] = useState<CatalogLoadState>("loading");
  const [loadErrorDescription, setLoadErrorDescription] = useState(CATALOG_LOAD_ERROR_DESCRIPTION);
  const [reloadToken, setReloadToken] = useState(0);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<CatalogFeedback | null>(null);

  useEffect(() => {
    let active = true;

    load()
      .then((next) => {
        if (!active) return;
        setData(next);
        setLoadState("ready");
      })
      .catch((error: unknown) => {
        if (!active) return;
        setLoadErrorDescription(catalogLoadErrorDescription(error));
        setLoadState("error");
      });

    return () => {
      active = false;
    };
  }, [load, reloadToken]);

  const retry = useCallback(() => {
    setLoadState("loading");
    setReloadToken((token) => token + 1);
  }, []);

  const clearFeedback = useCallback(() => setFeedback(null), []);
  const reportError = useCallback((message: string) => setFeedback({ kind: "error", message }), []);

  const run = useCallback(
    async <R,>(action: () => Promise<R>, successMessage: string, update: (data: TData, result: R) => TData) => {
      setPending(true);
      setFeedback(null);

      try {
        const result = await action();
        // Forms and row actions stay disabled while a mutation is pending, so `data` is current.
        if (data !== null) {
          const updated = update(data, result);
          setData(updated);
          onChange?.(updated);
        }
        setFeedback({ kind: "success", message: successMessage });
        return true;
      } catch (error) {
        setFeedback({ kind: "error", message: catalogErrorMessage(error, messages) });
        return false;
      } finally {
        setPending(false);
      }
    },
    [data, messages, onChange],
  );

  return { data, loadState, loadErrorDescription, retry, pending, feedback, clearFeedback, reportError, run };
}
