/**
 * Real-life (historical) reference figures: parsing and validation of an
 * import file. Pure. These figures are a reference beside the archive, never
 * results: they are stored in HistoricalStatLine, not in any result table.
 *
 * Columns (CSV, header row, any order; blank = not known, never zero):
 *   driver, series, year, starts, wins, poles, top5, top10, laps_led, dnf,
 *   championships, final_position, points, team, car_number, manufacturer,
 *   source_title, source_url, confidence, last_verified, notes
 * `year` blank means career totals. `series` is "cup" or "gn" (or the series'
 * name). Every row needs a source title and a confidence.
 */

export const HISTORICAL_FIELDS = ["starts", "wins", "poles", "top5", "top10", "lapsLed", "dnf", "championships", "finalPosition", "points"] as const;
export type HistoricalField = (typeof HISTORICAL_FIELDS)[number];
export const FIELD_LABEL: Record<HistoricalField, string> = {
  starts: "Starts", wins: "Wins", poles: "Poles", top5: "Top fives", top10: "Top tens", lapsLed: "Laps led", dnf: "DNFs",
  championships: "Championships", finalPosition: "Points finish", points: "Points",
};
/** Fields where a lower figure is the better one. */
export const LOWER_IS_BETTER: ReadonlySet<HistoricalField> = new Set(["dnf", "finalPosition"]);

const CONFIDENCE = ["VERIFIED", "SINGLE_SOURCE", "CONFLICTING", "UNVERIFIED"] as const;
export type Confidence = (typeof CONFIDENCE)[number];
/** Only these may ever be shown to the public, and only once approved. */
export const PUBLISHABLE: ReadonlySet<Confidence> = new Set(["VERIFIED", "SINGLE_SOURCE"]);

export interface ParsedLine {
  row: number;
  driverName: string;
  seriesInput: string;
  year: number | null;
  values: Partial<Record<HistoricalField, number>>;
  completeFields: HistoricalField[];
  team: string | null;
  carNumber: string | null;
  manufacturer: string | null;
  sourceTitle: string;
  sourceUrl: string | null;
  confidence: Confidence;
  lastVerifiedAt: string | null;
  notes: string | null;
  errors: string[];
  warnings: string[];
}

const COLUMN: Record<string, HistoricalField> = {
  starts: "starts", wins: "wins", poles: "poles", top5: "top5", top_5: "top5", top10: "top10", top_10: "top10", laps_led: "lapsLed", lapsled: "lapsLed",
  dnf: "dnf", dnfs: "dnf", championships: "championships", titles: "championships", final_position: "finalPosition", finalposition: "finalPosition", points: "points",
};

