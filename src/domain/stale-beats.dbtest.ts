import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { resetDatabase } from "@/test/db-helpers";
import { CLEARED_NOTE, findSeriesTitles, findStaleBeats, removeStaleBeats } from "./stale-beats";

let actor: { id: string };
let seasonId: string;
let storylineId: string;
let cupRaces: string[];
let gnRaces: string[];

const snapshot = (races: string[]) => ({ races: races.map((id, i) => ({ config: { key: `r${i}`, archiveRaceId: id } })) });
/** A season run as production records it: no season id, the archive races in its snapshot. */
const run = (title: string, appliedAt: Date | null, over: Record<string, unknown> = {}, races = cupRaces) =>
  db.simulationRun.create({
    data: { type: "SEASON", status: "APPROVED", title, seasonYear: 1987, seasonId: null, seed: "s", modelVersion: "1", config: {}, inputSnapshot: snapshot(races), inputChecksum: "c", appliedAt, ...over },
  });
/** An approved chapter proposal from the run, and the chapter its approval created. */
async function chapter(runId: string, title: string, description: string) {
  await db.consequenceProposal.create({
    data: { kind: "STORYLINE_BEAT", title, whatHappened: description, rationale: "r", seasonYear: 1987, affectedYears: [1987], status: "APPROVED", runId, payload: { storylineId, year: 1987, title, description } },
  });
  return db.storylineBeat.create({ data: { storylineId, year: 1987, title, description } });
}

beforeEach(async () => {
  actor = await resetDatabase();
  const series = await db.series.findFirstOrThrow();
  seasonId = (await db.season.create({ data: { seriesId: series.id, year: 1987 } })).id;
  const gn = await db.series.create({ data: { slug: "gn", name: "NASCAR Grand National Series", shortName: "Grand National" } });
  const gnSeason = (await db.season.create({ data: { seriesId: gn.id, year: 1987 } })).id;
  const track = await db.track.create({ data: { slug: "t", name: "T" } });
  const race = (sid: string, n: number) => db.race.create({ data: { seasonId: sid, trackId: track.id, slug: `r-${sid}-${n}`, name: `R${n}`, sequence: n, countsForPoints: false, date: new Date(Date.UTC(1987, 2, n)) } });
  cupRaces = [(await race(seasonId, 1)).id, (await race(seasonId, 2)).id];
  gnRaces = [(await race(gnSeason, 1)).id];
  storylineId = (await db.storyline.create({ data: { kind: "RIVALRY", title: "A vs. B", startYear: 1984, decision: "APPROVED" } })).id;
});

