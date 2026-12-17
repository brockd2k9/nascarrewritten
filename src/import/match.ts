import { coreTokens, fullKey, givenNamesCompatible, MAKE_ALIASES, norm, parsePersonName, personKey, similarity, tokenOverlap, type ParsedName } from "./names";
import type { WMake, WNamed, WPerson, WTrack } from "./world";

/**
 * Entity matching. Scores existing records against a name as written in a
 * source and explains every score. Only exact matches (same full name or a
 * recorded alias, or an explicit id/slug) can be accepted without asking,
 * and only when nothing else comes close and birth years don't disagree.
 */

export interface Candidate {
  id: string;
  label: string;
  score: number;
  reasons: string[];
}

export type MatchStatus = "matched" | "new" | "possible" | "ambiguous" | "invalid";

export interface MatchResult {
  status: MatchStatus;
  candidates: Candidate[];
  /** The id accepted without asking (status "matched"). */
  autoId: string | null;
  message?: string;
}

export const EXACT = 100;
export const MIN_CANDIDATE = 50;
/** Not an exact match, but a formatting variant accepted when it is the only candidate. */
export const CONFIDENT = 95;

function decide(cands: Candidate[]): MatchResult {
  const sorted = cands.filter((c) => c.score >= MIN_CANDIDATE).sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
  const top = sorted[0];
  if (!top) return { status: "new", candidates: [], autoId: null };
  const exact = sorted.filter((c) => c.score >= EXACT);
  if (exact.length === 1 && !sorted.some((c) => c !== exact[0] && c.score >= 85)) return { status: "matched", candidates: sorted, autoId: exact[0]!.id };
  if (!exact.length && top.score >= CONFIDENT && !sorted.some((c) => c !== top && c.score >= 85)) return { status: "matched", candidates: sorted, autoId: top.id };
  if (exact.length > 1) return { status: "ambiguous", candidates: sorted, autoId: null, message: `${exact.length} existing records have exactly this name.` };
  return { status: "possible", candidates: sorted.slice(0, 8), autoId: null };
}

/** "id:abc" / "slug:richard-petty" pins a record exactly. */
export function pinned(ref: string): { by: "id" | "slug"; value: string } | null {
  const m = /^(id|slug):\s*(\S+)$/i.exec(ref.trim());
  return m ? { by: m[1]!.toLowerCase() as "id" | "slug", value: m[2]! } : null;
}

function byPin<T extends { id: string; slug: string }>(ref: string, rows: T[], label: (r: T) => string): MatchResult | null {
  const p = pinned(ref);
  if (!p) return null;
  const hit = rows.find((r) => (p.by === "id" ? r.id === p.value : r.slug === p.value));
  if (!hit) return { status: "invalid", candidates: [], autoId: null, message: `No existing record has ${p.by} "${p.value}".` };
  return { status: "matched", candidates: [{ id: hit.id, label: label(hit), score: EXACT, reasons: [`Same ${p.by}`] }], autoId: hit.id };
}

// ───────────── people ─────────────

export function personLabel(p: WPerson): string {
  const name = [p.firstName, p.middleName, p.lastName].filter(Boolean).join(" ") + (p.suffix ? ` ${p.suffix}` : "");
  return `${name}${p.birthYear ? ` (b. ${p.birthYear})` : ""} — ${p.slug}`;
}

function personForms(p: WPerson): { parsed: ParsedName; kind: string }[] {
  const legal = parsePersonName([p.firstName, p.middleName, p.lastName].filter(Boolean).join(" ") + (p.suffix ? ` ${p.suffix}` : ""));
  const forms = [{ parsed: legal, kind: "name" }];
  if (p.nickname) forms.push({ parsed: { ...legal, first: norm(p.nickname), middles: [] }, kind: "nickname" });
  for (const a of p.aliases) forms.push({ parsed: parsePersonName(a), kind: "alias" });
  return forms;
}

