"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { initialActionState, type ActionState } from "@/lib/validation/form";

function Btn({ label, variant }: { label: string; variant: "danger" | "secondary" | "primary" }) {
  const { pending } = useFormStatus();
  const cls = variant === "danger" ? "btn btn-danger btn-sm" : variant === "secondary" ? "btn btn-secondary btn-sm" : "btn btn-sm";
  return (
    <button type="submit" className={cls} disabled={pending}>
      {pending ? "…" : label}
    </button>
  );
}

/**
 * A one-button form for delete/publish-style actions, with an optional
 * confirmation prompt and inline error display.
 */
export function ActionButton({
  action,
  label,
  confirm,
  variant = "danger",
  hidden,
  children,
}: {
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>;
  label: string;
  confirm?: string;
  variant?: "danger" | "secondary" | "primary";
  hidden?: Record<string, string>;
  children?: React.ReactNode;
}) {
  const [state, formAction] = useActionState(action, initialActionState);
  return (
    <form
      action={formAction}
      className="inline-flex flex-col items-start gap-1"
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {children}
      <Btn label={label} variant={variant} />
      {!state.ok && state.message && <span role="alert" className="text-xs text-red max-w-xs whitespace-pre-line">{state.message}</span>}
    </form>
  );
}
