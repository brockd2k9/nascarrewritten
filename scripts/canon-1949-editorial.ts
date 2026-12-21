/**
 * Load the 1949 editorial drafts (docs/canon/1949/editorial/*.md) into the
 * archive as UNPUBLISHED drafts, through the content services (every step an
 * audited change set), and print the fact checker's result for each.
 *
 *   npx tsx --conditions=react-server scripts/canon-1949-editorial.ts            # check only
 *   npx tsx --conditions=react-server scripts/canon-1949-editorial.ts --commit   # save drafts
 *
 * Nothing is published: publishing is the administrator's review step in the
 * editorial desk. Re-running updates the open draft of each document.
 *
 * File format: front matter (kind, target, title, subtitle, date, category,
 * tags, relations), then `<!-- section: key -->` blocks. Everything after
 * `<!-- review -->` is review material (sources, narrative flags) and is
 * never loaded.
 */
import "dotenv/config";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { db } from "@/lib/db";
import { resolveRef } from "@/editorial/refs";
import { CONTENT_TARGET, createDocument, saveDraft, setRelations, updateDocumentMeta, type RelationInput } from "@/domain/content";
import type { ContentKind } from "@/generated/prisma/enums";

const DIR = "docs/canon/1949/editorial";
const commit = process.argv.includes("--commit");

interface Draft {
  file: string;
  kind: ContentKind;
  target: string | null;
  title: string;
  subtitle: string | null;
  date: string | null;
  category: string | null;
  tags: string[];
  relations: string[];
  sections: Record<string, string>;
}

export function parseDraft(file: string, text: string): Draft {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
  if (!m) throw new Error(`${file}: no front matter`);
  const meta: Record<string, string> = {};
  for (const line of m[1]!.split("\n")) {
    const i = line.indexOf(":");
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  const content = m[2]!.split("<!-- review -->")[0]!;
  const sections: Record<string, string> = {};
  for (const s of content.split(/<!-- section: ([a-zA-Z]+) -->/).slice(1).reduce<[string, string][]>((acc, v, i, arr) => (i % 2 === 0 ? [...acc, [v, arr[i + 1] ?? ""]] : acc), [])) {
    sections[s[0]] = s[1].trim();
  }
  const list = (v?: string) => (v ? v.split(",").map((x) => x.trim()).filter(Boolean) : []);
  return {
    file,
    kind: meta.kind as ContentKind,
    target: meta.target || null,
    title: meta.title!,
    subtitle: meta.subtitle || null,
    date: meta.date || null,
    category: meta.category || null,
    tags: list(meta.tags),
    relations: list(meta.relations),
    sections,
  };
}

async function main() {
  const admin = await db.adminUser.findFirst({ where: { role: "ADMIN", isActive: true }, orderBy: { createdAt: "asc" } });
  if (!admin) throw new Error("No active administrator account.");
  const actor = { id: admin.id };

  const drafts = readdirSync(DIR)
    .filter((f) => f.endsWith(".md") && f !== "README.md")
    .sort()
    .map((f) => parseDraft(f, readFileSync(join(DIR, f), "utf8")));

  // Resolve every reference first; nothing is written if one fails.
  const refs = new Map<string, Awaited<ReturnType<typeof resolveRef>>>();
  const bad: string[] = [];
  for (const d of drafts) for (const r of [...(d.target ? [d.target] : []), ...d.relations]) if (!refs.has(r)) await resolveRef(r).then((x) => refs.set(r, x), (e) => bad.push(`${d.file}: ${r}: ${e.message}`));
  if (bad.length) throw new Error(`Unresolvable references:\n${bad.join("\n")}`);
  console.log(`${drafts.length} drafts; all ${refs.size} references resolve.${commit ? "" : " Check only (fact check runs on the saved draft; use --commit)."}`);
  if (!commit) return;

  let errors = 0;
  for (const d of drafts) {
    const targetField = CONTENT_TARGET[d.kind];
    const targetId = d.target ? refs.get(d.target)!.id : null;
    let doc =
      targetField && targetId
        ? await db.contentDocument.findFirst({ where: { kind: d.kind, [targetField]: targetId } })
        : await db.contentDocument.findFirst({ where: { kind: d.kind, title: d.title } });
    if (!doc) doc = await createDocument(actor, { kind: d.kind, title: d.title, slug: null, inUniverseDate: d.date, targetId });
    if (doc.publishedRevisionId) throw new Error(`${d.file}: "${d.title}" is already published; this script only writes drafts.`);
    await updateDocumentMeta(actor, doc.id, { title: d.title, slug: doc.slug, inUniverseDate: d.date, subtitle: d.subtitle, category: d.category, tags: d.tags });
    const rels: RelationInput[] = d.relations.map((r) => ({ [refs.get(r)!.field]: refs.get(r)!.id }) as RelationInput).filter((r) => !("documentId" in r));
    await setRelations(actor, doc.id, rels);
    const rev = await saveDraft(actor, doc.id, { body: "", summary: null, sections: d.sections });
    const checks = rev.checks as { errors: number; warnings: number; issues: { level: string; code: string; message: string }[] };
    errors += checks.errors;
    console.log(`\n${d.file} — ${d.title}: ${checks.errors} errors, ${checks.warnings} warnings (draft ${rev.id}, ${rev.status})`);
    for (const i of checks.issues.filter((x) => x.level !== "info")) console.log(`  ${i.level.toUpperCase()} ${i.code}: ${i.message}`);
  }
  console.log(`\nSaved as drafts; nothing published. Fact-check errors in total: ${errors}.`);
}

if (process.argv[1]?.endsWith("canon-1949-editorial.ts")) {
  main()
    .catch((e) => {
      console.error(e instanceof Error ? e.message : e);
      process.exitCode = 1;
    })
    .finally(() => db.$disconnect());
}
