import { expect, test, type Page } from "@playwright/test";

/**
 * Phase 5 walkthrough: plan a season privately, approve canon, see the
 * continuity checker catch a champion that contradicts it, reopen with a
 * reason and correct it, record a check, document an exception, decide an
 * imported alternate-history proposal and trace its impact, attach a
 * research source — and confirm none of it reaches the public site. Builds
 * on the fictional 1987 test season imported by the Phase 3 walkthrough.
 */

const EMAIL = process.env.E2E_ADMIN_EMAIL ?? "admin@example.com";
const PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? "local-dev-password-1992";
const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const RUN = Date.now().toString(36).slice(-4);

test.describe.configure({ mode: "serial" });
let page: Page;

async function submit(p: Page, label: string | RegExp) {
  await p.getByRole("button", { name: label }).first().click();
  await p.waitForLoadState("networkidle");
}

/** Submit and wait for the action's redirect (each save redirects to a fresh URL). */
async function submitAndWait(p: Page, label: string) {
  const before = p.url();
  await p.getByRole("button", { name: label, exact: true }).click();
  await p.waitForURL((u) => u.href !== before);
  await p.waitForLoadState("networkidle");
}

const step = (name: string) => page.getByRole("table", { name: "Population checklist" }).getByRole("row").filter({ hasText: name });

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({ baseURL: BASE_URL });
  page = await context.newPage();
  await page.goto("/login");
  await page.fill('[name="email"]', EMAIL);
  await page.fill('[name="password"]', PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/admin$/);
});

test("archive completion is counted from the records", async () => {
  await page.getByRole("navigation", { name: "Administration" }).getByRole("link", { name: "Archive Completion" }).click();
  await expect(page.getByRole("heading", { name: "Archive Completion" })).toBeVisible();
  const figures = page.getByRole("table", { name: "Completion figures" });
  await expect(figures.getByRole("row").filter({ hasText: "Seasons approved complete" })).toContainText("0 / 44");
  const seasons = page.getByRole("table", { name: "Season population status" });
  await expect(seasons.getByRole("row").filter({ has: page.getByRole("link", { name: "1949", exact: true }) })).toContainText("Not started");
  await expect(seasons.getByRole("row").filter({ has: page.getByRole("link", { name: "1987", exact: true }) })).toContainText("3 / 3");
  await page.goto("/admin/canon?stage=NOT_STARTED&from=1980&to=1990");
  await expect(seasons.getByRole("link", { name: "1987", exact: true })).toHaveCount(0);
  await expect(seasons.getByRole("link", { name: "1986", exact: true })).toBeVisible();
});

test("planning a season is private until there is data", async () => {
  await page.goto("/admin/canon/1949");
  await expect(page.getByText("There is no 1949 season record yet")).toBeVisible();
  await page.locator('main [name="plannedRaceCount"]').fill("8");
  await page.locator('main [name="summary"]').fill(`The first season of the premier series ${RUN}.`);
  await submit(page, "Start the plan");
  await expect(page.getByText("Saved.", { exact: false }).first()).toBeVisible();
  await expect(page.locator('main [name="plannedRaceCount"]')).toHaveValue("8");
  const pub = await page.context().newPage();
  const res = await pub.goto("/seasons/1949");
  expect(res?.status()).toBe(404);
  await pub.close();
});

