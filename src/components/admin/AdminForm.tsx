"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { initialActionState, type ActionState } from "@/lib/validation/form";
import { FormStateContext } from "./form-context";

type Action = (prev: ActionState, fd: FormData) => Promise<ActionState>;

function SubmitButton({ label, className }: { label: string; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={`btn ${className ?? ""}`} disabled={pending}>
      {pending ? "Saving…" : label}
    </button>
  );
}

/**
 * Admin form wrapper: runs a server action, shows its message and field
 * errors, and re-displays the submitted values when validation fails.
 */
export function AdminForm({
  action,
  children,
  submitLabel = "Save",
  reasonField = false,
  compact = false,
  extraButtons,
}: {
  action: Action;
  children: React.ReactNode;
  submitLabel?: string;
  /** Show the optional "reason for change" box recorded in the change history. */
  reasonField?: boolean;
  compact?: boolean;
  extraButtons?: React.ReactNode;
}) {
  const [state, formAction] = useActionState(action, initialActionState);
  const reasonError = state.fieldErrors?._reason?.[0];
  return (
    <form action={formAction} className={compact ? "space-y-2" : "space-y-5"} noValidate>
      {state.message && (
        <div
          role={state.ok ? "status" : "alert"}
          className={`border-l-4 px-3 py-2 text-sm ${state.ok ? "border-ok bg-ok/10" : "border-red bg-red/10 text-red-2"}`}
        >
          {state.message}
        </div>
      )}
      <FormStateContext.Provider value={state}>
        <div key={state.submission ?? 0} className={compact ? "space-y-2" : "space-y-5"}>
          {children}
          {reasonField && (
            <label className="block">
              <span className="display text-xs font-semibold tracking-wider text-ink-3">Reason for change (recorded in history)</span>
              <input
                name="_reason"
                defaultValue={typeof state.values?._reason === "string" ? state.values._reason : ""}
                className="field-input mt-1"
                aria-invalid={reasonError ? true : undefined}
                placeholder="Optional — e.g. corrected per official box score"
              />
              {reasonError && <span className="text-xs text-red">{reasonError}</span>}
            </label>
          )}
        </div>
      </FormStateContext.Provider>
      <div className="flex items-center gap-2">
        <SubmitButton label={submitLabel} className={compact ? "btn-sm" : undefined} />
        {extraButtons}
      </div>
    </form>
  );
}
