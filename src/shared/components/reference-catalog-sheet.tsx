"use client";

import type { ReactNode, RefObject } from "react";
import { CheckCircle2, Power, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import {
  CATALOG_LOAD_ERROR_TITLE,
  type CatalogFeedback,
  type ReferenceCatalog,
  type ReferenceStatus,
} from "@/shared/reference-catalog";
import { StatusBadge } from "./status-badge";
import { SystemState } from "./system-state";

/**
 * Right sheet that hosts one reference catalog beside the workflow that uses it. Its content
 * mounts on open, so the catalog inside reads its complete list on every opening.
 */
export function ReferenceCatalogSheet({
  children,
  onOpenChange,
  open,
  returnFocusRef,
}: {
  children: ReactNode;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  /** Receives focus on close; the page heading does when it is missing or detached. */
  returnFocusRef: RefObject<HTMLElement | null>;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        className="gap-0"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const trigger = returnFocusRef.current;
          if (trigger?.isConnected) trigger.focus();
          else document.querySelector<HTMLElement>("h1")?.focus();
        }}
        size="wide"
      >
        {children}
      </SheetContent>
    </Sheet>
  );
}

function PendingLine({ label }: { label: string }) {
  return (
    <div aria-label={label} aria-live="polite" className="space-y-3 text-sm text-muted-foreground" role="status">
      <p>{label}…</p>
      <Skeleton className="h-2 w-full" />
    </div>
  );
}

function CatalogFeedbackBanner({ feedback }: { feedback: CatalogFeedback }) {
  if (feedback.kind === "error") {
    return <SystemState className="py-0" title={feedback.message} variant="error" />;
  }

  return (
    <div
      aria-label="Resultado del catálogo"
      aria-live="polite"
      className="flex items-start gap-3 border-l-2 border-success px-4 py-3 text-sm text-foreground"
      role="status"
    >
      <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
      <span>{feedback.message}</span>
    </div>
  );
}

/** Header, read states, and mutation feedback shared by every catalog sheet. */
export function ReferenceCatalogPanel<TData>({
  activeCount,
  catalog,
  children,
  description,
  title,
}: {
  activeCount: number | null;
  catalog: ReferenceCatalog<TData>;
  /** Form and list, rendered once the catalog is read. */
  children: (data: TData) => ReactNode;
  description: string;
  title: string;
}) {
  return (
    <>
      <SheetHeader className="border-b border-border p-6 pr-16">
        <div className="flex flex-wrap items-center gap-3">
          <SheetTitle>{title}</SheetTitle>
          {activeCount !== null && <StatusBadge label={`${activeCount} activas`} variant="info" />}
        </div>
        <SheetDescription>{description}</SheetDescription>
      </SheetHeader>

      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-6 py-6">
        {catalog.loadState === "loading" && <PendingLine label="Cargando catálogo" />}

        {catalog.loadState === "error" && (
          <SystemState
            action={
              <Button onClick={catalog.retry} size="sm" type="button" variant="outline">
                <RefreshCw aria-hidden="true" />
                Reintentar
              </Button>
            }
            className="py-0"
            description={catalog.loadErrorDescription}
            title={CATALOG_LOAD_ERROR_TITLE}
            variant="error"
          />
        )}

        {catalog.loadState === "ready" && catalog.data !== null && (
          <>
            {catalog.feedback && <CatalogFeedbackBanner feedback={catalog.feedback} />}
            {catalog.pending && <PendingLine label="Guardando cambios" />}
            {children(catalog.data)}
          </>
        )}
      </div>
    </>
  );
}

export function CatalogStatusAction({
  disabled,
  entityLabel,
  onClick,
  status,
}: {
  disabled: boolean;
  entityLabel: string;
  onClick: () => void;
  status: ReferenceStatus;
}) {
  const actionLabel = status === "INACTIVE" ? "Activar" : "Inactivar";

  return (
    <Button
      aria-label={`${actionLabel} ${entityLabel}`}
      disabled={disabled}
      onClick={onClick}
      size="sm"
      type="button"
      variant="outline"
    >
      <Power aria-hidden="true" />
      {actionLabel}
    </Button>
  );
}

export function CatalogStatusBadge({ status }: { status: ReferenceStatus }) {
  return (
    <StatusBadge
      label={status === "ACTIVE" ? "Activa" : "Inactiva"}
      variant={status === "ACTIVE" ? "success" : "neutral"}
    />
  );
}

export function CatalogEmptyLine({ children }: { children: string }) {
  return <p className="py-3 text-sm text-muted-foreground">{children}</p>;
}

/** Moves focus back to a form field once a failed save re-enables it. */
export function focusCatalogField(id: string) {
  window.setTimeout(() => document.getElementById(id)?.focus(), 0);
}
