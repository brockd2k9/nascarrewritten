"use server";

import { z } from "zod";
import { deleteMedia, linkMedia, setDefaultArticleMedia, unlinkMedia, updateMedia, uploadMedia } from "@/domain/media";
import { resolveRef } from "@/editorial/refs";
import { handleCommand, handleForm } from "@/lib/admin-actions";
import { checkbox, DomainError, enumField, optDate, optText, optYear, reqText, slugField, type ActionState } from "@/lib/validation/form";

const KINDS = ["DRIVER_PORTRAIT", "RACE_PHOTO", "VICTORY_LANE", "TRACK_PHOTO", "TEAM_PHOTO", "ADVERTISEMENT", "EDITORIAL", "DOCUMENT", "OTHER"] as const;

const metaSchema = z.object({
  title: reqText(200),
  slug: slugField(),
  kind: enumField(KINDS),
  caption: optText(1000),
  description: optText(4000),
  year: optYear(),
  date: optDate(),
  photographer: optText(200),
  source: optText(300),
  rights: optText(300),
  notes: optText(2000),
  isPublic: checkbox(),
  featured: checkbox(),
});

export async function uploadMediaAction(_p: ActionState, fd: FormData) {
  return handleForm(fd, metaSchema, async (d, actor) => {
    const file = fd.get("file");
    if (!(file instanceof File) || file.size === 0) throw new DomainError("Choose an image file.", { file: ["Required"] });
    const row = await uploadMedia(actor, { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }, d);
    return `/admin/media/${row.id}?saved=1`;
  });
}

export async function updateMediaAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, metaSchema, async (d, actor) => {
    await updateMedia(actor, id, d);
    return `/admin/media/${id}?saved=1`;
  });
}

export async function deleteMediaAction(id: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await deleteMedia(actor, id);
    return "/admin/media";
  });
}

const placeSchema = z.object({ ref: reqText(200), role: z.enum(["PRIMARY", "GALLERY", "ARTICLE"]).default("GALLERY"), caption: optText(1000) });
export async function placeMediaAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, placeSchema, async (d, actor) => {
    const r = await resolveRef(d.ref);
    await linkMedia(actor, id, { [r.field]: r.id }, { role: d.role, caption: d.caption });
    return `/admin/media/${id}?saved=1`;
  });
}

export async function unplaceMediaAction(id: string, linkId: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await unlinkMedia(actor, linkId);
    return `/admin/media/${id}`;
  });
}

/** Make this image the picture articles show when nothing better is set (null: back to the built-in graphic). */
export async function setDefaultArticleMediaAction(id: string | null, back: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await setDefaultArticleMedia(actor, id);
    return `${back}?saved=1`;
  });
}
