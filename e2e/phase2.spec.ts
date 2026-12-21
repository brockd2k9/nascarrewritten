import { expect, test, type Page } from "@playwright/test";

/**
 * Phase 2 walkthrough: enter results in the grid (with an inline-created
 * driver and team), publish, see them on every public page, correct a
 * published result with a reason and watch the championship change, apply a
 * documented points adjustment, refuse edits to a locked season, and verify
 * the stored statistics. All data is created by the test in the _test
 * database — it is test data, never part of the archive.
 */

const EMAIL = process.env.E2E_ADMIN_EMAIL ?? "admin@example.com";
const PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? "local-dev-password-1992";
const RUN = Date.now().toString(36).slice(-4);
const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const YEAR = "1989";

test.describe.configure({ mode: "serial" });
let page: Page;
const raceIds: Record<string, string> = {};

async function fill(p: Page, values: Record<string, string>, formButton?: string) {
  const scope = formButton ? p.locator("main form").filter({ has: p.getByRole("button", { name: formButton }) }) : p.locator("main");
  for (const [name, value] of Object.entries(values)) {
    const el = scope.locator(`[name="${name}"]`).first();
    const tag = await el.evaluate((n) => n.tagName.toLowerCase());
    if (tag === "select") await el.selectOption({ label: value }).catch(() => el.selectOption(value));
    else await el.fill(value);
  }
}
async function submit(p: Page, label: string | RegExp) {
  await p.getByRole("button", { name: label }).first().click();
  await p.waitForLoadState("networkidle");
}
const D = (n: string) => `${n} Racer${RUN}`;

/** Type a grid row. Columns are addressed by their accessible labels. */
async function gridRow(p: Page, row: number, v: { fin?: string; st?: string; driver?: string; q?: string; laps?: string; led?: string; status?: string; reason?: string }) {
  const cell = (col: string) => p.getByLabel(`${col} row ${row}`, { exact: true });
  if (v.status) await p.getByLabel(`Status row ${row}`, { exact: true }).selectOption(v.status);
  if (v.driver !== undefined) await cell("driverText").fill(v.driver);
  if (v.fin !== undefined) await cell("finishPosition").fill(v.fin);
  if (v.st !== undefined) await cell("startPosition").fill(v.st);
  if (v.q !== undefined) await cell("qualifyingPosition").fill(v.q);
  if (v.laps !== undefined) await cell("lapsCompleted").fill(v.laps);
  if (v.led !== undefined) await cell("lapsLed").fill(v.led);
  if (v.reason !== undefined) await cell("finishStatusText").fill(v.reason);
}

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({ baseURL: BASE_URL });
  page = await context.newPage();
  await page.goto("/login");
  await page.fill('[name="email"]', EMAIL);
  await page.fill('[name="password"]', PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/admin$/);
});

test("setup: points system with a lap-led bonus, season, track, drivers, races", async () => {
  await page.goto("/admin/points-systems/new");
  await fill(page, { name: `P2 table ${RUN}`, positions: "20, 15, 10, 5", ledLapBonus: "5" });
  await submit(page, "Create points system");
  await expect(page.getByText("Saved.")).toBeVisible();
  await expect(page.getByText("5-point bonus for leading a lap.")).toBeVisible();

  await page.goto("/admin/seasons/new");
  await fill(page, { year: YEAR, status: "Complete", driverPointsSystemId: `P2 table ${RUN}` });
  await submit(page, "Create season");
  await expect(page.getByRole("heading", { name: `${YEAR} Season` })).toBeVisible();

  await page.goto("/admin/tracks/new");
  await fill(page, { name: `P2 Raceway ${RUN}`, city: "Testburg", state: "Va.", openedYear: "1950" });
  await submit(page, "Create track");
  await fill(page, { name: "One-mile oval", lengthMiles: "1", surface: "Paved", shape: "Oval", validFrom: "1950" }, "Add layout");
  await submit(page, "Add layout");

  for (const n of ["Alpha", "Bravo", "Charlie"]) {
    await page.goto("/admin/people/new");
    await fill(page, { firstName: n, lastName: `Racer${RUN}`, birth: "1950" });
    await submit(page, "Create person");
    await expect(page.getByText("Saved.")).toBeVisible();
  }

  for (const [key, name, when] of [["opener", `P2 Opener ${RUN}`, `${YEAR}-03-05`], ["finale", `P2 Finale ${RUN}`, `${YEAR}-11-19`]] as const) {
    await page.goto("/admin/races/new");
    await fill(page, { seasonId: `${YEAR} Cup`, sequence: key === "opener" ? "1" : "2", round: key === "opener" ? "1" : "2", name, when, status: "Completed", trackId: `P2 Raceway ${RUN}`, scheduledLaps: "100", actualLaps: "100" });
    await page.locator('main [name="layoutId"]').selectOption({ label: `P2 Raceway ${RUN} — One-mile oval (1950–)` });
    await submit(page, "Create race");
    await expect(page.getByText("Saved.")).toBeVisible();
    raceIds[key] = page.url().match(/\/admin\/races\/([^/?#]+)/)![1]!;
  }
});

test("results grid: enter, create a driver and team inline, save draft", async () => {
  await page.goto(`/admin/races/${raceIds.opener}/results`);
  await expect(page.getByText("No results", { exact: true })).toBeVisible();
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "+ Add row" }).click();
  await gridRow(page, 1, { status: "FINISHED", fin: "1", st: "2", q: "2", driver: D("Alpha"), laps: "100", led: "60" });
  await gridRow(page, 2, { status: "FINISHED", fin: "2", st: "1", q: "1", driver: D("Bravo"), laps: "100", led: "40" });
  await gridRow(page, 3, { status: "DNF", fin: "3", st: "3", q: "3", driver: D("Charlie"), laps: "80", led: "0", reason: "Engine" });
  await gridRow(page, 4, { status: "DID_NOT_QUALIFY", driver: `Delta Inline${RUN}` });

  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Create driver" }).click();
  await expect(page.getByText(`Created Delta Inline${RUN}.`)).toBeVisible();

  await page.getByLabel("teamText row 1", { exact: true }).fill(`P2 Racing ${RUN}`);
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByText(`Created team P2 Racing ${RUN}.`)).toBeVisible();

  await submit(page, "Save draft");
  await expect(page.getByText("Draft results", { exact: true })).toBeVisible();
  // Drafts are not public.
  const pub = await page.context().newPage();
  await pub.goto(`/seasons/${YEAR}`);
  await pub.getByRole("link", { name: `P2 Opener ${RUN}`, exact: true }).click();
  await expect(pub.getByText("have not been entered into the archive yet")).toBeVisible();
  await pub.close();
});

