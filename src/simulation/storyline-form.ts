/**
 * Storylines that form from an approved simulation (the owner's request,
 * 2026-12-22). Pure: the domain layer gathers the facts from the archive and
 * the run, and creates what this returns as PROPOSED storylines, each with
 * the drivers it involves and its first beat. Approving one is the owner's
 * decision; a rejected one never forms again (its key is kept).
 *
 * Only facts: wins, titles, points, contact and finishing order. Never
 * feelings, motives or intent, and never what happens next.
 */

export interface FormResult {
  personId: string | null;
  name: string;
  finish: number | null;
  lapsLed: number;
}
export interface FormEvent {
  type: string;
  lap: number;
  personIds: string[];
  /** Position of the battle, when the engine recorded it. */
  position: number | null;
}
export interface FormRace {
  id: string;
  name: string;
  /** "at X" or "the Y at X". */
  where: string;
  dateText: string | null;
  results: FormResult[];
  events: FormEvent[];
}
export interface FormStanding {
  personId: string;
  name: string;
  position: number;
  points: number;
  wins: number;
}
export interface FormInput {
  year: number;
  /** The series the run belongs to; left out, the premier series. */
  series?: "premier" | "grand-national";
  /** The whole season has results (a champion is decided). */
  seasonComplete: boolean;
  /** A season run (several races) or a single race. */
  season: boolean;
  /** Races of the run, in order. */
  races: FormRace[];
  /** Races in the season with results (for the dominance share). */
  seasonRaces: number;
  /** Driver → the race of the run that was the first win of the career in the series. */
  firstWins: Record<string, string>;
  /** Driver → starts in the series in earlier seasons. */
  earlierStarts: Record<string, number>;
  /** Final standings (when the season is complete). */
  standings: FormStanding[];
  /** Drivers with a championship before this season. */
  earlierChampions: string[];
  /** Pairs (sorted ids "a|b") already in a rivalry storyline or relationship that is not rejected. */
  knownRivals: string[];
  /** Race → the document that best tells it (race report or recap). */
  raceDocs: Record<string, string>;
  /** The season recap, when written. */
  seasonDoc: string | null;
}

export interface FormedStoryline {
  autoKey: string;
  kind: "RIVALRY" | "STORYLINE";
  title: string;
  summary: string;
  startYear: number;
  endYear: number | null;
  people: { personId: string; role: string }[];
  raceIds: string[];
  beat: { title: string; description: string; raceId: string | null; documentId: string | null };
}

const pts = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const pairKey = (a: string, b: string) => [a, b].sort().join("|");
const SERIOUS = new Set(["COLLISION", "CONTACT_SPIN"]);

