/**
 * The newsroom for approved simulations (pure). When an approved simulation
 * enters the archive, its races are written up from the archive's facts: a
 * race recap and a race report for every race, articles when the facts
 * support them (a first career win, a change in the points lead, an approved
 * rivalry meeting on track), and a season recap and championship story once
 * the season's last race is in.
 *
 * Everything said comes from the facts handed in. Nothing is invented: no
 * quotes, no feelings, no motives, no intent behind contact. A rivalry is
 * written about only when it is an approved relationship on record; contact is
 * described as contact. Pronouns are never used (the archive does not record
 * them); drivers are named. Counts the archive keeps live (cautions, lead
 * changes, season wins) are written as live tokens.
 */
/** A record a document is linked to (shown on that record's pages). */
export type RelationInput = { personId?: string | null; teamId?: string | null; trackId?: string | null; manufacturerId?: string | null; raceId?: string | null; seasonId?: string | null };

export interface NEntry {
  personId: string | null;
  slug: string | null;
  name: string;
  last: string;
  carNumber: string | null;
  teamId: string | null;
  teamName: string | null;
  makeName: string | null;
  start: number | null;
  finish: number | null;
  laps: number | null;
  lapsLed: number;
  status: string | null;
  category: string | null;
  outcome: string;
  /** Fatally injured in a crash in this race (simulated). */
  fatal?: boolean;
}
export interface NEvent {
  lap: number;
  type: string;
  classification: string;
  personIds: string[];
  reason: string | null;
  retired: string[];
}
export interface NRace {
  id: string;
  slug: string;
  name: string;
  trackId: string;
  trackName: string;
  place: string | null;
  seasonId: string;
  year: number;
  /** The series it belongs to; left out, the premier series. */
  series?: "premier" | "grand-national";
  round: number | null;
  /** ISO date (yyyy-mm-dd), or null when the exact day is not known. */
  date: string | null;
  /**
   * Dateline of news about a race whose day is not known: a day by which it
   * had certainly been run (the text says nothing of the day).
   */
  newsDate?: string | null;
  /** "June 19, 1949". */
  dateText: string | null;
  scheduledLaps: number | null;
  actualLaps: number | null;
  shortenedReason: string | null;
  lengthMiles: number | null;
  surface: string | null;
  marginLaps: number | null;
  marginSeconds: number | null;
  poleId: string | null;
  poleSpeed: number | null;
  cautions: number | null;
  entries: NEntry[];
  segments: { personId: string | null; fromLap: number; toLap: number }[];
  events: NEvent[];
}
export interface NStanding {
  personId: string;
  slug: string;
  name: string;
  last: string;
  position: number;
  points: number;
  wins: number;
}
export interface NRivalry {
  aId: string;
  bId: string;
  type: string;
  startYear: number;
}
export interface NRaceInput {
  race: NRace;
  /** Driver standings after this race (empty for non-points races). */
  standings: NStanding[];
  /** Points leader before this race (null at round 1 or unknown). */
  previousLeaderId: string | null;
  /** The winner had never won a race of this series before this one. */
  firstWin: boolean;
  /** Approved, active rivalries in force this season. */
  rivalries: NRivalry[];
  /** Earlier races of the season both rivals started: [aAhead, bAhead]. */
  headToHead: Record<string, [number, number]>;
  next: { name: string; trackName: string; dateText: string | null } | null;
  /** This is the season's last race. */
  lastOfSeason: boolean;
}
export interface NSeasonInput {
  year: number;
  series?: "premier" | "grand-national";
  seasonId: string;
  complete: boolean;
  races: { race: NRace; winnerId: string | null; winnerName: string | null }[];
  /** Driver standings after each round, in order. */
  rounds: { round: number; leaderId: string; leaderName: string }[];
  final: NStanding[];
  rivalries: NRivalry[];
  people: Record<string, { name: string; slug: string }>;
}

export interface GeneratedDoc {
  /** Stable identity: the same key is the same document on a later run. */
  key: string;
  kind: "RACE_RECAP" | "SEASON_SUMMARY" | "ARTICLE";
  title: string;
  subtitle: string | null;
  category: "RACE_REPORT" | "DRIVER_NEWS" | "TEAM_NEWS" | "MANUFACTURER_NEWS" | "TRACK_NEWS" | "CHAMPIONSHIP_UPDATE" | "FEATURE" | "RULE_CHANGE" | null;
  tags: string[];
  date: string | null;
  slugHint: string | null;
  raceId: string | null;
  seasonId: string | null;
  relations: RelationInput[];
  sections: Record<string, string>;
}

// ───────────────────────── wording helpers ─────────────────────────