/** Score one written name against one name form. Returns 0 when it can't be the same person. */
export function scoreName(inc: ParsedName, form: ParsedName): { score: number; reasons: string[] } {
  const reasons: string[] = [];
  if (!inc.last || !form.last) return { score: 0, reasons };
  let lastOk = inc.last === form.last;
  if (!lastOk) {
    if (similarity(inc.last, form.last) >= 0.8 && inc.first === form.first && inc.first) {
      reasons.push(`Last name spelled differently ("${form.last}")`);
      lastOk = true;
    } else return { score: 0, reasons };
  }
  let score: number;
  if (inc.first === form.first && inc.first) {
    const sameMiddles = inc.middles.join(" ") === form.middles.join(" ");
    if (sameMiddles) score = reasons.length ? 70 : EXACT;
    else if (inc.middles.length && form.middles.length) {
      if (inc.middles[0]![0] !== form.middles[0]![0]) return { score: 0, reasons };
      score = 85;
      reasons.push("Middle names written differently");
    } else if (inc.middles.length) {
      score = reasons.length ? 65 : 85;
      reasons.push(`Middle name "${inc.middles.join(" ")}" not on record`);
    } else {
      // Written without the middle name the record holds ("Richard Petty" for
      // Richard Lee Petty): a formatting variant. Accepted automatically only
      // when it is the sole candidate (see decide()).
      score = reasons.length ? 65 : CONFIDENT;
      reasons.push(`Record has middle name "${form.middles.join(" ")}"`);
    }
  } else if (inc.first && form.first && givenNamesCompatible(inc.first, form.first)) {
    score = 75;
    reasons.push(`"${inc.first}" and "${form.first}" are forms of the same first name`);
  } else if (inc.first.length >= 3 && form.first.length >= 3 && (inc.first.startsWith(form.first) || form.first.startsWith(inc.first))) {
    score = 70;
    reasons.push(`"${inc.first}" may be short for "${form.first}" (or the reverse)`);
  } else if (inc.first.length === 1 && form.first.startsWith(inc.first)) {
    score = 60;
    reasons.push("First initial matches");
  } else if (!inc.first || !form.first) {
    score = 50;
    reasons.push("Only the last name is known");
  } else if (similarity(inc.first, form.first) >= 0.75) {
    score = 60;
    reasons.push(`First name spelled differently ("${form.first}")`);
  } else if (inc.first[0] === form.first[0] && similarity(inc.first, form.first) >= 0.5) {
    score = 55;
    reasons.push(`First name may be a variant spelling ("${form.first}")`);
  } else return { score: 0, reasons };
  if ((inc.suffix ?? "") !== (form.suffix ?? "")) {
    if (inc.suffix && form.suffix) return { score: 0, reasons };
    score = Math.min(score, 60);
    reasons.push(inc.suffix ? `Suffix "${inc.suffix}" not on record` : `Record has suffix "${form.suffix}"`);
  }
  return { score, reasons };
}

export function matchPerson(written: string, people: WPerson[], opts: { birthYear?: number | null } = {}): MatchResult {
  const pin = byPin(written, people, personLabel);
  if (pin) return pin;
  const inc = parsePersonName(written);
  if (!inc.last) return { status: "invalid", candidates: [], autoId: null, message: `"${written}" is not a usable name.` };
  const cands: Candidate[] = [];
  for (const p of people) {
    let best = { score: 0, reasons: [] as string[] };
    let kind = "";
    for (const f of personForms(p)) {
      const r = scoreName(inc, f.parsed);
      if (r.score > best.score) {
        best = r;
        kind = f.kind;
      }
    }
    if (best.score < MIN_CANDIDATE) continue;
    const reasons = [...best.reasons];
    if (best.score >= EXACT) reasons.unshift(kind === "alias" ? "Exact match to a recorded alias" : kind === "nickname" ? "Matches nickname + last name" : "Exact full-name match");
    let score = kind === "nickname" && best.score >= EXACT ? 90 : best.score;
    if (opts.birthYear && p.birthYear) {
      if (opts.birthYear === p.birthYear) reasons.push(`Same birth year (${p.birthYear})`);
      else {
        score = Math.min(score, 55);
        reasons.push(`Birth year differs: record ${p.birthYear}, file ${opts.birthYear}`);
      }
    }
    cands.push({ id: p.id, label: personLabel(p), score, reasons });
  }
  return decide(cands);
}

export { fullKey, parsePersonName, personKey };

// ───────────── teams, tracks ─────────────

function matchNamed<T extends WNamed>(written: string, rows: T[], year: number | null, label: (r: T) => string, extra?: (r: T) => { bonus: number; reason?: string }): MatchResult {
  const pin = byPin(written, rows, label);
  if (pin) return pin;
  const w = norm(written);
  if (!w) return { status: "invalid", candidates: [], autoId: null, message: "Blank name." };
  const cands: Candidate[] = [];
  for (const r of rows) {
    const names = [{ name: r.name, startYear: null as number | null, endYear: null as number | null, current: true }, ...r.names.map((n) => ({ ...n, current: false }))];
    let best: Candidate | null = null;
    for (const n of names) {
      const nn = norm(n.name);
      let score = 0;
      const reasons: string[] = [];
      if (nn === w) {
        score = EXACT;
        reasons.push(n.current ? "Exact name match" : `Matches the historical name "${n.name}"`);
        if (!n.current && year && ((n.startYear && year < n.startYear) || (n.endYear && year > n.endYear))) {
          score = 80;
          reasons.push(`but that name was used ${n.startYear ?? "?"}–${n.endYear ?? ""}`);
        }
      } else {
        const sim = similarity(nn, w);
        const overlap = tokenOverlap(n.name, written);
        if (sim >= 0.85) {
          score = 70;
          reasons.push(`Similar spelling ("${n.name}")`);
        } else if (overlap >= 0.5) {
          score = Math.round(50 + overlap * 25);
          reasons.push(`Shares the distinctive words ${coreTokens(written).filter((t) => coreTokens(n.name).includes(t)).map((t) => `"${t}"`).join(", ")} with "${n.name}"`);
        }
      }
      if (score && (!best || score > best.score)) best = { id: r.id, label: label(r), score, reasons };
    }
    if (best && extra) {
      const e = extra(r);
      best.score = Math.min(EXACT, best.score + e.bonus);
      if (e.reason) best.reasons.push(e.reason);
    }
    if (best) cands.push(best);
  }
  return decide(cands);
}

