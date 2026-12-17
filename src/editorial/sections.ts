/**
 * The structure of every kind of editorial document. A revision stores its
 * text per section ({ key: markdown }); the plain `body` is composed from the
 * sections so teasers, search and older code keep working. Adding a section
 * is a change here only.
 */

export type DocKind = "RACE_RECAP" | "SEASON_SUMMARY" | "BIOGRAPHY" | "TEAM_HISTORY" | "TRACK_HISTORY" | "MANUFACTURER_HISTORY" | "ARTICLE";

export interface SectionDef {
  key: string;
  label: string;
  /** Guidance shown in the editor. */
  hint: string;
  /** Rendered as a sidebar list / pull-out rather than running text. */
  style?: "lede" | "list" | "aside";
}

const sources: SectionDef = {
  key: "sources",
  label: "Sources & Documentation",
  hint: "Where the facts come from: programs, yearbooks, newspaper accounts, interviews. One per line. Shown at the foot of the page.",
  style: "aside",
};

export const SECTIONS: Record<DocKind, SectionDef[]> = {
  BIOGRAPHY: [
    { key: "summary", label: "Summary", hint: "Two or three sentences: who this driver was and why they matter. Shown as the lede.", style: "lede" },
    { key: "racingBackground", label: "Racing Background", hint: "Family, upbringing, how racing entered their life." },
    { key: "earlyCareer", label: "Early Career", hint: "Local tracks, modifieds, other series before the premier series." },
    { key: "debut", label: "Debut", hint: "The first premier-series start. The debut race is shown alongside automatically." },
    { key: "firstVictory", label: "First Victory", hint: "The first win. The race is shown alongside automatically." },
    { key: "firstChampionship", label: "First Championship", hint: "Leave blank if the driver never won the title." },
    { key: "highlights", label: "Career Highlights", hint: "Signature wins and seasons." },
    { key: "accomplishments", label: "Major Accomplishments", hint: "Records, milestones, honours. One per line works well.", style: "list" },
    { key: "teamChanges", label: "Team Changes", hint: "Moves between teams and why. Season-by-season rides are listed from the results." },
    { key: "rivalries", label: "Rivalries", hint: "The rivals and where they battled." },
    { key: "championshipBattles", label: "Championship Battles", hint: "Title fights won and lost." },
    { key: "setbacks", label: "Setbacks", hint: "Injuries, lean years, lost rides." },
    { key: "retirement", label: "Retirement", hint: "Only if the driver has retired by February 1992." },
    { key: "significance", label: "Historical Significance", hint: "The driver's place in the history of the sport." },
    sources,
  ],
  RACE_RECAP: [
    { key: "preview", label: "Race Preview", hint: "The setting going in: storylines, qualifying, conditions.", style: "lede" },
    { key: "recap", label: "The Race", hint: "The main account of the race, in order." },
    { key: "keyMoments", label: "Key Moments", hint: "One moment per line, e.g. 'Lap 142 — Petty takes the lead on a restart.'", style: "list" },
    { key: "finalLaps", label: "Final Laps", hint: "How it was decided." },
    { key: "winner", label: "The Winner", hint: "Analysis of the winning drive." },
    { key: "championship", label: "Championship Implications", hint: "What it meant for the points. Standings after the race are shown automatically." },
    { key: "significance", label: "Historical Significance", hint: "Why this race is remembered." },
    sources,
  ],
  SEASON_SUMMARY: [
    { key: "overview", label: "Season Overview", hint: "The year in a few paragraphs.", style: "lede" },
    { key: "championshipBattle", label: "The Championship Battle", hint: "How the title was won." },
    { key: "champion", label: "The Champion", hint: "The champion's season and background." },
    { key: "runnerUp", label: "The Runner-Up", hint: "The runner-up's campaign." },
    { key: "raceWinners", label: "Race Winners", hint: "Commentary on the winners; the full list is shown automatically." },
    { key: "breakout", label: "Breakout Drivers", hint: "Who arrived this year." },
    { key: "disappointments", label: "Disappointing Campaigns", hint: "Who fell short." },
    { key: "dominantTeams", label: "Dominant Teams", hint: "The teams that set the pace." },
    { key: "rivalries", label: "Rivalries", hint: "Feuds and duels of the year." },
    { key: "memorableRaces", label: "Memorable Races", hint: "The races people still talk about." },
    { key: "developments", label: "Historical Developments", hint: "Rules, cars, tracks and business." },
    { key: "statHighlights", label: "Statistical Highlights", hint: "Use live tokens for every number, e.g. {{wins driver:slug season:1975}}." },
    sources,
  ],
  TEAM_HISTORY: [
    { key: "founding", label: "Founding", hint: "How and where the team began.", style: "lede" },
    { key: "ownership", label: "Ownership", hint: "Owners over time. Recorded ownership is listed automatically." },
    { key: "headquarters", label: "Headquarters", hint: "Shops and base of operations." },
    { key: "drivers", label: "Drivers", hint: "The drivers who defined the team. Season-by-season lineups are listed from the results." },
    { key: "manufacturers", label: "Manufacturers", hint: "Makes and factory relationships. Makes raced are listed from the results." },
    { key: "sponsors", label: "Sponsors", hint: "Only sponsors that are established in the record." },
    { key: "championships", label: "Championships", hint: "Title seasons. Counts come from the engine." },
    { key: "accomplishments", label: "Major Accomplishments", hint: "One per line works well.", style: "list" },
    { key: "developments", label: "Team Developments", hint: "Expansion, mergers, hard times." },
    { key: "notableSeasons", label: "Notable Seasons", hint: "The years that mattered." },
    sources,
  ],
  TRACK_HISTORY: [
    { key: "opening", label: "Opening", hint: "Who built it, when it opened, the first race.", style: "lede" },
    { key: "originalConfiguration", label: "Original Configuration", hint: "The track as built. Recorded configurations are listed automatically." },
    { key: "changes", label: "Changes Over the Years", hint: "Renovations, reconfigurations, banking and surface changes, in order." },
    { key: "importantRaces", label: "Important Races", hint: "The races that made the track's name." },
    { key: "historicVictories", label: "Historic Victories", hint: "Landmark wins here." },
    { key: "incidents", label: "Memorable Incidents", hint: "Crashes, weather, controversies." },
    { key: "significance", label: "Significance", hint: "The track's place in the sport." },
    sources,
  ],
  MANUFACTURER_HISTORY: [
    { key: "overview", label: "Overview", hint: "The make's history in the series.", style: "lede" },
    { key: "models", label: "Models", hint: "Cars raced. Recorded models are listed automatically." },
    { key: "programs", label: "Factory Programs", hint: "Support, withdrawals, returns." },
    { key: "highlights", label: "Highlights", hint: "Championships and landmark wins." },
    sources,
  ],
  ARTICLE: [{ key: "body", label: "Article", hint: "The article text." }],
};

