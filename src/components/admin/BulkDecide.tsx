"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { initialActionState, type ActionState } from "@/lib/validation/form";

export interface BulkAction {
  value: string;
  label: string;
  /** Shown in the note box; whether the note is required for this action. */
  notePlaceholder: string;
  noteRule: "optional" | "required" | string;
  /** Submit button text; defaults to "<label> selected". */
  button?: string;
}

/**
 * A review list as one form: a checkbox per undecided row (name="ids",
 * rendered by the page) and a bar to decide every ticked row at once.
 */
export function BulkDecide({
  action,
  actions,
  noun,
  children,
  selectable,
  formId,
}: {
  action: (p: ActionState, fd: FormData) => Promise<ActionState>;
  actions: BulkAction[];
  /** Singular and plural, e.g. ["proposal", "proposals"]. */
  noun: [string, string];
  children: React.ReactNode;
  selectable: number;
  /**
   * When the rows hold forms of their own (per-row buttons), forms cannot
   * nest: give an id, render the checkboxes with form={formId}, and the list
   * is placed after the bar instead of inside the form.
   */
  formId?: string;
}) {
  const [state, formAction, pending] = useActionState(action, initialActionState);
  const form = useRef<HTMLFormElement>(null);
  const [count, setCount] = useState(0);
  const [choice, setChoice] = useState<string>(actions[0]!.value);
  const current = actions.find((a) => a.value === choice) ?? actions[0]!;
  const boxes = () =>
    formId
      ? Array.from(document.querySelectorAll<HTMLInputElement>(`input[name="ids"][form="${formId}"]`))
      : Array.from(form.current?.querySelectorAll<HTMLInputElement>('input[name="ids"]') ?? []);
  const recount = () => setCount(boxes().filter((b) => b.checked).length);
  // Checkboxes outside the form do not bubble their changes to it.
  useEffect(() => {
    if (!formId) return;
    const on = (e: Event) => {
      const t = e.target as HTMLInputElement | null;
      if (t?.name === "ids" && t.getAttribute("form") === formId) setCount(Array.from(document.querySelectorAll<HTMLInputElement>(`input[name="ids"][form="${formId}"]`)).filter((b) => b.checked).length);
    };
    document.addEventListener("change", on);
    return () => document.removeEventListener("change", on);
  }, [formId]);
  const all = selectable > 0 && count === selectable;

  const bulkForm = (
    <form
      ref={form}
      id={formId}
      onChange={recount}
      onSubmit={(e) => {
        // Submitted by hand (not through the form's action prop) so React does not
        // clear the ticked boxes and the note when a decision is refused.
        e.preventDefault();
        const n = boxes().filter((b) => b.checked).length;
        if (!n || !window.confirm(`${current.label} ${n} ${n === 1 ? noun[0] : noun[1]}? Each is recorded in the change history.`)) return;
        const fd = new FormData(e.currentTarget);
        startTransition(() => formAction(fd));
      }}
    >
      {state.message && (
        <div role={state.ok ? "status" : "alert"} className={`mb-3 border-l-4 px-3 py-2 text-sm whitespace-pre-line ${state.ok ? "border-ok bg-ok/10" : "border-red bg-red/10 text-red-2"}`}>
          {state.message}
        </div>
      )}
      {selectable > 0 && (
        <div className="sticky top-0 z-10 mb-2 flex flex-wrap items-end gap-3 border border-rule bg-paper px-3 py-2 text-sm shadow-sm">
          <label className="flex items-center gap-2 self-center">
            <input
              type="checkbox"
              checked={all}
              onChange={(e) => {
                for (const b of boxes()) b.checked = e.target.checked;
                recount();
              }}
              aria-label={`Select every undecided ${noun[0]} shown`}
            />
            <span className="display text-xs font-semibold tracking-wider text-ink-2">{count ? `${count} selected` : "Select all"}</span>
          </label>
          <label>
            <span className="display text-xs font-semibold tracking-wider text-ink-2 block">Action</span>
            <select name="action" className="field-input" value={choice} onChange={(e) => setChoice(e.target.value)}>
              {actions.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
            </select>
          </label>
          <label className="grow min-w-60">
            <span className="display text-xs font-semibold tracking-wider text-ink-2 block">Note ({current.noteRule})</span>
            <input name="note" className="field-input w-full" placeholder={current.notePlaceholder} />
          </label>
          <button className="btn btn-sm" type="submit" disabled={!count || pending}>
            {pending ? "Working…" : current.button ?? `${current.label} selected`}
          </button>
        </div>
      )}
      {!formId && children}
    </form>
  );
  return formId ? (
    <>
      {bulkForm}
      {children}
    </>
  ) : (
    bulkForm
  );
}
