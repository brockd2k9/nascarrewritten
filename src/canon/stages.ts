/**
 * Season population stages, computed from the records themselves — never
 * from a manually set progress value. Pure: the facts are loaded in
 * progress.ts.
 *
 * The twelve steps follow the controlled population workflow:
 *  1 canon · 2 points system · 3 schedule · 4 drivers/teams/makes/tracks ·
 *  5 results · 6 qualifying · 7 race-day details · 8 standings verified ·
 *  9 champion verified · 10 editorial · 11 continuity · 12 approval.
 *
 * Steps 6 and 7 are recorded but never block completion: an unknown
 * qualifying order or caution count is a legitimate gap in the record and
 * must stay unknown rather than be invented.
 */

export const STAGES = ["NOT_STARTED", "RESEARCHING", "CANON_PLANNING", "DATA_ENTRY", "VERIFICATION", "EDITORIAL", "COMPLETE"] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_LABEL: Record<Stage, string> = {
  NOT_STARTED: "Not started",
  RESEARCHING: "Researching",
  CANON_PLANNING: "Canon planning",
  DATA_ENTRY: "Data entry",
  VERIFICATION: "Verification",
  EDITORIAL: "Editorial completion",
  COMPLETE: "Complete",
};

export type StepState = "done" | "partial" | "todo" | "blocked";

export interface Step {
  n: number;
  key: StepKey;
  label: string;
  state: StepState;
  detail: string;
  /** Required before the season can be approved as complete. */
  required: boolean;
}

export type StepKey =
  | "canon"
  | "points"
  | "schedule"
  | "entities"
  | "results"
  | "qualifying"
  | "raceDay"
  | "standings"
  | "champion"
  | "editorial"
  | "continuity"
  | "approval";

export interface YearFacts {
  year: number;
  plan: {
    status: "DRAFT" | "APPROVED";
    championId: string | null;
    runnerUpId: string | null;
    standingsCount: number;
    itemCount: number;
    plannedRaceCount: number | null;
    pointsSystemId: string | null;
    completedAt: Date | null;
  } | null;
  research: number;
  season: {
    id: string;
    isLocked: boolean;
    /** Season record status; titles are only credited once it is COMPLETE. */
    status: string;
    driverPointsSystemId: string | null;
    scheduledRaceCount: number | null;
  } | null;
  races: {
    total: number;
    cancelled: number;
    points: number;
    dated: number;
    published: number;
    draft: number;
    withQualifying: number;
    withRaceDay: number;
  };
  entries: { total: number; withoutDriver: number; withoutTeam: number; withoutMake: number };
  /** Engine's final driver standings, positions 1 and 2. */
  calcChampionId: string | null;
  calcRunnerUpId: string | null;
  hasFinalStandings: boolean;
  /** Stored statistics match a fresh recalculation (global check). */
  statsVerified: boolean;
  summaryPublished: boolean;
  recapsPublished: number;
  textsNeedingReview: number;
  continuity: { ranAt: Date; errors: number; warnings: number } | null;
  /** Latest change to the season's races or entries. */
  lastDataChange: Date | null;
}

export interface SeasonProgress {
  year: number;
  stage: Stage;
  steps: Step[];
  /** Every required step done except the final approval. */
  readyForApproval: boolean;
  /** Required steps still open (labels), for the approval gate. */
  blockers: string[];
}

