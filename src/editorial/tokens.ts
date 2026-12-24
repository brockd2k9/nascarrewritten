/**
 * Live statistic tokens in editorial text.
 *
 *   {{wins driver:richard-petty}}                 career wins
 *   {{wins driver:richard-petty season:1975}}     wins in 1975
 *   {{starts team:petty-enterprises track:daytona}}
 *   {{position driver:richard-petty season:1975}} final standing, e.g. "1st"
 *   {{winner race:1975/daytona-500}}              linked name
 *   {{champion season:1975}}                      linked name
 *   {{name driver:richard-petty}}                 linked name
 *   {{wins driver:sam-ard series:grand-national}} the same, in the Grand National series
 *   {{photo media:victory-lane-1975}}             an image with caption and credit
 *
 * Values are read from the statistics engine's tables every time a page is
 * rendered, so the text can never fall out of date. Parsing is pure; the
 * server resolver is in token-resolve.ts.
 */

import type { SeriesKind } from "@/lib/series";

export type SubjectKind = "driver" | "team" | "manufacturer" | "track" | "race" | "season" | "media";

export interface Token {
  raw: string;
  name: string;
  args: Record<string, string>;
  start: number;
  end: number;
}

export interface TokenDef {
  name: string;
  label: string;
  /** Allowed subject arguments; exactly one is required. */
  subjects: SubjectKind[];
  /** Optional scope arguments. */
  scopes?: ("season" | "track" | "championship" | "caption")[];
  format: "int" | "decimal" | "money" | "ordinal" | "link" | "photo" | "pct";
  /** StatLine column for statistic tokens. */
  column?: string;
}

const STAT_SUBJECTS: SubjectKind[] = ["driver", "team", "manufacturer"];
const stat = (name: string, label: string, column: string, format: TokenDef["format"] = "int"): TokenDef => ({
  name,
  label,
  subjects: STAT_SUBJECTS,
  scopes: ["season", "track"],
  format,
  column,
});

export const TOKEN_DEFS: TokenDef[] = [
  { name: "name", label: "Linked name", subjects: ["driver", "team", "manufacturer", "track", "race", "season"], format: "link" },
  stat("starts", "Starts", "starts"),
  stat("wins", "Wins", "wins"),
  stat("poles", "Poles", "poles"),
  stat("top5", "Top-5 finishes", "top5"),
  stat("top10", "Top-10 finishes", "top10"),
  stat("dnf", "Did not finish", "dnf"),
  stat("lapsled", "Laps led", "lapsLed"),
  stat("racesled", "Races led", "racesLed"),
  stat("avgfinish", "Average finish", "avgFinish", "decimal"),
  stat("avgstart", "Average start", "avgStart", "decimal"),
  stat("bestfinish", "Best finish", "bestFinish"),
  stat("winpct", "Win percentage", "winPct", "pct"),
  stat("earnings", "Prize money", "prizeMoney", "money"),
  stat("fastestlaps", "Fastest laps", "fastestLaps"),
  { name: "championships", label: "Championships", subjects: ["driver"], format: "int", column: "championships" },
  { name: "points", label: "Season points", subjects: ["driver"], scopes: ["season"], format: "decimal", column: "points" },
  { name: "position", label: "Final standing", subjects: ["driver"], scopes: ["season"], format: "ordinal", column: "finalPosition" },
  { name: "winner", label: "Race winner", subjects: ["race"], format: "link" },
  { name: "pole", label: "Pole winner", subjects: ["race"], format: "link" },
  { name: "cautions", label: "Cautions", subjects: ["race"], format: "int" },
  { name: "cautionlaps", label: "Caution laps", subjects: ["race"], format: "int" },
  { name: "leadchanges", label: "Lead changes", subjects: ["race"], format: "int" },
  { name: "leaders", label: "Leaders", subjects: ["race"], format: "int" },
  { name: "laps", label: "Laps run", subjects: ["race"], format: "int" },
  { name: "starters", label: "Starters", subjects: ["race"], format: "int" },
  { name: "champion", label: "Champion", subjects: ["season"], scopes: ["championship"], format: "link" },
  { name: "runnerup", label: "Runner-up", subjects: ["season"], format: "link" },
  { name: "races", label: "Races", subjects: ["season", "track"], format: "int" },
  { name: "photo", label: "Photograph", subjects: ["media"], scopes: ["caption"], format: "photo" },
];
export const TOKEN_BY_NAME = new Map(TOKEN_DEFS.map((d) => [d.name, d]));

