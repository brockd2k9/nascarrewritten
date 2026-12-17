"use server";

import { revalidatePath } from "next/cache";
import { handleCommand } from "@/lib/admin-actions";
import { db } from "@/lib/db";
import type { ActionState } from "@/lib/validation/form";
import { DomainError } from "@/lib/validation/form";
import { analyzeBatch, approveBatch, cancelBatch, createBatch, rollbackBatch, saveDecisions, saveOptions, updateFile } from "@/import/service";
import { DEFAULT_OPTIONS, type ImportOptions, type RefDecision } from "@/import/plan";

const back = (id: string, step: string) => `/admin/import/${id}?step=${step}`;

export async function uploadImport(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return handleCommand(async (actor) => {
    const type = String(fd.get("type") ?? "auto");
    const label = String(fd.get("label") ?? "").trim() || null;
    const files = fd.getAll("files").filter((f): f is File => typeof f === "object" && "text" in f && f.size > 0);
    if (!files.length) throw new DomainError("Choose at least one CSV or JSON file.");
    const uploaded = [];
    for (const f of files) uploaded.push({ filename: f.name, type, content: await f.text() });
    const b = await createBatch(actor, { type, label, files: uploaded });
    revalidatePath("/admin/import");
    // A full-season JSON file needs no column mapping: go straight to the (read-only) dry run.
    if (b.type === "season") {
      await analyzeBatch(actor, b.id);
      return back(b.id, "resolve");
    }
    return back(b.id, "map");
  });
}

export async function saveFileSettings(batchId: string, fileId: string, _prev: ActionState, fd: FormData): Promise<ActionState> {
  return handleCommand(async () => {
    const type = String(fd.get("type") ?? "");
    const current = await db.importFile.findUnique({ where: { id: fileId } });
    if (!current) throw new DomainError("File not found.");
    if (type && type !== current.type) await updateFile(batchId, fileId, { type });
    else {
      const mapping: Record<string, string> = {};
      for (const [k, v] of fd.entries()) if (k.startsWith("col:")) mapping[k.slice(4)] = String(v);
      await updateFile(batchId, fileId, { mapping });
    }
    return back(batchId, "map");
  });
}

export async function runAnalysis(batchId: string, next: string, _prev: ActionState, fd: FormData): Promise<ActionState> {
  void fd;
  return handleCommand(async (actor) => {
    await analyzeBatch(actor, batchId);
    return back(batchId, next);
  });
}

/** Decisions from the Resolve step: "existing:<id>", "create", "name-only", "same-as:<key>", or "" (let the system decide). */
export async function saveRefDecisions(batchId: string, _prev: ActionState, fd: FormData): Promise<ActionState> {
  return handleCommand(async (actor) => {
    const refs: Record<string, RefDecision | null> = {};
    const kindOf = (key: string) => key.slice(0, key.indexOf(":"));
    for (const [k, raw] of fd.entries()) {
      if (!k.startsWith("ref:")) continue;
      const key = k.slice(4);
      const v = String(raw);
      const slug = String(fd.get(`slug:${key}`) ?? "").trim();
      if (slug) {
        refs[key] = { action: "existing", id: await idForSlug(kindOf(key), slug) };
        continue;
      }
      if (!v) refs[key] = null;
      else if (v === "create" || v === "name-only") refs[key] = { action: v };
      else if (v.startsWith("existing:")) refs[key] = { action: "existing", id: v.slice(9) };
      else if (v.startsWith("same-as:")) refs[key] = { action: "same-as", key: v.slice(8) };
    }
    await saveDecisions(batchId, { refs });
    await analyzeBatch(actor, batchId);
    return back(batchId, String(fd.get("_next") ?? "resolve"));
  });
}

async function idForSlug(kind: string, slug: string): Promise<string> {
  const s = slug.replace(/^slug:/, "");
  const hit =
    kind === "person" ? await db.person.findUnique({ where: { slug: s } })
    : kind === "team" ? await db.team.findUnique({ where: { slug: s } })
    : kind === "track" ? await db.track.findUnique({ where: { slug: s } })
    : kind === "make" ? await db.manufacturer.findUnique({ where: { slug: s } })
    : null;
  if (!hit) throw new DomainError(`No ${kind} has the URL slug "${s}".`);
  return hit.id;
}

export async function saveRaceDecisions(batchId: string, _prev: ActionState, fd: FormData): Promise<ActionState> {
  return handleCommand(async (actor) => {
    const races: Record<string, "skip" | "update" | null> = {};
    const all = String(fd.get("all") ?? "");
    for (const [k, v] of fd.entries()) {
      if (!k.startsWith("race:")) continue;
      const val = all === "skip" || all === "update" ? all : String(v);
      races[k.slice(5)] = val === "skip" || val === "update" ? val : null;
    }
    await saveDecisions(batchId, { races });
    await analyzeBatch(actor, batchId);
    return back(batchId, "review");
  });
}

export async function saveImportOptions(batchId: string, _prev: ActionState, fd: FormData): Promise<ActionState> {
  return handleCommand(async (actor) => {
    const pick = <T extends string>(name: string, values: readonly T[], d: T) => {
      const v = String(fd.get(name) ?? "");
      return (values as readonly string[]).includes(v) ? (v as T) : d;
    };
    const options: ImportOptions = {
      results: pick("results", ["publish", "draft"] as const, DEFAULT_OPTIONS.results),
      content: pick("content", ["publish", "draft"] as const, DEFAULT_OPTIONS.content),
      defaultCanon: pick("defaultCanon", ["UNREVIEWED", "HISTORICAL", "ALTERED", "INVENTED"] as const, DEFAULT_OPTIONS.defaultCanon),
      skipRejectedRows: fd.get("skipRejectedRows") === "on",
    };
    await saveOptions(batchId, options);
    await analyzeBatch(actor, batchId);
    return back(batchId, "review");
  });
}

export async function approveImport(batchId: string, _prev: ActionState, fd: FormData): Promise<ActionState> {
  return handleCommand(async (actor) => {
    await approveBatch(actor, batchId, { reason: String(fd.get("reason") ?? "").trim() || null, confirm: fd.get("confirm") === "on" });
    revalidatePath("/", "layout");
    return back(batchId, "done");
  });
}

export async function cancelImport(batchId: string): Promise<ActionState> {
  return handleCommand(async () => {
    await cancelBatch(batchId);
    return "/admin/import";
  });
}

export async function rollbackImport(batchId: string, _prev: ActionState, fd: FormData): Promise<ActionState> {
  return handleCommand(async (actor) => {
    await rollbackBatch(actor, batchId, String(fd.get("reason") ?? ""));
    revalidatePath("/", "layout");
    return back(batchId, "done");
  });
}
