import "server-only";
import { createHash } from "node:crypto";
import { DomainError } from "@/lib/validation/form";
import { fromDateInput } from "@/lib/dates";
import { MIME_EXT } from "@/editorial/media-format";
import { sniffImage } from "@/media/image";
import { storage } from "@/media/storage";
import { audited, type Actor } from "./audit";
import { resolveSlug } from "./crud";

export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

export interface MediaMeta {
  title: string;
  slug?: string | null;
  description?: string | null;
  caption?: string | null;
  kind?: string;
  year?: number | null;
  date?: string | null;
  photographer?: string | null;
  source?: string | null;
  rights?: string | null;
  notes?: string | null;
  isPublic?: boolean;
  featured?: boolean;
}

function metaData(m: MediaMeta) {
  const date = m.date ? fromDateInput(m.date) : null;
  return {
    title: m.title,
    description: m.description ?? null,
    caption: m.caption ?? null,
    kind: (m.kind ?? "OTHER") as never,
    year: m.year ?? (date ? date.getUTCFullYear() : null),
    date,
    datePrecision: (date ? "DAY" : m.year ? "YEAR" : "UNKNOWN") as never,
    // Credits are stored exactly as entered — blank stays blank (unknown).
    photographer: m.photographer?.trim() || null,
    source: m.source?.trim() || null,
    rights: m.rights?.trim() || null,
    notes: m.notes ?? null,
    isPublic: m.isPublic ?? true,
    featured: m.featured ?? false,
  };
}

/** Store an uploaded image. The bytes decide the type; identical files are stored once. */
export async function uploadMedia(actor: Actor, file: { name: string; bytes: Uint8Array }, meta: MediaMeta) {
  if (file.bytes.length === 0) throw new DomainError("The file is empty.");
  if (file.bytes.length > MAX_IMAGE_BYTES) throw new DomainError(`Images can be at most ${MAX_IMAGE_BYTES / 1024 / 1024} MB.`);
  const info = sniffImage(file.bytes);
  if (!info) throw new DomainError("This file is not a JPEG, PNG, GIF or WebP image.");
  if (meta.year && (meta.year < 1900 || meta.year > 2100)) throw new DomainError("The year looks wrong.", { year: ["Use a four-digit year"] });
  const sha256 = createHash("sha256").update(file.bytes).digest("hex");
  const dup = await (await import("@/lib/db")).db.mediaAsset.findUnique({ where: { sha256 }, select: { title: true, slug: true } });
  if (dup) throw new DomainError(`This image is already in the library as "${dup.title}" (${dup.slug}).`);
  const storageKey = `${sha256.slice(0, 2)}/${sha256}.${MIME_EXT[info.mime]}`;
  await storage.put(storageKey, file.bytes);
  try {
    return await audited(actor, `Uploaded image: ${meta.title}`, async (tx, log) => {
      const slug = await resolveSlug(tx, "mediaAsset", meta.slug ?? null, meta.title);
      const row = await tx.mediaAsset.create({
        data: { ...metaData(meta), slug, originalFilename: file.name.slice(0, 200), mimeType: info.mime, bytes: file.bytes.length, width: info.width, height: info.height, sha256, storageKey, uploadedById: actor.id },
      });
      await log.created("MediaAsset", row);
      return row;
    });
  } catch (e) {
    await storage.remove(storageKey);
    throw e;
  }
}

export async function updateMedia(actor: Actor, id: string, meta: MediaMeta) {
  return audited(actor, `Updated image: ${meta.title}`, async (tx, log) => {
    const before = await tx.mediaAsset.findUniqueOrThrow({ where: { id } });
    const slug = meta.slug && meta.slug !== before.slug ? await resolveSlug(tx, "mediaAsset", meta.slug, meta.title, id) : before.slug;
    if (slug !== before.slug && (await usedInText(tx, before.slug)).length) throw new DomainError("This image is placed in text with {{photo media:" + before.slug + "}}; its slug cannot change.");
    const after = await tx.mediaAsset.update({ where: { id }, data: { ...metaData(meta), slug } });
    await log.updated("MediaAsset", before, after);
    return after;
  });
}

