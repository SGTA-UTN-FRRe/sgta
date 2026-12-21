import type { ReactNode } from "react";
import { CheckCircle2 } from "lucide-react";
import { SystemState } from "@/shared/components/system-state";

import type { Feedback } from "./settings-screen-utils";

export function FeedbackBanner({
  feedback,
  retryAction,
}: {
  /** Offered only for load failures. */
  retryAction: ReactNode;
  feedback: Feedback;
}) {
  if (feedback.kind === "error") {
    return (
      <SystemState
        variant="error"
        title={feedback.message}
        description={feedback.description}
        action={feedback.retry ? retryAction : undefined}
      />
    );
  }
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Resultado de configuración"
      className="flex items-start gap-3 border-l-2 border-success px-4 py-3 text-sm text-foreground"
    >
      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
      <span>{feedback.message}</span>
    </div>
  );
}
