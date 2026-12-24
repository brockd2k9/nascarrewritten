import "server-only";
import type { Db, Tx } from "@/lib/db";
import { formatPartialDate } from "@/lib/dates";
import { displayName } from "@/lib/format";
import { visible } from "@/lib/queries/visibility";
import { raceLabel, seasonLabel, SERIES_REF } from "@/lib/series";
import type { Universe } from "@/lib/universe";
import type { FactGroup, FactSheet } from "./sheet";

/**
 * The fact sheet: everything a drafter (human, template or AI model) may say
 * about a subject, read from the archive and the statistics engine. Nothing
 * else is offered, and what the archive does not hold is listed as a gap so
 * the draft can acknowledge it rather than fill it in.
 *
 * Deliberately excluded: admin notes, canon status and the divergence ledger
 * (alternate-history bookkeeping stays in the admin), private people, and
 * anything after the document's dateline (an article dated 1975 is written
 * from 1975).
 */

type Client = Db | Tx;
const num = (v: { toString(): string } | null | undefined) => (v === null || v === undefined ? null : Number(v.toString()));
const iso = (d: Date) => d.toISOString().slice(0, 10);

export interface SheetSubject {
  kind: string;
  title: string;
  date: Date | null;
  personId: string | null;
  raceId: string | null;
  seasonId: string | null;
  teamId: string | null;
  trackId: string | null;
  manufacturerId: string | null;
  relations: { personId?: string | null; teamId?: string | null; trackId?: string | null; manufacturerId?: string | null; raceId?: string | null; seasonId?: string | null }[];
}

export async function buildFactSheet(client: Client, u: Universe, doc: SheetSubject): Promise<FactSheet> {
  const asOf = doc.kind === "ARTICLE" && doc.date && doc.date < u.currentDate ? doc.date : u.currentDate;
  const b = new Builder(client, u, asOf);
  const sheet: FactSheet = { kind: doc.kind, subject: doc.title, asOf: iso(asOf), groups: [], gaps: [] };
  const add = (g: { groups: FactGroup[]; gaps: string[] }) => {
    sheet.groups.push(...g.groups);
    sheet.gaps.push(...g.gaps);
  };
  switch (doc.kind) {
    case "BIOGRAPHY":
      if (doc.personId) add(await b.person(doc.personId, true));
      else sheet.gaps.push("The biography is not linked to a driver.");
      break;
    case "RACE_RECAP":
      if (doc.raceId) add(await b.race(doc.raceId, true));
      else sheet.gaps.push("The recap is not linked to a race.");
      break;
    case "SEASON_SUMMARY":
      if (doc.seasonId) add(await b.season(doc.seasonId));
      else sheet.gaps.push("The summary is not linked to a season.");
      break;
    case "TEAM_HISTORY":
      if (doc.teamId) add(await b.team(doc.teamId));
      else sheet.gaps.push("The history is not linked to a team.");
      break;
    case "TRACK_HISTORY":
      if (doc.trackId) add(await b.track(doc.trackId));
      else sheet.gaps.push("The history is not linked to a track.");
      break;
    case "MANUFACTURER_HISTORY":
      if (doc.manufacturerId) add(await b.manufacturer(doc.manufacturerId));
      else sheet.gaps.push("The history is not linked to a manufacturer.");
      break;
    default: {
      if (!doc.relations.length) sheet.gaps.push("The article has no related records, so there are no facts to draw on. Link the drivers, races, teams or tracks it is about.");
      for (const r of doc.relations.slice(0, 8)) {
        if (r.raceId) add(await b.race(r.raceId, false));
        else if (r.personId) add(await b.person(r.personId, false));
        else if (r.seasonId) add(await b.season(r.seasonId));
        else if (r.teamId) add(await b.team(r.teamId));
        else if (r.trackId) add(await b.track(r.trackId));
        else if (r.manufacturerId) add(await b.manufacturer(r.manufacturerId));
      }
      if (asOf < u.currentDate) sheet.gaps.push(`Facts are limited to what was known on the dateline (${formatPartialDate(asOf, "DAY")}).`);
    }
  }
  sheet.gaps = [...new Set(sheet.gaps)];
  return sheet;
}

const seriesArg = (s: { isPremier: boolean }) => (s.isPremier ? "" : " series:grand-national");

