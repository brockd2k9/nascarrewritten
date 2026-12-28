import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { resetDatabase } from "@/test/db-helpers";
import { CLEARED_NOTE, findStaleBeats, removeStaleBeats } from "./stale-beats";

let actor: { id: string };
let seasonId: string;
let storylineId: string;

const run = (title: string, appliedAt: Date | null, over: Record<string, unknown> = {}) =>
  db.simulationRun.create({
    data: { type: "SEASON", status: "APPROVED", title, seasonYear: 1987, seasonId, seed: "s", modelVersion: "1", config: {}, inputSnapshot: {}, inputChecksum: "c", appliedAt, ...over },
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
  storylineId = (await db.storyline.create({ data: { kind: "RIVALRY", title: "A vs. B", startYear: 1984, decision: "APPROVED" } })).id;
});

describe("storyline chapters whose results are gone", () => {
  it("removes the chapters of a season run replaced by a later one, keeps the latest and hand-written ones", async () => {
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
    await removeStaleBeats(actor);
    expect((await db.storylineBeat.findMany({ where: { storylineId } })).map((x) => x.id).sort()).toEqual([c.id, manual.id].sort());
    expect(await findStaleBeats()).toEqual([]);
    expect(await db.changeSet.findFirst({ where: { summary: { startsWith: "Removed 2 storyline chapters" } } })).not.toBeNull();
  });

  it("removes the chapters of a cleared run and keeps identical text from a run that stands", async () => {
    const cleared = await run("1987 cleared", new Date("2026-12-20"), { status: "ARCHIVED", reviewNote: `${CLEARED_NOTE} re-run` });
    const race = await run("Race run", new Date("2026-12-21"), { type: "RACE", seasonId: null });
    const gone = await chapter(cleared.id, "Same words", "x");
    const kept = await chapter(race.id, "Same words", "x");
    const stale = await findStaleBeats();
    expect(stale).toHaveLength(1);
    expect([gone.id, kept.id]).toContain(stale[0]!.id);
    expect(stale[0]!.why).toMatch(/cleared/);
  });

  it("leaves everything alone when every run's results stand", async () => {
    await chapter((await run("only", new Date("2026-12-20"))).id, "T", "d");
    expect(await findStaleBeats()).toEqual([]);
  });
});