const TOKEN_RE = /\{\{\s*([a-z0-9_]+)((?:\s+[a-z]+:(?:"[^"]*"|[^\s"}]+))*)\s*\}\}/gi;
const ARG_RE = /([a-z]+):(?:"([^"]*)"|([^\s"}]+))/gi;
/** Anything that looks like a token, valid or not. */
const LOOSE_RE = /\{\{[^}]*\}\}/g;

export function parseTokens(text: string): Token[] {
  const out: Token[] = [];
  for (const m of text.matchAll(TOKEN_RE)) {
    const args: Record<string, string> = {};
    for (const a of (m[2] ?? "").matchAll(ARG_RE)) args[a[1]!.toLowerCase()] = a[2] ?? a[3] ?? "";
    out.push({ raw: m[0], name: m[1]!.toLowerCase(), args, start: m.index!, end: m.index! + m[0].length });
  }
  return out;
}

/** `{{…}}` fragments that are not well-formed tokens. */
export function malformedTokens(text: string): string[] {
  const ok = new Set(parseTokens(text).map((t) => t.start));
  return [...text.matchAll(LOOSE_RE)].filter((m) => !ok.has(m.index!)).map((m) => m[0]);
}

export interface TokenShape {
  def: TokenDef;
  subject: SubjectKind;
  ref: string;
  season: number | null;
  track: string | null;
  /** Whose record book the value is read from; the premier series unless the token says otherwise. */
  series: SeriesKind;
  championship: "DRIVER" | "OWNER";
}

/** Check a token's name and arguments; returns the shape or an error message. */
export function tokenShape(t: Token): TokenShape | { error: string } {
  const def = TOKEN_BY_NAME.get(t.name);
  if (!def) return { error: `Unknown token "${t.name}". Known: ${TOKEN_DEFS.map((d) => d.name).join(", ")}.` };
  const present = def.subjects.filter((s) => t.args[s] !== undefined);
  if (present.length > 1) return { error: `{{${t.name}}} takes one of ${def.subjects.map((s) => `${s}:`).join(", ")} — not several.` };
  const pick = present[0];
  if (!pick) return { error: `{{${t.name}}} needs one of: ${def.subjects.map((s) => `${s}:…`).join(", ")}.` };
  const allowed = new Set<string>([...def.subjects, ...(def.scopes ?? []), ...(pick === "media" ? [] : ["series"])]);
  const extra = Object.keys(t.args).filter((k) => !allowed.has(k));
  if (extra.length) return { error: `{{${t.name}}} does not take ${extra.map((k) => `"${k}:"`).join(", ")}.` };
  if (t.args.series !== undefined && t.args.series !== "grand-national") return { error: `{{${t.name}}}: series must be series:grand-national (leave it out for the premier series).` };
  const ref = t.args[pick]!;
  if (!ref) return { error: `{{${t.name}}}: "${pick}:" is empty.` };
  let season: number | null = null;
  if (pick !== "season" && t.args.season !== undefined) {
    if (!/^\d{4}$/.test(t.args.season)) return { error: `{{${t.name}}}: season must be a year, e.g. season:1975.` };
    season = Number(t.args.season);
  }
  if (pick === "season" && !/^\d{4}$/.test(ref)) return { error: `{{${t.name}}}: season must be a year, e.g. season:1975.` };
  if (pick === "race" && !/^\d{4}\/[a-z0-9-]+$/.test(ref)) return { error: `{{${t.name}}}: race must be year/slug, e.g. race:1975/daytona-500.` };
  const track = pick !== "track" ? (t.args.track ?? null) : null;
  if (season !== null && track) return { error: `{{${t.name}}}: use either season: or track:, not both.` };
  const ch = (t.args.championship ?? "driver").toUpperCase();
  if (ch !== "DRIVER" && ch !== "OWNER") return { error: `{{${t.name}}}: championship must be driver or owner.` };
  return { def, subject: pick, ref, season, track, series: t.args.series ? "grand-national" : "premier", championship: ch as "DRIVER" | "OWNER" };
}

