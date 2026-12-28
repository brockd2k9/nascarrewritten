import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { resetDatabase } from "@/test/db-helpers";
import { analyzeBatch, approveBatch, createBatch } from "@/import/service";
import {
  addDivergenceLink,
  addPlanItem,
  approveException,
  approveSeasonPlan,
  approveSeasons,
  completeSeason,
  createResearch,
  decideDivergence,
  decideDivergences,
  divergenceImpact,
  flagDivergenceImpact,
  previewContinuity,
  reopenSeasonCompletion,
  reopenSeasonPlan,
  revokeException,
  runContinuity,
  saveSeasonPlan,
  setPlanStandings,
} from "@/domain/canon";
import { createDocument, publishRevision, saveDraft } from "@/domain/content";
import { addStorylineBeat, addStorylineLink, carryForward, createStoryline, decideStoryline, decideStorylines, linkStorylineDecision, updateStoryline } from "@/domain/storylines";
import { deleteRace } from "@/domain/races";
import { verifyStats } from "@/stats/db";
import { loadArchiveProgress } from "./progress";
import { canonIssuesForImport } from "./import-check";
import { researchSchema } from "@/lib/validation/canon";

const SEASON = readFileSync("e2e/fixtures/import/test-season-1987.json", "utf8");
let actor: { id: string };
const ids: Record<string, string> = {};

const plan = (over: Partial<{ plannedRaceCount: number | null; pointsSystemId: string | null; summary: string | null; notes: string | null }> = {}) => ({
  plannedRaceCount: null,
  pointsSystemId: null,
  summary: null,
  notes: null,
  ...over,
});
const stage = async (year: number) => (await loadArchiveProgress(db, { years: [year] })).progress.get(year)!;
const codesFor = async (year: number) => (await previewContinuity(year, year)).findings.filter((f) => !f.excepted && f.year === year).map((f) => f.code);
const statsSnapshot = async () => JSON.stringify(await db.standingsRow.findMany({ orderBy: { id: "asc" }, select: { driverId: true, position: true, points: true, isFinal: true } }));

beforeAll(async () => {
  actor = await resetDatabase();
  const b = await createBatch(actor, { type: "season", files: [{ filename: "s.json", content: SEASON, type: "season" }] });
  await analyzeBatch(actor, b.id);
  await approveBatch(actor, b.id, { reason: null, confirm: true });
  const person = (first: string) => db.person.findFirstOrThrow({ where: { firstName: first } });
  ids.alton = (await person("Alton")).id;
  ids.dewey = (await person("Dewey")).id;
  ids.altonSlug = (await person("Alton")).slug;
  ids.season = (await db.season.findFirstOrThrow({ where: { year: 1987 } })).id;
  ids.points = (await db.pointsSystem.findFirstOrThrow()).id;
  ids.team = (await db.team.findFirstOrThrow({ where: { name: "Brisco Brothers Racing" } })).id;
  ids.track = (await db.track.findFirstOrThrow({ where: { name: "Pinecrest Speedway" } })).id;
  ids.make = (await db.manufacturer.findFirstOrThrow({ where: { name: "Chevrolet" } })).id;
  ids.note = (await db.divergenceNote.findFirstOrThrow()).id;
});