export function sectionDefs(kind: string): SectionDef[] {
  return SECTIONS[kind as DocKind] ?? SECTIONS.ARTICLE;
}

export type Sections = Record<string, string>;

/** Keep only known, non-empty sections, trimmed. */
export function cleanSections(kind: string, input: Record<string, unknown>): Sections {
  const out: Sections = {};
  for (const d of sectionDefs(kind)) {
    const v = input[d.key];
    if (typeof v === "string" && v.trim()) out[d.key] = v.replace(/\r\n/g, "\n").trim();
  }
  return out;
}

/** The plain markdown body: sections in order under `## Label` headings (articles have no heading). */
export function composeBody(kind: string, sections: Sections): string {
  const defs = sectionDefs(kind);
  if (kind === "ARTICLE") return (sections.body ?? "").trim();
  return defs
    .filter((d) => sections[d.key]?.trim())
    .map((d) => `## ${d.label}\n\n${sections[d.key]!.trim()}`)
    .join("\n\n");
}

/**
 * Sections of a revision. Revisions written before sections existed (or
 * imported) only have a body: it is split on `## Label` headings that match
 * a section, and anything else goes into the first section.
 */
export function sectionsOf(kind: string, rev: { sections?: unknown; body: string }): Sections {
  if (rev.sections && typeof rev.sections === "object" && !Array.isArray(rev.sections)) return cleanSections(kind, rev.sections as Record<string, unknown>);
  const defs = sectionDefs(kind);
  if (kind === "ARTICLE" || !rev.body.trim()) return rev.body.trim() ? { [defs[0]!.key]: rev.body.trim() } : {};
  const byLabel = new Map(defs.map((d) => [d.label.toLowerCase(), d.key]));
  const out: Sections = {};
  let current = defs[0]!.key;
  const buf: Record<string, string[]> = {};
  for (const line of rev.body.replace(/\r\n/g, "\n").split("\n")) {
    const h = /^##\s+(.+?)\s*$/.exec(line);
    const key = h ? byLabel.get(h[1]!.toLowerCase()) : undefined;
    if (key) {
      current = key;
      continue;
    }
    (buf[current] ??= []).push(line);
  }
  for (const [k, lines] of Object.entries(buf)) {
    const t = lines.join("\n").trim();
    if (t) out[k] = t;
  }
  return out;
}

/** Lines of a list-style section ("- " bullets or plain lines). */
export function listItems(text: string): string[] {
  return text
    .split("\n")
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim())
    .filter(Boolean);
}

export function wordCount(sections: Sections): number {
  return Object.values(sections).reduce((n, t) => n + (t.trim() ? t.trim().split(/\s+/).length : 0), 0);
}
