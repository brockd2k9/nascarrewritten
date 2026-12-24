import Link from "next/link";
import { AdminForm } from "@/components/admin/AdminForm";
import { FieldRow, NumberField, Select, TextArea } from "@/components/admin/fields";
import { EmptyRow, Notice, PageHeader, Pill, SavedNotice } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { displayName } from "@/lib/format";
import { getUniverse } from "@/lib/universe";
import { SAFETY_MEASURES, safetyFactor } from "@/simulation/safety";
import { fatalAccidentChance } from "@/simulation/race";
import { proposeSafetyAction } from "../actions";
import { SEASON_REF } from "@/lib/series";

export const metadata = { title: "Safety" };

const OPEN = ["PROPOSED", "DEFERRED", "RESEARCH_REQUESTED"];

export default async function SafetyPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const { saved } = await searchParams;
  const u = await getUniverse();
  const [adopted, proposals, deaths] = await Promise.all([
    db.safetyMeasure.findMany({ orderBy: [{ year: "asc" }, { key: "asc" }] }),
    db.consequenceProposal.findMany({ where: { kind: "SAFETY_MEASURE" }, orderBy: { createdAt: "desc" }, select: { id: true, title: true, status: true, payload: true } }),
    db.person.findMany({
      where: { entriesAsDriver: { some: { finishStatusText: "Fatal accident" } } },
      select: { id: true, slug: true, firstName: true, lastName: true, suffix: true, deathDate: true, entriesAsDriver: { where: { finishStatusText: "Fatal accident" }, select: { race: { select: { id: true, name: true, season: SEASON_REF } } }, take: 1 } },
      orderBy: { deathDate: "asc" },
    }),
  ]);
  const byKey = new Map(adopted.map((m) => [m.key, m]));
  const openByKey = new Map(proposals.filter((p) => OPEN.includes(p.status)).map((p) => [(p.payload as { key?: string } | null)?.key, p]));
  const year = u.currentYear;
  const factor = safetyFactor(adopted, year);
  const chance = (y: number, f: number) => (fatalAccidentChance(y, 50, 1, f) * 100).toFixed(2);
  return (
    <>
      <PageHeader title="Safety" kicker="Simulation Center" />
      <SavedNotice saved={saved} />
      <div className="mb-4 max-w-3xl">
        <Notice>
          In this universe, safety improves through the sport&apos;s own history. When an approved simulation has a fatal accident, the simulator proposes the next
          safety measure the technology of the time allows. Only a measure you approve is adopted: from its season on, simulated crashes are less often fatal, and a
          rule change article is published. You can also propose one yourself. Nothing here changes any race result.
        </Notice>
      </div>
      <p className="text-sm mb-4">
        Measures in force in {year}: {adopted.filter((m) => m.year <= year).length}. A crash that ends a driver&apos;s day on a one-mile track in {year} is fatal{" "}
        <span className="num">{chance(year, factor)}%</span> of the time (<span className="num">{chance(year, 1)}%</span> with no measures).
      </p>
      <table className="agate mb-8" aria-label="Safety measures">
        <thead><tr><th>Measure</th><th>Possible from</th><th>Effect</th><th>In this universe</th></tr></thead>
        <tbody>
          {SAFETY_MEASURES.map((m) => {
            const a = byKey.get(m.key);
            const p = openByKey.get(m.key);
            return (
              <tr key={m.key}>
                <td><span className="font-semibold">{m.name}</span><br /><span className="text-xs text-ink-2">{m.description}</span></td>
                <td className="num">{m.earliest}</td>
                <td className="num whitespace-nowrap">−{Math.round((1 - m.factor) * 100)}%</td>
                <td className="text-sm">
                  {a ? (
                    <><Pill tone="ok">adopted</Pill> from {a.year}{a.reason ? <span className="text-xs text-ink-2"> · {a.reason}</span> : null}</>
                  ) : p ? (
                    <Link className="link" href={`/admin/simulation/consequences/${p.id}`}>proposed ({p.status.toLowerCase().replace("_", " ")})</Link>
                  ) : (
                    <span className="text-ink-3">not adopted</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <section className="max-w-3xl mb-8">
        <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">Propose a measure</h2>
        <AdminForm action={proposeSafetyAction} submitLabel="Propose">
          <FieldRow>
            <Select name="key" label="Measure" required options={SAFETY_MEASURES.filter((m) => !byKey.has(m.key) && !openByKey.has(m.key)).map((m) => ({ value: m.key, label: `${m.name} (from ${m.earliest})` }))} />
            <NumberField name="year" label="In force from" defaultValue={String(year)} />
          </FieldRow>
          <TextArea name="reason" label="Why" required rows={2} />
        </AdminForm>
      </section>

      <section className="max-w-3xl">
        <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">Fatal accidents in this universe</h2>
        <table className="agate" aria-label="Fatal accidents">
          <thead><tr><th>Season</th><th>Driver</th><th>Race</th></tr></thead>
          <tbody>
            {deaths.length === 0 && <EmptyRow cols={3}>None in the archive.</EmptyRow>}
            {deaths.map((d) => (
              <tr key={d.id}>
                <td className="num">{d.entriesAsDriver[0]?.race.season.year}</td>
                <td><Link className="link" href={`/admin/people/${d.id}`}>{displayName(d)}</Link></td>
                <td>{d.entriesAsDriver[0] && <Link className="link" href={`/admin/races/${d.entriesAsDriver[0].race.id}`}>{d.entriesAsDriver[0].race.name}</Link>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