describe("season planning and canon approval", () => {
  it("keeps planning private: a plan creates no season record", async () => {
    const seasons = await db.season.count();
    await saveSeasonPlan(actor, 1949, plan({ plannedRaceCount: 8, summary: "The first season." }));
    expect(await db.season.count()).toBe(seasons);
    expect((await stage(1949)).stage).toBe("RESEARCHING");
  });

  it("refuses years outside the archive (the universe stands at February 1, 1992)", async () => {
    await expect(saveSeasonPlan(actor, 1992, plan())).rejects.toThrow(/1948–1991/);
    await expect(saveSeasonPlan(actor, 1947, plan())).rejects.toThrow(/outside/);
  });

  it("does not approve canon without a champion", async () => {
    await saveSeasonPlan(actor, 1987, plan({ plannedRaceCount: 3, pointsSystemId: ids.points }));
    await expect(approveSeasonPlan(actor, 1987, null)).rejects.toThrow(/champion/);
  });

  it("approves canon, records it in the change history, and makes the plan read-only", async () => {
    await setPlanStandings(actor, 1987, [{ position: 1, personId: ids.dewey! }, { position: 2, personId: ids.alton! }]);
    await addPlanItem(actor, 1987, { seriesId: null, kind: "RIVALRY", title: "Brisco vs Hargrove", description: null, personId: ids.alton!, person2Id: ids.dewey!, teamId: null, manufacturerId: null, trackId: null, raceId: null, divergenceNoteId: null, storylineId: null });
    expect((await stage(1987)).stage).toBe("CANON_PLANNING");
    await approveSeasonPlan(actor, 1987, "Agreed at the planning meeting");
    const cs = await db.changeSet.findFirstOrThrow({ where: { summary: "Approved 1987 canon" } });
    expect(cs.reason).toBe("Agreed at the planning meeting");
    await expect(setPlanStandings(actor, 1987, [])).rejects.toThrow(/Reopen/);
    await expect(saveSeasonPlan(actor, 1987, plan())).rejects.toThrow(/Reopen/);
  });

  it("reports a calculated champion that contradicts canon without changing either", async () => {
    const before = await statsSnapshot();
    const codes = await codesFor(1987);
    expect(codes).toContain("CHAMPION_MISMATCH");
    expect(codes).toContain("RUNNER_UP_MISMATCH");
    const p = await stage(1987);
    expect(p.steps.find((s) => s.key === "champion")!.state).toBe("blocked");
    expect(await statsSnapshot()).toBe(before);
    const st = await db.seasonPlanStanding.findFirstOrThrow({ where: { position: 1 } });
    expect(st.personId).toBe(ids.dewey);
  });

  it("warns an import when it would contradict approved canon", async () => {
    const issues = await db.$transaction((tx) => canonIssuesForImport(tx, [1987]));
    expect(issues.map((i) => i.code)).toEqual(["CANON_STANDINGS", "CANON_STANDINGS"]);
    expect(issues[0]!.level).toBe("warning");
  });

  it("reopens canon only with a reason, then a corrected plan verifies", async () => {
    await expect(reopenSeasonPlan(actor, 1987, " ")).rejects.toThrow(/reason/);
    await reopenSeasonPlan(actor, 1987, "Champion was entered the wrong way round");
    expect((await db.changeSet.findFirstOrThrow({ where: { summary: "Reopened 1987 canon" } })).reason).toMatch(/wrong way round/);
    await setPlanStandings(actor, 1987, [{ position: 1, personId: ids.alton! }, { position: 2, personId: ids.dewey! }]);
    await approveSeasonPlan(actor, 1987, null);
    expect(await codesFor(1987)).not.toContain("CHAMPION_MISMATCH");
    expect((await stage(1987)).steps.find((s) => s.key === "champion")!.state).toBe("done");
  });
});

describe("bulk season approval", () => {
  it("approves each season on its own checks and reports the rest; never locks", async () => {
    await expect(approveSeasons(actor, [], "PLAN", null)).rejects.toThrow(/at least one/);
    await saveSeasonPlan(actor, 1975, plan());
    await setPlanStandings(actor, 1975, [{ position: 1, personId: ids.dewey! }]);
    const { done, failed } = await approveSeasons(actor, [1987, 1975, 1960], "PLAN", "Bulk test");
    expect(done).toEqual([1975]);
    expect(failed.map((f) => f.year)).toEqual([1960, 1987]); // no plan; already approved
    expect((await db.seasonPlan.findUniqueOrThrow({ where: { year: 1975 } })).status).toBe("APPROVED");
    expect((await db.changeSet.findFirstOrThrow({ where: { summary: "Approved 1975 canon" } })).reason).toBe("Bulk test");
    const c = await approveSeasons(actor, [1975], "COMPLETE", null);
    expect(c.done).toEqual([]);
    expect(c.failed[0]!.message).toMatch(/not ready/);
    expect(await db.season.count({ where: { isLocked: true, year: 1975 } })).toBe(0);
    await db.seasonPlanStanding.deleteMany({ where: { plan: { year: 1975 } } });
    await db.seasonPlan.deleteMany({ where: { year: 1975 } });
  });
});

