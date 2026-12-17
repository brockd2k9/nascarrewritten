import Link from "next/link";

export function PageHeader({
  title,
  kicker,
  actions,
  back,
}: {
  title: string;
  kicker?: string;
  actions?: React.ReactNode;
  back?: { href: string; label: string };
}) {
  return (
    <div className="mb-6">
      {back && (
        <Link href={back.href} className="display text-xs tracking-wider text-ink-3 hover:text-red">
          ← {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-end justify-between gap-3 border-b-2 border-ink pb-2">
        <div>
          {kicker && <div className="display text-red text-xs font-semibold tracking-widest">{kicker}</div>}
          <h1 className="display text-3xl font-bold">{title}</h1>
        </div>
        {actions && <div className="flex gap-2">{actions}</div>}
      </div>
    </div>
  );
}

export function Card({ title, children, actions }: { title: string; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <section className="border border-ink bg-paper">
      <div className="flex items-center justify-between bg-ink text-paper px-3 py-1.5">
        <h2 className="display font-semibold tracking-wider text-sm">{title}</h2>
        {actions}
      </div>
      <div className="p-4">{children}</div>
    </section>
  );
}

const PILL: Record<string, string> = {
  ok: "bg-ok/15 text-ok border-ok/40",
  warn: "bg-gold-2/30 text-warn border-gold/60",
  bad: "bg-red/10 text-red border-red/40",
  muted: "bg-paper-2 text-ink-3 border-rule",
  ink: "bg-ink text-paper border-ink",
};

export function Pill({ tone = "muted", children }: { tone?: keyof typeof PILL; children: React.ReactNode }) {
  return <span className={`inline-block border px-1.5 py-px text-[0.7rem] display font-semibold tracking-wider ${PILL[tone]}`}>{children}</span>;
}

/** Admin-only alternate-history classification badge. */
export function CanonPill({ status }: { status: string }) {
  const tone = status === "HISTORICAL" ? "ok" : status === "ALTERED" ? "warn" : status === "INVENTED" ? "bad" : "muted";
  return <Pill tone={tone}>{status.toLowerCase()}</Pill>;
}

export function Notice({ tone = "info", children }: { tone?: "info" | "warn" | "ok"; children: React.ReactNode }) {
  const cls = tone === "warn" ? "border-gold bg-gold-2/20" : tone === "ok" ? "border-ok bg-ok/10" : "border-ink-3 bg-paper-2";
  return <div className={`border-l-4 px-3 py-2 text-sm ${cls}`}>{children}</div>;
}

export function SavedNotice({ saved }: { saved?: string }) {
  if (!saved) return null;
  return (
    <div className="mb-4">
      <Notice tone="ok">Saved. The change has been recorded in the change history.</Notice>
    </div>
  );
}

export function EmptyRow({ cols, children }: { cols: number; children: React.ReactNode }) {
  return (
    <tr>
      <td colSpan={cols} className="text-ink-3 italic py-4">
        {children}
      </td>
    </tr>
  );
}
