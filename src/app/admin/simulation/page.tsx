import Link from "next/link";
import { Card, EmptyRow, PageHeader } from "@/components/admin/ui";
import { ProgressBar, SimulatedBanner, StatusPill } from "@/components/admin/simulation";
import { db } from "@/lib/db";
import { getUniverse } from "@/lib/universe";
import { MODEL_VERSION } from "@/simulation/types";

export const metadata = { title: "Simulation Center" };

const MODULES: { href: string; title: string; text: string }[] = [
  { href: "/admin/simulation/race", title: "Race Simulator", text: "Simulate one race from an archive race or a custom configuration." },
  { href: "/admin/simulation/season", title: "Season Simulator", text: "Simulate a season's schedule in order, scored with the archive's points engine." },
  { href: "/admin/simulation/ratings/driver", title: "Driver Management", text: "Season-specific driver ability, personality and experience ratings." },
  { href: "/admin/simulation/relationships", title: "Driver Relationships", text: "Researched or approved alternate-history relationships, with their history." },
  { href: "/admin/simulation/ratings/team", title: "Team Management", text: "Season-specific team equipment, preparation and reliability." },
  { href: "/admin/simulation/ratings/manufacturer", title: "Manufacturer Management", text: "Season-specific make performance and reliability." },
  { href: "/admin/simulation/ratings/track", title: "Tracks", text: "Track layout characteristics the engine reads." },
  { href: "/admin/simulation/eras", title: "Historical Eras", text: "Era settings with their basis; unknown settings stay unknown." },
  { href: "/admin/simulation/silly-season", title: "Silly Season", text: "Between seasons: driver moves, retirements, team entries, sales and closures, sponsors, manufacturer changes, rule and schedule changes and crew chief moves, proposed from what happened in this universe. Nothing changes until you approve it." },
  { href: "/admin/simulation/safety", title: "Safety", text: "Deaths and the safety measures that follow them, for approval." },
  { href: "/admin/simulation/sponsors", title: "Sponsors", text: "The sponsor register the silly season draws from." },
  { href: "/admin/simulation/factories", title: "Factory Programs", text: "Manufacturers entering and leaving, and the teams they back." },
  { href: "/admin/simulation/rules", title: "Rules & Schedule", text: "Rule changes and tracks joining or leaving the schedule." },
  { href: "/admin/simulation/crew-chiefs", title: "Crew Chiefs", text: "Crew chiefs and their moves between teams." },
  { href: "/admin/simulation/ripples", title: "Ripple Effects", text: "Knock-on questions from approved changes, each with options to choose from." },
  { href: "/admin/simulation/consequences", title: "Consequence Review", text: "Approve, reject, modify, defer or send for research." },
  { href: "/admin/simulation/runs", title: "Simulation History", text: "Every run: inspect, compare, reproduce, export, review, archive." },
  { href: "/admin/simulation/settings", title: "Simulation Settings", text: "Model version, attribute definitions, defaults and the worker." },
];