/** Revisions (drafts or published) that place an image with a photo token. */
async function usedInText(tx: Parameters<Parameters<typeof audited>[2]>[0], slug: string) {
  return tx.contentRevision.findMany({
    where: { body: { contains: `media:${slug}` }, status: { in: ["DRAFT", "PENDING_REVIEW", "PUBLISHED"] } },
    select: { document: { select: { title: true } } },
  });
}

export async function deleteMedia(actor: Actor, id: string) {
  const row = await audited(actor, "Deleted image", async (tx, log) => {
    const before = await tx.mediaAsset.findUniqueOrThrow({ where: { id }, include: { links: true } });
    const used = await usedInText(tx, before.slug);
    if (used.length) throw new DomainError(`This image is placed in the text of: ${[...new Set(used.map((u) => u.document.title))].join(", ")}. Remove it there first.`);
    const { links, ...plain } = before;
    for (const l of links) await log.deleted("MediaLink", l);
    await tx.mediaAsset.delete({ where: { id } });
    await log.deleted("MediaAsset", plain);
    return plain;
  });
  // Bytes go only after the record is gone (the change history keeps the metadata).
  await storage.remove(row.storageKey);
}

export type LinkTarget = { documentId?: string; personId?: string; teamId?: string; trackId?: string; manufacturerId?: string; raceId?: string; seasonId?: string };

/** Place an image on a page (gallery or primary portrait/photo). One image can be used anywhere. */
export type MediaRoleInput = "PRIMARY" | "GALLERY" | "ARTICLE";

/** An article picture belongs on a driver's page only. */
function checkArticleRole(role: MediaRoleInput | undefined, target: { personId?: string | null }) {
  if (role === "ARTICLE" && !target.personId) throw new DomainError("An article picture can only be set on a driver (driver:slug).");
}

export async function linkMedia(actor: Actor, mediaId: string, target: LinkTarget, opts: { role?: MediaRoleInput; caption?: string | null } = {}) {
  const keys = Object.entries(target).filter(([, v]) => v);
  if (keys.length !== 1) throw new DomainError("Choose exactly one page to place the image on.");
  checkArticleRole(opts.role, target);
  return audited(actor, opts.role === "ARTICLE" ? "Set a driver's article picture" : "Placed image", async (tx, log) => {
    const where = { mediaId, ...target };
    if (await tx.mediaLink.findFirst({ where })) throw new DomainError("The image is already on that page. Change how it is used there instead.");
    // A page has at most one primary image, and a driver one article picture.
    if (opts.role === "PRIMARY" || opts.role === "ARTICLE") {
      const prev = await tx.mediaLink.findFirst({ where: { ...target, role: opts.role } });
      if (prev) {
        const after = await tx.mediaLink.update({ where: { id: prev.id }, data: { role: "GALLERY" } });
        await log.updated("MediaLink", prev, after);
      }
    }
    const max = await tx.mediaLink.aggregate({ where: target, _max: { sortOrder: true } });
    const row = await tx.mediaLink.create({ data: { ...where, role: opts.role ?? "GALLERY", caption: opts.caption?.trim() || null, sortOrder: (max._max.sortOrder ?? 0) + 1 } });
    await log.created("MediaLink", row);
    return row;
  });
}