class Builder {
  private series: Promise<{ id: string } | null>;
  constructor(
    private c: Client,
    private u: Universe,
    private asOf: Date,
  ) {
    this.series = c.series.findFirst({ where: { isPremier: true }, select: { id: true } });
  }
  private get asOfYear() {
    return this.asOf.getUTCFullYear();
  }
  /** Seasons of either series: a race or season sheet is about the one it names. Totals of people, teams and tracks are the premier series'. */
  private get anySeason() {
    return { OR: [visible.season(this.u), visible.season(this.u, "grand-national")] };
  }
  /** Races that had happened, with published results, by the sheet's date. */
  private raceDone = () => ({ date: { lte: this.asOf }, resultsState: "PUBLISHED" as const, season: visible.season(this.u) });

  /** Years a driver or team won a title in a completed season, by the sheet's date. */
  private async titleYears(where: { driverId?: string; teamId?: string; championship: "DRIVER" | "OWNER" }) {
    const limit = this.asOf >= this.u.currentDate ? this.u.currentYear : this.asOfYear - 1;
    const seasons = await this.c.season.findMany({ where: { status: "COMPLETE", year: { lte: limit }, series: { isPremier: true } }, select: { id: true, year: true } });
    const rows = await this.c.standingsRow.findMany({ where: { ...where, isFinal: true, position: 1, seasonId: { in: seasons.map((s) => s.id) } }, select: { seasonId: true } });
    const yr = new Map(seasons.map((s) => [s.id, s.year]));
    return rows.map((r) => yr.get(r.seasonId)!).sort((a, b) => a - b);
  }

  private async names(ids: (string | null | undefined)[]) {
    const list = [...new Set(ids.filter((x): x is string => !!x))];
    const people = await this.c.person.findMany({ where: { id: { in: list }, ...visible.person(this.u) }, select: { id: true, slug: true, firstName: true, lastName: true, suffix: true } });
    return new Map(people.map((p) => [p.id, p]));
  }