export default async function SimulationOverview() {
  const u = await getUniverse();
  const [byStatus, queue, recent, pending, ratingCounts, relCounts, eras] = await Promise.all([
    db.simulationRun.groupBy({ by: ["status"], _count: true }),
    db.simulationJob.findMany({ where: { status: { in: ["QUEUED", "RUNNING"] } }, include: { run: { select: { id: true, title: true } } }, orderBy: { createdAt: "asc" } }),
    db.simulationRun.findMany({ orderBy: { createdAt: "desc" }, take: 8, select: { id: true, title: true, type: true, status: true, seasonYear: true, seed: true, createdAt: true } }),
    db.consequenceProposal.count({ where: { status: { in: ["PROPOSED", "DEFERRED", "RESEARCH_REQUESTED"] } } }),
    db.simRating.groupBy({ by: ["subjectType"], _count: true }),
    db.driverRelationship.groupBy({ by: ["decision"], _count: true }),
    db.simEra.count(),
  ]);
  const count = (s: string) => byStatus.find((b) => b.status === s)?._count ?? 0;
  const ratings = (s: string) => ratingCounts.find((r) => r.subjectType === s)?._count ?? 0;
  const rels = (s: string) => relCounts.find((r) => r.decision === s)?._count ?? 0;

  return (
    <>
      <PageHeader title="Simulation Center" kicker={`Admin only · model ${MODEL_VERSION} · universe date ${u.currentDate.toISOString().slice(0, 10)}`} actions={<><Link className="btn" href="/admin/simulation/race">Simulate a race</Link><Link className="btn btn-secondary" href="/admin/simulation/season">Simulate a season</Link></>} />
      <SimulatedBanner />

      <div className="grid gap-6 xl:grid-cols-[3fr_2fr]">
        <div className="space-y-6">
          <section>
            <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">Runs</h2>
            <table className="agate" aria-label="Runs by status">
              <thead><tr><th>Completed</th><th>Awaiting review</th><th>Approved</th><th>Rejected</th><th>Failed</th><th>Archived</th><th>In progress</th></tr></thead>
              <tbody>
                <tr className="num">
                  <td>{count("COMPLETED")}</td><td>{count("AWAITING_REVIEW")}</td><td>{count("APPROVED")}</td><td>{count("REJECTED")}</td><td>{count("FAILED")}</td><td>{count("ARCHIVED")}</td><td>{count("DRAFT") + count("RUNNING")}</td>
                </tr>
              </tbody>
            </table>
          </section>

          <section>
            <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">Recent simulations</h2>
            <table className="agate" aria-label="Recent simulations">
              <thead><tr><th>Started</th><th>Simulation</th><th>Type</th><th>Season</th><th>Seed</th><th>Status</th></tr></thead>
              <tbody>
                {recent.length === 0 && <EmptyRow cols={6}>No simulations yet.</EmptyRow>}
                {recent.map((r) => (
                  <tr key={r.id}>
                    <td className="num text-xs whitespace-nowrap">{r.createdAt.toISOString().slice(0, 16).replace("T", " ")}</td>
                    <td><Link className="link font-semibold" href={`/admin/simulation/runs/${r.id}`}>{r.title}</Link></td>
                    <td className="text-xs">{r.type.toLowerCase()}</td>
                    <td className="num">{r.seasonYear}</td>
                    <td className="num text-xs">{r.seed}</td>
                    <td><StatusPill status={r.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-sm mt-2"><Link className="link" href="/admin/simulation/runs">All simulations →</Link></p>
          </section>

          <section>
            <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">Modules</h2>
            <table className="agate" aria-label="Simulation Center modules">
              <tbody>
                {MODULES.map((m) => (
                  <tr key={m.href}><td className="whitespace-nowrap"><Link className="link font-semibold" href={m.href}>{m.title}</Link></td><td className="text-sm">{m.text}</td></tr>
                ))}
              </tbody>
            </table>
            <div className="mt-3 space-y-2">
              <p className="text-sm text-ink-2">
                <strong>Storylines and rivalries.</strong> Approved <Link className="link" href="/admin/storylines">storylines</Link> and{" "}
                <Link className="link" href="/admin/simulation/relationships">driver relationships</Link> feed the simulator: rival drivers race as rivals, and
                each run proposes storyline beats and relationship changes for review under <Link className="link" href="/admin/simulation/consequences">Consequences</Link>.
                Approved runs are written up by the newsroom, rivalry stories included.
              </p>
            </div>
          </section>
        </div>

        <div className="space-y-6">
          <Card title="Queue">
            {queue.length === 0 ? (
              <p className="text-sm text-ink-3">Nothing queued or running.</p>
            ) : (
              <ul className="text-sm space-y-2">
                {queue.map((j) => (
                  <li key={j.id}>
                    <Link className="link" href={`/admin/simulation/runs/${j.run.id}`}>{j.run.title}</Link> <StatusPill status={j.status} />
                    <ProgressBar value={j.progress} total={j.total} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="Review">
            <p className="text-sm">
              <Link className="link font-semibold" href="/admin/simulation/consequences">{pending} consequence proposal{pending === 1 ? "" : "s"}</Link> open (proposed, deferred or awaiting research).
            </p>
            <p className="text-sm mt-1"><Link className="link" href="/admin/simulation/runs?status=AWAITING_REVIEW">{count("AWAITING_REVIEW")} run{count("AWAITING_REVIEW") === 1 ? "" : "s"}</Link> awaiting review.</p>
          </Card>
          <Card title="Inputs on file">
            <table className="agate">
              <tbody>
                <tr><td>Driver ratings</td><td className="num">{ratings("DRIVER")}</td></tr>
                <tr><td>Team ratings</td><td className="num">{ratings("TEAM")}</td></tr>
                <tr><td>Manufacturer ratings</td><td className="num">{ratings("MANUFACTURER")}</td></tr>
                <tr><td>Track ratings</td><td className="num">{ratings("TRACK_LAYOUT")}</td></tr>
                <tr><td>Eras</td><td className="num">{eras}</td></tr>
                <tr><td>Relationships approved / proposed</td><td className="num">{rels("APPROVED")} / {rels("PROPOSED")}</td></tr>
              </tbody>
            </table>
            <p className="text-xs text-ink-3 mt-2">A missing rating is unknown, not zero: the engine uses the neutral value and lists it among the run&apos;s assumptions.</p>
          </Card>
        </div>
      </div>
    </>
  );
}