describe("cross-season continuity and exceptions", () => {
  it("catches a planned champion who could not have raced, until an exception is documented", async () => {
    await setPlanStandings(actor, 1949, [{ position: 1, personId: ids.alton! }]); // born 1950
    await expect(approveSeasonPlan(actor, 1949, null)).rejects.toThrow(/conflicts with established records/);
    const f = (await previewContinuity(1949, 1949)).findings.find((x) => x.code === "PLANNED_DRIVER_INELIGIBLE")!;
    await expect(approveException(actor, { findingKey: "nope", reason: "x", divergenceNoteId: null })).rejects.toThrow(/no longer appears/);
    const ex = await approveException(actor, { findingKey: f.key, reason: "Test of the exception workflow", divergenceNoteId: null });
    expect((await db.changeSet.findFirstOrThrow({ where: { summary: { startsWith: "Approved continuity exception" } } })).reason).toBe("Test of the exception workflow");
    await approveSeasonPlan(actor, 1949, null);
    expect((await db.seasonPlan.findUniqueOrThrow({ where: { year: 1949 } })).status).toBe("APPROVED");
    await expect(revokeException(actor, ex.id, "")).rejects.toThrow(/reason/);
    await revokeException(actor, ex.id, "Exception no longer needed");
    expect(await codesFor(1949)).toContain("PLANNED_DRIVER_INELIGIBLE");
    await reopenSeasonPlan(actor, 1949, "Clean up the test plan");
    await setPlanStandings(actor, 1949, []);
  });

  it("checks careers, teams, makes and tracks across seasons and never corrects them", async () => {
    await db.person.update({ where: { id: ids.alton }, data: { debutYear: 1988 } });
    await db.team.update({ where: { id: ids.team }, data: { foundedYear: 1990 } });
    await db.manufacturer.update({ where: { id: ids.make }, data: { firstYear: 1990, lastYear: null } });
    await db.track.update({ where: { id: ids.track }, data: { openedYear: 1990 } });
    const codes = await codesFor(1987);
    expect(codes).toEqual(expect.arrayContaining(["START_BEFORE_DEBUT", "TEAM_BEFORE_FOUNDED", "MAKE_OUTSIDE_PARTICIPATION", "TRACK_BEFORE_OPEN"]));
    await runContinuity(actor, 1987, 1987);
    // The records stay as they were: the checker reports, an administrator decides.
    expect((await db.person.findUniqueOrThrow({ where: { id: ids.alton } })).debutYear).toBe(1988);
    expect((await db.team.findUniqueOrThrow({ where: { id: ids.team } })).foundedYear).toBe(1990);
    expect((await stage(1987)).steps.find((s) => s.key === "continuity")!.state).toBe("blocked");
    await db.person.update({ where: { id: ids.alton }, data: { debutYear: 1987 } });
    await db.team.update({ where: { id: ids.team }, data: { foundedYear: 1979 } });
    await db.manufacturer.update({ where: { id: ids.make }, data: { firstYear: 1949 } });
    await db.track.update({ where: { id: ids.track }, data: { openedYear: 1960 } });
  });

  it("warns about a start after retirement unless a comeback is recorded", async () => {
    const ret = await db.personTimelineEvent.create({ data: { personId: ids.dewey!, type: "RETIREMENT", date: new Date(Date.UTC(1985, 0, 1)), title: "Retires" } });
    expect(await codesFor(1987)).toContain("START_AFTER_RETIREMENT");
    const back = await db.personTimelineEvent.create({ data: { personId: ids.dewey!, type: "COMEBACK", date: new Date(Date.UTC(1986, 0, 1)), title: "Returns" } });
    expect(await codesFor(1987)).not.toContain("START_AFTER_RETIREMENT");
    await db.personTimelineEvent.deleteMany({ where: { id: { in: [ret.id, back.id] } } });
  });

  it("rejects a race after the universe date", async () => {
    const r = await db.race.findFirstOrThrow({ where: { seasonId: ids.season }, orderBy: { sequence: "desc" } });
    await db.race.update({ where: { id: r.id }, data: { date: new Date(Date.UTC(1992, 2, 1)) } });
    const codes = (await previewContinuity(null, null)).findings.map((f) => f.code);
    expect(codes).toEqual(expect.arrayContaining(["RACE_AFTER_CUTOFF", "RACE_DATE_WRONG_YEAR"]));
    await db.race.update({ where: { id: r.id }, data: { date: r.date } });
  });
});