  async person(id: string, full: boolean) {
    const gaps: string[] = [];
    const groups: FactGroup[] = [];
    const p = await this.c.person.findFirst({ where: { id, ...visible.person(this.u) } });
    if (!p) return { groups, gaps: ["A related driver is not public in the archive."] };
    const name = displayName(p);
    const tok = `driver:${p.slug}`;
    const who: FactGroup = { heading: `${name} — the person`, facts: [{ label: "Name", value: name, token: `{{name ${tok}}}` }] };
    if (p.middleName) who.facts.push({ label: "Full name", value: [p.firstName, p.middleName, p.lastName, p.suffix].filter(Boolean).join(" ") });
    if (p.nickname) who.facts.push({ label: "Nickname", value: p.nickname });
    if (p.birthDate) who.facts.push({ label: "Born", value: [formatPartialDate(p.birthDate, p.birthDatePrecision), p.birthPlace].filter(Boolean).join(", ") });
    else if (full) gaps.push(`${name}'s date of birth is not recorded.`);
    if (!p.birthPlace && full) gaps.push(`${name}'s birthplace is not recorded.`);
    if (p.hometown) who.facts.push({ label: "Hometown", value: p.hometown });
    else if (full) gaps.push(`${name}'s hometown is not recorded.`);
    if (p.deathDate && p.deathDate <= this.asOf) who.facts.push({ label: "Died", value: [formatPartialDate(p.deathDate, p.deathDatePrecision), p.deathPlace].filter(Boolean).join(", ") });
    groups.push(who);

    const series = await this.series;
    const seasonLines = await this.c.statLine.findMany({
      where: { scope: "SEASON", subjectType: "DRIVER", subjectId: id, seriesId: series?.id ?? "-", trackId: null },
      select: { seasonId: true, starts: true, wins: true, poles: true, top5: true, top10: true, lapsLed: true, finalPosition: true, points: true },
    });
    const seasons = new Map((await this.c.season.findMany({ where: { id: { in: seasonLines.map((l) => l.seasonId!).filter(Boolean) } }, select: { id: true, year: true, status: true } })).map((s) => [s.id, s]));
    // A season line counts only once its season is over by the sheet's date.
    const lines = seasonLines
      .map((l) => ({ ...l, season: seasons.get(l.seasonId!)! }))
      .filter((l) => l.season && l.season.year < this.asOfYear + (this.asOf >= this.u.currentDate ? 1 : 0) && l.season.year <= this.u.currentYear)
      .sort((a, b) => a.season.year - b.season.year);

    const career: FactGroup = { heading: `${name} — career record`, facts: [] };
    if (this.asOf >= this.u.currentDate) {
      const c = await this.c.statLine.findFirst({ where: { scope: "CAREER", subjectType: "DRIVER", subjectId: id, seriesId: series?.id ?? "-", trackId: null, seasonId: null } });
      if (c && c.starts > 0) {
        career.facts.push(
          { label: "Career starts", value: String(c.starts), token: `{{starts ${tok}}}` },
          { label: "Career wins", value: String(c.wins), token: `{{wins ${tok}}}` },
          { label: "Career poles", value: String(c.poles), token: `{{poles ${tok}}}` },
          { label: "Career top-five finishes", value: String(c.top5), token: `{{top5 ${tok}}}` },
          { label: "Career top-ten finishes", value: String(c.top10), token: `{{top10 ${tok}}}` },
          { label: "Championships", value: String(c.championships ?? 0), token: `{{championships ${tok}}}` },
        );
        if (c.lapsLedKnown < c.starts) gaps.push(`Laps led are known for ${c.lapsLedKnown} of ${name}'s ${c.starts} starts.`);
      } else gaps.push(`${name} has no premier-series starts in the archive.`);
    } else {
      career.facts.push({ label: "Note", value: "Career totals are given season by season up to the dateline; do not use career tokens, which show today's figures." });
    }
    for (const l of lines) {
      const bits = [`${l.starts} starts`, `${l.wins} wins`, `${l.top5} top fives`, l.poles ? `${l.poles} poles` : null, l.finalPosition && l.season.status === "COMPLETE" ? `finished ${l.finalPosition}${["th", "st", "nd", "rd"][l.finalPosition % 10 > 3 || [11, 12, 13].includes(l.finalPosition % 100) ? 0 : l.finalPosition % 10]} in points` : null].filter(Boolean);
      career.facts.push({ label: `${l.season.year} season`, value: bits.join(", "), token: `{{wins ${tok} season:${l.season.year}}}` });
    }
    groups.push(career);
    if (!full) return { groups, gaps };

    // Debut, first win, titles, teams — straight from the entries.
    const entries = await this.c.raceEntry.findMany({
      where: { driverId: id, race: this.raceDone() },
      select: { finishPosition: true, startPosition: true, teamId: true, team: { select: { name: true, slug: true } }, race: { select: { name: true, slug: true, date: true, sequence: true, season: { select: { year: true } } } } },
    });
    entries.sort((a, b) => a.race.season.year - b.race.season.year || a.race.sequence - b.race.sequence);
    const milestones: FactGroup = { heading: `${name} — milestones`, facts: [] };
    const first = entries.find((e) => e.startPosition !== null || e.finishPosition !== null);
    if (first) milestones.facts.push({ label: "First start", value: `${first.race.season.year} ${first.race.name}${first.finishPosition ? `, finished ${first.finishPosition}` : ""}`, token: `{{name race:${first.race.season.year}/${first.race.slug}}}` });
    const firstWin = entries.find((e) => e.finishPosition === 1);
    if (firstWin) milestones.facts.push({ label: "First victory", value: `${firstWin.race.season.year} ${firstWin.race.name}${firstWin.team ? ` (${firstWin.team.name})` : ""}`, token: `{{name race:${firstWin.race.season.year}/${firstWin.race.slug}}}` });
    const lastWin = [...entries].reverse().find((e) => e.finishPosition === 1);
    if (lastWin && lastWin !== firstWin) milestones.facts.push({ label: "Most recent victory", value: `${lastWin.race.season.year} ${lastWin.race.name}` });
    const titles = await this.titleYears({ driverId: id, championship: "DRIVER" });
    if (titles.length) milestones.facts.push({ label: "Championship seasons", value: titles.join(", ") });
    groups.push(milestones);

    const teamYears = new Map<string, { name: string; slug: string; years: Set<number> }>();
    for (const e of entries) {
      if (!e.teamId || !e.team) continue;
      const t = teamYears.get(e.teamId) ?? { name: e.team.name, slug: e.team.slug, years: new Set<number>() };
      t.years.add(e.race.season.year);
      teamYears.set(e.teamId, t);
    }
    if (teamYears.size)
      groups.push({
        heading: `${name} — teams`,
        facts: [...teamYears.values()].map((t) => ({ label: t.name, value: span([...t.years]), token: `{{name team:${t.slug}}}` })),
      });
    else if (entries.length) gaps.push(`${name}'s entries do not record a team.`);

    const events = await this.c.personTimelineEvent.findMany({ where: { personId: id, ...visible.timeline(this.u), OR: [{ date: null }, { date: { lte: this.asOf } }] }, orderBy: { date: "asc" }, select: { date: true, datePrecision: true, title: true, description: true } });
    if (events.length) groups.push({ heading: `${name} — recorded events`, facts: events.map((e) => ({ label: formatPartialDate(e.date, e.datePrecision) ?? "Undated", value: [e.title, e.description].filter(Boolean).join(" — ") })) });
    gaps.push(`The archive holds no record of ${name}'s life outside the results and recorded events (family, early racing, short-track or other-series career). Do not describe them.`);
    return { groups, gaps };
  }