test("validation blocks duplicate finishing positions", async () => {
  await page.goto(`/admin/races/${raceIds.opener}/results`);
  await page.getByLabel("finishPosition row 2", { exact: true }).fill("1");
  await submit(page, "Save draft");
  await expect(page.locator(`main [role="alert"]`).first()).toBeVisible();
  await page.goto(`/admin/races/${raceIds.opener}/results`);
  await expect(page.getByLabel("finishPosition row 2", { exact: true })).toHaveValue("2");
});

test("publish the opener and the finale", async () => {
  // The pole is never taken from qualifying order: it is recorded explicitly.
  await page.goto(`/admin/races/${raceIds.opener}/race-day`);
  const pole = page.locator('main [name="poleEntryId"]');
  await pole.selectOption({ label: (await pole.locator("option", { hasText: D("Bravo") }).first().textContent())! });
  await submit(page, "Save race-day details");
  await page.goto(`/admin/races/${raceIds.opener}/results`);
  page.once("dialog", (d) => d.accept());
  await submit(page, "Validate & publish");
  await expect(page.getByText("Results published", { exact: true })).toBeVisible();

  await page.goto(`/admin/races/${raceIds.finale}/results`);
  for (let i = 0; i < 2; i++) await page.getByRole("button", { name: "+ Add row" }).click();
  await gridRow(page, 1, { status: "FINISHED", fin: "1", st: "1", q: "1", driver: D("Bravo"), laps: "100", led: "100" });
  await gridRow(page, 2, { status: "FINISHED", fin: "2", st: "2", q: "2", driver: D("Alpha"), laps: "100", led: "0" });
  await gridRow(page, 3, { status: "FINISHED", fin: "3", st: "3", q: "3", driver: D("Charlie"), laps: "99", led: "0" });
  await submit(page, "Save draft");
  await page.goto(`/admin/races/${raceIds.finale}/race-day`);
  await fill(page, { cautions: "4", cautionLaps: "22", marginOfVictory: "2.5 seconds" });
  await submit(page, "Save race-day details");
  await page.goto(`/admin/races/${raceIds.finale}/results`);
  page.once("dialog", (d) => d.accept());
  await submit(page, "Validate & publish");
  await expect(page.getByText("Results published", { exact: true })).toBeVisible();
});

test("public race page shows results, points, DNQs, qualifying and leaders", async ({ browser }) => {
  const pub = await browser.newPage({ baseURL: BASE_URL });
  await pub.goto(`/seasons/${YEAR}`);
  await pub.getByRole("link", { name: `P2 Opener ${RUN}`, exact: true }).click();
  await expect(pub.getByText(/Won by/)).toContainText(D("Alpha"));
  const results = pub.locator("table").first();
  // 20 for the win + 5 for leading a lap.
  await expect(results.locator("tr", { hasText: D("Alpha") })).toContainText("25");
  await expect(results.locator("tr", { hasText: D("Charlie") })).toContainText("DNF — Engine");
  await expect(pub.getByText("Did not start:")).toBeVisible();
  await expect(pub.getByText(`Delta Inline${RUN}`)).toBeVisible();
  await expect(pub.getByRole("heading", { name: "Qualifying" })).toBeVisible();
  await expect(pub.getByRole("heading", { name: "Lap Leaders" })).toBeVisible();
  await expect(pub.locator("aside")).toContainText(D("Bravo")); // pole
  await pub.close();
});

