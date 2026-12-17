import Link from "next/link";
import { DATA_STATUS_LABELS } from "@/lib/validation/results";
import { Pill } from "./ui";

/** Sub-navigation shared by a race's admin pages. */
export function RaceTabs({ raceId, active }: { raceId: string; active: "race" | "results" | "race-day" }) {
  const tabs = [
    { key: "race", href: `/admin/races/${raceId}`, label: "Race" },
    { key: "results", href: `/admin/races/${raceId}/results`, label: "Results grid" },
    { key: "race-day", href: `/admin/races/${raceId}/race-day`, label: "Race day: weather, cautions, leaders" },
  ] as const;
  return (
    <nav className="mb-5 flex gap-1 border-b border-rule" aria-label="Race sections">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={active === t.key ? "page" : undefined}
          className={`display text-sm tracking-wider px-3 py-1.5 border-b-2 -mb-px ${active === t.key ? "border-red text-ink font-semibold" : "border-transparent text-ink-3 hover:text-ink"}`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

export function ResultsStatePill({ state }: { state: "NOT_ENTERED" | "DRAFT" | "PUBLISHED" }) {
  const cls =
    state === "PUBLISHED" ? "bg-ok/15 text-ok border-ok/40" : state === "DRAFT" ? "bg-gold-2/30 text-warn border-gold/60" : "bg-paper-2 text-ink-3 border-rule";
  const label = state === "PUBLISHED" ? "Results published" : state === "DRAFT" ? "Draft results" : "No results";
  return <span className={`inline-block border px-1.5 py-px text-[0.7rem] display font-semibold tracking-wider ${cls}`}>{label}</span>;
}

export function DataStatusPill({ status }: { status: string }) {
  const tone = status === "VERIFIED" ? "ok" : status === "PROVISIONAL" ? "ink" : status === "INCOMPLETE" ? "warn" : "muted";
  return <Pill tone={tone}>{DATA_STATUS_LABELS[status as keyof typeof DATA_STATUS_LABELS] ?? status}</Pill>;
}