export const teamLabel = (t: WNamed) => `${t.name} — ${t.slug}`;
export function matchTeam(written: string, teams: WNamed[], year: number | null = null): MatchResult {
  return matchNamed(written, teams, year, teamLabel);
}

export const trackLabel = (t: WTrack) => `${t.name}${t.city ? `, ${t.city}` : ""} — ${t.slug}`;
export function matchTrack(written: string, tracks: WTrack[], year: number | null = null, city?: string | null): MatchResult {
  return matchNamed(written, tracks, year, trackLabel, (t) =>
    city && t.city && norm(city) === norm(t.city) ? { bonus: 10, reason: "Same city" } : city && t.city ? { bonus: -15, reason: `Different city (${t.city})` } : { bonus: 0 },
  );
}

// ───────────── makes, models, layouts ─────────────

export const makeLabel = (m: WMake) => m.name;
export function matchMake(written: string, makes: WMake[]): MatchResult {
  const pin = byPin(written, makes, makeLabel);
  if (pin) return pin;
  const w = norm(written);
  const canonical = MAKE_ALIASES[w] ?? w;
  const cands: Candidate[] = [];
  for (const m of makes) {
    const n = norm(m.name);
    if (n === w) cands.push({ id: m.id, label: m.name, score: EXACT, reasons: ["Exact name match"] });
    else if (n === canonical) cands.push({ id: m.id, label: m.name, score: EXACT, reasons: [`"${written}" is the usual abbreviation of ${m.name}`] });
    else if (similarity(n, w) >= 0.75) cands.push({ id: m.id, label: m.name, score: 65, reasons: [`Similar spelling (${m.name})`] });
  }
  return decide(cands);
}

export function matchModel(written: string, models: WMake["models"]): MatchResult {
  const w = norm(written);
  const cands: Candidate[] = [];
  for (const m of models) {
    const n = norm(m.name);
    if (n === w) cands.push({ id: m.id, label: m.name, score: EXACT, reasons: ["Exact name match"] });
    else if (similarity(n, w) >= 0.8 || n.replace(/\s/g, "") === w.replace(/\s/g, "")) cands.push({ id: m.id, label: m.name, score: 70, reasons: [`Similar name (${m.name})`] });
  }
  return decide(cands);
}

export function layoutLabel(l: { name: string; lengthMiles: number | null; validFrom: number | null; validTo: number | null }) {
  return `${l.name}${l.lengthMiles ? ` (${l.lengthMiles} mi)` : ""}${l.validFrom || l.validTo ? `, ${l.validFrom ?? "?"}–${l.validTo ?? ""}` : ""}`;
}
export const layoutValidIn = (l: { validFrom: number | null; validTo: number | null }, year: number) => (l.validFrom === null || l.validFrom <= year) && (l.validTo === null || l.validTo >= year);

/** Find the configuration of a track used in a given year. Blank name = the one valid that year, if exactly one. */
export function matchLayout(written: string | null, layouts: WTrack["layouts"], year: number): MatchResult {
  if (!written) {
    const valid = layouts.filter((l) => layoutValidIn(l, year));
    if (valid.length === 1) return { status: "matched", candidates: [{ id: valid[0]!.id, label: layoutLabel(valid[0]!), score: EXACT, reasons: [`The only configuration in use in ${year}`] }], autoId: valid[0]!.id };
    if (valid.length === 0) return { status: "new", candidates: [], autoId: null, message: layouts.length ? `No configuration on record covers ${year}.` : "The track has no configurations on record." };
    return { status: "ambiguous", candidates: valid.map((l) => ({ id: l.id, label: layoutLabel(l), score: 80, reasons: [`In use in ${year}`] })), autoId: null, message: `Several configurations were in use in ${year}; name the one used.` };
  }
  const w = norm(written);
  const cands: Candidate[] = [];
  for (const l of layouts) {
    const n = norm(l.name);
    const reasons: string[] = [];
    let score = n === w ? EXACT : similarity(n, w) >= 0.8 ? 70 : 0;
    if (!score) continue;
    reasons.push(score === EXACT ? "Exact name match" : `Similar name (${l.name})`);
    if (!layoutValidIn(l, year)) {
      score = Math.min(score, 70);
      reasons.push(`Not in use in ${year} (${l.validFrom ?? "?"}–${l.validTo ?? ""})`);
    }
    cands.push({ id: l.id, label: layoutLabel(l), score, reasons });
  }
  return decide(cands);
}
