import { Val } from "./Val";

export interface Fact {
  label: string;
  value: React.ReactNode | string | null | undefined;
}

/** A yearbook-style sidebar box of label/value facts. Null values show as unknown. */
export function FactBox({ title, facts, footer }: { title: string; facts: Fact[]; footer?: React.ReactNode }) {
  return (
    <aside className="border border-ink bg-paper">
      <div className="bg-ink text-paper display font-semibold tracking-wider px-3 py-1.5 text-sm">{title}</div>
      <dl className="divide-y divide-rule text-sm">
        {facts.map((f) => (
          <div key={f.label} className="grid grid-cols-[8.5rem_1fr] gap-2 px-3 py-1.5">
            <dt className="display text-ink-3 text-xs font-semibold tracking-wider pt-0.5">{f.label}</dt>
            <dd className="num">{typeof f.value === "string" || f.value == null ? <Val v={f.value as string | null} /> : f.value}</dd>
          </div>
        ))}
      </dl>
      {footer && <div className="border-t border-rule px-3 py-2 text-xs text-ink-3">{footer}</div>}
    </aside>
  );
}