const WORDS = ["zero", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "11th", "12th", "13th", "14th", "15th", "16th", "17th", "18th", "19th", "20th"];
export function ordinalWord(n: number): string {
  if (n >= 1 && n < WORDS.length) return WORDS[n]!;
  const v = n % 100;
  const s = ["th", "st", "nd", "rd"];
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]!);
}
const CARDINAL = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const count = (n: number) => (n >= 0 && n < CARDINAL.length ? CARDINAL[n]! : String(n));
const plural = (n: number, one: string, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const pts = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
function list(names: string[]) {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
/** Deterministic choice of wording, so a re-run writes the same text. */
function pick<T>(key: string, options: T[]): T {
  let h = 0;
  for (const c of key) h = (h * 31 + c.charCodeAt(0)) | 0;
  return options[Math.abs(h) % options.length]!;
}
const RIVAL_WORD: Record<string, string> = {
  RIVALRY: "rivalry",
  RESPECTFUL_RIVALRY: "rivalry",
  PERSONAL_FEUD: "feud",
  COMPETITIVE_TENSION: "rivalry",
};
export const RIVALRY_TYPES = Object.keys(RIVAL_WORD);
type Of = { series?: "premier" | "grand-national" };
const isGn = (r: Of) => r.series === "grand-national";
const raceRef = (r: NRace) => `race:${r.year}/${r.slug}${tokenSeries(r)}`;
/** Adjective for a race, win or start of the series. */
const seriesWord = (r: Of) => (isGn(r) ? "Grand National" : "premier-series");
/** What a statistic token needs to count the right series: the two record books are separate. */
const tokenSeries = (r: Of) => (isGn(r) ? " series:grand-national" : "");
/** "championship", naming the series when it is not the premier one. */
const title = (r: Of, word: string) => (isGn(r) ? `Grand National ${word}` : word);
const dateline = (r: NRace) => r.date ?? r.newsDate ?? null;
const slugYear = (r: Of & { year: number }) => (isGn(r) ? `${r.year}-grand-national` : `${r.year}`);
function statusPhrase(e: NEntry) {
  const s = (e.status ?? "").replace(/^DNF\s*[—-]\s*/i, "").trim().toLowerCase();
  if (e.category === "ACCIDENT" || /accident|crash/.test(s)) return "an accident";
  if (!s || s === "dnf") return "trouble";
  return /trouble|failure|leak|overheating|broken/.test(s) ? s : `${s} trouble`;
}
/** "at Charlotte Speedway", or "the Wilkes 200 at North Wilkesboro Speedway". */
function raceAt(r: { name: string; trackName: string }) {
  return r.name === r.trackName ? `at ${r.trackName}` : `the ${r.name} at ${r.trackName}`;
}
function placeOf(r: NRace) {
  return `at ${r.trackName}`;
}
function marginPhrase(r: NRace, second: NEntry | undefined) {
  if (!second) return "";
  if (r.marginLaps && r.marginLaps > 0) return `, ${plural(r.marginLaps, "lap")} ahead of ${second.name}`;
  if (r.marginSeconds != null) return `, ${Number(r.marginSeconds).toFixed(3)} seconds ahead of ${second.name}`;
  return `, ahead of ${second.name}`;
}

/** The surname, unless another driver in the race shares it (the Flock brothers): then the full name. */
function shortName(r: NRace, p: { personId: string | null; name: string; last: string }) {
  return r.entries.some((x) => x.last === p.last && x.personId !== p.personId && x.name !== p.name) ? p.name : p.last;
}
/** ", 5 ahead of X" / ", level on points with X". */
function gapPhrase(leader: { points: number }, second: { points: number; name: string } | undefined) {
  if (!second) return "";
  const g = leader.points - second.points;
  return g === 0 ? `, level on points with ${second.name}` : `, ${pts(g)} ahead of ${second.name}`;
}
function cautionReason(reason: string | null) {
  if (!reason) return "";
  const r = reason.replace(/, car \S+$/, "").trim();
  return ` for ${/^(a|an|the)\s/i.test(r) ? r : `${/^[aeiou]/i.test(r) ? "an" : "a"} ${r}`}`;
}

function finishers(r: NRace) {
  return r.entries.filter((e) => e.finish != null).sort((a, b) => a.finish! - b.finish!);
}

function relationsFor(r: NRace, people: (string | null)[]): RelationInput[] {
  const out: RelationInput[] = [{ raceId: r.id }, { seasonId: r.seasonId }, { trackId: r.trackId }];
  for (const p of new Set(people.filter((x): x is string => !!x))) out.push({ personId: p });
  return out;
}

function nameOf(r: NRace, id: string | null) {
  return r.entries.find((e) => e.personId === id)?.name ?? null;
}

/** Who led when the race ended, and from which lap. */
function finalLeader(r: NRace) {
  const last = [...r.segments].sort((a, b) => b.fromLap - a.fromLap)[0];
  return last ?? null;
}

// ───────────────────────── one race ─────────────────────────

function retirements(r: NRace) {
  return r.entries
    .filter((e) => e.outcome === "DNF" && e.laps != null)
    .sort((a, b) => (a.start ?? 99) - (b.start ?? 99));
}

function contactEvents(r: NRace) {
  return r.events.filter((e) => e.classification === "CONTACT" || e.classification === "RACING_INCIDENT");
}

function eventLine(r: NRace, e: NEvent): string | null {
  const names = e.personIds.map((id) => nameOf(r, id)).filter((x): x is string => !!x);
  const out = e.retired.length ? r.entries.filter((x) => x.personId && e.retired.includes(x.personId)).map((x) => x.name) : [];
  switch (e.type) {
    case "CAUTION":
      return `Lap ${e.lap} — Caution${cautionReason(e.reason)}.`;
    case "COLLISION":
      return names.length === 2 ? `Lap ${e.lap} — ${names[0]} and ${names[1]} made contact${out.length ? `; ${list(out)} ${out.length === 1 ? "was" : "were"} out of the race` : ""}.` : null;
    case "CONTACT_SPIN":
      return names.length === 2 ? `Lap ${e.lap} — Contact between ${names[0]} and ${names[1]} caused a spin.` : null;
    case "CONTACT":
      return names.length === 2 ? `Lap ${e.lap} — ${names[0]} and ${names[1]} touched while racing; both continued.` : null;
    case "ACCIDENT":
      return names[0] ? `Lap ${e.lap} — ${names[0]} crashed out.` : null;
    case "FATALITY":
      return names[0] ? `Lap ${e.lap} — ${names[0]} was fatally injured.` : null;
    case "RAIN_STOP":
      return `Lap ${e.lap} — Rain stopped the race.`;
    default:
      return null;
  }
}

/** Lead changes in order, as sentences (the first few and the decisive one). */
function leadStory(r: NRace) {
  const segs = [...r.segments].sort((a, b) => a.fromLap - b.fromLap);
  if (!segs.length) return "";
  const parts: string[] = [];
  const first = segs[0]!;
  const firstName = nameOf(r, first.personId);
  if (firstName) parts.push(`${firstName} led the opening ${first.toLap - first.fromLap + 1 === 1 ? "lap" : `${first.toLap - first.fromLap + 1} laps`}.`);
  const middle = segs.slice(1, -1);
  const shown = middle.length > 6 ? [...middle.slice(0, 3), ...middle.slice(-2)] : middle;
  for (const s of shown) {
    const n = nameOf(r, s.personId);
    if (!n) continue;
    if (middle.length > 6 && s === middle[middle.length - 2]) parts.push("The lead changed hands several more times through the middle of the race.");
    parts.push(`${n} took over on lap ${s.fromLap}.`);
  }
  if (segs.length > 1) {
    const last = segs[segs.length - 1]!;
    const n = nameOf(r, last.personId);
    if (n) parts.push(`${n} moved to the front on lap ${last.fromLap} and stayed there to the finish.`);
  }
  return parts.join(" ");
}

export function raceDocs(input: NRaceInput): GeneratedDoc[] {
  const r = input.race;
  const fin = finishers(r);
  const winner = fin.find((e) => e.finish === 1);
  if (!winner) return [];
  const sn = (p: { personId: string | null; name: string; last: string }) => shortName(r, p);
  const second = fin.find((e) => e.finish === 2);
  const top5 = fin.slice(0, 5);
  const pole = r.entries.find((e) => e.personId === r.poleId) ?? r.entries.find((e) => e.start === 1) ?? null;
  const starters = r.entries.filter((e) => e.start != null).length;
  const mostLed = [...r.entries].sort((a, b) => b.lapsLed - a.lapsLed)[0];
  const ref = raceRef(r);
  const docs: GeneratedDoc[] = [];
  const when = r.dateText ? ` on ${r.dateText}` : "";
  const laps = r.actualLaps ?? r.scheduledLaps;
  const leader = input.standings[0];
  const leaderChanged = !!leader && !!input.previousLeaderId && input.previousLeaderId !== leader.personId;

  // Paragraphs shared by the recap and the report.
  const lede = `${winner.name} won ${raceAt(r)}${when}${marginPhrase(r, second)}.`;
  const startLine = pole
    ? r.poleId
      ? `${pole.name} started from the pole${r.poleSpeed ? ` after a qualifying run of ${r.poleSpeed.toFixed(3)} mph` : ""}${winner.start && winner !== pole ? `; ${sn(winner)} started ${ordinalWord(winner.start)}` : ""}.`
      : `${pole.name} led the field to the green flag${winner.start && winner !== pole ? `; ${sn(winner)} started ${ordinalWord(winner.start)}` : ""}.`
    : "";
  const ledLine =
    mostLed && mostLed.lapsLed > 0
      ? mostLed === winner
        ? `${winner.name} led a race-high ${mostLed.lapsLed} laps.`
        : `${mostLed.name} led a race-high ${mostLed.lapsLed} laps${mostLed.finish ? ` and finished ${ordinalWord(mostLed.finish)}` : ""}.`
      : "";
  const flagLine = `The lead changed hands {{leadchanges ${ref}}} times among {{leaders ${ref}}} drivers, and the caution flag flew {{cautions ${ref}}} times for {{cautionlaps ${ref}}} laps.`;
  const rest = top5.slice(1).map((e) => `${e.name} ${ordinalWord(e.finish!)}`);
  const restLine = rest.length ? `${rest[0]!.replace(/ (\S+)$/, " finished $1")}${rest.length > 1 ? `, with ${list(rest.slice(1))}` : ""}.` : "";
  const fatal = r.entries.filter((e) => e.fatal);
  const fatalLap = (e: NEntry) => r.events.find((x) => x.type === "FATALITY" && x.personIds.includes(e.personId ?? ""))?.lap ?? null;
  const fatalLine = fatal.map((e) => `${e.name}${e.carNumber ? `, driver of the No. ${e.carNumber}${e.makeName ? ` ${e.makeName}` : ""},` : ""} was fatally injured in an accident${fatalLap(e) ? ` on lap ${fatalLap(e)}` : ""}.`).join(" ");
  const outs = retirements(r).filter((e) => !e.fatal && ((e.start ?? 99) <= 10 || e.lapsLed > 0)).slice(0, 4);
  const outLine = outs.length ? outs.map((e) => `${e.name}${e.start ? `, who started ${ordinalWord(e.start)},` : ""} was out after ${e.laps} laps with ${statusPhrase(e)}.`).join(" ") : "";
  const shortLine = r.shortenedReason && r.scheduledLaps && laps && laps < r.scheduledLaps ? `The race was stopped after ${laps} of the scheduled ${r.scheduledLaps} laps (${r.shortenedReason.toLowerCase().replace(/\.$/, "")}).` : "";
  const points = leader
    ? leaderChanged
      ? `${leader.name} took over the ${title(r, "championship")} lead with ${pts(leader.points)} points${gapPhrase(leader, input.standings[1])}.`
      : `${leader.name} leads the ${title(r, "championship")} with ${pts(leader.points)} points${gapPhrase(leader, input.standings[1])}.`
    : "";
  const nextLine = input.next && !input.lastOfSeason ? `The series moves on to ${input.next.name === input.next.trackName ? input.next.trackName : `the ${input.next.name} at ${input.next.trackName}`}${input.next.dateText ? ` on ${input.next.dateText}` : ""}.` : "";
  const winnerCar = [winner.carNumber ? `the No. ${winner.carNumber}` : null, winner.makeName].filter(Boolean).join(" ");
  const winnerFor = winner.teamName && winner.teamName !== winner.name ? ` for ${winner.teamName}` : "";

  // ── Race recap ──
  const segs = [...r.segments].sort((a, b) => a.fromLap - b.fromLap);
  const lastSeg = finalLeader(r);
  const changes = segs.slice(1);
  const shownChanges = changes.length > 6 ? [...changes.slice(0, 3), ...changes.slice(-3)] : changes;
  const happenings = r.events.map((e) => ({ lap: e.lap, text: eventLine(r, e) })).filter((x): x is { lap: number; text: string } => !!x.text);
  // Spread over the whole race: at most 10 incidents, evenly chosen.
  const step = Math.max(1, happenings.length / 10);
  const chosen = happenings.length > 10 ? Array.from({ length: 10 }, (_, i) => happenings[Math.floor(i * step)]!) : happenings;
  const moments = [...shownChanges.map((s) => ({ lap: s.fromLap, text: `Lap ${s.fromLap} — ${nameOf(r, s.personId) ?? "A new leader"} takes the lead.` })), ...chosen]
    .sort((a, b) => a.lap - b.lap)
    .map((m) => `- ${m.text}`)
    .join("\n");
  const recap: Record<string, string> = {
    preview: [
      `${cap(plural(starters, "car"))} took the green flag ${r.name === r.trackName ? `at ${r.trackName}` : `for the ${r.name} at ${r.trackName}`}${r.place ? ` in ${r.place}` : ""}${when}${r.scheduledLaps ? `, scheduled for ${r.scheduledLaps} laps` : ""}${r.lengthMiles ? ` on the ${r.lengthMiles}-mile ${r.surface && r.surface !== "UNKNOWN" ? `${r.surface.toLowerCase()} ` : ""}track` : ""}.`,
      startLine,
    ]
      .filter(Boolean)
      .join(" "),
    recap: [fatalLine, leadStory(r), flagLine, shortLine, outLine].filter(Boolean).join("\n\n"),
    keyMoments: moments,
    finalLaps: [
      lastSeg && nameOf(r, lastSeg.personId) === winner.name && laps
        ? `${winner.name} took the lead for the last time on lap ${lastSeg.fromLap} and led ${laps - lastSeg.fromLap + 1 === 1 ? "the final lap" : `the final ${laps - lastSeg.fromLap + 1} laps`}${marginPhrase(r, second).replace(/^, /, ", crossing the line ")}.`
        : `${winner.name} took the checkered flag${marginPhrase(r, second)}.`,
      restLine,
    ]
      .filter(Boolean)
      .join(" "),
    winner: [
      `${winner.name}${winnerCar ? `, driving ${winnerCar}${winnerFor},` : ""} started ${winner.start ? ordinalWord(winner.start) : "from the back"} and led ${winner.lapsLed === 1 ? "one lap" : `${winner.lapsLed} laps`} on the way to the win.`,
      input.firstWin ? `It was the first ${seriesWord(r)} victory of ${sn(winner)}'s career.` : `It was ${sn(winner)}'s victory number {{wins driver:${winner.slug} season:${r.year}${tokenSeries(r)}}} of ${r.year}.`,
    ].join(" "),
    championship: points,
    sources: `Statistics from the official ${seriesWord(r)} results.`,
  };
  if (!winner.slug) recap.winner = recap.winner!.replace(/ It was .*$/, "");
  for (const k of Object.keys(recap)) if (!recap[k]) delete recap[k];
  docs.push({
    key: `recap:${r.id}`,
    kind: "RACE_RECAP",
    title: `${r.name}, ${r.trackName}${r.dateText ? `, ${r.dateText}` : `, ${r.year}`}`.replace(`${r.trackName}, ${r.trackName}`, r.trackName),
    subtitle: null,
    category: null,
    tags: [],
    date: r.date,
    slugHint: null,
    raceId: r.id,
    seasonId: null,
    relations: relationsFor(r, [winner.personId, second?.personId ?? null, r.poleId, mostLed?.personId ?? null]),
    sections: recap,
  });

  // ── Race report (news) ──
  const headline = pick(r.id, [`${winner.name} Wins ${r.name === r.trackName ? `at ${r.trackName}` : `the ${r.name}`}`, `${sn(winner)} Takes ${r.name === r.trackName ? `the ${r.trackName} Race` : `the ${r.name}`}`]);
  docs.push({
    key: `report:${r.id}`,
    kind: "ARTICLE",
    title: headline,
    subtitle: [second ? `${second.name} second` : null, fin[2] ? `${fin[2].name} third` : null].filter(Boolean).join(", ") || null,
    category: "RACE_REPORT",
    tags: [],
    date: dateline(r),
    slugHint: `${slugYear(r)}-${r.slug}-race-report`,
    raceId: r.id,
    seasonId: r.seasonId,
    relations: relationsFor(r, [winner.personId, second?.personId ?? null, fin[2]?.personId ?? null, r.poleId]),
    sections: {
      body: [lede, fatalLine, [startLine, ledLine].filter(Boolean).join(" "), [restLine, shortLine].filter(Boolean).join(" "), outLine, flagLine, points, nextLine].filter(Boolean).join("\n\n"),
    },
  });

  // ── First career win ──
  if (input.firstWin && winner.personId) {
    docs.push({
      key: `firstwin:${r.id}:${winner.personId}`,
      kind: "ARTICLE",
      title: `${winner.name} Scores a First ${isGn(r) ? "Grand National" : "Premier-Series"} Victory`,
      subtitle: `${r.name === r.trackName ? r.trackName : r.name}${r.dateText ? `, ${r.dateText}` : ""}`,
      category: "DRIVER_NEWS",
      tags: [],
      date: dateline(r),
      slugHint: `${slugYear(r)}-${winner.slug ?? "driver"}-first-win`,
      raceId: r.id,
      seasonId: r.seasonId,
      relations: [{ personId: winner.personId }, { raceId: r.id }, ...(winner.teamId ? [{ teamId: winner.teamId }] : [])],
      sections: {
        body: [
          `${winner.name} won a ${seriesWord(r)} race for the first time ${placeOf(r)}${when}${marginPhrase(r, second)}.`,
          `${sn(winner)}${winnerCar ? ` drove ${winnerCar}${winnerFor}` : ""}, started ${winner.start ? ordinalWord(winner.start) : "from the back"} and led ${winner.lapsLed === 1 ? "one lap" : `${winner.lapsLed} laps`}.`,
          leader?.personId === winner.personId ? `The win put ${sn(winner)} at the top of the ${title(r, "championship")} standings.` : "",
        ]
          .filter(Boolean)
          .join("\n\n"),
      },
    });
  }

  // ── Change in the points lead (the season's last race goes to the champion story) ──
  if (leader && leaderChanged && !input.lastOfSeason) {
    const prev = input.standings.find((s) => s.personId === input.previousLeaderId);
    docs.push({
      key: `pointslead:${r.id}`,
      kind: "ARTICLE",
      title: `${leader.name} Takes the ${title(r, "Points Lead")}`,
      subtitle: `After ${r.name === r.trackName ? r.trackName : r.name}`,
      category: "CHAMPIONSHIP_UPDATE",
      tags: [],
      date: dateline(r),
      slugHint: `${slugYear(r)}-${r.slug}-points-lead`,
      raceId: r.id,
      seasonId: r.seasonId,
      relations: [{ personId: leader.personId }, ...(prev ? [{ personId: prev.personId }] : []), { raceId: r.id }, { seasonId: r.seasonId }],
      sections: {
        body: [
          `${leader.name} moved to the top of the ${r.year} ${title(r, "championship")} standings after the race ${placeOf(r)}${when}.`,
          `${sn(leader)} has ${pts(leader.points)} points${gapPhrase(leader, input.standings[1])}${prev ? `. ${prev.name}, who led the standings coming in, is ${ordinalWord(prev.position)} with ${pts(prev.points)}` : ""}.`,
          input.standings.length > 2
            ? `The top five: ${input.standings
                .slice(0, 5)
                .map((s) => `${s.name} ${pts(s.points)}`)
                .join(", ")}.`
            : "",
        ]
          .filter(Boolean)
          .join("\n\n"),
      },
    });
  }

  // ── A driver's death ──
  for (const e of fatal) {
    if (!e.personId) continue;
    const lap = fatalLap(e);
    const car = [e.carNumber ? `the No. ${e.carNumber}` : null, e.makeName].filter(Boolean).join(" ");
    docs.push({
      key: `death:${r.id}:${e.personId}`,
      kind: "ARTICLE",
      title: `${e.name} Dies After Accident ${placeOf(r)}`,
      subtitle: `${r.name}${r.dateText ? `, ${r.dateText}` : `, ${r.year}`}`,
      category: "DRIVER_NEWS",
      tags: ["obituary"],
      date: dateline(r),
      slugHint: `${slugYear(r)}-${e.slug ?? "driver"}-dies-${r.slug}`,
      raceId: r.id,
      seasonId: r.seasonId,
      relations: [{ personId: e.personId }, { raceId: r.id }, { seasonId: r.seasonId }, { trackId: r.trackId }, ...(e.teamId ? [{ teamId: e.teamId }] : [])],
      sections: {
        body: [
          `${e.name} died after an accident${lap ? ` on lap ${lap}` : ""} of ${raceAt(r).replace(/^at /, "the race at ")}${when}.`,
          car ? `${e.name} was driving ${car}${e.teamName && e.teamName !== e.name ? ` for ${e.teamName}` : ""} and had started ${e.start ? ordinalWord(e.start) : "the race"}.` : "",
          e.slug ? `${e.name} made {{starts driver:${e.slug}${tokenSeries(r)}}} ${seriesWord(r)} starts, with {{wins driver:${e.slug}${tokenSeries(r)}}} wins${isGn(r) ? `, and {{starts driver:${e.slug}}} starts in the Cup series` : ""}.` : "",
          `${winner.name} won the race.`,
        ]
          .filter(Boolean)
          .join("\n\n"),
      },
    });
  }

  // ── Approved rivalries that met on track ──
  for (const rv of input.rivalries) {
    const a = r.entries.find((e) => e.personId === rv.aId && e.start != null);
    const b = r.entries.find((e) => e.personId === rv.bId && e.start != null);
    if (!a || !b) continue;
    // Not a rivalry story when one of the two was killed.
    if (a.fatal || b.fatal) continue;
    const touched = contactEvents(r).filter((e) => e.personIds.includes(rv.aId) && e.personIds.includes(rv.bId));
    const duel = a.finish != null && b.finish != null && a.finish <= 5 && b.finish <= 5;
    if (!touched.length && !duel) continue;
    const word = RIVAL_WORD[rv.type] ?? "rivalry";
    const [first, then] = (a.finish ?? 99) <= (b.finish ?? 99) ? [a, b] : [b, a];
    const h = input.headToHead[`${rv.aId}|${rv.bId}`];
    const contactText = touched
      .map((e) =>
        e.type === "COLLISION"
          ? `${sn(a)} and ${sn(b)} made contact on lap ${e.lap}${e.retired.length ? `, and ${list(r.entries.filter((x) => x.personId && e.retired.includes(x.personId)).map((x) => sn(x)))} ${e.retired.length === 1 ? "was" : "were"} out of the race` : ""}.`
          : e.type === "CONTACT_SPIN"
            ? `${sn(a)} and ${sn(b)} made contact on lap ${e.lap}, and one of the cars spun.`
            : `${sn(a)} and ${sn(b)} touched while racing on lap ${e.lap}; both continued.`,
      )
      .join(" ");
    const fate = (e: NEntry) => (e.finish != null ? `${ordinalWord(e.finish)}` : "out of the running");
    docs.push({
      key: `rivalry:${r.id}:${rv.aId}:${rv.bId}`,
      kind: "ARTICLE",
      title: touched.length ? `${sn(a)} and ${sn(b)} Make Contact ${placeOf(r).replace(/^at /, "at ")}` : `${sn(a)} and ${sn(b)} Both in the Top Five ${placeOf(r)}`,
      subtitle: `The ${sn(a)}–${sn(b)} ${word}, on record since ${rv.startYear}`,
      category: "FEATURE",
      tags: ["rivalry"],
      date: dateline(r),
      slugHint: `${slugYear(r)}-${r.slug}-${a.slug ?? "a"}-${b.slug ?? "b"}-${word}`,
      raceId: r.id,
      seasonId: r.seasonId,
      relations: [{ personId: rv.aId }, { personId: rv.bId }, { raceId: r.id }, { seasonId: r.seasonId }],
      sections: {
        body: [
          `${a.name} and ${b.name}, whose ${word} has been on the record since ${rv.startYear}, met again ${placeOf(r)}${when}.`,
          contactText,
          `${first.name} came home ${fate(first)} and ${then.name} ${fate(then)}.`,
          h && h[0] + h[1] > 0 ? `In the ${plural(h[0] + h[1], "earlier race", "earlier races")} of ${r.year} that both started, ${sn(a)} finished ahead ${h[0] === 1 ? "once" : `${count(h[0])} times`} and ${sn(b)} ${h[1] === 1 ? "once" : `${count(h[1])} times`}.` : "",
        ]
          .filter(Boolean)
          .join("\n\n"),
      },
    });
  }
  return docs;
}

// ───────────────────────── the season ─────────────────────────

export function seasonDocs(s: NSeasonInput): GeneratedDoc[] {
  if (!s.races.length || !s.final.length) return [];
  const champ = s.final[0]!;
  const runner = s.final[1];
  const lastRace = s.races[s.races.length - 1]!.race;
  const first = s.races[0]!.race;
  const name = (id: string | null) => (id ? (s.people[id]?.name ?? null) : null);
  const wins = new Map<string, number>();
  for (const r of s.races) if (r.winnerId) wins.set(r.winnerId, (wins.get(r.winnerId) ?? 0) + 1);
  const byWins = [...wins.entries()].sort((a, b) => b[1] - a[1]);
  const winnerCount = wins.size;
  const champWord = s.complete ? `won the ${title(s, "championship")}` : "finished the season at the top of the standings";
  const gap = runner ? champ.points - runner.points : null;
  const tok = (stat: string, slug: string) => `{{${stat} driver:${slug} season:${s.year}${tokenSeries(s)}}}`;
  /** Surname, unless another driver of the season shares it. */
  const sn = (p: NStanding) => (Object.values(s.people).some((x) => x.name !== p.name && x.name.endsWith(` ${p.last}`)) ? p.name : p.last);

  // Points lead through the year.
  const leadSpells: { leaderId: string; from: number; to: number }[] = [];
  for (const r of s.rounds) {
    const last = leadSpells[leadSpells.length - 1];
    if (last && last.leaderId === r.leaderId) last.to = r.round;
    else leadSpells.push({ leaderId: r.leaderId, from: r.round, to: r.round });
  }
  const battle = leadSpells.length
    ? leadSpells
        .map((l, i) => {
          const n = name(l.leaderId) ?? "A driver";
          const span = l.from === l.to ? `after round ${l.from}` : `from round ${l.from} through round ${l.to}`;
          return i === 0 ? `${n} led the standings ${span}.` : `${n} took over ${span}.`;
        })
        .join(" ")
    : "";

  const close = [...s.races]
    .map((r) => ({ r: r.race, sec: r.race.marginLaps === 0 && r.race.marginSeconds != null ? Number(r.race.marginSeconds) : null }))
    .filter((x) => x.sec != null)
    .sort((a, b) => a.sec! - b.sec!)[0];
  const mostLed = new Map<string, number>();
  for (const r of s.races) for (const e of r.race.entries) if (e.personId && e.lapsLed) mostLed.set(e.personId, (mostLed.get(e.personId) ?? 0) + e.lapsLed);
  const lapsLeader = [...mostLed.entries()].sort((a, b) => b[1] - a[1])[0];

  // Rivalries over the season: head to head in races both started.
  const rivalLines: string[] = [];
  for (const rv of s.rivalries) {
    let a = 0;
    let b = 0;
    for (const r of s.races) {
      const ea = r.race.entries.find((e) => e.personId === rv.aId && e.start != null);
      const eb = r.race.entries.find((e) => e.personId === rv.bId && e.start != null);
      if (!ea || !eb) continue;
      if ((ea.finish ?? 999) < (eb.finish ?? 999)) a++;
      else if ((eb.finish ?? 999) < (ea.finish ?? 999)) b++;
    }
    if (a + b === 0) continue;
    const na = name(rv.aId);
    const nb = name(rv.bId);
    if (!na || !nb) continue;
    rivalLines.push(`${na} finished ahead of ${nb} in ${count(a)} of the ${plural(a + b, "race", "races")} both started in ${s.year}.`);
  }

  const sections: Record<string, string> = {
    overview: [
      `The ${s.year} ${title(s, "season")} ran ${plural(s.races.length, "race")}, from ${first.name === first.trackName ? first.trackName : `the ${first.name}`}${first.dateText ? ` on ${first.dateText}` : ""} to ${lastRace.name === lastRace.trackName ? lastRace.trackName : `the ${lastRace.name}`}${lastRace.dateText ? ` on ${lastRace.dateText}` : ""}.`,
      `${champ.name} ${champWord} with ${pts(champ.points)} points${gapPhrase(champ, runner)}.`,
      `${cap(plural(winnerCount, "different driver"))} won races.`,
      ...s.races.flatMap(({ race }) => race.entries.filter((e) => e.fatal).map((e) => `The season saw the death of ${e.name}, fatally injured in an accident ${raceAt(race).startsWith("at ") ? raceAt(race) : `in ${raceAt(race)}`}${race.dateText ? ` on ${race.dateText}` : ""}.`)),
    ].join(" "),
    championshipBattle: [battle, runner && gap != null ? `${gap === 0 ? `${sn(champ)} took the title on the tie-break, finishing level on points with ${sn(runner)}` : `${sn(champ)} finished ${pts(gap)} points clear of ${sn(runner)}`}.` : ""].filter(Boolean).join(" "),
    champion: `${champ.name} won ${tok("wins", champ.slug)} races in ${s.year}, with ${tok("top5", champ.slug)} top-five finishes from ${tok("starts", champ.slug)} starts.`,
    ...(runner ? { runnerUp: `${runner.name} finished second in the standings, with ${tok("wins", runner.slug)} wins and ${tok("top5", runner.slug)} top-five finishes from ${tok("starts", runner.slug)} starts.` } : {}),
    raceWinners: byWins.length
      ? byWins
          .map(([id, n]) => `- ${name(id) ?? "Unknown"}: ${count(n)} ${n === 1 ? "win" : "wins"}`)
          .join("\n")
      : "",
    rivalries: rivalLines.join(" "),
    memorableRaces: close?.r
      ? `The closest finish of the year came ${placeOf(close.r)}${close.r.dateText ? ` on ${close.r.dateText}` : ""}, decided by ${close.sec!.toFixed(3)} seconds.`
      : "",
    statHighlights: [
      lapsLeader && name(lapsLeader[0]) ? `${name(lapsLeader[0])} led the most laps over the season, ${lapsLeader[1]} in all.` : "",
      s.final.length >= 5 ? `Final top five: ${s.final.slice(0, 5).map((f) => `${f.name} ${pts(f.points)}`).join("; ")}.` : "",
    ]
      .filter(Boolean)
      .join(" "),
    sources: `Statistics from the official ${seriesWord(s)} results.`,
  };
  for (const k of Object.keys(sections)) if (!sections[k]) delete sections[k];

  const people = [champ.personId, runner?.personId ?? null];
  const docs: GeneratedDoc[] = [
    {
      key: `season:${s.seasonId}`,
      kind: "SEASON_SUMMARY",
      title: `The ${s.year} ${title(s, "season")}`,
      subtitle: null,
      category: null,
      tags: [],
      date: dateline(lastRace),
      slugHint: null,
      raceId: null,
      seasonId: s.seasonId,
      relations: [{ seasonId: s.seasonId }, ...people.filter((p): p is string => !!p).map((personId) => ({ personId }))],
      sections,
    },
  ];
  if (s.complete) {
    docs.push({
      key: `champion:${s.seasonId}`,
      kind: "ARTICLE",
      title: `${champ.name} Wins the ${s.year} ${title(s, "Championship")}`,
      subtitle: runner && gap != null ? (gap === 0 ? `Level on points with ${runner.name}` : `${pts(gap)} points ahead of ${runner.name}`) : null,
      category: "CHAMPIONSHIP_UPDATE",
      tags: [],
      date: dateline(lastRace),
      slugHint: `${slugYear(s)}-championship`,
      raceId: lastRace.id,
      seasonId: s.seasonId,
      relations: [{ seasonId: s.seasonId }, { raceId: lastRace.id }, ...people.filter((p): p is string => !!p).map((personId) => ({ personId }))],
      sections: {
        body: [
          `${champ.name} ${s.complete ? `won the ${s.year} ${title(s, "championship")}` : champWord} when the season ended ${placeOf(lastRace)}${lastRace.dateText ? ` on ${lastRace.dateText}` : ""}.`,
          `${sn(champ)} finished with ${pts(champ.points)} points${gapPhrase(champ, runner)}${s.final[2] ? `, with ${s.final[2].name} third` : ""}.`,
          `${sn(champ)} won ${tok("wins", champ.slug)} of the season's ${plural(s.races.length, "race")}.`,
          battle,
        ]
          .filter(Boolean)
          .join("\n\n"),
      },
    });
  }
  return docs;
}