describe("storyline chapters whose results are gone", () => {
  it("removes the chapters of a season run replaced by a later one, keeps the latest, the other series' and hand-written ones", async () => {
    const gnRun = await run("1987 GN", new Date("2026-12-19"), {}, gnRaces);
    const gnChapter = await chapter(gnRun.id, "A vs. B: the 1987 season", "A: 12 starts, 3 wins.");
    const first = await run("1987 first", new Date("2026-12-20"));
    const second = await run("1987 second", new Date("2026-12-21"));
    const third = await run("1987 third", new Date("2026-12-22"));
    // Older text as it was stored before the wording cleanup still matches.
    const a = await chapter(first.id, "A vs. B: the 1987 season (simulated)", "A: 33 starts, 5 wins.");
    const b = await chapter(second.id, "A vs. B: the 1987 season", "A: 33 starts, 3 wins.");
    await db.storylineBeat.update({ where: { id: a.id }, data: { title: "A vs. B: the 1987 season" } });
    const c = await chapter(third.id, "A vs. B: the 1987 season", "A: 12 starts, 3 wins.");
    const manual = await db.storylineBeat.create({ data: { storylineId, year: 1987, title: "A note written by hand" } });
    expect((await findStaleBeats()).map((s) => s.id).sort()).toEqual([a.id, b.id].sort());
    expect(await findSeriesTitles()).toEqual([{ id: gnChapter.id, storylineId, from: "A vs. B: the 1987 season", to: "A vs. B: the 1987 Grand National season" }]);
    const r = await removeStaleBeats(actor);
    expect([r.removed.length, r.retitled.length]).toEqual([2, 1]);
    expect((await db.storylineBeat.findUniqueOrThrow({ where: { id: gnChapter.id } })).title).toBe("A vs. B: the 1987 Grand National season");
    expect(await findSeriesTitles()).toEqual([]);
    expect((await db.storylineBeat.findMany({ where: { storylineId } })).map((x) => x.id).sort()).toEqual([c.id, manual.id, gnChapter.id].sort());
    expect(await findStaleBeats()).toEqual([]);
    expect(await db.changeSet.findFirst({ where: { summary: { startsWith: "Removed 2 storyline chapters" } } })).not.toBeNull();
  });

  it("removes the chapters of a cleared run and keeps identical text from a run that stands", async () => {
    const cleared = await run("1987 cleared", new Date("2026-12-20"), { status: "ARCHIVED", reviewNote: `${CLEARED_NOTE} re-run` });
    const race = await run("Race run", new Date("2026-12-21"), { type: "RACE" }, [cupRaces[0]!]);
    const gone = await chapter(cleared.id, "Same words", "x");
    const kept = await chapter(race.id, "Same words", "x");
    const stale = await findStaleBeats();
    expect(stale).toHaveLength(1);
    expect([gone.id, kept.id]).toContain(stale[0]!.id);
    expect(stale[0]!.why).toMatch(/cleared/);
  });

  it("leaves everything alone when every run's results stand", async () => {
    await chapter((await run("only", new Date("2026-12-20"))).id, "T", "d");
    // A later run of one race does not replace a whole season's results.
    await chapter((await run("one race", new Date("2026-12-21"), { type: "RACE" }, [cupRaces[0]!])).id, "T2", "d");
    expect(await findStaleBeats()).toEqual([]);
  });

  it("removes the chapters of a run never entered when another run's results stand", async () => {
    const entered = await run("entered", new Date("2026-12-20"));
    const never = await run("never entered", null);
    const kept = await chapter(entered.id, "A vs. B: the 1987 season", "entered");
    const gone = await chapter(never.id, "A vs. B: the 1987 season", "never");
    expect((await findStaleBeats()).map((s) => s.id)).toEqual([gone.id]);
    expect(kept.id).not.toBe(gone.id);
  });

  it("trusts the archive's winners over the order runs were entered in", async () => {
    const people = await Promise.all(["Winner", "Other"].map((n, i) => db.person.create({ data: { slug: `p-${i}`, firstName: n, lastName: "X" } })));
    const report = (w: string) => ({ races: cupRaces.map((_, i) => ({ key: `r${i}`, results: [{ personId: w, finishPosition: 1 }] })) });
    // The archive has Winner winning both races.
    for (const raceId of cupRaces) await db.raceEntry.create({ data: { raceId, driverId: people[0]!.id, finishPosition: 1 } });
    // Entered later, but its results are not the ones on file (the races were rebuilt since).
    const stale = await run("later, not on file", new Date("2026-12-22"), { report: report(people[1]!.id) });
    const current = await run("on file", new Date("2026-12-20"), { report: report(people[0]!.id) });
    const gone = await chapter(stale.id, "A vs. B: the 1987 season", "other");
    const kept = await chapter(current.id, "A vs. B: the 1987 season", "winner");
    const found = await findStaleBeats();
    expect(found.map((s) => s.id)).toEqual([gone.id]);
    expect(found[0]!.why).toMatch(/another simulation/);
    expect(kept.id).not.toBe(gone.id);
  });

  it("pairs a chapter whose text was edited after approval with its proposal", async () => {
    const first = await run("first", new Date("2026-12-20"));
    await run("second", new Date("2026-12-21"));
    const b = await chapter(first.id, "A vs. B: the 1987 season", "old words");
    await db.storylineBeat.update({ where: { id: b.id }, data: { description: "edited by hand" } });
    expect((await findStaleBeats()).map((s) => s.id)).toEqual([b.id]);
  });
});