describe("alternate-history decisions", () => {
  it("treats imported decisions as proposals that need a decision", async () => {
    const n = await db.divergenceNote.findUniqueOrThrow({ where: { id: ids.note } });
    expect(n.decision).toBe("PROPOSED");
    expect(await codesFor(1987)).toContain("PROPOSED_DIVERGENCE");
    await expect(decideDivergence(actor, ids.note!, { decision: "REJECTED", decisionNote: null })).rejects.toThrow(/reason/);
    await decideDivergence(actor, ids.note!, { decision: "APPROVED", decisionNote: null });
    expect(await codesFor(1987)).not.toContain("PROPOSED_DIVERGENCE");
  });

  it("decides several entries at once, each on its own", async () => {
    const mk = (title: string) => db.divergenceNote.create({ data: { title, alternateOutcome: "Test outcome", year: 1987 } });
    const [a, b] = [await mk("Bulk divergence A"), await mk("Bulk divergence B")];
    await expect(decideDivergences(actor, [a.id, b.id], { decision: "REJECTED", decisionNote: null })).rejects.toThrow(/reason/);
    const { done, failed } = await decideDivergences(actor, [a.id, ids.note!, b.id], { decision: "APPROVED", decisionNote: null });
    expect(done).toEqual([a.id, b.id]);
    expect(failed.map((f) => f.id)).toEqual([ids.note]); // already approved
    expect(await db.divergenceNote.count({ where: { id: { in: [a.id, b.id] }, decision: "APPROVED" } })).toBe(2);
    expect(await db.changeSet.count({ where: { summary: "Approved alternate-history decision" } })).toBeGreaterThanOrEqual(3);
    await db.divergenceNote.deleteMany({ where: { id: { in: [a.id, b.id] } } });
  });

  it("traces what a decision touches and flags published texts for review without editing them", async () => {
    await addDivergenceLink(actor, ids.note!, `driver:${ids.altonSlug}`);
    await expect(addDivergenceLink(actor, ids.note!, `driver:${ids.altonSlug}`)).rejects.toThrow(/already linked/);
    const bio = await db.contentDocument.findFirstOrThrow({ where: { kind: "BIOGRAPHY", personId: ids.alton } });
    const rev = await saveDraft(actor, bio.id, { body: "", summary: null, sections: { summary: "Alton Brisco is a stock car driver from Pinecrest, N.C." } });
    await publishRevision(actor, rev.id, { confirmAiReview: false });
    const impact = await divergenceImpact(ids.note!);
    expect(impact.years).toEqual([1987]);
    expect(impact.seasons[0]).toMatchObject({ year: 1987, plan: "APPROVED", hasStandings: true });
    expect(impact.documents.map((d) => d.kind)).toEqual(expect.arrayContaining(["BIOGRAPHY", "SEASON_SUMMARY", "RACE_RECAP"]));
    const published = await db.contentRevision.findFirstOrThrow({ where: { documentId: bio.id, status: "PUBLISHED" } });
    const flagged = await flagDivergenceImpact(actor, ids.note!);
    expect(flagged).toBe(1);
    expect(await db.contentReviewFlag.count({ where: { documentId: bio.id, resolvedAt: null } })).toBe(1);
    expect((await db.contentDocument.findUniqueOrThrow({ where: { id: bio.id } })).needsReview).toBe(true);
    expect((await db.contentRevision.findUniqueOrThrow({ where: { id: published.id } })).body).toBe(published.body);
    expect(await codesFor(1987)).not.toContain("CONTENT_NEEDS_REVIEW"); // the bio is not tied to a season
    expect((await previewContinuity(null, null)).findings.map((f) => f.code)).toContain("CONTENT_NEEDS_REVIEW");
    // Flagging again does not duplicate open flags.
    expect(await flagDivergenceImpact(actor, ids.note!)).toBe(0);
  });
});

describe("research references", () => {
  it("records sources against seasons and records without making them canon", async () => {
    const input = researchSchema.parse({ kind: "SOURCE", title: "1950 season review", publisher: "Test Press", published: "1951", confidence: "SINGLE_SOURCE", seasonYear: "1950", supports: "Race count only." });
    const r = await createResearch(actor, input);
    expect(r.id).toBeTruthy();
    expect((await stage(1950)).stage).toBe("RESEARCHING");
    expect(await db.seasonPlan.findUnique({ where: { year: 1950 } })).toBeNull();
    expect(await db.season.findFirst({ where: { year: 1950 } })).toBeNull();
    const row = await db.researchReference.findUniqueOrThrow({ where: { id: r.id } });
    expect(row.publishedPrecision).toBe("YEAR");
    expect(row.createdById).toBe(actor.id);
  });
});

