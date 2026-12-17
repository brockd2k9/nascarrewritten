/** Pure helpers for presenting media. Credits are built only from what was entered. */

export const MIME_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
};

export function mediaUrl(m: { id: string; slug: string; mimeType: string }): string {
  return `/media/${m.id}/${m.slug}.${MIME_EXT[m.mimeType] ?? "bin"}`;
}

/**
 * The credit line: photographer, source and rights exactly as recorded.
 * Returns null when nothing is recorded — callers show "Photographer unknown"
 * rather than guessing.
 */
export function photoCredit(m: { photographer: string | null; source: string | null; rights: string | null }): string | null {
  const parts = [m.photographer ? `Photo: ${m.photographer}` : null, m.source, m.rights].filter((x): x is string => !!x && !!x.trim());
  return parts.length ? parts.join(" · ") : null;
}

export const UNKNOWN_CREDIT = "Photographer unknown";