/** Minimal RFC 4180 CSV: quoted fields, doubled quotes, CRLF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') (field += '"'), i++;
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") row.push(field), (field = "");
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  row.push(field);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

export function parseHistorical(text: string): { lines: ParsedLine[]; errors: string[] } {
  const rows = parseCsv(text.replace(/^\uFEFF/, ""));
  if (rows.length < 2) return { lines: [], errors: ["The file needs a header row and at least one data row."] };
  const header = rows[0]!.map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
  const missing = ["driver", "series", "source_title", "confidence"].filter((c) => !header.includes(c));
  if (missing.length) return { lines: [], errors: [`Missing column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}.`] };
  const unknown = header.filter((h) => h && !COLUMN[h] && !["driver", "series", "year", "team", "car_number", "manufacturer", "source_title", "source_url", "confidence", "last_verified", "notes"].includes(h));
  const errors = unknown.length ? [`Ignored unknown column${unknown.length > 1 ? "s" : ""}: ${unknown.join(", ")}.`] : [];
  const lines = rows.slice(1).map((cells, i) => {
    const get = (c: string) => {
      const at = header.indexOf(c);
      const v = at >= 0 ? (cells[at] ?? "").trim() : "";
      return v || null;
    };
    const line: ParsedLine = {
      row: i + 2,
      driverName: get("driver") ?? "",
      seriesInput: get("series") ?? "",
      year: null,
      values: {},
      completeFields: [],
      team: get("team"),
      carNumber: get("car_number"),
      manufacturer: get("manufacturer"),
      sourceTitle: get("source_title") ?? "",
      sourceUrl: get("source_url"),
      confidence: "UNVERIFIED",
      lastVerifiedAt: null,
      notes: get("notes"),
      errors: [],
      warnings: [],
    };
    if (!line.driverName) line.errors.push("No driver.");
    if (!line.seriesInput) line.errors.push("No series.");
    if (!line.sourceTitle) line.errors.push("No source: every figure needs one.");
    const y = get("year");
    if (y) {
      if (/^\d{4}$/.test(y)) line.year = Number(y);
      else line.errors.push(`Year "${y}" is not a year.`);
    }
    const conf = (get("confidence") ?? "").toUpperCase().replace(/[\s-]+/g, "_");
    if ((CONFIDENCE as readonly string[]).includes(conf)) line.confidence = conf as Confidence;
    else line.errors.push(`Confidence "${get("confidence") ?? ""}" must be one of ${CONFIDENCE.join(", ")}.`);
    if (!PUBLISHABLE.has(line.confidence)) line.warnings.push("Not verified: kept for research and never shown as a real-life figure.");
    const lv = get("last_verified");
    if (lv) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(lv) && !Number.isNaN(Date.parse(lv))) line.lastVerifiedAt = lv;
      else line.errors.push(`Last verified "${lv}" must be a date (YYYY-MM-DD).`);
    } else line.warnings.push("No last-verified date.");
    const url = line.sourceUrl;
    if (url && !/^https?:\/\/\S+$/.test(url)) line.errors.push(`Source URL "${url}" is not a web address.`);
    if (!url) line.warnings.push("No source URL.");
    for (const [col, field] of Object.entries(COLUMN)) {
      const v = get(col);
      if (v == null || field in line.values) continue;
      if (!/^\d+$/.test(v.replace(/,/g, ""))) {
        line.errors.push(`${FIELD_LABEL[field]} "${v}" is not a whole number.`);
        continue;
      }
      line.values[field] = Number(v.replace(/,/g, ""));
    }
    line.completeFields = HISTORICAL_FIELDS.filter((f) => f in line.values);
    if (!line.completeFields.length) line.errors.push("No figures.");
    const v = line.values;
    const over = (a: HistoricalField, b: HistoricalField) => v[a] != null && v[b] != null && v[a]! > v[b]!;
    if (over("wins", "starts")) line.errors.push("More wins than starts.");
    if (over("top5", "top10")) line.errors.push("More top fives than top tens.");
    if (over("wins", "top5")) line.errors.push("More wins than top fives.");
    if (over("top10", "starts")) line.errors.push("More top tens than starts.");
    if (over("dnf", "starts")) line.errors.push("More DNFs than starts.");
    if (v.finalPosition === 0) line.errors.push("A points finish starts at 1.");
    if (line.year == null && v.finalPosition != null) line.errors.push("A points finish needs a year.");
    return line;
  });
  const seen = new Map<string, number>();
  for (const l of lines) {
    const k = `${l.driverName.toLowerCase()}|${l.seriesInput.toLowerCase()}|${l.year ?? "career"}`;
    if (seen.has(k)) l.errors.push(`Duplicate of row ${seen.get(k)}.`);
    else seen.set(k, l.row);
  }
  return { lines, errors };
}

/**
 * A real-life figure beside a Rewritten one: the difference and which side
 * is higher. Neither side is "correct"; unknown on either side gives no verdict.
 */
export function diff(rewritten: number | null, real: number | null): { delta: number | null; higher: "REWRITTEN" | "REAL" | "EVEN" | null } {
  if (rewritten == null || real == null) return { delta: null, higher: null };
  const delta = Math.round((rewritten - real) * 100) / 100;
  return { delta, higher: delta === 0 ? "EVEN" : delta > 0 ? "REWRITTEN" : "REAL" };
}