describe("final season approval and locked-season protection", () => {
  it("refuses approval while required steps are open, and names them", async () => {
    await expect(completeSeason(actor, 1987, { completionNote: null, lock: true })).rejects.toThrow(/Editorial|Continuity/);
  });

  it("approves a season once every required step is done, and locks it", async () => {
    // Editorial: publish the season summary and a recap for each race (text that agrees with the record).
    const summary = await db.contentDocument.findFirstOrThrow({ where: { kind: "SEASON_SUMMARY", seasonId: ids.season } });
    await publishRevision(actor, (await saveDraft(actor, summary.id, { body: "", summary: null, sections: { overview: "Three races were run in 1987." } })).id, { confirmAiReview: false });
    for (const race of await db.race.findMany({ where: { seasonId: ids.season } })) {
      const doc = (await db.contentDocument.findFirst({ where: { kind: "RACE_RECAP", raceId: race.id } })) ?? (await createDocument(actor, { kind: "RACE_RECAP", title: race.name, slug: null, inUniverseDate: null, targetId: race.id }));
      await publishRevision(actor, (await saveDraft(actor, doc.id, { body: "", summary: null, sections: { recap: `The ${race.name} was run as scheduled.` } })).id, { confirmAiReview: false });
    }
    // The biography flagged by the decision is reviewed by an editor elsewhere; it is not a season text.
    await runContinuity(actor, 1987, 1987);
    const p = await stage(1987);
    expect(p.blockers).toEqual([]);
    expect(p.readyForApproval).toBe(true);
    expect(p.stage).toBe("EDITORIAL");
    const verifiedBefore = await verifyStats(db);
    await completeSeason(actor, 1987, { completionNote: "Pilot workflow test", lock: true });
    expect((await stage(1987)).stage).toBe("COMPLETE");
    expect((await db.season.findUniqueOrThrow({ where: { id: ids.season } })).isLocked).toBe(true);
    expect((await verifyStats(db)).ok).toBe(verifiedBefore.ok);
  });

  it("keeps the locked season's protections and blocks imports into a completed season", async () => {
    const race = await db.race.findFirstOrThrow({ where: { seasonId: ids.season } });
    await expect(deleteRace(actor, race.id)).rejects.toThrow(/locked/);
    const issues = await db.$transaction((tx) => canonIssuesForImport(tx, [1987]));
    expect(issues.find((i) => i.code === "CANON_SEASON_COMPLETE")?.level).toBe("error");
    await expect(reopenSeasonPlan(actor, 1987, "try")).rejects.toThrow(/Reopen the season first/);
  });

  it("reopens a completed season only with a reason, leaving the lock as a separate decision", async () => {
    await expect(reopenSeasonCompletion(actor, 1987, "")).rejects.toThrow(/reason/);
    await reopenSeasonCompletion(actor, 1987, "Found a source with a different race count");
    expect((await stage(1987)).stage).not.toBe("COMPLETE");
    expect((await db.season.findUniqueOrThrow({ where: { id: ids.season } })).isLocked).toBe(true);
  });

  it("counts completion from the records across the archive", async () => {
    const all = await loadArchiveProgress(db);
    expect(all.years[0]).toBe(1948);
    expect(all.years.at(-1)).toBe(1991);
    expect(all.years).toHaveLength(44);
    const stages = [...all.progress.values()].map((p) => p.stage);
    expect(stages.filter((s) => s === "NOT_STARTED")).toHaveLength(41); // 1949 (plan), 1950 (research) and 1987 have started
  });
});

