/**
 * Fact sheet types and rendering (pure). A fact sheet is the only source a
 * drafter may use: see facts.ts for how it is built.
 */
export interface Fact {
  label: string;
  value: string;
  /** A live token that renders this value, when one exists. */
  token?: string;
}
export interface FactGroup {
  heading: string;
  facts: Fact[];
}
export interface FactSheet {
  kind: string;
  subject: string;
  /** ISO date the facts are as of (the dateline for articles). */
  asOf: string;
  groups: FactGroup[];
  /** What the archive does not hold; drafts must acknowledge, never fill, these. */
  gaps: string[];
}

export function renderFactSheet(sheet: FactSheet): string {
  const out: string[] = [`FACTS AS OF ${sheet.asOf}`];
  for (const g of sheet.groups) {
    if (!g.facts.length) continue;
    out.push("", `## ${g.heading}`);
    for (const f of g.facts) out.push(`- ${f.label}: ${f.value}${f.token ? `   [token: ${f.token}]` : ""}`);
  }
  out.push("", "## NOT IN THE ARCHIVE (unknown — do not invent)");
  if (sheet.gaps.length) for (const g of sheet.gaps) out.push(`- ${g}`);
  else out.push("- (no specific gaps noted)");
  return out.join("\n");
}

export function factCount(sheet: FactSheet) {
  return sheet.groups.reduce((n, g) => n + g.facts.length, 0);
}
