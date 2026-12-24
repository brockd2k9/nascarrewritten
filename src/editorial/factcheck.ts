/**
 * Editorial fact checking. Pure: every database fact arrives in a
 * FactContext (built by fact-context.ts), so the rules are unit-testable.
 *
 * The checker reads prose sentence by sentence and recognises a deliberately
 * small set of claim patterns it can verify with confidence — who won, where
 * a driver finished, who led how many laps, who won the pole, who was
 * champion, how many titles or wins a driver has, which team a driver drove
 * for — plus dates, references and tokens. Contradictions are errors (they
 * block publishing); typed numbers that happen to be right are warnings that
 * suggest a live token. Prose it cannot attribute to a driver is left alone.
 *
 * It also returns the facts the document depends on, which are stored at
 * publication and compared after every results change (see stale.ts).
 */
import { ordinalOf, stripTokens, type ResolvedToken } from "./tokens";

export type IssueLevel = "error" | "warning" | "info";
export interface CheckIssue {
  level: IssueLevel;
  code: string;
  message: string;
  /** The sentence the issue was found in. */
  excerpt?: string;
  section?: string;
}

export interface FPerson {
  id: string;
  slug: string;
  name: string;
  first: string;
  last: string;
  nickname: string | null;
  aliases: string[];
}
export interface FEntry {
  personId: string | null;
  name: string;
  finish: number | null;
  start: number | null;
  lapsLed: number | null;
  teamId: string | null;
  teamName: string | null;
  starter: boolean;
}
export interface FRace {
  id: string;
  slug: string;
  /** A race of the Grand National series (left out: the premier series). */
  grandNational?: boolean;
  name: string;
  year: number;
  date: string | null;
  published: boolean;
  winnerId: string | null;
  winnerName: string | null;
  poleId: string | null;
  cautions: number | null;
  leadChanges: number | null;
  laps: number | null;
  entries: FEntry[];
}
export interface FLine {
  starts: number;
  wins: number;
  poles: number;
  top5: number;
  top10: number;
  championships: number | null;
  position: number | null;
  points: number | null;
}
export interface FactContext {
  currentDate: string;
  currentYear: number;
  doc: {
    kind: string;
    /** YYYY-MM-DD dateline (articles). */
    date: string | null;
    personId: string | null;
    raceId: string | null;
    seasonYear: number | null;
    teamId: string | null;
    trackId: string | null;
    relationCount: number;
    relatedPersonIds: string[];
  };
  /** People whose names may appear in the text. */
  people: FPerson[];
  teams: { id: string; names: string[] }[];
  /** Champions of completed seasons. */
  champions: Record<number, { driverId: string | null; name: string | null }>;
  /** Seasons in the archive, with status. */
  seasons: Record<number, string>;
  careers: Record<string, FLine>;
  /** personId → year → season line. */
  seasonLines: Record<string, Record<number, FLine>>;
  /** personId → year → team ids raced for. */
  driverTeams: Record<string, Record<number, string[]>>;
  race: FRace | null;
  /** Season summaries: the season's races and winners, final standings. */
  season: { year: number; status: string; races: { id: string; name: string; winnerId: string | null; winnerName: string | null }[]; final: { personId: string | null; name: string; position: number; points: number | null }[] } | null;
  /** Team or track histories: their engine totals. */
  subjectTotals: Record<string, number | string | null>;
  /** Internal links in the text that point nowhere. */
  brokenLinks: string[];
}

export interface CheckInput {
  kind: string;
  title: string;
  subtitle?: string | null;
  sections: Record<string, string>;
  tokens: Map<string, ResolvedToken>;
}

export interface CheckResult {
  issues: CheckIssue[];
  /** key → { label, value }: what the text depends on. */
  facts: Record<string, { label: string; value: string | number | null }>;
  errors: number;
  warnings: number;
}

const ORD_WORDS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth", "thirteenth", "fourteenth", "fifteenth", "sixteenth", "seventeenth", "eighteenth", "nineteenth", "twentieth"];
const NUM_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
};
const NUM_RE = `(\\d{1,4}|(?:${Object.keys(NUM_WORDS).join("|")})(?:-(?:one|two|three|four|five|six|seven|eight|nine))?)`;
const ORD_RE = `(${ORD_WORDS.join("|")}|\\d{1,2}(?:st|nd|rd|th))`;

