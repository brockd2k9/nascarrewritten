import Link from "next/link";
import { Pill } from "./ui";

/** Shared pieces of the Simulation Center (admin only). */

export const SIM_STATUS_TONE: Record<string, "ok" | "warn" | "bad" | "muted" | "ink"> = {
  DRAFT: "muted",
  RUNNING: "warn",
  COMPLETED: "ink",
  FAILED: "bad",
  AWAITING_REVIEW: "warn",
  APPROVED: "ok",
  REJECTED: "bad",
  ARCHIVED: "muted",
  QUEUED: "muted",
  SUCCEEDED: "ok",
  CANCELLED: "muted",
  PROPOSED: "warn",
  DEFERRED: "muted",
  RESEARCH_REQUESTED: "warn",
  ACTIVE: "ok",
  DORMANT: "muted",
  RESOLVED: "muted",
};

export const label = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, " ");

export function StatusPill({ status }: { status: string }) {
  return <Pill tone={SIM_STATUS_TONE[status] ?? "muted"}>{label(status)}</Pill>;
}

export function BasisPill({ basis }: { basis: string }) {
  const tone = basis === "DOCUMENTED" || basis === "RESEARCHED" ? "ok" : basis === "ALTERNATE_HISTORY" ? "bad" : "warn";
  return <Pill tone={tone}>{basis === "ALTERNATE_HISTORY" ? "alt. history" : basis.toLowerCase()}</Pill>;
}

/** The standing reminder on every simulation page. */
export function SimulatedBanner({ children }: { children?: React.ReactNode }) {
  return (
    <div className="mb-4 border-l-4 border-navy bg-navy/10 px-3 py-2 text-sm">
      <span className="display font-bold tracking-widest text-navy mr-2">SIMULATED</span>
      {children ?? "Simulation output is stored apart from the archive until it is reviewed. Approving a simulation of an archive race makes it canon: its results replace the race's results, are published on the site and counted in the statistics."}
    </div>
  );
}

/** Planned functionality, clearly marked as not available. */
export function Planned({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border border-dashed border-rule px-3 py-2 text-sm text-ink-3">
      <span className="display font-semibold tracking-wider text-ink-2">{title}</span> <Pill>not available</Pill>
      <div className="mt-1">{children}</div>
    </div>
  );
}

export function ProgressBar({ value, total }: { value: number; total: number }) {
  const pct = total ? Math.round((value / total) * 100) : 0;
  return (
    <div className="flex items-center gap-2 text-xs num">
      <div className="h-2 w-32 border border-ink bg-paper">
        <div className="h-full bg-navy" style={{ width: `${pct}%` }} />
      </div>
      {value}/{total}
    </div>
  );
}

export function SubjectLink({ type, id, children }: { type: string; id: string; children: React.ReactNode }) {
  const seg = type === "DRIVER" ? "driver" : type === "TEAM" ? "team" : type === "MANUFACTURER" ? "manufacturer" : "track";
  return (
    <Link className="link" href={`/admin/simulation/ratings/${seg}/${id}`}>
      {children}
    </Link>
  );
}
