import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/admin/ActionButton";
import { BasisPill, SimulatedBanner, StatusPill } from "@/components/admin/simulation";
import { Card, Notice, PageHeader, SavedNotice } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { getUniverse } from "@/lib/universe";
import { attributesFor, ratingsForSeries } from "@/simulation/attributes";
import { addRatingAction, deleteRatingAction, updateRatingAction } from "../../../actions";
import { RatingForm } from "../../../RatingForm";
import { SEGMENTS, SUBJECT_TITLE, findSubject, isSegment } from "../../../subjects";

export default async function SubjectRatings({ params, searchParams }: { params: Promise<{ subject: string; id: string }>; searchParams: Promise<{ year?: string; series?: string; saved?: string }> }) {
  const { subject, id } = await params;
  if (!isSegment(subject)) notFound();
  const type = SEGMENTS[subject];
  const sp = await searchParams;
  const s = await findSubject(subject, id);
  if (!s) notFound();
  const u = await getUniverse();
  const year = sp.year && /^\d{4}$/.test(sp.year) ? Math.min(Number(sp.year), u.currentYear) : u.lastCompletedYear;
  const rows = await db.simRating.findMany({ where: { subjectType: type, subjectId: id }, orderBy: [{ attribute: "asc" }, { seasonFrom: "asc" }], include: { research: { select: { id: true, title: true } } } });
  const seriesList = await db.series.findMany({ orderBy: { sortOrder: "asc" }, select: { id: true, slug: true, name: true, shortName: true, isPremier: true } });
  const shown = seriesList.find((x) => x.slug === sp.series) ?? seriesList.find((x) => x.isPremier);
  const { ratings: inForce, fromFeeder } = ratingsForSeries(rows.map((r) => ({ ...r, basis: r.basis as "DOCUMENTED" | "ESTIMATED" | "ALTERNATE_HISTORY" })), year, { id: shown?.id ?? "", premier: shown?.isPremier ?? true });
  const seriesName = (sid: string) => { const x = seriesList.find((s) => s.id === sid); return x ? (x.shortName ?? x.name) : "All series"; };
  const attrs = attributesFor(type);
  const researchWhere =
    subject === "driver" ? { personId: id } : subject === "team" ? { teamId: id } : subject === "manufacturer" ? { manufacturerId: id } : { trackId: s.trackId ?? "-" };
  const research = await db.researchReference.findMany({ where: researchWhere, select: { id: true, title: true }, orderBy: { createdAt: "asc" } });
  const relationships =
    subject === "driver"
      ? await db.driverRelationship.findMany({
          where: { OR: [{ driverAId: id }, { driverBId: id }] },
          include: { driverA: { select: { id: true, firstName: true, lastName: true } }, driverB: { select: { id: true, firstName: true, lastName: true } } },
          orderBy: { startYear: "asc" },
        })
      : [];
  const t = SUBJECT_TITLE[subject];
  const groups = [...new Set(attrs.map((a) => a.group))];

  return (
    <>
      <PageHeader
        title={s.name}
        kicker={`${t.singular} · simulation ratings · admin only`}
        back={{ href: `/admin/simulation/ratings/${subject}`, label: t.plural }}
        actions={<Link className="btn btn-secondary" href={t.archiveHref(id, s.trackId)}>Archive record</Link>}
      />
      <SavedNotice saved={sp.saved} />
      <SimulatedBanner>Simulation inputs only. They never appear on public pages or in statistics.</SimulatedBanner>

      <div className="grid gap-6 xl:grid-cols-[3fr_2fr]">
        <div className="space-y-6 min-w-0">
          <form method="get" className="flex items-end gap-3 text-sm">
            <label>
              <span className="display text-xs font-semibold tracking-wider text-ink-2 block">Ratings in force for season</span>
              <input name="year" defaultValue={year} className="field-input num w-24" />
            </label>
            {seriesList.length > 1 && (
              <label>
                <span className="display text-xs font-semibold tracking-wider text-ink-2 block">in</span>
                <select name="series" defaultValue={shown?.slug} className="field-input">
                  {seriesList.map((x) => <option key={x.id} value={x.slug}>{x.shortName ?? x.name}</option>)}
                </select>
              </label>
            )}
            <button className="btn btn-sm" type="submit">Show</button>
          </form>
          {fromFeeder && subject === "driver" && <Notice>No rating of this driver&apos;s own in this series yet: speed and qualifying are worked out from the Grand National ratings.</Notice>}
          {groups.map((g) => (
            <section key={g}>
              <h2 className="display text-lg font-bold border-b-2 border-ink mb-2">{g}</h2>
              <table className="agate" aria-label={g}>
                <thead><tr><th>Attribute</th><th>{year}</th><th>Basis</th><th>Period</th><th>Why</th></tr></thead>
                <tbody>
                  {attrs.filter((a) => a.group === g).map((a) => {
                    const hit = inForce[a.key];
                    const r = hit ? rows.find((x) => x.attribute === a.key && x.seasonFrom === hit.seasonFrom && x.seriesId === shown?.id) ?? rows.find((x) => x.attribute === a.key && x.seasonFrom === hit.seasonFrom) : undefined;
                    return (
                      <tr key={a.key}>
                        <td title={a.definition}><span className="font-semibold">{a.label}</span>{!a.used && <span className="text-xs text-ink-3"> (recorded only)</span>}<div className="text-xs text-ink-3">{a.definition}</div></td>
                        <td className="num text-lg font-bold">{hit ? hit.value : <span className="text-ink-3 text-sm font-normal">unknown</span>}</td>
                        <td>{hit && <BasisPill basis={hit.basis} />}</td>
                        <td className="num text-xs">{r ? `${r.seasonFrom}–${r.seasonTo ?? ""}` : ""}</td>
                        <td className="text-xs">{r?.explanation ?? ""}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          ))}

          <section id="history" className="scroll-mt-4">
            <h2 className="display text-lg font-bold border-b-2 border-ink mb-2">Every rating on file</h2>
            <table className="agate" aria-label="Rating history">
              <thead><tr><th>Attribute</th><th>Series</th><th>Value</th><th>Seasons</th><th>Basis</th><th>Explanation / source</th><th></th></tr></thead>
              <tbody>
                {rows.length === 0 && <tr><td colSpan={7} className="text-ink-3 italic">No ratings yet. Every attribute is unknown; the engine uses the neutral value and says so.</td></tr>}
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>{attrs.find((a) => a.key === r.attribute)?.label ?? r.attribute}</td>
                    <td className="text-xs">{seriesName(r.seriesId)}</td>
                    <td className="num font-semibold">{r.value}</td>
                    <td className="num">{r.seasonFrom}–{r.seasonTo ?? ""}</td>
                    <td><BasisPill basis={r.basis} />{r.consequenceId && <div className="text-xs"><Link className="link" href={`/admin/simulation/consequences/${r.consequenceId}`}>from consequence</Link></div>}</td>
                    <td className="text-xs">
                      {r.explanation}
                      {r.research && <div><Link className="link" href={`/admin/research/${r.research.id}`}>{r.research.title}</Link></div>}
                      <details className="mt-1">
                        <summary className="link cursor-pointer">Edit</summary>
                        <div className="mt-2">
                          <RatingForm
                            action={updateRatingAction.bind(null, type, id, r.id)}
                            attributes={attrs}
                            research={research}
                            editing
                            defaults={{ attribute: r.attribute, value: r.value, seasonFrom: r.seasonFrom, seasonTo: r.seasonTo, basis: r.basis, explanation: r.explanation, researchId: r.researchId }}
                          />
                        </div>
                      </details>
                    </td>
                    <td><ActionButton action={deleteRatingAction.bind(null, type, id, r.id)} label="Remove" confirm="Remove this rating? (It stays in the change history.)" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>

        <div className="space-y-6">
          <Card title="Add a rating">
            <RatingForm action={addRatingAction.bind(null, type, id)} attributes={attrs} research={research} series={seriesList.map((x) => ({ id: x.id, name: x.shortName ?? x.name }))} defaults={{ seasonFrom: year }} />
            <p className="text-xs text-ink-3 mt-2">
              To change a value from a later season, add a new rating starting that season and give the earlier one a last season. The research list shows
              references attached to this {subject === "track" ? "track" : t.singular.toLowerCase()}; <Link className="link" href={`/admin/research/new?${Object.keys(researchWhere)[0]}=${Object.values(researchWhere)[0]}`}>add one</Link>.
            </p>
          </Card>
          {subject === "driver" && (
            <Card title="Relationships" actions={<Link className="text-xs text-gold-2 hover:underline" href={`/admin/simulation/relationships/new?driverAId=${id}`}>Add</Link>}>
              {relationships.length === 0 ? (
                <p className="text-sm text-ink-3">None on file. Relationships need research, or explicit approval as alternate history.</p>
              ) : (
                <ul className="text-sm space-y-1">
                  {relationships.map((r) => {
                    const other = r.driverAId === id ? r.driverB : r.driverA;
                    return (
                      <li key={r.id}>
                        <Link className="link" href={`/admin/simulation/relationships/${r.id}`}>{r.type.toLowerCase().replace(/_/g, " ")} with {other.firstName} {other.lastName}</Link>{" "}
                        <span className="text-xs text-ink-3">{r.startYear}–{r.endYear ?? ""}</span> <StatusPill status={r.decision === "APPROVED" ? r.status : r.decision} />
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          )}
          <Notice>Future seasons: ratings cannot begin after {u.currentYear}, the universe&apos;s current year.</Notice>
        </div>
      </div>
    </>
  );
}
