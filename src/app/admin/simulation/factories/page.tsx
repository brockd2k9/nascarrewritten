import Link from "next/link";
import { EmptyRow, Notice, PageHeader, Pill } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { getUniverse } from "@/lib/universe";
import { FACTORY_EFFECT, FACTORY_ERA, factoryState } from "@/simulation/factories";

export const metadata = { title: "Factory Programs" };

const OPEN = ["PROPOSED", "DEFERRED", "RESEARCH_REQUESTED"] as const;

export default async function FactoriesPage() {
  const u = await getUniverse();
  const year = u.currentYear;
  const [makes, proposals, switches] = await Promise.all([
    db.manufacturer.findMany({
      orderBy: { name: "asc" },
      include: {
        factoryChanges: { orderBy: { year: "asc" }, include: { team: { select: { id: true, name: true } } } },
        _count: { select: { entries: true } },
      },
    }),
    db.consequenceProposal.findMany({ where: { kind: "MANUFACTURER_CHANGE", status: { in: [...OPEN] } }, orderBy: { createdAt: "desc" }, select: { id: true, title: true } }),
    db.teamMakeSwitch.findMany({ orderBy: [{ year: "desc" }, { createdAt: "desc" }], include: { team: { select: { id: true, name: true } }, fromManufacturer: { select: { name: true } }, toManufacturer: { select: { name: true } } } }),
  ]);
  return (
    <>
      <PageHeader title="Factory Programs" kicker="Simulation Center" />
      <div className="mb-4 max-w-3xl">
        <Notice>
          Manufacturers enter or leave the sport through their factory programs. From {FACTORY_ERA}, after each season the silly season may propose a factory
          withdrawing after a poor season (or when the make&apos;s years in the sport end), and a factory entering: a make winning without one, a withdrawn make
          returning, or a make that did not race signing a team that did well. Each waits for your approval. A factory program makes the make&apos;s engine
          performance and strength {FACTORY_EFFECT.strength} points better (reliability {FACTORY_EFFECT.reliability}) in later simulations; a withdrawal makes them as
          much worse. A make that did not race is only proposed when its years in the sport are set on its manufacturer page. Teams may also switch make: a team
          whose make&apos;s factory withdrew in this universe, or a team that struggled while another make did clearly better, may move to the make doing best
          (its cars in races still to be run switch, and simulations use that make&apos;s ratings).
        </Notice>
      </div>
      {proposals.length > 0 && (
        <section className="max-w-3xl mb-6">
          <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">Waiting for your decision</h2>
          <ul className="list-disc pl-5 text-sm">
            {proposals.map((p) => <li key={p.id}><Link className="link" href={`/admin/simulation/consequences/${p.id}`}>{p.title}</Link></li>)}
          </ul>
        </section>
      )}
      <table className="agate" aria-label="Manufacturers">
        <thead><tr><th>Make</th><th>Years in the sport</th><th>Entries</th><th>Factory in {year}</th><th>Changes in this universe</th></tr></thead>
        <tbody>
          {makes.length === 0 && <EmptyRow cols={5}>No manufacturers in the register.</EmptyRow>}
          {makes.map((m) => {
            const s = factoryState(m.factoryChanges, year);
            return (
              <tr key={m.id}>
                <td><Link className="link" href={`/admin/manufacturers/${m.id}`}>{m.name}</Link></td>
                <td className="num">{m.firstYear || m.lastYear ? `${m.firstYear ?? "?"}–${m.lastYear ?? ""}` : <span className="text-ink-3">not set</span>}</td>
                <td className="num">{m._count.entries}</td>
                <td>{s ? <Pill tone={s.move === "ENTER" ? "ok" : "warn"}>{s.move === "ENTER" ? "backed" : "withdrawn"}</Pill> : <span className="text-ink-3 text-sm">as in history</span>}</td>
                <td className="text-sm">
                  {m.factoryChanges.map((c) => (
                    <div key={c.id}>
                      {c.year}: {c.move === "ENTER" ? "entered" : "withdrew"}
                      {c.team && <> with <Link className="link" href={`/admin/teams/${c.team.id}`}>{c.team.name}</Link></>}
                    </div>
                  ))}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <section className="max-w-3xl mt-8">
        <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">Teams switching make in this universe</h2>
        <table className="agate" aria-label="Teams switching make">
          <thead><tr><th>Season</th><th>Team</th><th>From</th><th>To</th></tr></thead>
          <tbody>
            {switches.length === 0 && <EmptyRow cols={4}>None yet.</EmptyRow>}
            {switches.map((w) => (
              <tr key={w.id}>
                <td className="num">{w.year}</td>
                <td><Link className="link" href={`/admin/teams/${w.team.id}`}>{w.team.name}</Link></td>
                <td>{w.fromManufacturer?.name ?? "—"}</td>
                <td>{w.proposalId ? <Link className="link" href={`/admin/simulation/consequences/${w.proposalId}`}>{w.toManufacturer.name}</Link> : w.toManufacturer.name}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
