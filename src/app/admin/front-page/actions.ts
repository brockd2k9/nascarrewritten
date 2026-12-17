"use server";

import { z } from "zod";
import { createFeatureSlot, deleteFeatureSlot, FEATURE_KINDS, type FeatureSlotInput } from "@/domain/timeline";
import { resolveRef } from "@/editorial/refs";
import { handleCommand, handleForm } from "@/lib/admin-actions";
import { db } from "@/lib/db";
import { DomainError, enumField, optText, type ActionState } from "@/lib/validation/form";

const schema = z.object({ kind: enumField(FEATURE_KINDS), headline: optText(200), blurb: optText(600), ref: optText(200), media: optText(200) });

export async function createFeatureAction(_p: ActionState, fd: FormData) {
  return handleForm(fd, schema, async (d, actor) => {
    const input: FeatureSlotInput = { kind: d.kind, headline: d.headline, blurb: d.blurb, documentId: null, personId: null, raceId: null, seasonId: null, mediaId: null, teamId: null, trackId: null };
    if (d.ref) {
      const r = await resolveRef(d.ref);
      if (r.field === "manufacturerId") throw new DomainError("Feature a story, driver, race, season, team or track.");
      input[r.field] = r.id;
    }
    if (d.media) {
      const m = await db.mediaAsset.findUnique({ where: { slug: d.media.replace(/^media:/, "") }, select: { id: true, isPublic: true } });
      if (!m) throw new DomainError("No image with that slug.", { media: ["Not found"] });
      if (!m.isPublic) throw new DomainError("That image is private.", { media: ["Private"] });
      input.mediaId = m.id;
    }
    await createFeatureSlot(actor, input);
    return "/admin/front-page?saved=1";
  });
}

export async function deleteFeatureAction(id: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await deleteFeatureSlot(actor, id);
    return "/admin/front-page";
  });
}