test("approved canon is checked against the calculated standings", async () => {
  await page.goto("/admin/canon/1987");
  await page.locator('main [name="plannedRaceCount"]').fill("3");
  await page.locator('main [name="pointsSystemId"]').selectOption({ label: "1987 Test Points" });
  await submit(page, "Start the plan");
  await expect(page.getByRole("button", { name: "Save plan" })).toBeVisible();
  const standings = page.locator("main form").filter({ has: page.getByRole("button", { name: "Save standings" }) });
  await standings.locator('[name="pos1"]').selectOption({ label: "Dewey Hargrove" });
  await standings.locator('[name="pos2"]').selectOption({ label: "Alton Brisco" });
  await submit(page, "Save standings");
  await page.goto("/admin/canon/1987");
  await expect(page.getByRole("table", { name: "Canon vs Calculation" })).toBeVisible();
  await page.locator('main input[name="note"]').fill("Planning meeting");
  await submit(page, "Approve canon");
  await expect(page.getByText(/The plan is read-only/)).toBeVisible();
  await expect(step("Champion verified")).toContainText("Calculated champion differs from the canon.");
  await expect(page.getByRole("table", { name: "Continuity findings" })).toContainText("Approved canon places Dewey Hargrove 1st in 1987; the calculated standings have Alton Brisco.");
  // Approved canon is read-only.
  await expect(page.getByRole("button", { name: "Save standings" })).toHaveCount(0);

  await page.getByText("Reopen the canon…").click();
  await page.locator('main textarea[name="reason"]').first().fill("Champion and runner-up were entered the wrong way round");
  await submit(page, "Reopen canon");
  await expect(page.getByRole("button", { name: "Save standings" })).toBeVisible();
  const fix = page.locator("main form").filter({ has: page.getByRole("button", { name: "Save standings" }) });
  await fix.locator('[name="pos1"]').selectOption({ label: "Alton Brisco" });
  await fix.locator('[name="pos2"]').selectOption({ label: "Dewey Hargrove" });
  await submit(page, "Save standings");
  await page.goto("/admin/canon/1987");
  await submit(page, "Approve canon");
  await expect(page.getByText(/The plan is read-only/)).toBeVisible();
  await expect(step("Champion verified")).toContainText("Calculated champion matches the canon.");

  await page.goto("/admin/history");
  await expect(page.getByRole("link", { name: "Reopened 1987 canon" })).toBeVisible();
});

test("continuity: record a check and document an exception", async () => {
  await page.goto("/admin/canon/1987");
  await expect(step("Continuity checked")).toContainText("Never checked.");
  await submit(page, "Record a check of 1987");
  await expect(page.getByText(/Last recorded check/)).toBeVisible();

  await page.goto("/admin/canon/continuity?from=1987&to=1987&level=warning");
  const findings = page.getByRole("table", { name: "Continuity findings" });
  const proposal = findings.getByRole("row").filter({ hasText: "Unapproved alternate-history decision" });
  await expect(proposal).toHaveCount(1);
  const status = page.getByRole("status");
  const before = await status.textContent();
  const first = findings.getByRole("row").nth(1);
  await first.getByText("Document as an intended exception…").click();
  await first.locator('textarea[name="reason"]').fill(`Intended for the test season ${RUN}`);
  await first.getByRole("button", { name: "Approve exception" }).click();
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("cell", { name: `Intended for the test season ${RUN}` })).toBeVisible();
  expect(await status.textContent()).not.toBe(before);
});

test("decisions: approve an imported proposal and trace what it touches", async () => {
  await page.goto("/admin/divergence?decision=PROPOSED");
  await page.getByRole("link", { name: "The invented 1987 test season" }).click();
  await expect(page.getByText("A proposal is not canon.")).toBeVisible();
  await page.locator('main [name="ref"]').fill("driver:alton-brisco");
  await submit(page, /^Link$/);
  await expect(page.locator('main a[href^="/admin/people/"]', { hasText: "Alton Brisco" }).first()).toBeVisible();
  await page.locator('main [name="decision"]').selectOption("APPROVED");
  await submit(page, "Record decision");
  await expect(page.getByText("approved", { exact: true }).first()).toBeVisible();
  const impact = page.locator("#impact");
  await expect(impact.getByRole("link", { name: "1987", exact: true })).toBeVisible();
  await expect(impact.getByRole("link", { name: "Alton Brisco" }).first()).toBeVisible();
  await page.goto("/admin/canon/continuity?from=1987&to=1987&level=warning");
  await expect(page.getByRole("table", { name: "Continuity findings" }).getByRole("row").filter({ hasText: "Unapproved alternate-history decision" })).toHaveCount(0);
});

test("research: attach a source to the season without making it canon", async () => {
  await page.goto("/admin/canon/1987");
  await page.getByRole("link", { name: "Add" }).first().click();
  await expect(page.locator('main [name="seasonYear"]')).toHaveValue("1987");
  await page.locator('main [name="title"]').fill(`Pinecrest program ${RUN}`);
  await page.locator('main [name="publisher"]').fill("Pinecrest Speedway");
  await page.locator('main [name="published"]').fill("1987-03");
  await page.locator('main [name="supports"]').fill("Lists the three-race schedule.");
  await page.locator('main [name="confidence"]').selectOption("SINGLE_SOURCE");
  await submit(page, "Add reference");
  await expect(page).toHaveURL(/\/admin\/research\/[^/?]+\?saved=1/);
  await page.goto("/admin/canon/1987");
  await expect(page.getByRole("link", { name: `Pinecrest program ${RUN}` })).toBeVisible();
  await expect(page.getByText("No season plan yet.")).toHaveCount(0);
});

