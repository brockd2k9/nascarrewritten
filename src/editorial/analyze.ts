import "server-only";
import type { Db, Tx } from "@/lib/db";
import { universeFromDate, DEFAULT_UNIVERSE_DATE, type Universe } from "@/lib/universe";
import { checkContent, type CheckResult } from "./factcheck";
import { loadFactContext, type DocInput, type SharedFacts } from "./fact-context";
import { resolveTokens } from "./token-resolve";
import type { ResolvedToken } from "./tokens";

type Client = Db | Tx;

export interface FactSnapshot {
  at: string;
  facts: CheckResult["facts"];
  deps: string[];
}

export interface Analysis {
  check: CheckResult;
  tokens: Map<string, ResolvedToken>;
  snapshot: FactSnapshot;
}

/** The universe clock, read through any client (works inside a transaction). */
export async function universeOf(client: Client): Promise<Universe> {
  const row = await client.universeSetting.findUnique({ where: { id: 1 } });
  return row ? universeFromDate(row.currentDate, row.siteTitle, row.tagline) : universeFromDate(DEFAULT_UNIVERSE_DATE);
}

/** Resolve tokens, load the facts and check the text: one call for drafts, publishing and staleness. */
/** `shared`: lookups loaded once for a batch of documents (loadSharedFacts). */
export async function analyzeDocument(client: Client, doc: DocInput, u?: Universe, shared?: SharedFacts): Promise<Analysis> {
  const uni = u ?? (await universeOf(client));
  const texts = [doc.title, doc.subtitle ?? "", ...Object.values(doc.sections)];
  const tokens = await resolveTokens(client, uni, texts);
  const { ctx, deps } = await loadFactContext(client, uni, doc, shared);
  for (const r of tokens.values()) for (const d of r.deps) deps.add(d);
  const check = checkContent({ kind: doc.kind, title: doc.title, subtitle: doc.subtitle, sections: doc.sections, tokens }, ctx);
  return { check, tokens, snapshot: { at: new Date().toISOString(), facts: check.facts, deps: [...deps].sort() } };
}

/** Facts whose values differ between two snapshots. */
export function diffFacts(before: FactSnapshot["facts"], after: FactSnapshot["facts"]) {
  const out: { key: string; label: string; before: string | number | null; after: string | number | null }[] = [];
  for (const [k, b] of Object.entries(before)) {
    const a = after[k];
    const av = a ? a.value : null;
    if (JSON.stringify(b.value ?? null) !== JSON.stringify(av ?? null)) out.push({ key: k, label: b.label, before: b.value ?? null, after: av ?? null });
  }
  return out;
}

/** The stored check result, compact enough for JSON columns. */
export function checksJson(c: CheckResult) {
  return { at: new Date().toISOString(), errors: c.errors, warnings: c.warnings, issues: c.issues };
}