const pl = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export function seasonProgress(f: YearFacts): SeasonProgress {
  const steps: Step[] = [];
  const step = (n: number, key: StepKey, label: string, state: StepState, detail: string, required = true) =>
    steps.push({ n, key, label, state, detail, required });

  const plan = f.plan;
  const r = f.races;
  const live = r.total - r.cancelled;
  const expected = plan?.plannedRaceCount ?? f.season?.scheduledRaceCount ?? null;

  // 1 canon
  if (!plan) step(1, "canon", "Canon established", "todo", "No season plan yet.");
  else if (plan.status === "APPROVED") step(1, "canon", "Canon established", "done", `Plan approved${plan.championId ? "" : " (no champion planned)"}.`);
  else step(1, "canon", "Canon established", plan.standingsCount ? "partial" : "todo", plan.standingsCount ? "Plan drafted, awaiting approval." : "Plan drafted; champion not yet decided.");

  // 2 points system
  const ps = f.season?.driverPointsSystemId ?? null;
  if (!f.season) step(2, "points", "Points system", plan?.pointsSystemId ? "partial" : "todo", plan?.pointsSystemId ? "Chosen in the plan; season record not created." : "Not chosen.");
  else if (!ps) step(2, "points", "Points system", "todo", "Season has no driver points system.");
  else if (plan?.pointsSystemId && plan.pointsSystemId !== ps) step(2, "points", "Points system", "blocked", "Season's points system differs from the plan.");
  else step(2, "points", "Points system", "done", "Assigned.");

  // 3 schedule
  if (!r.total) step(3, "schedule", "Schedule", "todo", expected != null ? `0 of ${expected} races entered.` : "No races entered; race count not established.");
  else {
    const countOk = expected == null ? false : r.points === expected;
    const datesOk = r.dated === r.total;
    const parts = [expected != null ? `${r.points} of ${expected} points races` : `${pl(r.points, "points race")} (expected count not established)`];
    if (!datesOk) parts.push(`${r.total - r.dated} undated`);
    step(3, "schedule", "Schedule", countOk && datesOk ? "done" : "partial", parts.join("; ") + ".");
  }

  // 4 entities
  if (!f.entries.total) step(4, "entities", "Drivers, teams, makes, tracks", "todo", "No entries recorded.");
  else if (f.entries.withoutDriver) step(4, "entities", "Drivers, teams, makes, tracks", "partial", `${pl(f.entries.withoutDriver, "entry")} not linked to a driver record.`);
  else {
    const gaps = [f.entries.withoutTeam && `${f.entries.withoutTeam} without team`, f.entries.withoutMake && `${f.entries.withoutMake} without make`].filter(Boolean);
    step(4, "entities", "Drivers, teams, makes, tracks", "done", gaps.length ? `All drivers linked; unknown: ${gaps.join(", ")}.` : "All entries linked.");
  }

  // 5 results
  if (!live) step(5, "results", "Results", "todo", "No races to enter results for.");
  else step(5, "results", "Results", r.published === live ? "done" : r.published || r.draft ? "partial" : "todo", `${r.published} of ${live} published${r.draft ? `, ${r.draft} in draft` : ""}.`);

  // 6, 7 (recorded, not required)
  step(6, "qualifying", "Qualifying", !r.withQualifying ? "todo" : r.withQualifying === r.published ? "done" : "partial", r.published ? `${r.withQualifying} of ${r.published} published races have qualifying data. Unknown is allowed.` : "Awaiting results.", false);
  step(7, "raceDay", "Race-day details", !r.withRaceDay ? "todo" : r.withRaceDay === r.published ? "done" : "partial", r.published ? `${r.withRaceDay} of ${r.published} published races have race-day details. Unknown is allowed.` : "Awaiting results.", false);

  // 8 standings
  if (!f.hasFinalStandings) step(8, "standings", "Standings verified", "todo", "No final standings calculated yet.");
  else if (!f.statsVerified) step(8, "standings", "Standings verified", "blocked", "Stored statistics differ from a fresh recalculation — run verification on the Statistics Engine page.");
  else if (r.published < live) step(8, "standings", "Standings verified", "partial", "Calculated, but not all results are published.");
  else step(8, "standings", "Standings verified", "done", "Calculated by the engine and verified.");

  // 9 champion
  if (!plan?.championId) step(9, "champion", "Champion verified", "todo", "No champion in the approved canon.");
  else if (!f.calcChampionId) step(9, "champion", "Champion verified", "todo", "No calculated champion yet.");
  else if (f.calcChampionId !== plan.championId) step(9, "champion", "Champion verified", "blocked", "Calculated champion differs from the canon.");
  else if (plan.runnerUpId && f.calcRunnerUpId !== plan.runnerUpId) step(9, "champion", "Champion verified", "blocked", "Champion matches; runner-up differs from the canon.");
  else if (plan.status !== "APPROVED") step(9, "champion", "Champion verified", "partial", "Matches the draft plan; plan not approved.");
  else if (f.season?.status !== "COMPLETE") step(9, "champion", "Champion verified", "partial", "Matches the canon; mark the season record Complete so the title is credited.");
  else step(9, "champion", "Champion verified", "done", "Calculated champion matches the canon.");

  // 10 editorial
  const recapsNeeded = r.published;
  if (f.summaryPublished && f.recapsPublished >= recapsNeeded && !f.textsNeedingReview)
    step(10, "editorial", "Editorial", "done", `Season summary and ${pl(f.recapsPublished, "recap")} published.`);
  else {
    const parts = [f.summaryPublished ? "summary published" : "no published season summary", `${f.recapsPublished} of ${recapsNeeded} recaps`];
    if (f.textsNeedingReview) parts.push(`${pl(f.textsNeedingReview, "text")} need review`);
    step(10, "editorial", "Editorial", f.summaryPublished || f.recapsPublished ? "partial" : "todo", parts.join("; ") + ".");
  }

  // 11 continuity
  const c = f.continuity;
  if (!c) step(11, "continuity", "Continuity checked", "todo", "Never checked.");
  else if (f.lastDataChange && c.ranAt < f.lastDataChange) step(11, "continuity", "Continuity checked", "partial", "Records changed since the last check — run it again.");
  else if (c.errors) step(11, "continuity", "Continuity checked", "blocked", `${pl(c.errors, "error")} outstanding.`);
  else step(11, "continuity", "Continuity checked", "done", c.warnings ? `No errors; ${pl(c.warnings, "warning")} to consider.` : "No errors or warnings.");

  // 12 approval
  const openRequired = steps.filter((s) => s.required && s.state !== "done");
  const ready = openRequired.length === 0;
  if (plan?.completedAt) step(12, "approval", "Season approved", "done", "Approved as complete.");
  else step(12, "approval", "Season approved", ready ? "partial" : "todo", ready ? "Ready for approval." : `${pl(openRequired.length, "required step")} open.`);

  let stage: Stage;
  const byKey = (k: StepKey) => steps.find((s) => s.key === k)!.state === "done";
  if (plan?.completedAt) stage = "COMPLETE";
  else if (!plan) stage = f.research || r.total || f.entries.total ? "RESEARCHING" : "NOT_STARTED";
  else if (plan.status === "DRAFT") stage = plan.standingsCount || plan.itemCount ? "CANON_PLANNING" : "RESEARCHING";
  else if (!(byKey("points") && byKey("schedule") && byKey("entities") && byKey("results"))) stage = "DATA_ENTRY";
  else if (!(byKey("standings") && byKey("champion") && byKey("continuity"))) stage = "VERIFICATION";
  else stage = "EDITORIAL";

  return { year: f.year, stage, steps, readyForApproval: ready && !plan?.completedAt, blockers: openRequired.map((s) => s.label) };
}