describe("storylines carry canon across seasons", () => {
  let stId: string;
  it("records a cross-season rivalry with its people, beats and decision, refusing beats outside its years", async () => {
    const st = await createStoryline(actor, { kind: "RIVALRY", title: "Brisco vs Hargrove", summary: null, notes: null, startYear: 1985, endYear: null });
    stId = st.id;
    const dewey = await db.person.findUniqueOrThrow({ where: { id: ids.dewey } });
    await addStorylineLink(actor, stId, `driver:${ids.altonSlug}`, "rival");
    await addStorylineLink(actor, stId, `driver:${dewey.slug}`, "rival");
    await expect(addStorylineLink(actor, stId, `driver:${ids.altonSlug}`, null)).rejects.toThrow(/already linked/);
    await expect(addStorylineBeat(actor, stId, { year: 1984, title: "Too early", description: null, ref: null, divergenceNoteId: null, timelineEventId: null })).rejects.toThrow(/outside/);
    await expect(addStorylineBeat(actor, stId, { year: 1992, title: "Too late", description: null, ref: null, divergenceNoteId: null, timelineEventId: null })).rejects.toThrow(/outside|archive/);
    await addStorylineBeat(actor, stId, { year: 1985, title: "First clash", description: null, ref: null, divergenceNoteId: null, timelineEventId: null });
    expect(await codesFor(1985)).toContain("PROPOSED_STORYLINE");
    await expect(decideStoryline(actor, stId, { decision: "REJECTED", decisionNote: null })).rejects.toThrow(/reason/);
    await decideStoryline(actor, stId, { decision: "APPROVED", decisionNote: null });
    expect(await codesFor(1985)).not.toContain("PROPOSED_STORYLINE");
    const cs = await db.changeSet.findFirstOrThrow({ where: { summary: "Approved storyline" } });
    expect(cs).toBeTruthy();
  });

  it("decides several storylines at once, each on its own", async () => {
    const mk = (title: string) => createStoryline(actor, { kind: "STORYLINE", title, summary: null, notes: null, startYear: 1988, endYear: null });
    const [a, b] = [await mk("Bulk A"), await mk("Bulk B")];
    await expect(decideStorylines(actor, [a.id, b.id], { decision: "REJECTED", decisionNote: null })).rejects.toThrow(/reason/);
    const { done, failed } = await decideStorylines(actor, [a.id, b.id, stId], { decision: "APPROVED", decisionNote: null });
    expect(done).toEqual([a.id, b.id]);
    expect(failed.map((f) => f.id)).toEqual([stId]); // already approved
    expect(await db.storyline.count({ where: { id: { in: [a.id, b.id] }, decision: "APPROVED" } })).toBe(2);
    await db.storyline.deleteMany({ where: { id: { in: [a.id, b.id] } } });
  });

  it("asks the next season's plan to address an open storyline, and never writes it", async () => {
    await saveSeasonPlan(actor, 1986, plan());
    const before = await db.storylineBeat.count();
    expect(await codesFor(1986)).toContain("STORYLINE_NOT_CARRIED");
    expect(await db.storylineBeat.count()).toBe(before);
    await addPlanItem(actor, 1986, { seriesId: null, kind: "RIVALRY", title: null, description: "Continues", personId: null, person2Id: null, teamId: null, manufacturerId: null, trackId: null, raceId: null, divergenceNoteId: null, storylineId: stId });
    expect(await codesFor(1986)).not.toContain("STORYLINE_NOT_CARRIED");
  });

  it("shows what a season inherits and hands on, including later appearances of its planned records", async () => {
    await saveSeasonPlan(actor, 1985, plan());
    await setPlanStandings(actor, 1985, [{ position: 1, personId: ids.alton! }]);
    const c85 = await carryForward(1985);
    expect(c85.outStorylines.map((s) => s.id)).toContain(stId);
    expect(c85.laterRecords.find((r) => r.id === ids.alton)?.years).toEqual(expect.arrayContaining([1987]));
    const c86 = await carryForward(1986);
    const carried = c86.inStorylines.find((s) => s.id === stId)!;
    expect(carried.inPlan).toBe(true);
    expect(carried.lastBeat?.title).toBe("First clash");
  });

  it("protects an approved storyline: changes need a reason and cannot strand a beat", async () => {
    const base = { kind: "RIVALRY" as const, title: "Brisco vs Hargrove", summary: "A rivalry", notes: null, startYear: 1985, endYear: null };
    await expect(updateStoryline(actor, stId, base, null)).rejects.toThrow(/reason/);
    await expect(updateStoryline(actor, stId, { ...base, startYear: 1986 }, "narrow it")).rejects.toThrow(/outside/);
    await updateStoryline(actor, stId, base, "Add a summary");
    expect((await db.storyline.findUniqueOrThrow({ where: { id: stId } })).summary).toBe("A rivalry");
  });

  it("requires a documented reason for every invented record, and links storylines into a decision's impact", async () => {
    const made = await db.person.create({ data: { slug: "made-up-driver", firstName: "Made", lastName: "Up", canonStatus: "INVENTED" } });
    const keys = async () => (await previewContinuity(null, null)).findings.filter((f) => !f.excepted).map((f) => f.key);
    expect(await keys()).toContain(`INVENTED_UNEXPLAINED:-:${made.id}`);
    const note = await db.divergenceNote.findUniqueOrThrow({ where: { id: ids.note! } });
    if (note.decision !== "APPROVED") await decideDivergence(actor, ids.note!, { decision: "APPROVED", decisionNote: null });
    await addDivergenceLink(actor, ids.note!, "driver:made-up-driver");
    expect(await keys()).not.toContain(`INVENTED_UNEXPLAINED:-:${made.id}`);
    await linkStorylineDecision(actor, stId, ids.note!);
    expect((await divergenceImpact(ids.note!)).storylines.map((s) => s.id)).toContain(stId);
  });
});