export interface ResolvedToken {
  ok: boolean;
  /** Markdown that replaces the token. */
  text: string;
  /** Comparable value for change detection (null = unknown). */
  value: string | number | null;
  error?: string;
  /** True when the value exists but is unknown (e.g. incomplete data). */
  unknown?: boolean;
  /** For photo tokens. */
  photo?: { id: string; url: string; title: string; caption: string | null; credit: string | null; width: number | null; height: number | null };
  /** Entities the value depends on, e.g. "person:<id>", "season:<id>". */
  deps: string[];
}

/** Replace tokens using already-resolved values. Unresolved tokens become an em dash in public text. */
export function applyTokens(text: string, resolved: Map<string, ResolvedToken>, opts: { showErrors?: boolean } = {}): string {
  return text.replace(TOKEN_RE, (raw) => {
    const r = resolved.get(raw);
    if (!r) return opts.showErrors ? `⟦${raw}⟧` : "—";
    if (!r.ok) return opts.showErrors ? `⟦${r.error ?? raw}⟧` : "—";
    return r.text;
  });
}

/** Text with tokens removed (for scanning prose). */
export function stripTokens(text: string): string {
  return text.replace(TOKEN_RE, (raw) => " ".repeat(raw.length));
}

export function ordinalOf(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
}

export function formatValue(v: number | null, format: TokenDef["format"]): string | null {
  if (v === null || Number.isNaN(v)) return null;
  switch (format) {
    case "int":
      return Math.round(v).toLocaleString("en-US");
    case "decimal":
      return Number.isInteger(v) ? v.toLocaleString("en-US") : v.toFixed(1);
    case "money":
      return `$${Math.round(v).toLocaleString("en-US")}`;
    case "ordinal":
      return ordinalOf(v);
    case "pct":
      return `${v.toFixed(1)}%`;
    default:
      return String(v);
  }
}

export const TOKEN_HELP: { example: string; meaning: string }[] = [
  { example: "{{wins driver:richard-petty}}", meaning: "career wins (also starts, poles, top5, top10, dnf, lapsled, racesled, avgfinish, avgstart, bestfinish, winpct, earnings, fastestlaps)" },
  { example: "{{wins driver:richard-petty season:1975}}", meaning: "in one season" },
  { example: "{{wins team:petty-enterprises track:daytona}}", meaning: "at one track (driver, team or manufacturer)" },
  { example: "{{championships driver:richard-petty}}", meaning: "championships won" },
  { example: "{{position driver:richard-petty season:1975}}", meaning: "final standing, e.g. 1st; {{points …}} for points" },
  { example: "{{winner race:1975/daytona-500}}", meaning: "race winner (also pole, cautions, cautionlaps, leadchanges, leaders, laps, starters)" },
  { example: "{{champion season:1975}}", meaning: "champion (championship:owner for owners); {{runnerup season:1975}}" },
  { example: "{{races season:1975}}", meaning: "number of races in a season or at a track (track:slug)" },
  { example: "{{name driver:richard-petty}}", meaning: "linked name of a driver, team, manufacturer, track, race or season" },
  { example: "{{wins driver:sam-ard series:grand-national}}", meaning: "any of these from the Grand National series' own record book: add series:grand-national" },
  { example: '{{photo media:victory-lane-1975 caption:"Optional caption"}}', meaning: "an image from the media library, with its caption and credit" },
];