export function formStorylines(f: FormInput): FormedStoryline[] {
  const out: FormedStoryline[] = [];
  // Threads of the Grand National series are its own: a driver can break through in both.
  const gn = f.series === "grand-national";
  const own = gn ? "gn-" : "";
  const word = gn ? "Grand National" : "premier-series";
  const title = gn ? "Grand National championship" : "championship";
  const raceById = new Map(f.races.map((r) => [r.id, r]));
  const nameOf = (id: string) => {
    for (const r of f.races) {
      const x = r.results.find((c) => c.personId === id);
      if (x) return x.name;
    }
    return f.standings.find((s) => s.personId === id)?.name ?? id;
  };

  // ── A first career win that marks a turn: after seasons of trying (5+
  // earlier starts), or the first of several wins in the season. (In the
  // archive's first season every win is a first; those alone are not threads.)
  const winsInRun = (id: string) => f.races.filter((r) => r.results.some((c) => c.personId === id && c.finish === 1)).length;
  for (const [personId, raceId] of Object.entries(f.firstWins)) {
    const race = raceById.get(raceId);
    if (!race) continue;
    const waited = (f.earlierStarts[personId] ?? 0) >= 5;
    if (!waited && !(f.season && winsInRun(personId) >= 2)) continue;
    const name = nameOf(personId);
    const second = race.results.find((c) => c.finish === 2);
    out.push({
      autoKey: `${own}breakthrough:${personId}`,
      kind: "STORYLINE",
      title: `${name}'s ${gn ? "Grand National " : ""}Breakthrough`,
      summary: `${name} won a ${word} race for the first time ${race.where}${race.dateText ? ` on ${race.dateText}` : ""}${waited ? `, after ${f.earlierStarts[personId]} starts in earlier seasons` : `, and won ${winsInRun(personId)} races in ${f.year}`}.`,
      startYear: f.year,
      endYear: null,
      people: [{ personId, role: "driver" }],
      raceIds: [raceId],
      beat: {
        title: `First ${word} win: ${race.name}`,
        description: `Won ${race.where}${race.dateText ? ` on ${race.dateText}` : ""}${second ? `, ahead of ${second.name}` : ""}.`,
        raceId,
        documentId: f.raceDocs[raceId] ?? null,
      },
    });
  }

  if (f.season && f.seasonComplete && f.standings.length) {
    const [champ, runner] = f.standings;
    // ── A first championship: the champion's thread opens.
    if (champ && !f.earlierChampions.includes(champ.personId)) {
      out.push({
        autoKey: `${own}champion:${champ.personId}`,
        kind: "STORYLINE",
        title: `${champ.name}, ${gn ? "Grand National " : ""}Champion`,
        summary: `${champ.name} won the ${f.year} ${title}, the first of the career, with ${pts(champ.points)} points${champ.wins ? ` and ${champ.wins} win${champ.wins === 1 ? "" : "s"}` : ", without a race win"}.`,
        startYear: f.year,
        endYear: null,
        people: [{ personId: champ.personId, role: "champion" }],
        raceIds: [],
        beat: { title: `${f.year} ${gn ? "Grand National " : ""}champion`, description: `${pts(champ.points)} points, ${champ.wins ? `${champ.wins} win${champ.wins === 1 ? "" : "s"}` : "no race wins"}${runner ? `; ${pts(champ.points - runner.points)} ahead of ${runner.name}` : ""}.`, raceId: null, documentId: f.seasonDoc },
      });
    }
    // ── A close title fight: one season's thread between the top two.
    if (champ && runner) {
      const gap = champ.points - runner.points;
      if (gap <= Math.max(5, champ.points * 0.03)) {
        out.push({
          autoKey: `${own}titlefight:${f.year}`,
          kind: "STORYLINE",
          title: `The ${f.year} ${gn ? "Grand National " : ""}Title Fight`,
          summary: `${champ.name} won the ${f.year} ${title} ${gap === 0 ? `on the tie-break, level on points with ${runner.name}` : `by ${pts(gap)} point${gap === 1 ? "" : "s"} over ${runner.name}`}.`,
          startYear: f.year,
          endYear: f.year,
          people: [
            { personId: champ.personId, role: "champion" },
            { personId: runner.personId, role: "runner-up" },
          ],
          raceIds: [],
          beat: { title: `Decided ${gap === 0 ? "on the tie-break" : `by ${pts(gap)} point${gap === 1 ? "" : "s"}`}`, description: `${champ.name} ${pts(champ.points)}, ${runner.name} ${pts(runner.points)}.`, raceId: null, documentId: f.seasonDoc },
        });
      }
    }
    // ── A dominant season.
    for (const s of f.standings) {
      if (s.wins < 3 || s.wins < Math.ceil(0.4 * f.seasonRaces)) continue;
      out.push({
        autoKey: `${own}dominance:${s.personId}:${f.year}`,
        kind: "STORYLINE",
        title: `${s.name}'s ${f.year}${gn ? " in Grand National" : ""}`,
        summary: `${s.name} won ${s.wins} of the ${f.seasonRaces} ${gn ? "Grand National " : ""}races of ${f.year} and finished ${s.position === 1 ? "as champion" : `${s.position}${s.position === 2 ? "nd" : s.position === 3 ? "rd" : "th"} in the standings`}.`,
        startYear: f.year,
        endYear: f.year,
        people: [{ personId: s.personId, role: "driver" }],
        raceIds: [],
        beat: { title: `${s.wins} wins in ${f.seasonRaces} races`, description: `Finished ${s.position} in the standings with ${pts(s.points)} points.`, raceId: null, documentId: f.seasonDoc },
      });
    }
  }

  // ── An on-track rivalry: repeated hard contact, repeated battles for the win,
  // or (one race) a collision between two drivers running in the top five.
  type Pair = { a: string; b: string; contact: { race: FormRace; e: FormEvent }[]; duels: FormRace[] };
  const pairs = new Map<string, Pair>();
  const pair = (x: string, y: string) => {
    const k = pairKey(x, y);
    const [a, b] = k.split("|") as [string, string];
    const p = pairs.get(k) ?? { a, b, contact: [], duels: [] };
    pairs.set(k, p);
    return p;
  };
  for (const race of f.races) {
    for (const e of race.events) if (SERIOUS.has(e.type) && e.personIds.length === 2) pair(e.personIds[0]!, e.personIds[1]!).contact.push({ race, e });
    const w = race.results.find((c) => c.finish === 1);
    const s = race.results.find((c) => c.finish === 2);
    if (w?.personId && s?.personId && w.lapsLed > 0 && s.lapsLed > 0) pair(w.personId, s.personId).duels.push(race);
  }
  for (const [k, p] of pairs) {
    if (f.knownRivals.includes(k)) continue;
    const frontContact = p.contact.filter((c) => c.e.position != null && c.e.position <= 5);
    const enough = f.season ? p.contact.length >= 2 || p.duels.length >= 3 : frontContact.length >= 1;
    if (!enough) continue;
    const [a, b] = [nameOf(p.a), nameOf(p.b)];
    const lines = [
      ...p.contact.map((c) => `${c.race.name}, lap ${c.e.lap}: contact (a simulated racing incident).`),
      ...(p.duels.length ? [`First and second, both leading laps: ${p.duels.map((r) => r.name).join("; ")}.`] : []),
    ];
    const first = p.contact[0]?.race ?? p.duels[0]!;
    out.push({
      autoKey: `rivalry:${k}`,
      kind: "RIVALRY",
      title: `${a} vs. ${b}`,
      summary: p.contact.length
        ? `${a} and ${b} made contact ${p.contact.length === 1 ? "once" : `${p.contact.length} times`} in ${f.year}${p.duels.length ? `, and finished first and second ${p.duels.length === 1 ? "once" : `${p.duels.length} times`}` : ""}. An on-track rivalry only: nothing about the drivers' personal relationship is implied.`
        : `${a} and ${b} finished first and second ${p.duels.length} times in ${f.year}, both leading laps. An on-track rivalry only.`,
      startYear: f.year,
      endYear: null,
      people: [
        { personId: p.a, role: "rival" },
        { personId: p.b, role: "rival" },
      ],
      raceIds: [...new Set([...p.contact.map((c) => c.race.id), ...p.duels.map((r) => r.id)])],
      beat: { title: p.contact.length ? `Contact${p.contact.length > 1 ? `, ${p.contact.length} times` : ""}, ${f.year}` : `Battles for the win, ${f.year}`, description: lines.join("\n"), raceId: f.season ? null : first.id, documentId: f.season ? f.seasonDoc : (f.raceDocs[first.id] ?? null) },
    });
  }
  return out;
}
