/** Which year an article belongs to, for the article cleanup (src/domain/article-cleanup.ts). Pure. */

export interface ArticleFacts {
  id: string;
  title: string;
  slug: string | null;
  inUniverseDate: Date | null;
  seasonYear: number | null;
  raceYear: number | null;
}

export type Verdict = { action: "DELETE"; year: number; basis: string } | { action: "KEEP" } | { action: "AMBIGUOUS"; reason: string };

/** Pure: decide one article against the span [from, to]. */
export function judgeArticle(a: ArticleFacts, from: number, to: number): Verdict {
  const inSpan = (y: number | null) => y != null && y >= from && y <= to;
  const dated = a.inUniverseDate ? a.inUniverseDate.getUTCFullYear() : null;
  const linked = [a.seasonYear, a.raceYear].filter((y): y is number => y != null);
  if (dated != null) {
    const conflict = linked.find((y) => inSpan(y) !== inSpan(dated));
    if (conflict != null) return { action: "AMBIGUOUS", reason: `dated ${dated} but attached to the ${conflict} ${a.raceYear === conflict ? "race" : "season"}` };
    return inSpan(dated) ? { action: "DELETE", year: dated, basis: "in-universe dateline" } : { action: "KEEP" };
  }
  if (!linked.length) return { action: "AMBIGUOUS", reason: "no dateline and no season or race to date it by" };
  if (linked.some(inSpan) && !linked.every(inSpan)) return { action: "AMBIGUOUS", reason: `attached to ${linked.join(" and ")}` };
  return inSpan(linked[0]!) ? { action: "DELETE", year: linked[0]!, basis: a.seasonYear != null ? "attached season" : "attached race" } : { action: "KEEP" };
}

