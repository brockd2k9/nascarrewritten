"use client";

import { useActionState, useRef, useState } from "react";
import { initialActionState, type ActionState } from "@/lib/validation/form";

const ACTIONS = [
  { value: "APPROVE", label: "Approve" },
  { value: "REJECT", label: "Reject" },
  { value: "DEFER", label: "Defer" },
  { value: "REQUEST_RESEARCH", label: "Request research" },
] as const;

/**
 * The review list as one form: a checkbox per open proposal (name="ids",
 * rendered by the page) and a bar to decide every ticked proposal at once.
 */
export function BulkDecide({ action, children, selectable }: { action: (p: ActionState, fd: FormData) => Promise<ActionState>; children: React.ReactNode; selectable: number }) {
  const [state, formAction, pending] = useActionState(action, initialActionState);
  const form = useRef<HTMLFormElement>(null);
  const [count, setCount] = useState(0);
  const [choice, setChoice] = useState<string>("APPROVE");
  const boxes = () => Array.from(form.current?.querySelectorAll<HTMLInputElement>('input[name="ids"]') ?? []);
  const recount = () => setCount(boxes().filter((b) => b.checked).length);
  const all = selectable > 0 && count === selectable;

  return (
    <form
      ref={form}
      action={formAction}
      onChange={recount}
      onSubmit={(e) => {
        const n = boxes().filter((b) => b.checked).length;
        const verb = ACTIONS.find((a) => a.value === choice)!.label.toLowerCase();
        if (!n || !window.confirm(`${verb[0]!.toUpperCase()}${verb.slice(1)} ${n} proposal${n === 1 ? "" : "s"}? Each is recorded in the change history.`)) e.preventDefault();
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
              aria-label="Select every open proposal shown"
            />
            <span className="display text-xs font-semibold tracking-wider text-ink-2">{count ? `${count} selected` : "Select all"}</span>
          </label>
          <label>
            <span className="display text-xs font-semibold tracking-wider text-ink-2 block">Action</span>
            <select name="action" className="field-input" value={choice} onChange={(e) => setChoice(e.target.value)}>
              {ACTIONS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
            </select>
          </label>
          <label className="grow min-w-60">
            <span className="display text-xs font-semibold tracking-wider text-ink-2 block">Note {choice === "APPROVE" ? "(optional)" : "(required)"}</span>
            <input name="note" className="field-input w-full" placeholder={choice === "APPROVE" ? "Recorded with every decision" : choice === "REJECT" ? "Why they are rejected" : choice === "DEFER" ? "Why, and until when" : "What research is needed"} />
          </label>
          <button className="btn btn-sm" type="submit" disabled={!count || pending}>
            {pending ? "Working…" : `${ACTIONS.find((a) => a.value === choice)!.label} selected`}
          </button>
        </div>
      )}
      {children}
    </form>
  );
}