test("storylines: a rivalry carried from one season into the next", async () => {
  await page.getByRole("navigation", { name: "Administration" }).getByRole("link", { name: "Storylines & Rivalries" }).click();
  await expect(page.getByRole("heading", { name: "Storylines & Rivalries" })).toBeVisible();
  await page.getByRole("link", { name: "New storyline" }).click();
  await page.locator('main [name="kind"]').selectOption("RIVALRY");
  await page.locator('main [name="title"]').fill(`Pinecrest feud ${RUN}`);
  await page.locator('main [name="startYear"]').fill("1987");
  await page.locator('main [name="notes"]').fill(`Possible feud ${RUN}`);
  await submit(page, "Propose storyline");
  await expect(page).toHaveURL(/\/admin\/storylines\/[^/?]+\?saved=1/);
  const url = page.url().split("?")[0]!;

  await page.getByPlaceholder(/^driver:slug, team:slug/).fill("driver:alton-brisco");
  await page.locator('main [name="role"]').fill("rival");
  await submitAndWait(page, "Link");
  await page.goto(url);
  await expect(page.locator("main").getByText("rival", { exact: true })).toBeVisible();

  await page.getByText("Add a beat…").click();
  await page.locator('main [name="year"]').fill("1986");
  await page.locator('main form').filter({ has: page.locator('[name="year"]') }).locator('[name="title"]').fill("Too early");
  await submit(page, "Add beat");
  await expect(page.getByRole("alert").filter({ hasText: /outside/ })).toBeVisible();
  await page.locator('main [name="year"]').fill("1987");
  await page.locator('main form').filter({ has: page.locator('[name="year"]') }).locator('[name="title"]').fill("Words after the Pinecrest finish");
  await submitAndWait(page, "Add beat");
  await page.goto(url);
  await expect(page.getByRole("table", { name: "Storyline beats" }).getByText("Words after the Pinecrest finish")).toBeVisible();

  await page.locator('main [name="decision"]').selectOption("APPROVED");
  await submitAndWait(page, "Record decision");
  await page.goto(url);
  await expect(page.locator("main").getByText("approved", { exact: true }).first()).toBeVisible();
  // Approved: it appears in the public news as a feature, with its beat.
  await expect(page.locator("main").getByText("published", { exact: true }).first()).toBeVisible();
  const href = await page.getByRole("link", { name: "public page" }).getAttribute("href");
  const visitor = await (await page.context().browser()!.newContext()).newPage();
  await visitor.goto(`${new URL(page.url()).origin}${href}`);
  await expect(visitor.getByRole("heading", { name: `Pinecrest feud ${RUN}` })).toBeVisible();
  await expect(visitor.locator("main").getByText(/Words after the Pinecrest finish/)).toBeVisible();
  expect(await visitor.content()).not.toContain(`Possible feud ${RUN}`);
  await visitor.close();

  await page.goto("/admin/canon/1987");
  await expect(page.getByRole("table", { name: "Carried forward" }).getByRole("link", { name: `Pinecrest feud ${RUN}` })).toBeVisible();
});

test("public pages show none of the canon machinery (an approved storyline appears only as its news article) and do not present the season as complete", async () => {
  const pub = await page.context().newPage();
  await pub.goto("/seasons/1987");
  await expect(pub.getByTestId("season-compiling")).toBeVisible();
  const html = await pub.content();
  for (const hidden of [`Pinecrest program ${RUN}`, "The invented 1987 test season", "Test data for the import system", "Champion and runner-up were entered", `Intended for the test season ${RUN}`, `Possible feud ${RUN}`]) {
    expect(html).not.toContain(hidden);
  }
  await pub.goto(`/drivers/alton-brisco`);
  expect(await pub.content()).not.toContain("The invented 1987 test season");
  await pub.close();
});
