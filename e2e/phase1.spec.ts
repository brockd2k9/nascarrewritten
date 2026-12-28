import { expect, test, type Page } from "@playwright/test";

/**
 * Phase 1 walkthrough: authentication, every admin section, audit history,
 * season locking, the draft → publish workflow, and the public archive under
 * the universe clock. Requires a freshly migrated + seeded test database.
 */

const EMAIL = process.env.E2E_ADMIN_EMAIL ?? "admin@example.com";
const PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? "local-dev-password-1992";
const RUN = Date.now().toString(36).slice(-4);

test.describe.configure({ mode: "serial" });

let page: Page;

/** Fill fields, scoped to the form whose submit button is `formButton` when a page has several forms. */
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

const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:3000";

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({ baseURL: BASE_URL });
  page = await context.newPage();
});

test("admin requires sign-in", async ({ browser }) => {
  const anon = await browser.newPage();
  await anon.goto("/admin/seasons");
  await expect(anon).toHaveURL(/\/login/);
  await anon.close();
});

test("wrong password is refused, correct password signs in", async () => {
  await page.goto("/login");
  await page.fill('[name="email"]', EMAIL);
  await page.fill('[name="password"]', "wrong-password-123");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator(`main [role="alert"]`).first()).toContainText("Incorrect email or password");
  await page.fill('[name="password"]', PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
});

test("points system: validation keeps input, then saves", async () => {
  await page.goto("/admin/points-systems/new");
  await fill(page, { name: `Test table ${RUN}`, positions: "10, x" });
  await submit(page, "Create points system");
  await expect(page.locator(`main [role="alert"]`).first()).toBeVisible();
  await expect(page.locator('main [name="positions"]')).toHaveValue("10, x");
  await fill(page, { positions: "10, 8, 6, 5" });
  await submit(page, "Create points system");
  await expect(page.getByText("Saved.")).toBeVisible();
  await expect(page.getByRole("cell", { name: "4th" })).toBeVisible();
});

test("seasons 1991 and 1992", async () => {
  for (const [year, status] of [["1991", "Complete"], ["1992", "Planned"]] as const) {
    await page.goto("/admin/seasons/new");
    await fill(page, { year, status, driverPointsSystemId: `Test table ${RUN}` });
    await submit(page, "Create season");
    await expect(page.getByRole("heading", { name: `${year} Season` })).toBeVisible();
  }
});

test("track with a layout", async () => {
  await page.goto("/admin/tracks/new");
  await fill(page, { name: `Test Speedway ${RUN}`, city: "Testville", state: "N.C.", openedYear: "1949" });
  await submit(page, "Create track");
  await expect(page.getByText("Saved.")).toBeVisible();
  await fill(page, { name: "Half-mile dirt oval", lengthMiles: "0.5", surface: "Dirt", shape: "Oval", validFrom: "1949" }, "Add layout");
  await submit(page, "Add layout");
  await expect(page.getByRole("link", { name: "Half-mile dirt oval" })).toBeVisible();
});

test("races: a completed 1991 race and a scheduled 1992 race", async () => {
  await page.goto("/admin/races/new");
  await fill(page, {
    seasonId: "1991 Cup",
    sequence: "1",
    round: "1",
    name: `Test 200 ${RUN}`,
    when: "1991-02-03",
    status: "Completed",
    trackId: `Test Speedway ${RUN}`,
    scheduledLaps: "200",
    actualLaps: "200",
  });
  await page.locator('main [name="layoutId"]').selectOption({ label: `Test Speedway ${RUN} — Half-mile dirt oval (1949–)` });
  await submit(page, "Create race");
  await expect(page.getByText("Saved.")).toBeVisible();

  await page.goto("/admin/races/new");
  await fill(page, {
    seasonId: "1992 Cup",
    sequence: "1",
    round: "1",
    name: `Test 500 ${RUN}`,
    when: "1992-02-16",
    trackId: `Test Speedway ${RUN}`,
  });
  await submit(page, "Create race");
  await expect(page.getByText("Saved.")).toBeVisible();
});

test("people: partial birth date, hidden prospect, alias, timeline", async () => {
  await page.goto("/admin/people/new");
  await fill(page, { firstName: "Testy", lastName: `Driver${RUN}`, birth: "1937", hometown: "Testville, N.C." });
  await submit(page, "Create person");
  await expect(page.getByText("Saved.")).toBeVisible();
  await fill(page, { alias: `T. Driver${RUN}` }, "Add alias");
  await submit(page, "Add alias");
  await expect(page.getByRole("cell", { name: `T. Driver${RUN}` })).toBeVisible();
  await fill(page, { when: "1948-06", title: "Wins local modified title" }, "Add event");
  await submit(page, "Add event");
  await expect(page.getByText("Wins local modified title")).toBeVisible();

  await page.goto("/admin/people/new");
  await fill(page, { firstName: "Future", lastName: `Prospect${RUN}`, birth: "1971-08-04" });
  await page.locator('main [name="isPublic"]').uncheck();
  await submit(page, "Create person");
  await expect(page.getByText("Saved.")).toBeVisible();

  await page.goto("/admin/people/new");
  await fill(page, { firstName: "Bad", lastName: "Dates", birth: "1950-02-30" });
  await submit(page, "Create person");
  await expect(page.getByText("Not a real calendar date")).toBeVisible();
});

