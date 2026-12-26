import { useEffect, useRef } from "react";

import { SystemState } from "@/shared/components/system-state";
import type { SubmissionFailure } from "./hours-screen-utils";

/** Outcome of a failed submission; takes the focus only when it is outside its scroll region. */
export function SubmissionFailureMessage({ failure }: { failure: SubmissionFailure | null }) {
  const summaryRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const summary = summaryRef.current;
    const region = summary?.parentElement;
    if (!failure || !summary || !region) return;
    const summaryBounds = summary.getBoundingClientRect();
    const regionBounds = region.getBoundingClientRect();
    if (summaryBounds.top < regionBounds.top || summaryBounds.bottom > regionBounds.bottom) {
      summary.focus();
    }
  }, [failure]);

  return failure && <div ref={summaryRef} tabIndex={-1}>
    <SystemState variant="error" title={failure.title} description={failure.description} />
  </div>;
}
