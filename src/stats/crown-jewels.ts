/**
 * The crown jewel races and their statistics. Which race is a crown jewel is
 * read from its track and name (sponsor names included), so every season is
 * covered without marking races one by one; an administrator can override it
 * on the race. The numbers are sums of what the statistics engine already
 * decided for each entry (start, win, pole…), nothing is judged again here.
 */
export type JewelKey = "DAYTONA_500" | "SOUTHERN_500" | "WORLD_600" | "TALLADEGA_500" | "BRICKYARD_400";

export interface Jewel {
  key: JewelKey;
  slug: string;
  name: string;
  short: string;
}

/** In calendar order. */
export const CROWN_JEWELS: readonly Jewel[] = [
  { key: "DAYTONA_500", slug: "daytona-500", name: "Daytona 500", short: "Day" },
  { key: "WORLD_600", slug: "world-600", name: "World 600", short: "W600" },
  { key: "BRICKYARD_400", slug: "brickyard-400", name: "Brickyard 400", short: "Brick" },
  { key: "SOUTHERN_500", slug: "southern-500", name: "Southern 500", short: "S500" },
  { key: "TALLADEGA_500", slug: "talladega-500", name: "Talladega 500", short: "Tal" },
];

export interface JewelRace {
  id: string;
  seasonId: string;
  sequence: number;
  name: string;
  trackName: string;
  type: string;
  date: Date | null;
  crownJewel: JewelKey | "NONE" | null;
}

/** The crown jewel a race's own name and track point to (Talladega's needs the season: see crownJewelsOf). */
function byName(r: JewelRace): JewelKey | null {
  const n = r.name;
  const t = r.trackName;
  if (/qualif|twin|heat/i.test(n)) return null;
  if (/daytona/i.test(t) && /\bdaytona 500\b/i.test(n)) return "DAYTONA_500";
  if (/darlington/i.test(t) && /\bsouthern 500\b/i.test(n)) return "SOUTHERN_500";
  if (/charlotte|lowe'?s/i.test(t) && /\b600\b/.test(n)) return "WORLD_600";
  if (/indianapolis/i.test(t) && /\b(brickyard|400)\b/i.test(n)) return "BRICKYARD_400";
  return null;
}

/**
 * Crown jewels among these races, by race id: at most one race per jewel in a
 * season. Talladega's is its second race of the year, the last one held there
 * from July on, whatever its sponsor called it.
 */
export function crownJewelsOf(races: readonly JewelRace[]): Map<string, JewelKey> {
  const taken = new Map<string, JewelRace>();
  const put = (key: JewelKey, r: JewelRace) => {
    const k = `${r.seasonId}|${key}`;
    if (!taken.has(k)) taken.set(k, r);
  };
  const latestFirst = [...races].filter((r) => r.type === "POINTS").sort((a, b) => b.sequence - a.sequence);
  for (const r of races) if (r.crownJewel && r.crownJewel !== "NONE") put(r.crownJewel, r);
  for (const r of latestFirst) {
    if (r.crownJewel) continue;
    const named = byName(r);
    if (named) put(named, r);
    else if (/talladega|alabama international/i.test(r.trackName) && (r.date ? r.date.getUTCMonth() >= 6 : /talladega( diehard)? 500/i.test(r.name))) put("TALLADEGA_500", r);
  }
  return new Map([...taken].map(([k, r]) => [r.id, k.split("|")[1] as JewelKey]));
}

export interface JewelEntry {
  jewel: JewelKey;
  seasonId: string;
  /** Driver, team or make the line is for; null entries are left out. */
  subjectId: string | null;
  isStart: boolean;
  isWin: boolean;
  isPole: boolean;
  isTop5: boolean;
  isTop10: boolean;
  lapsLed: number | null;
  finishPosition: number | null;
}

export interface JewelLine {
  subjectId: string;
  starts: number;
  wins: number;
  poles: number;
  top5: number;
  top10: number;
  lapsLed: number;
  lapsLedKnown: number;
  best: number | null;
  avgFinish: number | null;
  winsBy: Partial<Record<JewelKey, number>>;
  /** How many different crown jewels were won. */
  different: number;
  /** Most crown jewel wins in one season. */
  bestSeasonWins: number;
}

/** One line per subject, most wins first. */
export function jewelLines(entries: readonly JewelEntry[]): JewelLine[] {
  const groups = new Map<string, JewelEntry[]>();
  for (const e of entries) if (e.subjectId) groups.set(e.subjectId, [...(groups.get(e.subjectId) ?? []), e]);
  const lines = [...groups].map(([subjectId, all]): JewelLine => {
    const n = (f: (e: JewelEntry) => boolean) => all.filter(f).length;
    const started = all.filter((e) => e.isStart);
    const finishes = started.map((e) => e.finishPosition).filter((x): x is number => x !== null);
    const winsBy: JewelLine["winsBy"] = {};
    const season = new Map<string, number>();
    for (const e of all.filter((x) => x.isWin)) {
      winsBy[e.jewel] = (winsBy[e.jewel] ?? 0) + 1;
      season.set(e.seasonId, (season.get(e.seasonId) ?? 0) + 1);
    }
    return {
      subjectId,
      starts: started.length,
      wins: n((e) => e.isWin),
      poles: n((e) => e.isPole),
      top5: n((e) => e.isTop5),
      top10: n((e) => e.isTop10),
      lapsLed: started.reduce((s, e) => s + (e.lapsLed ?? 0), 0),
      lapsLedKnown: started.filter((e) => e.lapsLed !== null).length,
      best: finishes.length ? Math.min(...finishes) : null,
      avgFinish: finishes.length ? finishes.reduce((a, b) => a + b, 0) / finishes.length : null,
      winsBy,
      different: Object.keys(winsBy).length,
      bestSeasonWins: Math.max(0, ...season.values()),
    };
  });
  return lines.sort((a, b) => b.wins - a.wins || b.top5 - a.top5 || b.top10 - a.top10 || b.lapsLed - a.lapsLed || a.starts - b.starts || a.subjectId.localeCompare(b.subjectId));
}
