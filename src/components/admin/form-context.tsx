"use client";

import { createContext, useContext } from "react";
import type { ActionState } from "@/lib/validation/form";

export const FormStateContext = createContext<ActionState>({ ok: true });
export const useFormState = () => useContext(FormStateContext);

/** The value a field should show: echoed submission after an error, else its default. */
export function useFieldValue(name: string, defaultValue: string | null | undefined): string {
  const state = useFormState();
  if (state.values && state.submission) {
    const v = state.values[name];
    return Array.isArray(v) ? (v[0] ?? "") : (v ?? "");
  }
  return defaultValue ?? "";
}

export function useFieldError(name: string): string | undefined {
  return useFormState().fieldErrors?.[name]?.[0];
}
