import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { deflateSync } from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";
import { generateDraft } from "@/domain/ai-draft";
import { createDocument, markReviewed, publishRevision, restoreRevisionAsDraft, saveDraft, setRelations, unpublishDocument, updateDocumentMeta } from "@/domain/content";
import { deleteMedia, linkMedia, setDefaultArticleMedia, setProfilePicture, unlinkMedia, uploadMedia } from "@/domain/media";
import { publishResults, unpublishResults } from "@/domain/results";
import { createTimelineEvent, eventFromDivergence, type TimelineEventInput } from "@/domain/timeline";
import { approveBatch, analyzeBatch, createBatch } from "@/import/service";
import { db } from "@/lib/db";
import { articleBySlug, listArticles, photosFor, profilePictures, publishedDocument } from "@/lib/queries/editorial";
import { resetDatabase } from "@/test/db-helpers";
import { universeOf } from "./analyze";
import { loadTimeline } from "./timeline";

process.env.MEDIA_DIR = mkdtempSync(path.join(tmpdir(), "nr-media-"));

const SEASON = readFileSync("e2e/fixtures/import/test-season-1987.json", "utf8");
let actor: { id: string };
const ids: Record<string, string> = {};


/** A real (tiny) PNG: signature, IHDR, IDAT, IEND. */
function png(w: number, h: number, seed = 0) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Buffer) => {
    let c = 0xffffffff;
    for (const x of b) c = crcTable[(c ^ x) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 0;
  const raw = Buffer.alloc((w + 1) * h, seed);
  for (let y = 0; y < h; y++) raw[y * (w + 1)] = 0;
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
}

/** The import may already have created the document for a record: reuse it. */
async function docFor(kind: "BIOGRAPHY" | "RACE_RECAP" | "SEASON_SUMMARY" | "TEAM_HISTORY" | "TRACK_HISTORY", field: string, targetId: string, title: string) {
  const existing = await db.contentDocument.findFirst({ where: { kind, [field]: targetId } });
  return existing ?? createDocument(actor, { kind, title, slug: null, inUniverseDate: null, targetId });
}

async function draftAndPublish(docId: string, sections: Record<string, string>, confirmAiReview = false) {
  const rev = await saveDraft(actor, docId, { body: "", summary: null, sections });
  return publishRevision(actor, rev.id, { confirmAiReview });
}

const tl = (over: Partial<TimelineEventInput>): TimelineEventInput => ({
  year: 1987, date: null, category: "HISTORICAL_DEVELOPMENT", title: "Event", description: null, importance: 2, isPublic: true,
  personId: null, person2Id: null, teamId: null, trackId: null, manufacturerId: null, raceId: null, seasonId: null, documentId: null, ...over,
});

beforeAll(async () => {
  actor = await resetDatabase();
  const b = await createBatch(actor, { type: "season", files: [{ filename: "s.json", content: SEASON, type: "season" }] });
  await analyzeBatch(actor, b.id);
  await approveBatch(actor, b.id, { reason: null, confirm: true });
  const person = (first: string) => db.person.findFirstOrThrow({ where: { firstName: first } });
  ids.alton = (await person("Alton")).id;
  ids.dewey = (await person("Dewey")).id;
  ids.altonSlug = (await person("Alton")).slug;
  ids.brisco200 = (await db.race.findFirstOrThrow({ where: { name: "Brisco 200" } })).id;
  ids.season = (await db.season.findFirstOrThrow({ where: { year: 1987 } })).id;
  ids.team = (await db.team.findFirstOrThrow({ where: { name: "Brisco Brothers Racing" } })).id;
  ids.track = (await db.track.findFirstOrThrow({ where: { name: "Pinecrest Speedway" } })).id;
});

describe("driver biographies", () => {
  it("publishes a sectioned biography whose statistics are live tokens", async () => {
    const doc = await docFor("BIOGRAPHY", "personId", ids.alton!, "Alton Brisco");
    ids.bio = doc.id;
    await draftAndPublish(doc.id, {
      summary: `{{name driver:${ids.altonSlug}}} was the 1987 champion.`,
      highlights: `He won {{wins driver:${ids.altonSlug}}} race in {{starts driver:${ids.altonSlug}}} starts.`,
      sources: "Statistics from the official results.",
    });
    const u = await universeOf(db);
    const r = await publishedDocument(u, { id: doc.id });
    expect(r).not.toBeNull();
    expect(r!.sections.map((s) => s.key)).toEqual(["summary", "highlights", "sources"]);
    expect(r!.body).toContain("He won 1 race in 3 starts.");
    expect(r!.body).toContain(`[Alton Brisco](/drivers/${ids.altonSlug})`);
    expect(r!.body).not.toContain("{{");
  });

  it("restores an earlier revision as a new draft", async () => {
    const first = await db.contentRevision.findFirstOrThrow({ where: { documentId: ids.bio, status: "PUBLISHED" } });
    await draftAndPublish(ids.bio!, { summary: "Alton Brisco, the 1987 champion, drove for Brisco Brothers Racing." });
    const restored = await restoreRevisionAsDraft(actor, first.id);
    expect(restored.status).toBe("DRAFT");
    expect(restored.body).toBe(first.body);
    expect((restored.sections as Record<string, string>).highlights).toContain("{{wins");
    // The live text is untouched until the restored draft is published.
    const live = await db.contentDocument.findUniqueOrThrow({ where: { id: ids.bio }, include: { publishedRevision: true } });
    expect(live.publishedRevision!.body).not.toContain("{{wins");
  });
});

describe("race recaps and fact checking", () => {
  it("refuses to publish a recap that contradicts the published results", async () => {
    const doc = await docFor("RACE_RECAP", "raceId", ids.brisco200!, "Brisco Takes the Opener");
    ids.recap = doc.id;
    const bad = await saveDraft(actor, doc.id, { body: "", summary: null, sections: { recap: "Dewey Hargrove won the Brisco 200 at Pinecrest Speedway." } });
    expect((bad.checks as { errors: number }).errors).toBeGreaterThan(0);
    await expect(publishRevision(actor, bad.id, { confirmAiReview: false })).rejects.toThrow(/cannot be published/);
    expect((await db.contentDocument.findUniqueOrThrow({ where: { id: doc.id } })).publishedRevisionId).toBeNull();
  });

  it("publishes once the text agrees with the record, then unpublishes", async () => {
    await draftAndPublish(ids.recap!, { recap: "Alton Brisco won the Brisco 200 at Pinecrest Speedway.", winner: `{{winner race:1987/${(await db.race.findUniqueOrThrow({ where: { id: ids.brisco200 } })).slug}}} led the field home.` });
    const u = await universeOf(db);
    const r = await publishedDocument(u, { kind: "RACE_RECAP", raceId: ids.brisco200 });
    expect(r!.body).toContain(`[Alton Brisco](/drivers/${ids.altonSlug}) led the field home.`);
    await unpublishDocument(actor, ids.recap!);
    expect(await publishedDocument(u, { id: ids.recap })).toBeNull();
    const rev = await db.contentRevision.findFirstOrThrow({ where: { documentId: ids.recap, status: "SUPERSEDED" }, orderBy: { createdAt: "desc" } });
    await saveDraft(actor, ids.recap!, { body: rev.body, summary: null, sections: rev.sections as Record<string, string> });
    const draft = await db.contentRevision.findFirstOrThrow({ where: { documentId: ids.recap, status: "DRAFT" } });
    await publishRevision(actor, draft.id, { confirmAiReview: false });
  });

  it("flags published text for review when the results it relies on change", async () => {
    await unpublishResults(actor, ids.brisco200!, "Re-checking the official sheet");
    const flagged = await db.contentDocument.findUniqueOrThrow({ where: { id: ids.recap }, include: { reviewFlags: true } });
    expect(flagged.needsReview).toBe(true);
    expect(flagged.reviewFlags.some((f) => !f.resolvedAt)).toBe(true);

    await publishResults(actor, ids.brisco200!);
    await markReviewed(actor, ids.recap!, "Results restored unchanged.");
    const cleared = await db.contentDocument.findUniqueOrThrow({ where: { id: ids.recap }, include: { reviewFlags: true } });
    expect(cleared.needsReview).toBe(false);
    expect(cleared.reviewFlags.every((f) => f.resolvedAt)).toBe(true);
  });
});

describe("season, team and track histories", () => {
  it("publishes a season summary, a team history and a track history", async () => {
    for (const [kind, field, targetId, sections] of [
      ["SEASON_SUMMARY", "seasonId", ids.season!, { overview: "Alton Brisco won the 1987 championship.", champion: "{{champion season:1987}} took the title." }],
      ["TEAM_HISTORY", "teamId", ids.team!, { founding: "Brisco Brothers Racing was founded in 1979." }],
      ["TRACK_HISTORY", "trackId", ids.track!, { opening: "Pinecrest Speedway opened in 1960 as a half-mile oval." }],
    ] as const) {
      const doc = await docFor(kind, field, targetId, `${kind} test`);
      await draftAndPublish(doc.id, sections);
    }
    const u = await universeOf(db);
    const s = await publishedDocument(u, { kind: "SEASON_SUMMARY", seasonId: ids.season });
    expect(s!.body).toContain(`[Alton Brisco](/drivers/${ids.altonSlug}) took the title.`);
    expect(await publishedDocument(u, { kind: "TEAM_HISTORY", teamId: ids.team })).not.toBeNull();
    expect(await publishedDocument(u, { kind: "TRACK_HISTORY", trackId: ids.track })).not.toBeNull();
  });

  it("refuses histories that contradict the championship record or reach past the present", async () => {
    const team = await db.contentDocument.findFirstOrThrow({ where: { kind: "TEAM_HISTORY", teamId: ids.team } });
    const wrong = await saveDraft(actor, team.id, { body: "", summary: null, sections: { championships: "Dewey Hargrove won the 1987 championship." } });
    expect((wrong.checks as { issues: { code: string }[] }).issues.map((i) => i.code)).toContain("WRONG_CHAMPION");
    await expect(publishRevision(actor, wrong.id, { confirmAiReview: false })).rejects.toThrow(/cannot be published/);
    const track = await db.contentDocument.findFirstOrThrow({ where: { kind: "TRACK_HISTORY", trackId: ids.track } });
    const future = await saveDraft(actor, track.id, { body: "", summary: null, sections: { changes: "The grandstands were rebuilt in 1994." } });
    expect((future.checks as { issues: { code: string }[] }).issues.map((i) => i.code)).toContain("FUTURE_REFERENCE");
    await expect(publishRevision(actor, future.id, { confirmAiReview: false })).rejects.toThrow();
  });
});

describe("news archive", () => {
  it("publishes an article and lists it with its relations", async () => {
    const doc = await createDocument(actor, { kind: "ARTICLE", title: "Brisco Clinches", slug: "brisco-clinches", inUniverseDate: "1987-05-18", targetId: null });
    await updateDocumentMeta(actor, doc.id, { title: "Brisco Clinches", slug: "brisco-clinches", inUniverseDate: "1987-05-18", subtitle: "Title settled at Pinecrest", byline: "Staff report", category: "CHAMPIONSHIP_UPDATE", tags: ["title"], featured: true });
    await setRelations(actor, doc.id, [{ personId: ids.alton }, { raceId: ids.brisco200 }]);
    await draftAndPublish(doc.id, { body: "Alton Brisco is the 1987 champion." });
    const u = await universeOf(db);
    const list = await listArticles(u, { category: "CHAMPIONSHIP_UPDATE", personId: ids.alton });
    expect(list.articles.map((a) => a.title)).toEqual(["Brisco Clinches"]);
    expect((await listArticles(u, { q: "champion" })).total).toBe(1);
    expect((await listArticles(u, { year: 1986 })).total).toBe(0);
    const a = await articleBySlug(u, "brisco-clinches");
    expect(a!.subtitle).toBe("Title settled at Pinecrest");
    expect(a!.relations).toHaveLength(2);
  });

  it("never shows an article dated after the universe's present", async () => {
    const doc = await createDocument(actor, { kind: "ARTICLE", title: "From the Future", slug: "from-the-future", inUniverseDate: "1992-06-01", targetId: null });
    const rev = await saveDraft(actor, doc.id, { body: "", summary: null, sections: { body: "A story from later in 1992." } });
    // It may be written and approved ahead of time; it simply does not exist yet in 1992.
    await publishRevision(actor, rev.id, { confirmAiReview: false });
    const u = await universeOf(db);
    expect((await listArticles(u, {})).articles.map((a) => a.slug)).not.toContain("from-the-future");
    expect(await articleBySlug(u, "from-the-future")).toBeNull();
    expect((await listArticles(u, { year: 1992 })).total).toBe(0);
  });
});

describe("media library", () => {
  it("stores images by content, refuses duplicates and non-images, and keeps unknown credits blank", async () => {
    const img = await uploadMedia(actor, { name: "victory.png", bytes: png(4, 3) }, { title: "Victory lane at Pinecrest", kind: "VICTORY_LANE", year: 1987, caption: "Brisco in victory lane" });
    ids.media = img.id;
    ids.mediaSlug = img.slug;
    expect(img.mimeType).toBe("image/png");
    expect([img.width, img.height]).toEqual([4, 3]);
    expect(img.photographer).toBeNull();
    await expect(uploadMedia(actor, { name: "again.png", bytes: png(4, 3) }, { title: "Copy" })).rejects.toThrow(/already in the library/);
    await expect(uploadMedia(actor, { name: "notes.png", bytes: new TextEncoder().encode("not an image") }, { title: "Text" })).rejects.toThrow(/not a JPEG/);
  });

  it("reuses one image on several pages and refuses deletion while text places it", async () => {
    await linkMedia(actor, ids.media!, { personId: ids.alton! }, { role: "PRIMARY" });
    await linkMedia(actor, ids.media!, { raceId: ids.brisco200! }, { caption: "After the Brisco 200" });
    const u = await universeOf(db);
    expect((await photosFor(u, { personId: ids.alton }))[0]!.credit).toBeNull();
    expect((await photosFor(u, { raceId: ids.brisco200 }))[0]!.caption).toBe("After the Brisco 200");
    await saveDraft(actor, ids.bio!, { body: "", summary: null, sections: { summary: `Champion. {{photo media:${ids.mediaSlug}}}` } });
    await expect(deleteMedia(actor, ids.media!)).rejects.toThrow(/placed in the text/);
  });

  it("gives an article without a photo its driver's article picture, else the site default, else the built-in graphic", async () => {
    const u = await universeOf(db);
    const lead = async () => (await articleBySlug(u, "brisco-clinches"))!.lead!;
    expect(await lead()).toMatchObject({ fallback: "builtin", url: "/default-article-picture.png" });
    const pic = await uploadMedia(actor, { name: "alton-article.png", bytes: png(5, 3, 11) }, { title: "Alton at speed", kind: "RACE_PHOTO" });
    await expect(linkMedia(actor, pic.id, { raceId: ids.brisco200! }, { role: "ARTICLE" })).rejects.toThrow(/only be set on a driver/);
    const link = await linkMedia(actor, pic.id, { personId: ids.alton! }, { role: "ARTICLE" });
    expect(await lead()).toMatchObject({ fallback: "driver", id: pic.id });
    expect((await listArticles(u, { personId: ids.alton })).articles[0]!.lead!.id).toBe(pic.id);
    // Not part of the driver's own photos.
    expect((await photosFor(u, { personId: ids.alton })).map((p) => p.id)).not.toContain(pic.id);
    await unlinkMedia(actor, link.id);
    await setDefaultArticleMedia(actor, ids.media!);
    expect(await lead()).toMatchObject({ fallback: "site", id: ids.media });
    await setDefaultArticleMedia(actor, null);
    expect(await lead()).toMatchObject({ fallback: "builtin" });
    await expect(setDefaultArticleMedia(actor, null)).rejects.toThrow(/No default/);
  });

  it("sets a team logo from the team's page: one per team, the old one kept in the gallery, a library image reused", async () => {
    const u = await universeOf(db);
    const first = await setProfilePicture(actor, { teamId: ids.team! }, { name: "logo1.png", bytes: png(6, 6, 21) }, { title: "Brisco Brothers Racing: logo", kind: "TEAM_PHOTO" });
    const second = await setProfilePicture(actor, { teamId: ids.team! }, { name: "logo2.png", bytes: png(6, 6, 22) }, { title: "Brisco Brothers Racing: logo", kind: "TEAM_PHOTO", source: "Team archive" });
    const links = await db.mediaLink.findMany({ where: { teamId: ids.team } });
    expect(links.filter((l) => l.role === "PRIMARY").map((l) => l.id)).toEqual([second.id]);
    expect(links.find((l) => l.id === first.id)!.role).toBe("GALLERY");
    expect((await profilePictures(u, "teamId", [ids.team!, ids.track!])).get(ids.team!)!.credit).toBe("Team archive");
    expect((await profilePictures(u, "teamId", [ids.track!])).size).toBe(0);
    // The same file again (already in the library) is reused, not refused or stored twice.
    const count = await db.mediaAsset.count();
    const again = await setProfilePicture(actor, { teamId: ids.team! }, { name: "copy.png", bytes: png(6, 6, 21) }, { title: "Copy" });
    expect(await db.mediaAsset.count()).toBe(count);
    expect(again.id).toBe(first.id);
    expect((await db.mediaLink.findUniqueOrThrow({ where: { id: first.id } })).role).toBe("PRIMARY");
    expect((await db.mediaLink.findUniqueOrThrow({ where: { id: second.id } })).role).toBe("GALLERY");
    await db.mediaLink.deleteMany({ where: { teamId: ids.team } });
  });

  it("deletes an unused image together with its placements", async () => {
    const img = await uploadMedia(actor, { name: "track.png", bytes: png(2, 2, 7) }, { title: "Pinecrest grandstand", kind: "TRACK_PHOTO" });
    await linkMedia(actor, img.id, { trackId: ids.track });
    await deleteMedia(actor, img.id);
    expect(await db.mediaLink.count({ where: { mediaId: img.id } })).toBe(0);
  });
});

describe("drafting assistant", () => {
  it("drafts from the archive without publishing, and requires review before publication", async () => {
    const doc = await docFor("BIOGRAPHY", "personId", ids.dewey!, "Dewey Hargrove");
    const { revision: rev, check } = await generateDraft(actor, doc.id, { mode: "template" });
    expect(check.errors).toBe(0);
    expect(rev.origin).toBe("AI_ASSISTED");
    expect(rev.status).toBe("DRAFT");
    expect((await db.contentDocument.findUniqueOrThrow({ where: { id: doc.id } })).publishedRevisionId).toBeNull();
    const ctx = rev.aiContext as { factSheet: string; gaps: string[] };
    expect(ctx.factSheet).toContain("FACTS AS OF");
    expect(ctx.gaps.length).toBeGreaterThan(0);
    expect(rev.body).toContain("{{");
    await expect(publishRevision(actor, rev.id, { confirmAiReview: false })).rejects.toThrow(/AI-assisted/);
    await publishRevision(actor, rev.id, { confirmAiReview: true });
  });

  it("runs the model pipeline end to end with the mock provider", async () => {
    process.env.EDITORIAL_AI_PROVIDER = "mock";
    try {
      const doc = await db.contentDocument.findFirstOrThrow({ where: { kind: "SEASON_SUMMARY" } });
      const before = (await db.contentDocument.findUniqueOrThrow({ where: { id: doc.id } })).publishedRevisionId;
      const { revision: rev } = await generateDraft(actor, doc.id, { mode: "ai", brief: "Focus on the title fight." });
      expect(rev.origin).toBe("AI_ASSISTED");
      expect((rev.aiContext as { provider: string; brief: string }).provider).toBe("mock");
      expect((await db.contentDocument.findUniqueOrThrow({ where: { id: doc.id } })).publishedRevisionId).toBe(before);
    } finally {
      delete process.env.EDITORIAL_AI_PROVIDER;
    }
  });

  it("refuses AI mode when no provider is configured", async () => {
    const doc = await db.contentDocument.findFirstOrThrow({ where: { kind: "SEASON_SUMMARY" } });
    const saved = { key: process.env.ANTHROPIC_API_KEY };
    delete process.env.ANTHROPIC_API_KEY;
    await expect(generateDraft(actor, doc.id, { mode: "ai" })).rejects.toThrow(/ANTHROPIC_API_KEY|not configured/);
    if (saved.key) process.env.ANTHROPIC_API_KEY = saved.key;
  });
});

describe("historical timeline", () => {
  it("derives championships and wins from the record and hides private or future events", async () => {
    await createTimelineEvent(actor, tl({ title: "Pit road speed limit adopted", category: "RULE_CHANGE", year: 1987 }));
    await createTimelineEvent(actor, tl({ title: "Secret plan", isPublic: false }));
    await createTimelineEvent(actor, tl({ title: "Next year's event", year: 1993 }));
    const u = await universeOf(db);
    const items = await loadTimeline(u, { detail: 3 });
    const titles = items.map((i) => i.title);
    expect(items.some((i) => i.category === "CHAMPIONSHIP" && i.year === 1987 && i.personIds.includes(ids.alton!))).toBe(true);
    expect(titles).toContain("Pit road speed limit adopted");
    expect(titles).not.toContain("Secret plan");
    expect(titles).not.toContain("Next year's event");
    const rules = await loadTimeline(u, { category: "RULE_CHANGE", detail: 3 });
    expect(rules.every((i) => i.category === "RULE_CHANGE")).toBe(true);
    const altonOnly = await loadTimeline(u, { personId: ids.alton });
    expect(altonOnly.length).toBeGreaterThan(0);
    expect(altonOnly.every((i) => i.personIds.includes(ids.alton!) || i.source === "curated")).toBe(true);
  });

  it("starts an event from a divergence note with only the in-universe outcome, hidden", async () => {
    const proposed = await db.divergenceNote.findFirstOrThrow();
    // Imported decisions arrive as proposals; only approved canon may become a timeline event.
    expect(proposed.decision).toBe("PROPOSED");
    await expect(eventFromDivergence(actor, proposed.id)).rejects.toThrow(/approved/);
    const note = await db.divergenceNote.update({ where: { id: proposed.id }, data: { decision: "APPROVED" } });
    const ev = await eventFromDivergence(actor, note.id);
    expect(ev.isPublic).toBe(false);
    expect(ev.description).toBe(note.alternateOutcome);
    expect(JSON.stringify(ev)).not.toContain(note.rationale ?? "@@none@@");
    const u = await universeOf(db);
    expect((await loadTimeline(u, { detail: 3 })).map((i) => i.title)).not.toContain(note.title);
  });
});
