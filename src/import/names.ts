/**
 * Name normalisation and similarity for entity matching. Pure functions.
 */

export const SUFFIXES = new Set(["jr", "sr", "ii", "iii", "iv", "v"]);

/** Lowercase, strip accents and punctuation, collapse spaces. */
export function norm(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[’'`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export interface ParsedName {
  first: string;
  middles: string[];
  last: string;
  suffix: string | null;
  nickname: string | null;
}

/**
 * Parse a person's name as written in a source: "Richard Petty",
 * "Richard Lee Petty", "Petty, Richard", "Petty, Richard Lee", "Lee Petty Jr.",
 * "Petty Jr., Lee", 'Joe "Little Joe" Weatherly', "Bobby Isaac (Jr.)".
 */
export function parsePersonName(raw: string): ParsedName {
  let s = raw.trim();
  let nickname: string | null = null;
  const nick = /["“”]([^"“”]+)["“”]|\(([^)]+)\)/.exec(s);
  if (nick) {
    const inner = (nick[1] ?? nick[2] ?? "").trim();
    if (SUFFIXES.has(norm(inner))) s = s.replace(nick[0], ` ${inner}`);
    else {
      nickname = inner;
      s = s.replace(nick[0], " ");
    }
  }
  let tokens: string[];
  if (s.includes(",")) {
    // "Last [Suffix], First Middle" or "Last, First, Jr."
    const [lastPart, ...rest] = s.split(",").map((x) => x.trim()).filter(Boolean);
    const restTokens = rest.join(" ").split(/\s+/).filter(Boolean);
    tokens = [...restTokens, ...(lastPart ?? "").split(/\s+/).filter(Boolean)];
    // A trailing suffix that was attached to the last name ("Petty Jr.") stays at the end.
  } else tokens = s.split(/\s+/).filter(Boolean);
  let suffix: string | null = null;
  const sufIdx = tokens.findIndex((t, i) => i > 0 && SUFFIXES.has(norm(t)));
  if (sufIdx >= 0) {
    suffix = norm(tokens[sufIdx]!);
    tokens.splice(sufIdx, 1);
  }
  const n = tokens.map(norm).filter(Boolean);
  if (n.length === 0) return { first: "", middles: [], last: "", suffix, nickname };
  if (n.length === 1) return { first: "", middles: [], last: n[0]!, suffix, nickname };
  return { first: n[0]!, middles: n.slice(1, -1), last: n[n.length - 1]!, suffix, nickname: nickname ? norm(nickname) : null };
}

/** Key used to group references to the same incoming person: first, last, suffix (middle names ignored). */
export function personKey(p: ParsedName): string {
  return [p.first, p.last, p.suffix ?? ""].join("|");
}

export function fullKey(p: ParsedName): string {
  return [p.first, ...p.middles, p.last, p.suffix ?? ""].join(" ").trim();
}

/** Split a written name into database name parts, keeping the source's capitalisation. */
export function nameParts(raw: string): { firstName: string; middleName: string | null; lastName: string; suffix: string | null; nickname: string | null } {
  let s = raw.trim();
  let nickname: string | null = null;
  const nick = /["“”]([^"“”]+)["“”]/.exec(s);
  if (nick) {
    nickname = nick[1]!.trim();
    s = s.replace(nick[0], " ");
  }
  let tokens: string[];
  if (s.includes(",")) {
    const [lastPart, ...rest] = s.split(",").map((x) => x.trim()).filter(Boolean);
    tokens = [...rest.join(" ").split(/\s+/).filter(Boolean), ...(lastPart ?? "").split(/\s+/).filter(Boolean)];
  } else tokens = s.split(/\s+/).filter(Boolean);
  let suffix: string | null = null;
  const sufIdx = tokens.findIndex((t, i) => i > 0 && SUFFIXES.has(norm(t)));
  if (sufIdx >= 0) {
    suffix = tokens[sufIdx]!;
    tokens.splice(sufIdx, 1);
  }
  if (tokens.length === 1) return { firstName: "", middleName: null, lastName: tokens[0]!, suffix, nickname };
  return {
    firstName: tokens[0] ?? "",
    middleName: tokens.length > 2 ? tokens.slice(1, -1).join(" ") : null,
    lastName: tokens[tokens.length - 1] ?? "",
    suffix,
    nickname,
  };
}

/** Common given-name variants (diminutives) seen in historical entry lists. */
const GIVEN: string[][] = [
  ["robert", "bob", "bobby", "rob", "bobbie"],
  ["william", "bill", "billy", "will", "willie"],
  ["richard", "dick", "rick", "ricky", "richie"],
  ["james", "jim", "jimmy", "jimmie"],
  ["joseph", "joe", "joey"],
  ["charles", "charlie", "chuck"],
  ["edward", "ed", "eddie", "ted"],
  ["thomas", "tom", "tommy"],
  ["donald", "don", "donnie"],
  ["ronald", "ron", "ronnie"],
  ["kenneth", "ken", "kenny"],
  ["david", "dave", "davey"],
  ["harold", "harry", "hal"],
  ["benjamin", "ben", "benny"],
  ["frederick", "fred", "freddie", "freddy"],
  ["lawrence", "larry"],
  ["anthony", "tony"],
  ["junior", "jr"],
  ["curtis", "curt"],
  ["marvin", "marv"],
  ["elzie", "buck"],
  ["glenn", "glen"],
  ["daniel", "dan", "danny"],
  ["michael", "mike", "mickey"],
  ["samuel", "sam", "sammy"],
  ["leroy", "roy"],
  ["raymond", "ray"],
  ["john", "johnny", "jack", "jackie"],
  ["gerald", "jerry", "gerry"],
  ["walter", "walt", "wally"],
  ["douglas", "doug"],
  ["timothy", "tim", "timmy"],
  ["stephen", "steven", "steve"],
  ["jeffrey", "jeff"],
  ["gregory", "greg"],
  ["patrick", "pat"],
  ["alexander", "alex"],
  ["nathaniel", "nate"],
  ["randall", "randy"],
  ["terrance", "terry", "terrence"],
  ["clifford", "cliff"],
  ["herbert", "herb"],
];

const GIVEN_GROUP = new Map<string, number>();
GIVEN.forEach((g, i) => g.forEach((n) => GIVEN_GROUP.set(n, i)));
export function givenNamesCompatible(a: string, b: string): boolean {
  if (a === b) return true;
  const ga = GIVEN_GROUP.get(a);
  return ga !== undefined && ga === GIVEN_GROUP.get(b);
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length]!;
}

