"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import type { VerifyState } from "./actions";

function Btn() {
  const { pending } = useFormStatus();
  return <button className="btn btn-secondary btn-sm" disabled={pending}>{pending ? "Checking…" : "Verify now"}</button>;
}

export function VerifyPanel({ action }: { action: (p: VerifyState, fd: FormData) => Promise<VerifyState> }) {
  const [state, formAction] = useActionState(action, { ok: true } as VerifyState);
  const r = state.report;
  return (
    <form action={formAction} className="space-y-2">
      <Btn />
      {r && (
        <div role="status" className={`border-l-4 px-3 py-2 text-sm ${r.ok ? "border-ok bg-ok/10" : "border-red bg-red/10"}`}>
          {r.ok ? "✓ Stored statistics match a fresh calculation." : `✗ ${r.discrepancies} discrepancies — run a rebuild.`}
          <table className="agate mt-2">
            <thead><tr><th>Table</th><th className="r">Stored</th><th className="r">Expected</th></tr></thead>
            <tbody>
              {Object.entries(r.counts).map(([t, c]) => (
                <tr key={t}><td>{t}</td><td className="r">{c.stored}</td><td className="r">{c.expected}</td></tr>
              ))}
            </tbody>
          </table>
          {r.sample.length > 0 && <ul className="mt-2 text-xs font-mono">{r.sample.map((s) => <li key={s}>{s}</li>)}</ul>}
        </div>
      )}
    </form>
  );
}