export function parseNumber(s: string): number | null {
  const t = s.toLowerCase();
  if (/^\d+$/.test(t)) return Number(t);
  const [a, b] = t.split("-");
  const x = NUM_WORDS[a!];
  if (x === undefined) return null;
  return b ? x + (NUM_WORDS[b] ?? NaN) : x;
}
export function parseOrdinal(s: string): number | null {
  const t = s.toLowerCase();
  const i = ORD_WORDS.indexOf(t);
  if (i >= 0) return i + 1;
  const m = /^(\d{1,2})(st|nd|rd|th)$/.exec(t);
  return m ? Number(m[1]) : null;
}
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Plain prose: no tokens, link targets, markdown markers. */
export function prose(md: string): string {
  return stripTokens(md)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`>#]/g, " ");
}

export function sentences(text: string): string[] {
  return text
    .split(/\n+/)
    .flatMap((p) => p.split(/(?<=[.!?])["”’]?\s+(?=["“‘]?[A-Z0-9])/))
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => s.length > 2);
}

interface Mention {
  personId: string | null;
  index: number;
  end: number;
  text: string;
}

/** Builds name matchers for the people in context. Case-sensitive: names are capitalised. */
function nameMatcher(ctx: FactContext, allText: string) {
  const forms: { re: RegExp; personId: string | null; len: number }[] = [];
  const byLast = new Map<string, FPerson[]>();
  for (const p of ctx.people) byLast.set(p.last, [...(byLast.get(p.last) ?? []), p]);
  // Who a bare last name means: the only person in context with it; in a recap, the only entrant; in a biography, the subject.
  const raceIds = new Set(ctx.race?.entries.map((e) => e.personId).filter(Boolean));
  const lastOwner = (last: string): string | null => {
    const all = byLast.get(last) ?? [];
    if (all.length === 1) return all[0]!.id;
    const inRace = all.filter((p) => raceIds.has(p.id));
    if (inRace.length === 1) return inRace[0]!.id;
    const subj = all.find((p) => p.id === ctx.doc.personId);
    return subj ? subj.id : null;
  };
  const add = (form: string, personId: string | null) => {
    // A form the text never contains cannot match a sentence of it: skip its pattern.
    if (form.trim().length < 3 || !allText.includes(form)) return;
    forms.push({ re: new RegExp(`(?<![\\w'’-])${esc(form)}(?![\\w-])`, "g"), personId, len: form.length });
  };
  for (const p of ctx.people) {
    add(`${p.first} ${p.last}`, p.id);
    add(p.name, p.id);
    if (p.nickname) add(`${p.nickname} ${p.last}`, p.id);
    for (const a of p.aliases) add(a, p.id);
  }
  for (const last of byLast.keys()) add(last, lastOwner(last));
  forms.sort((a, b) => b.len - a.len);
  return (s: string): Mention[] => {
    const taken: Mention[] = [];
    for (const f of forms) {
      for (const m of s.matchAll(f.re)) {
        const i = m.index!;
        const e = i + m[0].length;
        if (taken.some((t) => i < t.end && e > t.index)) continue;
        // "Petty's" possessive is fine; skip names that are part of a team name ("Petty Enterprises") — handled by team matcher.
        taken.push({ personId: f.personId, index: i, end: e, text: m[0] });
      }
    }
    return taken.sort((a, b) => a.index - b.index);
  };
}

function teamMatcher(ctx: FactContext, allText: string) {
  const forms: { re: RegExp; teamId: string; len: number }[] = [];
  for (const t of ctx.teams) for (const n of t.names) if (n.length >= 4 && allText.includes(n)) forms.push({ re: new RegExp(`(?<![\\w-])${esc(n)}(?![\\w-])`, "g"), teamId: t.id, len: n.length });
  forms.sort((a, b) => b.len - a.len);
  return (s: string) => {
    const out: { teamId: string; index: number; end: number }[] = [];
    for (const f of forms)
      for (const m of s.matchAll(f.re)) {
        const i = m.index!;
        const e = i + m[0].length;
        if (!out.some((t) => i < t.end && e > t.index)) out.push({ teamId: f.teamId, index: i, end: e });
      }
    return out;
  };
}

export function checkContent(input: CheckInput, ctx: FactContext): CheckResult {
  const issues: CheckIssue[] = [];
  const facts: CheckResult["facts"] = {};
  const fact = (key: string, label: string, value: string | number | null) => (facts[key] = { label, value });
  const push = (level: IssueLevel, code: string, message: string, excerpt?: string, section?: string) => {
    if (!issues.some((i) => i.code === code && i.message === message && i.excerpt === excerpt)) issues.push({ level, code, message, excerpt, section });
  };
  const nameOf = (id: string | null) => ctx.people.find((p) => p.id === id)?.name ?? "another driver";
  const allText = [input.title, input.subtitle ?? "", ...Object.values(input.sections)].join("\n\n");
  // Every text the matchers read is plain prose of the document with its spaces collapsed, so a name absent from this cannot match.
  const haystack = prose(allText).replace(/\s+/g, " ");
  const mentionsIn = nameMatcher(ctx, haystack);
  const teamsIn = teamMatcher(ctx, haystack);
  const kind = input.kind;
  const docYear = ctx.doc.date ? Number(ctx.doc.date.slice(0, 4)) : kind === "RACE_RECAP" && ctx.race ? ctx.race.year : kind === "SEASON_SUMMARY" ? ctx.doc.seasonYear : null;
  const lastCompleted = ctx.currentYear - 1;

  // ── structure and references ──
  if (!Object.values(input.sections).some((t) => t.trim())) push("error", "EMPTY", "There is no text yet.");
  if (kind === "ARTICLE") {
    if (!ctx.doc.date) push("error", "NO_DATELINE", "An article needs a publication date (its dateline in the universe).");
    else if (ctx.doc.date < "1948-01-01") push("error", "OUTSIDE_TIMELINE", `The dateline ${ctx.doc.date} is before the archive begins (1948).`);
    else if (ctx.doc.date > ctx.currentDate) push("warning", "FUTURE_DATELINE", `The dateline ${ctx.doc.date} is after the archive's present (${ctx.currentDate}); the article stays hidden until then.`);
    if (ctx.doc.relationCount === 0) push("warning", "NO_RELATIONS", "The article is not linked to any driver, race, team, track, manufacturer or season. Add its related records so it appears on their pages.");
  }
  for (const l of ctx.brokenLinks) push("error", "BROKEN_LINK", `The link ${l} points to a page that does not exist.`);
  for (const [raw, r] of input.tokens) {
    if (!r.ok) push("error", "BROKEN_TOKEN", `${raw}: ${r.error}`);
    else if (r.unknown) push("warning", "UNKNOWN_VALUE", `${raw} has no value on file yet; it shows as "—".`);
    fact(`token:${raw}`, raw, r.value ?? null);
  }
  const malformed = allText.match(/\{\{[^}]*\}\}/g)?.filter((m) => !input.tokens.has(m)) ?? [];
  for (const m of malformed) push("error", "BROKEN_TOKEN", `${m} is not a valid token (see the token reference).`);

  // ── subject facts the text depends on ──
  const race = ctx.race;
  if (kind === "RACE_RECAP") {
    if (!race) push("error", "NO_RACE", "This recap is not attached to a race.");
    else {
      if (!race.published && race.entries.length)
        push("error", "RESULTS_NOT_PUBLISHED", `The results of ${race.year} ${race.name} are entered but not published. Publish the results first: a recap must agree with the published results.`);
      else if (!race.published) push("warning", "NO_RESULTS", `No results are on file for ${race.year} ${race.name}, so nothing in the recap can be checked against them.`);
      fact(`race:${race.id}:winner`, `${race.name} winner`, race.winnerName);
      fact(`race:${race.id}:pole`, `${race.name} pole`, race.poleId ? nameOf(race.poleId) : null);
      const top = [...race.entries].filter((e) => e.finish !== null).sort((a, b) => a.finish! - b.finish!).slice(0, 10);
      fact(`race:${race.id}:top10`, `${race.name} top ten`, top.map((e) => `${e.finish}. ${e.name}`).join("; ") || null);
      fact(`race:${race.id}:lapsLed`, `${race.name} laps led`, race.entries.filter((e) => e.lapsLed).map((e) => `${e.name} ${e.lapsLed}`).join("; ") || null);
      const text = prose(Object.values(input.sections).join("\n") + " " + input.title + " " + (input.subtitle ?? ""));
      const winner = race.winnerId ? ctx.people.find((p) => p.id === race.winnerId) : null;
      const winnerTokens = [...input.tokens.keys()].some((k) => /\{\{\s*winner\b/.test(k));
      if (race.published && race.winnerName && !winnerTokens) {
        const named = winner ? mentionsIn(text).some((m) => m.personId === winner.id) : text.includes(race.winnerName);
        if (!named) push("warning", "WINNER_NOT_MENTIONED", `The recap never names the winner, ${race.winnerName}.`);
      }
    }
  }
  if (kind === "BIOGRAPHY" && ctx.doc.personId) {
    const c = ctx.careers[ctx.doc.personId];
    fact(`person:${ctx.doc.personId}:career`, "Career record", c ? `${c.starts} starts, ${c.wins} wins, ${c.poles} poles, ${c.top5} top 5, ${c.top10} top 10, ${c.championships ?? "?"} titles` : null);
  }
  if (kind === "SEASON_SUMMARY" && ctx.season) {
    const s = ctx.season;
    fact(`season:${s.year}:champion`, `${s.year} champion`, ctx.champions[s.year]?.name ?? null);
    fact(`season:${s.year}:top5`, `${s.year} final top five`, s.final.slice(0, 5).map((r) => `${r.position}. ${r.name} ${r.points ?? "?"}`).join("; ") || null);
    fact(`season:${s.year}:winners`, `${s.year} race winners`, s.races.map((r) => `${r.name}: ${r.winnerName ?? "?"}`).join("; ") || null);
    if (s.status !== "COMPLETE") push("warning", "SEASON_INCOMPLETE", `The ${s.year} season is not marked complete; its champion and final standings are not settled.`);
  }
  for (const [k, v] of Object.entries(ctx.subjectTotals)) fact(`subject:${k}`, k, v);

  // ── sentence-level claims ──
  for (const [section, md] of Object.entries({ title: input.title, subtitle: input.subtitle ?? "", ...input.sections })) {
    for (const s of sentences(prose(md))) {
      const ms = mentionsIn(s);
      const ts = teamsIn(s);
      // A name inside a team name ("Petty Enterprises") is not a person.
      const people = ms.filter((m) => !ts.some((t) => m.index >= t.index && m.end <= t.end));
      /** The driver a claim at `at` is about: the nearest name before it, else (biography) the subject. */
      const subjectAt = (at: number, allowAfter = false): string | null | undefined => {
        const before = people.filter((m) => m.end <= at);
        if (before.length) return before[before.length - 1]!.personId;
        if (allowAfter) {
          const after = people.find((m) => m.index >= at);
          if (after) return after.personId;
        }
        if (people.length === 0 && kind === "BIOGRAPHY") return ctx.doc.personId;
        return undefined; // unattributable: no check
      };
      // A points total ("with 2033 points", a list of the top five) is not a year.
      const standings = /^(?:Final |The )top five:/i.test(s.trim());
      const yearsInSentence = [...s.matchAll(/\b(1[89]\d\d|20\d\d)\b(?![.\d]*\d* points?\b)/g)].filter((m) => !standings && !/\bwith $/.test(s.slice(0, m.index))).map((m) => Number(m[1]));

      // Dates outside the established timeline.
      for (const y of yearsInSentence) {
        if (y > ctx.currentYear) push("error", "FUTURE_REFERENCE", `Refers to ${y}, after the archive's present (${ctx.currentDate.slice(0, 4)}).`, s, section);
        else if (kind === "ARTICLE" && docYear && y > docYear) push("error", "ANACHRONISM", `The article is dated ${ctx.doc.date} but refers to ${y}.`, s, section);
        else if (kind === "RACE_RECAP" && docYear && y > docYear) push("warning", "ANACHRONISM", `The recap of a ${docYear} race refers to ${y}. Recaps are written as of race day.`, s, section);
      }

      // ── race recap claims ──
      if (kind === "RACE_RECAP" && race?.published) {
        const entryOf = (id: string | null | undefined) => race.entries.find((e) => e.personId === id);
        const notPast = (i: number) => !/\b(?:who|had|has|have|would|could|might|never|once|previously|earlier)\s+$/i.test(s.slice(Math.max(0, i - 14), i));
        // Wins
        for (const m of s.matchAll(/\b(won|wins|captured|claimed|scored|took|grabbed|drove to|raced to|cruised to|charged to)\b(?:\s+(?:the|his|her|a|an|its|their))?(?:\s+\w+){0,3}?/gi)) {
          const tail = s.slice(m.index!, m.index! + 70).toLowerCase();
          if (/pole|championship|title|crown|award|rookie|heat|qualif|lead|caution|money|\blap\b|race in|second|third|place|position|points/.test(tail.slice(0, 45))) continue;
          if (/^(drove|raced|cruised|charged) to/i.test(m[0]) && !/to\s+(victory|the win|the checkered)/i.test(tail)) continue;
          if (/^(took|grabbed)/i.test(m[0]) && !/took the (win|victory|checkered)|grabbed the (win|victory)/i.test(tail)) continue;
          if (!notPast(m.index!)) continue;
          if (yearsInSentence.some((y) => y !== race.year)) continue; // about another year's race
          const who = subjectAt(m.index!);
          if (!who || !race.winnerId) continue;
          if (who !== race.winnerId) push("error", "CONTRADICTS_WINNER", `Says ${nameOf(who)} won, but the published winner is ${race.winnerName}.`, s, section);
          else fact(`race:${race.id}:winner`, `${race.name} winner`, race.winnerName);
        }
        for (const m of s.matchAll(/\b(?:victory|win)\s+(?:for|by)\s+/gi)) {
          const after = people.find((p) => p.index >= m.index! + m[0].length && p.index <= m.index! + m[0].length + 2);
          if (after?.personId && race.winnerId && after.personId !== race.winnerId)
            push("error", "CONTRADICTS_WINNER", `Credits the win to ${nameOf(after.personId)}, but the published winner is ${race.winnerName}.`, s, section);
        }
        // Finishing positions
        for (const m of s.matchAll(new RegExp(`\\b(?:finished|placed|came home|ended up|wound up|was|ran|crossed the line|settled for|took)\\s+(?:in\\s+|a\\s+distant\\s+|a\\s+strong\\s+)?${ORD_RE}(?:\\s+place|\\s+position)?(?!\\s+(?:in|on)\\s+(?:the\\s+)?(?:points|standings|championship|qualifying|the grid|the lap chart))(?!-)`, "gi"))) {
          const pos = parseOrdinal(m[1]!);
          const who = subjectAt(m.index!);
          if (!pos || !who || !notPast(m.index!) || yearsInSentence.some((y) => y !== race.year)) continue;
          const e = entryOf(who);
          if (!e) push("error", "NOT_IN_RACE", `Says ${nameOf(who)} finished ${m[1]}, but ${nameOf(who)} is not in the results.`, s, section);
          else if (e.finish !== null && e.finish !== pos) push("error", "CONTRADICTS_FINISH", `Says ${e.name} finished ${m[1]}; the published result is ${ordinalOf(e.finish)}.`, s, section);
        }
        // Laps led
        for (const m of s.matchAll(new RegExp(`\\bled\\s+(?:a\\s+race-high\\s+|a\\s+total\\s+of\\s+|all\\s+but\\s+\\w+\\s+of\\s+the\\s+)?${NUM_RE}\\s+(?:of\\s+(?:the\\s+)?\\w+\\s+)?laps\\b`, "gi"))) {
          if (/all but/i.test(m[0])) continue;
          const v = parseNumber(m[1]!);
          const who = subjectAt(m.index!);
          if (v === null || !who) continue;
          const e = entryOf(who);
          if (!e) push("error", "NOT_IN_RACE", `Says ${nameOf(who)} led laps, but ${nameOf(who)} is not in the results.`, s, section);
          else if (e.lapsLed !== null && e.lapsLed !== v) push("error", "CONTRADICTS_LAPS_LED", `Says ${e.name} led ${v} laps; the published figure is ${e.lapsLed}.`, s, section);
        }
        // Pole
        for (const m of s.matchAll(/\b(?:won|took|claimed|captured|sat on|started from|started on|qualified on|earned)\s+(?:the\s+)?pole\b/gi)) {
          const who = subjectAt(m.index!);
          if (!who || !race.poleId || !notPast(m.index!) || yearsInSentence.some((y) => y !== race.year)) continue;
          if (who !== race.poleId) push("error", "CONTRADICTS_POLE", `Says ${nameOf(who)} had the pole; the published pole winner is ${nameOf(race.poleId)}.`, s, section);
        }
        // Typed race figures
        const typed: [RegExp, number | null, string][] = [
          [new RegExp(`${NUM_RE}\\s+(?:cautions?|yellows?)(?:\\s+flags?|\\s+periods?)?\\b`, "gi"), race.cautions, "cautions"],
          [new RegExp(`${NUM_RE}\\s+lead\\s+changes\\b`, "gi"), race.leadChanges, "lead changes"],
        ];
        for (const [re, actual, label] of typed)
          for (const m of s.matchAll(re)) {
            const v = parseNumber(m[1]!);
            if (v === null || actual === null) continue;
            if (v !== actual) push("error", "CONTRADICTS_RACE_STAT", `Says ${v} ${label}; the record shows ${actual}.`, s, section);
            else push("warning", "TYPED_STATISTIC", `"${m[0].trim()}" is typed by hand. Use {{${label === "cautions" ? "cautions" : "leadchanges"} race:${race.year}/${race.slug}${race.grandNational ? " series:grand-national" : ""}}} so it stays correct.`, s, section);
          }
        // Team affiliation in this race ("Petty, driving for Petty Enterprises,")
        for (const m of s.matchAll(/\b(?:driving for|drove for|in the)\s+/gi)) {
          const team = ts.find((t) => t.index === m.index! + m[0].length);
          const who = team ? subjectAt(m.index!) : undefined;
          if (!team || !who) continue;
          const e = entryOf(who);
          if (e?.teamId && e.teamId !== team.teamId) push("error", "WRONG_TEAM", `Puts ${e.name} with another team; in this race ${e.name} drove for ${e.teamName ?? "a different team"}.`, s, section);
        }
      }

      // ── championship claims (all kinds) ──
      const champClaims = [
        ...[...s.matchAll(/\b(?:won|clinched|captured|claimed|took|secured|wrapped up|earned)\s+(?:the\s+|his\s+|her\s+|a\s+)?(?:(1[89]\d\d)\s+)?(?:[A-Z][\w-]*\s+){0,3}(?:championship|title|crown)\b/g)].map((m) => ({ m, year: m[1] ? Number(m[1]) : null, after: false })),
        ...[...s.matchAll(/\b(1[89]\d\d)\s+(?:[A-Z][\w-]*\s+){0,3}champion\b/g)].map((m) => ({ m, year: Number(m[1]), after: true })),
        ...[...s.matchAll(/\bchampion\s+(?:in|of)\s+(1[89]\d\d)\b/g)].map((m) => ({ m, year: Number(m[1]), after: false })),
      ];
      for (const { m, year: y0, after } of champClaims) {
        if (/\b(?:runner-up|second|lost|missed|fell short|denied|nearly|almost)\b/i.test(s.slice(Math.max(0, m.index! - 30), m.index! + m[0].length + 5))) continue;
        if (/\b(?:rookie|owner|owners|track|modified|sportsman|convertible|short-track|local)\b/i.test(m[0])) continue;
        const year = y0 ?? (kind === "SEASON_SUMMARY" ? ctx.doc.seasonYear : kind === "RACE_RECAP" ? null : null);
        if (year === null) continue;
        const who = subjectAt(m.index!, after);
        if (!who) continue;
        if (year > lastCompleted || (ctx.seasons[year] && ctx.seasons[year] !== "COMPLETE")) {
          push("error", "CHAMPION_NOT_DECIDED", `Names a ${year} champion, but the ${year} season is not complete.`, s, section);
          continue;
        }
        const c = ctx.champions[year];
        if (!c) continue; // season not in the archive yet: nothing to check against
        fact(`season:${year}:champion`, `${year} champion`, c.name);
        if (c.driverId !== who) push("error", "WRONG_CHAMPION", `Says ${nameOf(who)} was the ${year} champion; the ${year} champion is ${c.name ?? "not recorded"}.`, s, section);
      }
      for (const m of s.matchAll(new RegExp(`\\b${NUM_RE}-time\\s+(?:[A-Z][\\w-]*\\s+){0,3}champion\\b`, "gi"))) {
        const v = parseNumber(m[1]!);
        const who = subjectAt(m.index!, true);
        if (v === null || !who) continue;
        const c = ctx.careers[who]?.championships;
        if (c === null || c === undefined) continue;
        if (kind === "ARTICLE" && docYear && docYear < lastCompleted) continue; // as of an earlier date
        fact(`person:${who}:championships`, `${nameOf(who)} championships`, c);
        if (c !== v) push("error", "WRONG_CHAMPIONSHIP_COUNT", `Calls ${nameOf(who)} a ${m[1]}-time champion; the record shows ${c}.`, s, section);
      }

      // ── typed driver statistics ──
      for (const m of s.matchAll(new RegExp(`\\b${NUM_RE}\\s+(career\\s+)?(wins|victories|poles|pole positions|top[- ](?:five|5)s?(?:\\s+finishes)?|top[- ](?:ten|10)s?(?:\\s+finishes)?|starts)\\b`, "gi"))) {
        const v = parseNumber(m[1]!);
        const who = subjectAt(m.index!);
        if (v === null || !who || /\b(?:his|her|the)\s+$/i.test(s.slice(Math.max(0, m.index! - 5), m.index!))) continue;
        const what = m[3]!.toLowerCase();
        const col: keyof FLine = /win|vict/.test(what) ? "wins" : /pole/.test(what) ? "poles" : /five|5/.test(what) ? "top5" : /ten|10/.test(what) ? "top10" : "starts";
        const inYear = /\bin\s+(1[89]\d\d)\b/.exec(s);
        const seasonScoped = inYear ? Number(inYear[1]) : /\b(?:that|this|the)\s+(?:season|year)\b/i.test(s) && (kind === "SEASON_SUMMARY" || kind === "RACE_RECAP") ? docYear : null;
        let actual: number | null | undefined;
        let label: string;
        if (seasonScoped) {
          actual = ctx.seasonLines[who]?.[seasonScoped]?.[col] as number | undefined;
          label = `${nameOf(who)} ${col} in ${seasonScoped}`;
          if (actual === undefined) continue;
        } else {
          const careerish = !!m[2] || /\bcareer\b|\ball told\b|\bin all\b|\bretired with\b/i.test(s);
          if (!careerish || kind === "RACE_RECAP" || (kind === "ARTICLE" && docYear && docYear < lastCompleted)) continue;
          actual = ctx.careers[who]?.[col] as number | undefined;
          label = `${nameOf(who)} career ${col}`;
          if (actual === undefined) continue;
        }
        fact(`stat:${who}:${seasonScoped ?? "career"}:${col}`, label, actual ?? null);
        const tokenHint = `{{${col} driver:${ctx.people.find((p) => p.id === who)?.slug ?? "slug"}${seasonScoped ? ` season:${seasonScoped}` : ""}}}`;
        if (actual !== v) push("error", "WRONG_STATISTIC", `Says ${v} ${what} for ${label.replace(` ${col}`, "")}; the record shows ${actual}. Use ${tokenHint}.`, s, section);
        else push("warning", "TYPED_STATISTIC", `"${m[0].trim()}" is typed by hand. Use ${tokenHint} so it stays correct.`, s, section);
      }

      // ── team affiliations ──
      for (const m of s.matchAll(/\b(?:drove for|driving for|drives for|joined|signed with|raced for|moved to|ran for)\s+(?:the\s+)?/gi)) {
        if (kind === "RACE_RECAP") continue; // checked against the race above
        const team = ts.find((t) => t.index === m.index! + m[0].length);
        const who = team ? subjectAt(m.index!) : undefined;
        if (!team || !who) continue;
        const year = yearsInSentence.find((y) => y <= ctx.currentYear) ?? (kind === "ARTICLE" ? docYear : null);
        if (!year) continue;
        const raced = ctx.driverTeams[who]?.[year];
        if (!raced?.length) continue; // no entries on file that year: nothing to contradict
        if (!raced.includes(team.teamId)) push("error", "WRONG_TEAM", `Says ${nameOf(who)} drove for this team in ${year}, but the ${year} results show other teams only.`, s, section);
      }
    }
  }

  const errors = issues.filter((i) => i.level === "error").length;
  return { issues, facts, errors, warnings: issues.filter((i) => i.level === "warning").length };
}
