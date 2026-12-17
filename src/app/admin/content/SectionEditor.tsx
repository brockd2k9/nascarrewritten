"use client";

import { useActionState, useState, useTransition } from "react";
import ReactMarkdown from "react-markdown";
import { initialActionState, type ActionState } from "@/lib/validation/form";
import type { PreviewResult } from "./actions";

interface Def {
  key: string;
  label: string;
  hint: string;
  style?: "lede" | "list" | "aside";
}

/**
 * The structured editor: one box per section of the document's kind. The
 * preview is rendered on the server, so live tokens show their real values
 * and the fact check runs against the database. Saving never publishes.
 */
export function SectionEditor({
  action,
  preview,
  defs,
  initial,
  initialSummary,
  tokenHelp,
}: {
  action: (p: ActionState, fd: FormData) => Promise<ActionState>;
  preview: (sections: Record<string, string>) => Promise<PreviewResult>;
  defs: Def[];
  initial: Record<string, string>;
  initialSummary: string;
  tokenHelp: { example: string; meaning: string }[];
}) {
  const [state, formAction, pending] = useActionState(action, initialActionState);
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(defs.map((d) => [d.key, initial[d.key] ?? ""])));
  const [result, setResult] = useState<PreviewResult | null>(null);
  const [checking, startCheck] = useTransition();
  const single = defs.length === 1;
  const words = Object.values(values).join(" ").trim().split(/\s+/).filter(Boolean).length;
  const filled = defs.filter((d) => values[d.key]?.trim()).length;
  const runCheck = () => startCheck(async () => setResult(await preview(values)));

  return (
    <form action={formAction} className="space-y-4">
      {state.message && !state.ok && (
        <div role="alert" className="border-l-4 border-red bg-red/10 px-3 py-2 text-sm whitespace-pre-line">
          {state.message}
        </div>
      )}
      <details className="text-xs border border-rule bg-paper-2 px-3 py-2">
        <summary className="cursor-pointer display tracking-wider font-semibold">Live statistics tokens — figures are never typed</summary>
        <p className="mt-2 text-ink-2">
          Write a token wherever a number or result appears. It always shows the statistics engine&apos;s current value, and the text is flagged for review if that value
          changes. References use slugs: <code>driver:</code>, <code>team:</code>, <code>track:</code>, <code>manufacturer:</code>, <code>season:YEAR</code>, <code>race:YEAR/slug</code>.
        </p>
        <table className="mt-2 w-full">
          <tbody>
            {tokenHelp.map((t) => (
              <tr key={t.example} className="border-t border-rule">
                <td className="py-1 pr-3 font-mono whitespace-nowrap">{t.example}</td>
                <td className="py-1 text-ink-2">{t.meaning}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>

      <div className="space-y-4">
        {defs.map((d) => (
          <label key={d.key} className="block">
            <span className="display text-xs font-semibold tracking-wider">
              {d.label}
              {d.style === "list" && <span className="text-ink-3 font-normal"> · one item per line, starting with “- ”</span>}
            </span>
            <span className="block text-xs text-ink-3">{d.hint}</span>
            <textarea
              name={`section.${d.key}`}
              aria-label={d.label}
              value={values[d.key]}
              onChange={(e) => setValues((v) => ({ ...v, [d.key]: e.target.value }))}
              rows={single ? 22 : d.style === "lede" ? 3 : Math.min(14, Math.max(4, (values[d.key] ?? "").split("\n").length + 2))}
              className="field-input mt-1 font-mono text-sm leading-relaxed"
            />
          </label>
        ))}
      </div>

      <label className="block max-w-xl">
        <span className="display text-xs font-semibold tracking-wider">Revision note</span>
        <input name="summary" defaultValue={initialSummary} className="field-input mt-1" placeholder="Optional — what changed in this draft" />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn" disabled={pending}>{pending ? "Saving…" : "Save draft"}</button>
        <button type="button" className="btn btn-secondary" onClick={runCheck} disabled={checking}>
          {checking ? "Checking…" : "Preview & check facts"}
        </button>
        <span className="text-xs text-ink-3">
          {words.toLocaleString()} words · {filled} of {defs.length} sections written
        </span>
      </div>

      {result && (
        <div className="grid gap-4 lg:grid-cols-[1fr_20rem]" aria-live="polite">
          <div>
            <span className="display text-xs font-semibold tracking-wider">Preview (with live values)</span>
            <div className="mt-1 border border-rule bg-paper p-4 max-h-[40rem] overflow-auto prose-archive">
              {result.markdown.trim() ? (
                <ReactMarkdown components={{ img: ({ src, alt }) => (typeof src === "string" && src.startsWith("/media/") ? <img src={src} alt={alt ?? ""} className="max-w-full" /> : null) }}>
                  {result.markdown}
                </ReactMarkdown>
              ) : (
                <p className="text-ink-3 italic">Nothing to preview.</p>
              )}
            </div>
          </div>
          <IssueList issues={result.issues} errors={result.errors} warnings={result.warnings} defs={defs} />
        </div>
      )}
    </form>
  );
}

export function IssueList({
  issues,
  errors,
  warnings,
  defs,
}: {
  issues: PreviewResult["issues"];
  errors: number;
  warnings: number;
  defs?: Def[];
}) {
  const label = (k?: string) => defs?.find((d) => d.key === k)?.label ?? k;
  return (
    <div>
      <span className="display text-xs font-semibold tracking-wider">Fact check</span>
      <div className={`mt-1 border-l-4 px-3 py-2 text-sm ${errors ? "border-red bg-red/10" : warnings ? "border-gold bg-gold/10" : "border-ok bg-ok/10"}`}>
        {errors ? `${errors} problem${errors === 1 ? "" : "s"} must be fixed before publishing.` : warnings ? `No contradictions. ${warnings} note${warnings === 1 ? "" : "s"}.` : "No problems found."}
      </div>
      <ul className="mt-2 space-y-2 text-xs">
        {issues.map((i, n) => (
          <li key={n} className={`border-l-2 pl-2 ${i.level === "error" ? "border-red" : i.level === "warning" ? "border-gold" : "border-rule"}`}>
            <span className="font-semibold uppercase tracking-wider">{i.level}</span>
            {i.section && <span className="text-ink-3"> · {label(i.section)}</span>} — {i.message}
            {i.excerpt && <div className="italic text-ink-3 mt-0.5">“{i.excerpt}”</div>}
          </li>
        ))}
      </ul>
    </div>
  );
}
