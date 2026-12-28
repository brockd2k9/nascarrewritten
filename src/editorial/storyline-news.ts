/**
 * The news article for an approved storyline (the owner's request,
 * 2026-12-22: storylines appear in the news on the public site). Pure: the
 * domain layer gathers the storyline, its links and its beats. The article
 * tells the thread from its summary and its beats, in order, and nothing
 * else: no feelings, motives or what happens next. Admin-only notes and
 * decision notes are never used.
 */
import { withoutSimulationWording } from "./public-wording";
import type { GeneratedDoc, RelationInput } from "./sim-news";

export interface StoryBeat {
  year: number;
  title: string;
  description: string | null;
  /** The race that documents it, when there is one: "X at Y, June 19, 1949". */
  raceText: string | null;
  /** The track of that race: the race is not repeated when the beat already names it. */
  trackName?: string | null;
}
export interface StoryInput {
  id: string;
  kind: string;
  title: string;
  summary: string | null;
  startYear: number;
  endYear: number | null;
  beats: StoryBeat[];
  relations: RelationInput[];
  /** In-universe date of the latest beat (YYYY-MM-DD), when known. */
  date: string | null;
  slugHint: string;
}

/** Wording meant for the administrators that the public article leaves out. */
function publicText(s: string): string {
  return withoutSimulationWording(s)
    .replace(/\s*An on-track rivalry only(:[^.]*)?\./g, "")
    .replace(/[ \t]+\n/g, "\n")
    .trim();
}

const sentence = (s: string) => (/[.!?:]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);

export function storylineArticle(s: StoryInput): GeneratedDoc | null {
  const beats = [...s.beats].sort((a, b) => a.year - b.year);
  if (!beats.length && !s.summary?.trim()) return null;
  const span = s.endYear == null ? `Since ${s.startYear}` : s.endYear === s.startYear ? String(s.startYear) : `${s.startYear}–${s.endYear}`;
  const paras: string[] = [];
  if (s.summary?.trim()) paras.push(sentence(publicText(s.summary)));
  let year: number | null = null;
  for (const b of beats) {
    const lines = (b.description ? publicText(b.description) : "")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    const head = `${b.year === year ? "" : `**${b.year}.** `}${sentence(publicText(b.title))}`;
    year = b.year;
    paras.push([head, ...lines.map(sentence), b.raceText && ![b.title, ...lines].some((l) => l.includes(b.trackName ?? b.raceText!)) ? `(${b.raceText}.)` : ""].filter(Boolean).join(" "));
  }
  if (s.endYear != null) paras.push(`The thread closed in ${s.endYear}.`);
  return {
    key: `storyline:${s.id}`,
    kind: "ARTICLE",
    title: publicText(s.title),
    subtitle: span,
    category: "FEATURE",
    tags: ["storyline", ...(s.kind === "RIVALRY" ? ["rivalry"] : [])],
    date: s.date,
    slugHint: s.slugHint,
    raceId: null,
    seasonId: null,
    relations: s.relations,
    sections: { body: paras.join("\n\n") },
  };
}
