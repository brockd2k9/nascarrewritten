import Link from "next/link";
import { EmptyRow, Notice, PageHeader, Pill } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { MAKE_LIMIT_EFFECT, PARITY_FLOOR, PARITY_STEP } from "@/simulation/rules";

export const metadata = { title: "Rules & Schedule" };

const OPEN = ["PROPOSED", "DEFERRED", "RESEARCH_REQUESTED"] as const;
const KIND = { MAKE_LIMIT: "Engine limit", PARITY: "Parity", POINTS_SYSTEM: "Points" } as const;

export default async function RulesPage() {
  const [rules, schedule, proposals] = await Promise.all([
    db.ruleChange.findMany({ orderBy: [{ year: "desc" }, { createdAt: "desc" }] }),
    db.scheduleChange.findMany({ orderBy: [{ year: "desc" }, { createdAt: "desc" }], include: { track: { select: { id: true, name: true } } } }),
    db.consequenceProposal.findMany({ where: { kind: { in: ["RULE_CHANGE", "TRACK_CHANGE"] }, status: { in: [...OPEN] } }, orderBy: { createdAt: "desc" }, select: { id: true, title: true } }),
  ]);
  return (
    <>
      <PageHeader title="Rules & Schedule" kicker="Simulation Center" />
      <div className="mb-6 max-w-3xl">
        <Notice>
          After each season, the silly season may propose rule changes and schedule changes, and you can propose your own there. Rules: a make that won at least
          half the races may be limited for a season (engine performance {MAKE_LIMIT_EFFECT.enginePerformance}, strength {MAKE_LIMIT_EFFECT.strength} in simulations); a team
          that won a large share may bring parity rules (equipment counts {PARITY_STEP} points less from then on, not below {PARITY_FLOOR}); a new points system is
          your own move. Tracks: a track where a driver died, or that the register says has closed, may leave the next schedule; a real track that raced before, or
          that is open and on the real schedule a few years later, may join it. Safety rules are on the Safety page. Each waits for your approval.
        </Notice>
      </div>
      {proposals.length > 0 && (
        <section className="max-w-3xl mb-8">
          <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">Waiting for your decision</h2>
          <ul className="list-disc pl-5 text-sm">
            {proposals.map((p) => <li key={p.id}><Link className="link" href={`/admin/simulation/consequences/${p.id}`}>{p.title}</Link></li>)}
          </ul>
        </section>
      )}
      <section className="max-w-4xl mb-8">
        <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">Rule changes in this universe</h2>
        <table className="agate" aria-label="Rule changes">
          <thead><tr><th>Season</th><th>Kind</th><th>Rule</th></tr></thead>
          <tbody>
            {rules.length === 0 && <EmptyRow cols={3}>None yet.</EmptyRow>}
            {rules.map((r) => (
              <tr key={r.id}>
                <td className="num whitespace-nowrap">{r.year}{r.endYear && r.endYear !== r.year ? `–${r.endYear}` : r.endYear ? "" : " on"}</td>
                <td><Pill tone="warn">{KIND[r.kind]}</Pill></td>
                <td>{r.proposalId ? <Link className="link" href={`/admin/simulation/consequences/${r.proposalId}`}>{r.title}</Link> : r.title}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="max-w-4xl">
        <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">Schedule changes in this universe</h2>
        <table className="agate" aria-label="Schedule changes">
          <thead><tr><th>Season</th><th>Track</th><th>Change</th></tr></thead>
          <tbody>
            {schedule.length === 0 && <EmptyRow cols={3}>None yet.</EmptyRow>}
            {schedule.map((c) => (
              <tr key={c.id}>
                <td className="num">{c.year}</td>
                <td><Link className="link" href={`/admin/tracks/${c.track.id}`}>{c.track.name}</Link></td>
                <td>
                  <Pill tone={c.move === "JOIN" ? "ok" : "muted"}>{c.move === "JOIN" ? "joined" : "left"}</Pill>{" "}
                  {c.raceIds.map((id) => <Link key={id} className="link text-sm ml-1" href={`/admin/races/${id}`}>race</Link>)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