test("team with an owner, manufacturer with a model", async () => {
  await page.goto("/admin/teams/new");
  await fill(page, { name: `Test Racing ${RUN}`, foundedYear: "1949" });
  await submit(page, "Create team");
  await page.locator('main [name="personId"]').selectOption({ label: `Driver${RUN}, Testy (not marked owner)` });
  await fill(page, { start: "1949" }, "Add owner");
  await submit(page, "Add owner");
  await expect(page.getByRole("link", { name: `Testy Driver${RUN}` })).toBeVisible();

  await page.goto("/admin/manufacturers/new");
  await fill(page, { name: `Testmobile ${RUN}`, country: "USA" });
  await submit(page, "Create manufacturer");
  await fill(page, { name: "Rocket 88", firstYear: "1949", lastYear: "1951" }, "Add model");
  await submit(page, "Add model");
  await expect(page.getByRole("cell", { name: "Rocket 88" })).toBeVisible();
});

test("recap: draft stays private until published", async () => {
  await page.goto("/admin/races?season=");
  await page.getByRole("link", { name: `Test 200 ${RUN}` }).click();
  await page.getByRole("link", { name: "Write a recap" }).click();
  await submit(page, "Create and open editor");
  await page.locator('textarea[name="section.recap"]').fill(`Testy Driver${RUN} won the opener under clear skies.\n\nSecond paragraph.`);
  await submit(page, "Save draft");
  await expect(page.getByText("Saved.")).toBeVisible();

  const pub = await page.context().newPage();
  await pub.goto("/seasons/1991");
  await pub.getByRole("link", { name: `Test 200 ${RUN}` }).click();
  await pub.waitForURL(/\/seasons\/1991\/races\//);
  await expect(pub.getByRole("heading", { name: `Test 200 ${RUN}` })).toBeVisible();
  await expect(pub.getByText("won the opener")).toHaveCount(0);

  page.once("dialog", (d) => d.accept());
  await submit(page, "Publish this draft");
  await expect(page.getByText("Published.")).toBeVisible();

  await pub.reload();
  await expect(pub.getByText("won the opener")).toBeVisible();
  // Unknown race statistics render as unknown, never as zero.
  await expect(pub.locator("aside").getByText("Cautions")).toBeVisible();
  await expect(pub.locator('aside [title="Unknown"]').first()).toBeVisible();
  await pub.close();
});

test("locked season refuses race edits; unlocking needs a reason", async () => {
  await page.goto("/admin/seasons");
  await page.getByRole("link", { name: "1991", exact: true }).click();
  await page.locator('main [name="isLocked"]').check();
  await fill(page, { lockReason: "Verified against official results" });
  await submit(page, "Save season");
  await expect(page.getByText("This season is locked")).toBeVisible();

  await page.goto("/admin/races?season=");
  await page.getByRole("link", { name: `Test 200 ${RUN}` }).click();
  await fill(page, { attendance: "41000" });
  await submit(page, "Save race");
  await expect(page.locator(`main [role="alert"]`).first()).toContainText("locked");

  await page.goto("/admin/seasons");
  await page.getByRole("link", { name: "1991", exact: true }).click();
  await page.locator('main [name="isLocked"]').uncheck();
  await submit(page, "Save season");
  await expect(page.locator(`main [role="alert"]`).first()).toContainText("requires a reason");
  await fill(page, { _reason: "Correcting caution count" }, "Save season");
  await submit(page, "Save season");
  await expect(page.getByText("Saved.")).toBeVisible();
});

test("change history records before/after", async () => {
  await page.goto("/admin/history");
  await page.getByRole("link", { name: "Updated 1991 season" }).first().click();
  await expect(page.getByRole("cell", { name: "isLocked" })).toBeVisible();
  await expect(page.getByText("Correcting caution count")).toBeVisible();
});

test("renamed slugs keep old public URLs working", async () => {
  await page.goto("/admin/tracks");
  await page.getByRole("link", { name: `Test Speedway ${RUN}` }).click();
  const oldSlug = await page.locator('main [name="slug"]').first().inputValue();
  await page.locator('main [name="slug"]').first().fill(`renamed-${oldSlug}`);
  await submit(page, "Save track");
  await expect(page.getByText("Saved.")).toBeVisible();
  const pub = await page.context().newPage();
  await pub.goto(`/tracks/${oldSlug}`);
  await expect(pub).toHaveURL(new RegExp(`/tracks/renamed-${oldSlug}$`));
  await pub.close();
});

test("public archive respects the universe clock", async ({ browser }) => {
  const pub = await browser.newPage();
  await pub.goto("/");
  await expect(pub.getByText("Records complete through the 1991 season")).toBeVisible();
  await expect(pub.getByRole("link", { name: `Test 500 ${RUN}` })).toBeVisible(); // 1992 schedule
  await expect(pub.getByRole("link", { name: `Test 200 ${RUN}` }).first()).toBeVisible(); // this week in history

  // The driver index lists only drivers who have raced (active, then not active); Testy has no races.
  await pub.goto("/drivers");
  await expect(pub.getByRole("heading", { name: "Active" })).toBeVisible();
  await expect(pub.getByRole("heading", { name: "Not active" })).toBeVisible();
  await expect(pub.getByText(`Prospect${RUN}`)).toHaveCount(0);
  expect((await pub.goto(`/drivers/testy-driver${RUN.toLowerCase()}`))?.status()).toBe(200);
  await expect(pub.locator("aside").getByText("1937")).toBeVisible();
  await expect(pub.getByText("Wins local modified title")).toBeVisible();
  await pub.close();
});
