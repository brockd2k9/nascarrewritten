import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { DomainError } from "@/lib/validation/form";
import { analyzeDocument, checksJson, universeOf } from "@/editorial/analyze";
import { buildFactSheet } from "@/editorial/ai/facts";
import { answerSchema, buildSystemPrompt, buildUserPrompt, parseDraft, type ParsedDraft } from "@/editorial/ai/prompt";
import { getProvider, ProviderError } from "@/editorial/ai/provider";
import { factCount, renderFactSheet } from "@/editorial/ai/sheet";
import { templateDraft } from "@/editorial/ai/template";
import { composeBody } from "@/editorial/sections";
import { toDocInput } from "@/editorial/stale";
import { audited, type Actor } from "./audit";

/**
 * Generate a draft for a document, from the archive only.
 *
 *  - mode "template": a deterministic scaffold built from the fact sheet.
 *  - mode "ai": the configured model writes from the same fact sheet.
 *
 * Either way the result is fact-checked and saved as a new AI-assisted
 * DRAFT revision; any draft already open is kept in the revision history
 * (superseded, restorable). Nothing is published: publishing an AI-assisted
 * draft requires an administrator to confirm they reviewed it, and the fact
 * check must pass.
 */
export async function generateDraft(actor: Actor, documentId: string, opts: { mode: "template" | "ai"; brief?: string | null }) {
  const doc = await db.contentDocument.findUnique({ where: { id: documentId }, include: { relations: true } });
  if (!doc) throw new DomainError("Document not found.");
  const u = await universeOf(db);
  const sheet = await buildFactSheet(db, u, {
    kind: doc.kind,
    title: doc.title,
    date: doc.inUniverseDate,
    personId: doc.personId,
    raceId: doc.raceId,
    seasonId: doc.seasonId,
    teamId: doc.teamId,
    trackId: doc.trackId,
    manufacturerId: doc.manufacturerId,
    relations: doc.relations,
  });
  if (!factCount(sheet)) throw new DomainError(`There are no facts in the archive to draft from. ${sheet.gaps.join(" ")}`.trim());

  const scaffold = templateDraft(doc.kind, sheet);
  let draft: ParsedDraft = scaffold;
  let provider = "template";
  let model: string | null = null;
  let usage: unknown = null;
  if (opts.mode === "ai") {
    const p = (() => {
      try {
        return getProvider();
      } catch (e) {
        throw new DomainError(e instanceof Error ? e.message : "AI drafting is not configured.");
      }
    })();
    const presentDate = u.currentDate.toISOString().slice(0, 10);
    try {
      const res = await p.generate({
        system: buildSystemPrompt(),
        user: buildUserPrompt({ kind: doc.kind, title: doc.title, sheet, brief: opts.brief, presentDate }),
        schema: answerSchema(doc.kind),
        fallback: scaffold,
      });
      draft = parseDraft(doc.kind, res.text);
      provider = p.name;
      model = res.model;
      usage = res.usage ?? null;
    } catch (e) {
      if (e instanceof ProviderError || e instanceof Error) throw new DomainError(e.message);
      throw e;
    }
  }

  const body = composeBody(doc.kind, draft.sections);
  const analysis = await analyzeDocument(db, toDocInput(doc, { body, sections: draft.sections }), u);
  const aiContext = {
    mode: opts.mode,
    provider,
    model,
    brief: opts.brief ?? null,
    generatedAt: new Date().toISOString(),
    asOf: sheet.asOf,
    factSheet: renderFactSheet(sheet),
    gaps: sheet.gaps,
    limitations: draft.limitations,
    usage,
    check: { errors: analysis.check.errors, warnings: analysis.check.warnings },
  } as Prisma.InputJsonValue;

  return audited(actor, opts.mode === "ai" ? "Generated AI draft" : "Generated template draft", async (tx, log) => {
    const open = await tx.contentRevision.findMany({ where: { documentId, status: { in: ["DRAFT", "PENDING_REVIEW"] } } });
    for (const r of open) {
      // An AI draft nobody approved cannot be marked superseded (database rule).
      const after = await tx.contentRevision.update({ where: { id: r.id }, data: { status: r.origin === "AI_ASSISTED" && !r.approvedAt ? "REJECTED" : "SUPERSEDED" } });
      await log.updated("ContentRevision", r, after);
    }
    const row = await tx.contentRevision.create({
      data: {
        documentId,
        body,
        summary: opts.mode === "ai" ? `AI draft (${model ?? provider})` : "Template draft from the archive",
        sections: draft.sections,
        checks: checksJson(analysis.check) as unknown as Prisma.InputJsonValue,
        origin: "AI_ASSISTED",
        status: "DRAFT",
        authorId: actor.id,
        aiContext,
      },
    });
    await log.created("ContentRevision", row);
    await tx.contentDocument.update({ where: { id: documentId }, data: { updatedAt: new Date() } });
    return { revision: row, check: analysis.check, limitations: draft.limitations };
  });
}
