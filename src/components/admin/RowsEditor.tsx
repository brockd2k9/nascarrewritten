"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { initialActionState, type ActionState } from "@/lib/validation/form";

export interface RowsColumn {
  name: string;
  label: string;
  type: "int" | "text" | "datetime" | "multi";
  width?: string;
  options?: { value: string; label: string }[];
  placeholder?: string;
}

type Row = Record<string, string | string[]> & { _key: string };

let n = 0;
const key = () => `r${Date.now()}${++n}`;

function Save({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="btn btn-sm" disabled={pending}>
      {pending ? "Saving…" : label}
    </button>
  );
}

/**
 * A small ordered table editor (cautions, red flags, weather delays). Rows
 * are numbered by their order; the whole list is saved at once.
 */
export function RowsEditor({
  action,
  columns,
  initialRows,
  addLabel,
  saveLabel,
  requireReason,
  emptyText,
}: {
  action: (p: ActionState, fd: FormData) => Promise<ActionState>;
  columns: RowsColumn[];
  initialRows: Record<string, string | string[]>[];
  addLabel: string;
  saveLabel: string;
  requireReason: boolean;
  emptyText: string;
}) {
  const blank = (): Row => ({ _key: key(), id: "", ...Object.fromEntries(columns.map((c) => [c.name, c.type === "multi" ? [] : ""])) });
  const [rows, setRows] = useState<Row[]>(initialRows.map((r) => ({ ...r, _key: key() })));
  const [state, formAction] = useActionState(action, initialActionState);
  const set = (k: string, name: string, v: string | string[]) => setRows((rs) => rs.map((r) => (r._key === k ? { ...r, [name]: v } : r)));
  const move = (i: number, d: number) =>
    setRows((rs) => {
      const to = i + d;
      if (to < 0 || to >= rs.length) return rs;
      const c = [...rs];
      const [x] = c.splice(i, 1);
      c.splice(to, 0, x!);
      return c;
    });
  const payload = JSON.stringify(rows.map(({ _key, ...r }) => (void _key, r)));
  return (
    <form action={formAction} className="space-y-2">
      <input type="hidden" name="rows" value={payload} />
      {state.message && (
        <div role={state.ok ? "status" : "alert"} className={`border-l-4 px-3 py-2 text-sm whitespace-pre-line ${state.ok ? "border-ok bg-ok/10" : "border-red bg-red/10 text-red-2"}`}>
          {state.message}
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="results-grid">
          <thead>
            <tr>
              <th>#</th>
              {columns.map((c) => (
                <th key={c.name}>{c.label}</th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={columns.length + 2} className="text-ink-3 italic py-3 px-2">{emptyText}</td>
              </tr>
            )}
            {rows.map((r, i) => (
              <tr key={r._key}>
                <td className="num text-right pr-2 text-ink-3">{i + 1}</td>
                {columns.map((c) => {
                  const err = state.fieldErrors?.[`rows.${i}.${c.name}`]?.[0];
                  if (c.type === "multi")
                    return (
                      <td key={c.name}>
                        <select
                          multiple
                          className={`grid-cell ${c.width ?? "w-48"} h-16`}
                          value={r[c.name] as string[]}
                          onChange={(e) => set(r._key, c.name, [...e.target.selectedOptions].map((o) => o.value))}
                          aria-label={`${c.label} ${i + 1}`}
                        >
                          {c.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </select>
                      </td>
                    );
                  return (
                    <td key={c.name}>
                      <input
                        type={c.type === "datetime" ? "datetime-local" : "text"}
                        inputMode={c.type === "int" ? "numeric" : undefined}
                        className={`grid-cell ${c.width ?? (c.type === "int" ? "w-16 text-right num" : "w-40")}`}
                        value={r[c.name] as string}
                        placeholder={c.placeholder}
                        onChange={(e) => set(r._key, c.name, e.target.value)}
                        aria-label={`${c.label} ${i + 1}`}
                        aria-invalid={err ? true : undefined}
                        title={err}
                      />
                    </td>
                  );
                })}
                <td className="whitespace-nowrap">
                  <button type="button" className="grid-btn" onClick={() => move(i, -1)} aria-label={`Move ${i + 1} up`}>↑</button>
                  <button type="button" className="grid-btn" onClick={() => move(i, 1)} aria-label={`Move ${i + 1} down`}>↓</button>
                  <button type="button" className="grid-btn text-red" onClick={() => setRows((rs) => rs.filter((x) => x._key !== r._key))} aria-label={`Remove ${i + 1}`}>×</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRows((rs) => [...rs, blank()])}>
          {addLabel}
        </button>
        {requireReason && <input name="_reason" className="field-input text-sm py-0.5! max-w-sm" placeholder="Reason for the correction (required)" aria-label="Reason for the correction" />}
        <Save label={saveLabel} />
      </div>
    </form>
  );
}