export async function updateMediaLink(actor: Actor, linkId: string, data: { role?: MediaRoleInput; caption?: string | null; move?: -1 | 1 }) {
  return audited(actor, "Updated image placement", async (tx, log) => {
    const before = await tx.mediaLink.findUniqueOrThrow({ where: { id: linkId } });
    const scope = { documentId: before.documentId, personId: before.personId, teamId: before.teamId, trackId: before.trackId, manufacturerId: before.manufacturerId, raceId: before.raceId, seasonId: before.seasonId };
    checkArticleRole(data.role, before);
    if (data.role === "PRIMARY" || data.role === "ARTICLE") {
      const prev = await tx.mediaLink.findFirst({ where: { ...scope, role: data.role, NOT: { id: linkId } } });
      if (prev) await log.updated("MediaLink", prev, await tx.mediaLink.update({ where: { id: prev.id }, data: { role: "GALLERY" } }));
    }
    if (data.move) {
      const siblings = await tx.mediaLink.findMany({ where: scope, orderBy: [{ sortOrder: "asc" }, { id: "asc" }] });
      const i = siblings.findIndex((s) => s.id === linkId);
      const j = i + data.move;
      if (j >= 0 && j < siblings.length) {
        const order = siblings.map((s) => s.id);
        [order[i], order[j]] = [order[j]!, order[i]!];
        for (const [k, id] of order.entries()) {
          const s = siblings.find((x) => x.id === id)!;
          if (s.sortOrder !== k + 1 && s.id !== linkId) await log.updated("MediaLink", s, await tx.mediaLink.update({ where: { id }, data: { sortOrder: k + 1 } }));
        }
        const after = await tx.mediaLink.update({ where: { id: linkId }, data: { sortOrder: order.indexOf(linkId) + 1 } });
        await log.updated("MediaLink", before, after);
        return after;
      }
    }
    const after = await tx.mediaLink.update({
      where: { id: linkId },
      data: { ...(data.role ? { role: data.role } : {}), ...(data.caption !== undefined ? { caption: data.caption?.trim() || null } : {}) },
    });
    await log.updated("MediaLink", before, after);
    return after;
  });
}

export async function unlinkMedia(actor: Actor, linkId: string) {
  return audited(actor, "Removed image from page", async (tx, log) => {
    const before = await tx.mediaLink.findUniqueOrThrow({ where: { id: linkId } });
    await tx.mediaLink.delete({ where: { id: linkId } });
    await log.deleted("MediaLink", before);
  });
}

/**
 * The picture an article shows when it has no photo of its own and its driver
 * has no article picture. null goes back to the built-in default graphic.
 */
export async function setDefaultArticleMedia(actor: Actor, mediaId: string | null) {
  return audited(actor, mediaId ? "Set the default article picture" : "Cleared the default article picture", async (tx, log) => {
    if (mediaId) {
      const m = await tx.mediaAsset.findUniqueOrThrow({ where: { id: mediaId }, select: { isPublic: true } });
      if (!m.isPublic) throw new DomainError("This image is not public. Make it public first: the default picture is shown on the public site.");
    }
    const before = await tx.universeSetting.findUnique({ where: { id: 1 } });
    if (!before) throw new DomainError("Set the universe date first (Universe settings).");
    if (before.defaultArticleMediaId === mediaId) throw new DomainError(mediaId ? "This is already the default article picture." : "No default article picture is set.");
    const after = await tx.universeSetting.update({ where: { id: 1 }, data: { defaultArticleMediaId: mediaId } });
    await log.updated("UniverseSetting", before, after);
    return after;
  });
}

/** The four kinds of page that have a profile picture (a driver's portrait, a team's or manufacturer's logo, a track's picture). */
export type ProfileTarget = { personId: string } | { teamId: string } | { trackId: string } | { manufacturerId: string };

/**
 * Upload an image and make it the page's profile picture (its PRIMARY image;
 * the previous one stays on the page as a gallery photo). An image already in
 * the library is reused instead of being stored twice. Credits are stored as
 * entered; blank stays blank.
 */
export async function setProfilePicture(actor: Actor, target: ProfileTarget, file: { name: string; bytes: Uint8Array }, meta: MediaMeta) {
  const { db } = await import("@/lib/db");
  if (file.bytes.length === 0) throw new DomainError("Choose an image file.", { file: ["Required"] });
  const sha256 = createHash("sha256").update(file.bytes).digest("hex");
  const existing = await db.mediaAsset.findUnique({ where: { sha256 }, select: { id: true } });
  const mediaId = existing?.id ?? (await uploadMedia(actor, file, meta)).id;
  const link = await db.mediaLink.findFirst({ where: { mediaId, ...target } });
  if (link) {
    if (link.role !== "PRIMARY") await updateMediaLink(actor, link.id, { role: "PRIMARY" });
    return link;
  }
  return linkMedia(actor, mediaId, target, { role: "PRIMARY" });
}