  async race(id: string, full: boolean) {
    const gaps: string[] = [];
    const r = await this.c.race.findFirst({
      where: { id, season: this.anySeason },
      include: { season: { select: { id: true, year: true, series: SERIES_REF } }, track: { select: { name: true, slug: true, city: true, state: true } }, layout: { select: { name: true, lengthMiles: true, surface: true } } },
    });
    if (!r) return { groups: [], gaps: ["A related race is not in the public archive."] };
    const ref = `race:${r.season.year}/${r.slug}${seriesArg(r.season.series)}`;
    const head: FactGroup = {
      heading: `${r.season.year} ${r.name}`,
      facts: [
        { label: "Race", value: raceLabel(r), token: `{{name ${ref}}}` },
        { label: "Date", value: formatPartialDate(r.date, r.datePrecision) ?? "unknown" },
        { label: "Track", value: [r.track.name, r.track.city, r.track.state].filter(Boolean).join(", "), token: `{{name track:${r.track.slug}}}` },
      ],
    };
    if (r.round) head.facts.push({ label: "Round", value: String(r.round) });
    if (r.layout) head.facts.push({ label: "Layout", value: [r.layout.name, r.layout.lengthMiles ? `${num(r.layout.lengthMiles)} miles` : null, r.layout.surface !== "UNKNOWN" ? r.layout.surface.toLowerCase() : null].filter(Boolean).join(", ") });
    if (!r.date || r.date > this.asOf || r.date > this.u.currentDate) {
      head.facts.push({ label: "Status", value: "Not yet run as of the dateline" });
      return { groups: [head], gaps: [...gaps, `The ${r.season.year} ${r.name} had not been run by the dateline; there are no results to report.`] };
    }
    if (r.resultsState !== "PUBLISHED") return { groups: [head], gaps: [`Results of the ${r.season.year} ${r.name} are not published, so nothing about its outcome may be written.`] };
    const laps = r.actualLaps ?? r.scheduledLaps;
    const stats: [string, unknown, string][] = [
      ["Laps", laps, "laps"],
      ["Cautions", r.cautions, "cautions"],
      ["Caution laps", r.cautionLaps, "cautionlaps"],
      ["Lead changes", r.leadChanges, "leadchanges"],
      ["Different leaders", r.leaders, "leaders"],
    ];
    for (const [label, v, t] of stats) {
      if (v === null || v === undefined) gaps.push(`${label.toLowerCase()} are not recorded for this race.`);
      else head.facts.push({ label, value: String(v), token: `{{${t} ${ref}}}` });
    }
    if (r.marginOfVictory) head.facts.push({ label: "Margin of victory", value: r.marginOfVictory });
    if (r.averageSpeedMph) head.facts.push({ label: "Average speed", value: `${num(r.averageSpeedMph)} mph` });
    if (r.shortenedReason) head.facts.push({ label: "Shortened", value: r.shortenedReason });
    if (r.weather) head.facts.push({ label: "Weather", value: r.weather });
    if (r.attendance) head.facts.push({ label: "Attendance", value: r.attendance.toLocaleString("en-US") });

    const entries = await this.c.raceEntry.findMany({
      where: { raceId: id },
      orderBy: [{ finishPosition: { sort: "asc", nulls: "last" } }, { sortOrder: "asc" }],
      select: { id: true, driverId: true, recordedDriverName: true, carNumber: true, finishPosition: true, startPosition: true, lapsCompleted: true, lapsLed: true, finishStatusText: true, team: { select: { name: true } }, manufacturer: { select: { name: true } } },
    });
    const ppl = await this.names(entries.map((e) => e.driverId));
    const nm = (e: (typeof entries)[number]) => (e.driverId && ppl.get(e.driverId) ? displayName(ppl.get(e.driverId)!) : (e.recordedDriverName ?? "Unknown driver"));
    const pole = entries.find((e) => e.id === r.poleEntryId);
    if (pole) head.facts.push({ label: "Pole", value: nm(pole), token: `{{pole ${ref}}}` });
    else if (!r.poleNotAwarded) gaps.push("The pole winner is not recorded.");
    const winner = entries.find((e) => e.finishPosition === 1);
    if (winner) head.facts.push({ label: "Winner", value: nm(winner), token: `{{winner ${ref}}}` });
    const results: FactGroup = {
      heading: `${r.season.year} ${r.name} — finishing order`,
      facts: entries.slice(0, full ? 40 : 10).map((e) => ({
        label: e.finishPosition ? `${e.finishPosition}.` : "—",
        value: [
          nm(e),
          e.carNumber ? `#${e.carNumber}` : null,
          e.team?.name,
          e.manufacturer?.name,
          e.startPosition ? `started ${e.startPosition}` : null,
          e.lapsCompleted !== null ? `${e.lapsCompleted} laps` : null,
          e.lapsLed ? `led ${e.lapsLed}` : null,
          e.finishStatusText,
        ]
          .filter(Boolean)
          .join(", "),
      })),
    };
    if (entries.some((e) => e.lapsLed === null)) gaps.push("Laps led are not recorded for every driver.");
    const groups = [head, results];
    if (full) {
      // The points table after this race (the engine's own rows).
      const round = await this.c.standingsRow.findFirst({ where: { raceId: id, championship: "DRIVER" }, select: { round: true } });
      if (round) {
        const rows = await this.c.standingsRow.findMany({ where: { seasonId: r.season.id, championship: "DRIVER", round: round.round }, orderBy: { position: "asc" }, take: 5, select: { position: true, points: true, driverId: true, behind: true } });
        const sp = await this.names(rows.map((x) => x.driverId));
        groups.push({
          heading: "Championship standings after the race",
          facts: rows.map((x) => ({ label: `${x.position}.`, value: [x.driverId && sp.get(x.driverId) ? displayName(sp.get(x.driverId)!) : "Unknown", `${num(x.points)} points`, num(x.behind) ? `${num(x.behind)} behind` : null].filter(Boolean).join(", ") })),
        });
      } else gaps.push("No championship standings are recorded after this race.");
      gaps.push("The archive has no lap-by-lap record: who led when, how the lead changed hands, and how the final laps unfolded are unknown unless stated above. Do not narrate them.");
    }
    return { groups, gaps };
  }

