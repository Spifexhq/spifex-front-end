import { createContext, useContext } from "react";

export const FeedbackStackContext = createContext<HTMLElement | null>(null);
export const SelectionStackContext = createContext<HTMLElement | null>(null);

export function useFeedbackStack() {
  return useContext(FeedbackStackContext);
}

/**
 * Selection bars live in their own layer below dialogs, so opening a preview or
 * edit panel covers them while keeping the selection intact.
 */
export function useSelectionStack() {
  return useContext(SelectionStackContext);
}
