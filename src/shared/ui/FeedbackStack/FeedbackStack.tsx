import { useState, type ReactNode } from "react";
import { FeedbackStackContext, SelectionStackContext } from "./context";

/**
 * Bottom-center portal targets.
 *
 * Transient feedback (snackbars, confirmations) stays above dialogs. Selection
 * bars use a separate lower layer so preview and edit panels cover them instead
 * of competing for the same space.
 */
export function FeedbackStackProvider({ children }: { children: ReactNode }) {
  const [feedbackNode, setFeedbackNode] = useState<HTMLDivElement | null>(null);
  const [selectionNode, setSelectionNode] = useState<HTMLDivElement | null>(null);
  return (
    <FeedbackStackContext.Provider value={feedbackNode}>
      <SelectionStackContext.Provider value={selectionNode}>
        {children}
        <div className="pointer-events-none fixed inset-x-0 bottom-[max(1rem,env(safe-area-inset-bottom))] z-[10020] flex flex-col items-center gap-3 sm:bottom-6">
          <div ref={setSelectionNode} className="contents" />
        </div>
        <div className="pointer-events-none fixed inset-x-0 bottom-[max(1rem,env(safe-area-inset-bottom))] z-[15000] flex flex-col items-center gap-3 sm:bottom-6">
          <div ref={setFeedbackNode} className="contents" />
        </div>
      </SelectionStackContext.Provider>
    </FeedbackStackContext.Provider>
  );
}