  async season(id: string) {
    const gaps: string[] = [];
    const s = await this.c.season.findFirst({ where: { id, AND: [this.anySeason] }, include: { series: SERIES_REF, driverPointsSystem: { select: { name: true } } } });
    if (!s) return { groups: [], gaps: ["A related season is not in the public archive."] };
    const own = seriesArg(s.series);
    const tok = `season:${s.year}${own}`;
    const head: FactGroup = { heading: `The ${seasonLabel(s)}`, facts: [{ label: "Season", value: String(s.year), token: `{{name ${tok}}}` }, { label: "Status", value: s.status.toLowerCase().replace("_", " ") }] };
    if (s.driverPointsSystem) head.facts.push({ label: "Points system", value: s.driverPointsSystem.name });
    const races = await this.c.race.findMany({ where: { ...this.raceDone(), season: this.anySeason, seasonId: id }, orderBy: { sequence: "asc" }, select: { name: true, slug: true, date: true, datePrecision: true, track: { select: { name: true } }, entries: { where: { finishPosition: 1 }, select: { driverId: true, recordedDriverName: true, team: { select: { name: true } } } } } });
    const total = await this.c.race.count({ where: { seasonId: id } });
    head.facts.push({ label: "Races run", value: String(races.length), token: s.status === "COMPLETE" ? `{{races ${tok}}}` : undefined });
    if (races.length < total) gaps.push(`${total - races.length} of the season's ${total} races are not yet run or have no published results.`);
    const ppl = await this.names(races.flatMap((r) => r.entries.map((e) => e.driverId)));
    const winName = (e: { driverId: string | null; recordedDriverName: string | null } | undefined) => (e ? (e.driverId && ppl.get(e.driverId) ? displayName(ppl.get(e.driverId)!) : (e.recordedDriverName ?? "Unknown")) : "not recorded");
    const winners: FactGroup = { heading: `${s.year} race winners`, facts: races.map((r) => ({ label: `${formatPartialDate(r.date, r.datePrecision, "short") ?? ""} ${r.name}`.trim(), value: [winName(r.entries[0]), r.entries[0]?.team?.name, r.track.name].filter(Boolean).join(", "), token: `{{winner race:${s.year}/${r.slug}${own}}}` })) };
    const tally = new Map<string, number>();
    for (const r of races) tally.set(winName(r.entries[0]), (tally.get(winName(r.entries[0])) ?? 0) + 1);
    head.facts.push({ label: "Wins by driver", value: [...tally.entries()].sort((a, b) => b[1] - a[1]).map(([n, w]) => `${n} ${w}`).join("; ") || "none" });
    const groups = [head, winners];
    const seasonOver = s.status === "COMPLETE" && s.year < this.asOfYear + (this.asOf >= this.u.currentDate ? 1 : 0);
    if (seasonOver) {
      const final = await this.c.standingsRow.findMany({ where: { seasonId: id, championship: "DRIVER", isFinal: true }, orderBy: { position: "asc" }, take: 10, select: { position: true, points: true, behind: true, driverId: true } });
      const fp = await this.names(final.map((f) => f.driverId));
      groups.push({ heading: `${s.year} final standings`, facts: final.map((f) => ({ label: `${f.position}.`, value: [f.driverId && fp.get(f.driverId) ? displayName(fp.get(f.driverId)!) : "Unknown", `${num(f.points)} points`, num(f.behind) ? `${num(f.behind)} behind` : null].filter(Boolean).join(", ") })) });
      head.facts.push({ label: "Champion", value: final[0]?.driverId && fp.get(final[0].driverId) ? displayName(fp.get(final[0].driverId)!) : "not recorded", token: `{{champion ${tok}}}` });
      if (final[1]) head.facts.push({ label: "Runner-up", value: final[1].driverId && fp.get(final[1].driverId) ? displayName(fp.get(final[1].driverId)!) : "not recorded", token: `{{runnerup ${tok}}}` });
    } else gaps.push(`The ${s.year} championship was not decided as of the dateline; do not name a champion.`);
    gaps.push("Mid-season storylines (feuds, injuries, sponsorship deals, rule disputes) are not in the archive unless a recorded event says so.");
    return { groups, gaps };
  }