/** 0..1 similarity of two normalised strings. */
export function similarity(a: string, b: string): number {
  if (!a && !b) return 1;
  return 1 - levenshtein(a, b) / Math.max(a.length, b.length);
}

const NOISE = new Set(["the", "inc", "co", "company", "racing", "team", "enterprises", "motorsports", "motorsport", "speedway", "raceway", "international", "motor", "and"]);
/** Distinctive words of an organisation or venue name ("Petty Enterprises" -> ["petty"]). */
export function coreTokens(s: string): string[] {
  const t = norm(s).split(" ").filter(Boolean);
  const core = t.filter((w) => !NOISE.has(w));
  return core.length ? core : t;
}
export function tokenOverlap(a: string, b: string): number {
  const A = new Set(coreTokens(a));
  const B = new Set(coreTokens(b));
  if (!A.size || !B.size) return 0;
  let n = 0;
  for (const x of A) if (B.has(x)) n++;
  return n / Math.max(A.size, B.size);
}

/** Abbreviations used for makes in period entry lists. */
export const MAKE_ALIASES: Record<string, string> = {
  chevy: "chevrolet",
  chev: "chevrolet",
  olds: "oldsmobile",
  merc: "mercury",
  plym: "plymouth",
  pont: "pontiac",
  dodge: "dodge",
  hud: "hudson",
  lincoln: "lincoln",
  cad: "cadillac",
  buick: "buick",
  ford: "ford",
};
