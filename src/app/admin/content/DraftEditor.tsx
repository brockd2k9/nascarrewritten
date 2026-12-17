"use client";

import { useActionState, useState } from "react";
import ReactMarkdown from "react-markdown";
import { initialActionState, type ActionState } from "@/lib/validation/form";

/**
 * Markdown draft editor with a live preview in the archive's typography.
 * Saving never publishes: publishing is a separate, explicit step.
 */
export function DraftEditor({
  action,
  initialBody,
  initialSummary,
  dirtyFrom,
}: {
  action: (p: ActionState, fd: FormData) => Promise<ActionState>;
  initialBody: string;
  initialSummary: string;
  /** Text of the published version, to tell whether the draft differs. */
  dirtyFrom: string | null;
}) {
  const [state, formAction, pending] = useActionState(action, initialActionState);
  const [body, setBody] = useState(initialBody);
  const words = body.trim() ? body.trim().split(/\s+/).length : 0;
  return (
    <form action={formAction} className="space-y-3">
      {state.message && !state.ok && <div role="alert" className="border-l-4 border-red bg-red/10 px-3 py-2 text-sm">{state.message}</div>}
      <div className="grid gap-4 lg:grid-cols-2">
        <label className="block">
          <span className="display text-xs font-semibold tracking-wider">Draft (Markdown)</span>
          <textarea
            name="body"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={24}
            className="field-input mt-1 font-mono text-sm leading-relaxed"
            placeholder={"Write the text here.\n\nBlank line = new paragraph. ## Heading. **bold**, *italic*, > quote, - list."}
          />
        </label>
        <div>
          <span className="display text-xs font-semibold tracking-wider">Preview</span>
          <div className="mt-1 border border-rule bg-paper p-4 min-h-[10rem] max-h-[37rem] overflow-auto prose-archive">
            {body.trim() ? <ReactMarkdown components={{ img: () => null }}>{body}</ReactMarkdown> : <p className="text-ink-3 italic">Nothing to preview.</p>}
          </div>
        </div>
      </div>
      <label className="block max-w-xl">
        <span className="display text-xs font-semibold tracking-wider">Revision note</span>
        <input name="summary" defaultValue={initialSummary} className="field-input mt-1" placeholder="Optional — what changed in this draft" />
      </label>
      <div className="flex items-center gap-3">
        <button className="btn" disabled={pending}>{pending ? "Saving…" : "Save draft"}</button>
        <span className="text-xs text-ink-3">
          {words.toLocaleString()} words{dirtyFrom !== null && body !== dirtyFrom ? " · differs from the published version" : ""}
        </span>
      </div>
    </form>
  );
}