  async team(id: string) {
    const gaps: string[] = [];
    const t = await this.c.team.findFirst({ where: { id, ...visible.team(this.u) }, include: { ownerships: { include: { person: { select: { id: true, firstName: true, lastName: true, suffix: true, isPublic: true } } } } } });
    if (!t) return { groups: [], gaps: ["A related team is not in the public archive."] };
    const tok = `team:${t.slug}`;
    const head: FactGroup = { heading: t.name, facts: [{ label: "Team", value: t.name, token: `{{name ${tok}}}` }] };
    if (t.foundedYear) head.facts.push({ label: "Founded", value: String(t.foundedYear) });
    else gaps.push(`${t.name}'s founding year is not recorded.`);
    if (t.closedYear && t.closedYear <= this.asOfYear) head.facts.push({ label: "Closed", value: String(t.closedYear) });
    if (t.baseLocation) head.facts.push({ label: "Headquarters", value: t.baseLocation });
    else gaps.push(`${t.name}'s headquarters are not recorded.`);
    const owners = t.ownerships.filter((o) => o.person.isPublic && (!o.startDate || o.startDate <= this.asOf));
    if (owners.length) head.facts.push({ label: "Ownership", value: owners.map((o) => `${displayName(o.person)} (${o.role.toLowerCase()}${o.startDate ? `, from ${o.startDate.getUTCFullYear()}` : ""}${o.endDate && o.endDate <= this.asOf ? ` to ${o.endDate.getUTCFullYear()}` : ""})`).join("; ") });
    else gaps.push(`${t.name}'s ownership is not recorded.`);
    const series = await this.series;
    if (this.asOf >= this.u.currentDate) {
      const c = await this.c.statLine.findFirst({ where: { scope: "CAREER", subjectType: "TEAM", subjectId: id, seriesId: series?.id ?? "-", seasonId: null, trackId: null } });
      if (c) head.facts.push({ label: "All-time starts", value: String(c.starts), token: `{{starts ${tok}}}` }, { label: "All-time wins", value: String(c.wins), token: `{{wins ${tok}}}` }, { label: "All-time poles", value: String(c.poles), token: `{{poles ${tok}}}` });
    }
    const entries = await this.c.raceEntry.findMany({ where: { teamId: id, race: this.raceDone() }, select: { driverId: true, recordedDriverName: true, carNumber: true, finishPosition: true, manufacturer: { select: { name: true } }, sponsor: true, race: { select: { season: { select: { year: true } } } } } });
    const ppl = await this.names(entries.map((e) => e.driverId));
    const byYear = new Map<number, { drivers: Map<string, number>; wins: number; makes: Set<string>; sponsors: Set<string> }>();
    for (const e of entries) {
      const y = e.race.season.year;
      const row = byYear.get(y) ?? { drivers: new Map(), wins: 0, makes: new Set(), sponsors: new Set() };
      const n = e.driverId && ppl.get(e.driverId) ? displayName(ppl.get(e.driverId)!) : (e.recordedDriverName ?? "Unknown");
      row.drivers.set(`${n}${e.carNumber ? ` (#${e.carNumber})` : ""}`, (row.drivers.get(n) ?? 0) + 1);
      if (e.finishPosition === 1) row.wins++;
      if (e.manufacturer) row.makes.add(e.manufacturer.name);
      if (e.sponsor) row.sponsors.add(e.sponsor);
      byYear.set(y, row);
    }
    const seasons: FactGroup = {
      heading: `${t.name} — season by season`,
      facts: [...byYear.entries()].sort((a, b) => a[0] - b[0]).map(([y, row]) => ({
        label: String(y),
        value: [`drivers: ${[...row.drivers.keys()].join(", ")}`, `${row.wins} wins`, row.makes.size ? `cars: ${[...row.makes].join(", ")}` : null, row.sponsors.size ? `sponsors: ${[...row.sponsors].join(", ")}` : null].filter(Boolean).join("; "),
        token: `{{wins ${tok} season:${y}}}`,
      })),
    };
    if (!byYear.size) gaps.push(`${t.name} has no published race entries.`);
    if (!entries.some((e) => e.sponsor)) gaps.push("Sponsors are not recorded on this team's entries.");
    const titles = await this.titleYears({ teamId: id, championship: "OWNER" });
    if (titles.length) head.facts.push({ label: "Owner championships", value: titles.join(", ") });
    gaps.push("The shop, staff, finances and internal history of the team are not in the archive unless recorded above.");
    return { groups: [head, seasons], gaps };
  }

  async track(id: string) {
    const gaps: string[] = [];
    const t = await this.c.track.findFirst({ where: { id, ...visible.track(this.u) }, include: { layouts: { orderBy: { validFrom: "asc" } } } });
    if (!t) return { groups: [], gaps: ["A related track is not in the public archive."] };
    const tok = `track:${t.slug}`;
    const head: FactGroup = { heading: t.name, facts: [{ label: "Track", value: t.name, token: `{{name ${tok}}}` }] };
    const where = [t.city, t.state].filter(Boolean).join(", ");
    if (where) head.facts.push({ label: "Location", value: where });
    if (t.openedYear) head.facts.push({ label: "Opened", value: String(t.openedYear) });
    else gaps.push(`${t.name}'s opening year is not recorded.`);
    if (t.closedYear && t.closedYear <= this.asOfYear) head.facts.push({ label: "Closed", value: String(t.closedYear) });
    const layouts: FactGroup = {
      heading: `${t.name} — configurations`,
      facts: t.layouts
        .filter((l) => !l.validFrom || l.validFrom <= this.asOfYear)
        .map((l) => ({
          label: l.validFrom ? `${l.validFrom}${l.validTo ? `–${l.validTo}` : " on"}` : "Years unknown",
          value: [l.name, l.lengthMiles ? `${num(l.lengthMiles)} miles` : "length unknown", l.surface !== "UNKNOWN" ? l.surface.toLowerCase() : null, l.shape !== "UNKNOWN" ? l.shape.toLowerCase().replace(/_/g, " ") : null, l.banking ? `banking ${l.banking}` : null].filter(Boolean).join(", "),
        })),
    };
    if (!layouts.facts.length) gaps.push(`${t.name}'s layout is not recorded.`);
    if (t.layouts.some((l) => !l.banking)) gaps.push("Banking is not recorded for every configuration.");
    const races = await this.c.race.findMany({ where: { trackId: id, ...this.raceDone() }, orderBy: [{ date: "asc" }], select: { name: true, slug: true, season: { select: { year: true } }, entries: { where: { finishPosition: 1 }, select: { driverId: true, recordedDriverName: true } } } });
    const ppl = await this.names(races.flatMap((r) => r.entries.map((e) => e.driverId)));
    const winName = (e?: { driverId: string | null; recordedDriverName: string | null }) => (e ? (e.driverId && ppl.get(e.driverId) ? displayName(ppl.get(e.driverId)!) : (e.recordedDriverName ?? "Unknown")) : "not recorded");
    head.facts.push({ label: "Premier-series races held", value: String(races.length), token: this.asOf >= this.u.currentDate ? `{{races ${tok}}}` : undefined });
    if (races[0]) head.facts.push({ label: "First premier-series race", value: `${races[0].season.year} ${races[0].name}, won by ${winName(races[0].entries[0])}` });
    const tally = new Map<string, number>();
    for (const r of races) tally.set(winName(r.entries[0]), (tally.get(winName(r.entries[0])) ?? 0) + 1);
    const top = [...tally.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
    const winners: FactGroup = { heading: `${t.name} — winners`, facts: top.map(([n, w]) => ({ label: n, value: `${w} win${w === 1 ? "" : "s"}` })) };
    const list: FactGroup = { heading: `${t.name} — every race`, facts: races.slice(-60).map((r) => ({ label: `${r.season.year} ${r.name}`, value: winName(r.entries[0]), token: `{{winner race:${r.season.year}/${r.slug}}}` })) };
    gaps.push("Crashes, construction work and ownership of the facility are not recorded unless stated above.");
    return { groups: [head, layouts, winners, list], gaps };
  }

  async manufacturer(id: string) {
    const gaps: string[] = [];
    const m = await this.c.manufacturer.findUnique({ where: { id }, include: { models: { select: { name: true, firstYear: true, lastYear: true } } } }).catch(() => null);
    if (!m) return { groups: [], gaps: ["A related manufacturer is not in the archive."] };
    const tok = `manufacturer:${m.slug}`;
    const head: FactGroup = { heading: m.name, facts: [{ label: "Manufacturer", value: m.name, token: `{{name ${tok}}}` }] };
    if (m.country) head.facts.push({ label: "Country", value: m.country });
    const models = m.models.filter((c) => !c.firstYear || c.firstYear <= this.asOfYear);
    if (models.length) head.facts.push({ label: "Models raced", value: models.map((c) => `${c.name}${c.firstYear ? ` (${c.firstYear}${c.lastYear ? `–${c.lastYear}` : "–"})` : ""}`).join("; ") });
    const wins = await this.c.raceEntry.findMany({ where: { manufacturerId: id, finishPosition: 1, race: this.raceDone() }, select: { race: { select: { season: { select: { year: true } } } } } });
    const byYear = new Map<number, number>();
    for (const w of wins) byYear.set(w.race.season.year, (byYear.get(w.race.season.year) ?? 0) + 1);
    const seasons: FactGroup = { heading: `${m.name} — wins by season`, facts: [...byYear.entries()].sort((a, b) => a[0] - b[0]).map(([y, n]) => ({ label: String(y), value: `${n} wins`, token: `{{wins ${tok} season:${y}}}` })) };
    if (this.asOf >= this.u.currentDate) head.facts.push({ label: "All-time wins", value: String(wins.length), token: `{{wins ${tok}}}` });
    gaps.push("Factory programmes, budgets and engineering details are not in the archive.");
    return { groups: [head, seasons], gaps };
  }
}

function span(years: number[]) {
  const ys = [...new Set(years)].sort((a, b) => a - b);
  const out: string[] = [];
  let start = ys[0]!;
  let prev = ys[0]!;
  for (const y of ys.slice(1).concat([NaN])) {
    if (y === prev + 1) {
      prev = y;
      continue;
    }
    out.push(start === prev ? String(start) : `${start}–${prev}`);
    start = prev = y;
  }
  return out.join(", ");
}
