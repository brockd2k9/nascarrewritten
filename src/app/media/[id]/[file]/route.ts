import { getSessionUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { getUniverse } from "@/lib/universe";
import { storage } from "@/media/storage";

/**
 * Serves a stored image. The file name after the id is cosmetic (it carries
 * the slug for readable URLs); the id decides. Images marked private, or
 * dated after the universe's present, are served only to a signed-in admin.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; file: string }> }) {
  const { id } = await params;
  const media = await db.mediaAsset.findUnique({ where: { id }, select: { storageKey: true, mimeType: true, isPublic: true, year: true, sha256: true } });
  if (!media) return new Response("Not found", { status: 404 });
  const u = await getUniverse();
  const isPublic = media.isPublic && (media.year == null || media.year <= u.currentYear);
  if (!isPublic && !(await getSessionUser())) return new Response("Not found", { status: 404 });
  const bytes = await storage.get(media.storageKey);
  if (!bytes) return new Response("File missing from storage", { status: 410 });
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": media.mimeType,
      "Content-Length": String(bytes.byteLength),
      ETag: `"${media.sha256}"`,
      "Cache-Control": isPublic ? "public, max-age=3600" : "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