test("standings: champion decided by points; season page and record book agree", async ({ browser }) => {
  const pub = await browser.newPage({ baseURL: BASE_URL });
  await pub.goto(`/seasons/${YEAR}/standings`);
  await expect(pub.getByRole("heading", { name: "Final Point Standings" })).toBeVisible();
  const first = pub.locator("table").first().locator("tbody tr").first();
  await expect(first).toContainText(D("Bravo")); // 15+5 + 20+5 = 45 vs Alpha 25+15 = 40
  await expect(first).toContainText("45");
  await pub.goto(`/seasons/${YEAR}`);
  await expect(pub.getByText("Champion:")).toContainText(D("Bravo"));
  await pub.goto("/records");
  await expect(pub.getByRole("heading", { name: "Record Book", level: 1 })).toBeVisible();
  await pub.getByLabel("Search records or holders").fill(`Racer${RUN}`);
  await expect(pub.getByText("Most career wins")).toBeVisible();
  await pub.close();
});

test("correction to a published race needs a reason, then changes the champion", async ({ browser }) => {
  await page.goto(`/admin/races/${raceIds.finale}/results`);
  // Swap the top two: clear row 1 first so the positions never collide.
  await gridRow(page, 1, { fin: "" });
  await gridRow(page, 2, { fin: "1" });
  await gridRow(page, 1, { fin: "2" });
  await submit(page, "Save correction & recalculate");
  await expect(page.locator(`main [role="alert"]`).first()).toContainText(/reason/i);
  await page.locator('main [name="_reason"]').last().fill("Official finishing order corrected after protest");
  await submit(page, "Save correction & recalculate");
  await expect(page.getByText("Saved.")).toBeVisible();

  const pub = await browser.newPage({ baseURL: BASE_URL });
  await pub.goto(`/seasons/${YEAR}/standings`);
  // Alpha 25 + 20 = 45; Bravo 20 + (15 + 5) = 40.
  await expect(pub.locator("table").first().locator("tbody tr").first()).toContainText(D("Alpha"));
  await pub.close();
});

test("documented points adjustment flips the title back", async ({ browser }) => {
  await page.goto("/admin/seasons");
  await page.getByRole("link", { name: YEAR, exact: true }).click();
  await fill(page, { delta: "-10", personId: D("Alpha"), reason: "Test penalty: illegal carburetor" }, "Add adjustment");
  await submit(page, "Add adjustment");
  await expect(page.getByRole("cell", { name: "Test penalty: illegal carburetor" })).toBeVisible();
  const pub = await browser.newPage({ baseURL: BASE_URL });
  await pub.goto(`/seasons/${YEAR}/standings`);
  await expect(pub.locator("table").first().locator("tbody tr").first()).toContainText(D("Bravo"));
  await pub.close();
});

test("driver profile: career, season and track statistics with a race log", async ({ browser }) => {
  const pub = await browser.newPage({ baseURL: BASE_URL });
  await pub.goto("/drivers");
  await pub.getByRole("link", { name: `Racer${RUN}, Bravo` }).click();
  await expect(pub.getByRole("heading", { name: "Career Statistics" })).toBeVisible();
  await expect(pub.getByRole("heading", { name: "Season by Season" })).toBeVisible();
  await expect(pub.getByRole("heading", { name: "Track by Track" })).toBeVisible();
  await pub.getByRole("link", { name: "Races →" }).click();
  await expect(pub.getByRole("heading", { name: `At P2 Raceway ${RUN}` })).toBeVisible();
  await expect(pub.locator("tbody tr")).toHaveCount(2);
  await pub.goto("/tracks");
  await pub.getByRole("link", { name: `P2 Raceway ${RUN}`, exact: true }).click();
  await expect(pub.getByRole("heading", { name: "Track Records" })).toBeVisible();
  await expect(pub.getByRole("heading", { name: `Drivers at P2 Raceway ${RUN}` })).toBeVisible();
  await pub.close();
});

test("locked season refuses result edits", async () => {
  await page.goto("/admin/seasons");
  await page.getByRole("link", { name: YEAR, exact: true }).click();
  await page.locator('main [name="isLocked"]').check();
  await fill(page, { lockReason: "Verified" }, "Save season");
  await submit(page, "Save season");
  await expect(page.getByText("This season is locked")).toBeVisible();
  await page.goto(`/admin/races/${raceIds.opener}/results`);
  await page.getByLabel("lapsCompleted row 3", { exact: true }).fill("81");
  await page.locator('main [name="_reason"]').last().fill("Trying to edit a locked season");
  await submit(page, "Save correction & recalculate");
  await expect(page.locator(`main [role="alert"]`).first()).toContainText("locked");
});

test("stored statistics verify against a fresh calculation", async () => {
  await page.goto("/admin/statistics");
  await submit(page, "Verify now");
  await expect(page.getByText("Stored statistics match a fresh calculation")).toBeVisible();
});
