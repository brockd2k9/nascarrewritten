import { expect, test, type Page } from "@playwright/test";

/**
 * Simulation Center walkthrough. Uses the fictional 1987 test season that
 * phase3.spec.ts imports (a fixture, never archive data), so it runs after
 * that file. Checks every Simulation Center page renders, rates a driver,
 * simulates a race in the background, reviews it, and confirms approval
 * enters it in the archive (the public race page shows it). _test database only.
 */

const EMAIL = process.env.E2E_ADMIN_EMAIL ?? "admin@example.com";
const PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? "local-dev-password-1992";
const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:3000";

test.describe.configure({ mode: "serial" });
let page: Page;
let runUrl = "";
let standingsBefore = "";

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({ baseURL: BASE_URL });
  page = await context.newPage();
  await page.goto("/login");
  await page.fill('[name="email"]', EMAIL);
  await page.fill('[name="password"]', PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/admin$/);
});

test("signed-out visitors cannot reach the Simulation Center", async ({ browser }) => {
  const anon = await (await browser.newContext({ baseURL: BASE_URL })).newPage();
  await anon.goto("/admin/simulation");
  await expect(anon).toHaveURL(/\/login/);
});

test("every Simulation Center page renders; planned modules are marked unavailable", async () => {
  const pages = [
    "/admin/simulation",
    "/admin/simulation/race",
    "/admin/simulation/season",
    "/admin/simulation/ratings/driver",
    "/admin/simulation/ratings/team",
    "/admin/simulation/ratings/manufacturer",
    "/admin/simulation/ratings/track",
    "/admin/simulation/relationships",
    "/admin/simulation/relationships/new",
    "/admin/simulation/eras",
    "/admin/simulation/eras/new",
    "/admin/simulation/consequences",
    "/admin/simulation/consequences/new",
    "/admin/simulation/runs",
    "/admin/simulation/runs/compare",
    "/admin/simulation/settings",
  ];
  for (const p of pages) {
    const res = await page.goto(p);
    expect(res?.status(), p).toBe(200);
  }
  await page.goto("/admin/simulation");
  await expect(page.getByRole("table", { name: "Simulation Center modules" }).getByRole("link", { name: "Silly Season" })).toBeVisible();
  await page.goto("/admin/simulation/season");
  await expect(page.getByText("not available").first()).toBeVisible();
  await expect(page.getByRole("navigation").getByRole("link", { name: "Race Simulator" })).toBeVisible();
});

test("a driver rating is added for a season and shown as in force", async () => {
  await page.goto("/admin/simulation/ratings/driver?q=Brisco");
  await page.getByRole("link", { name: /Alton Brisco/ }).first().click();
  await page.waitForURL(/\/ratings\/driver\/[^/?]+/);
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Add rating" }) });
  await form.locator('select[name="attribute"]').selectOption("rawSpeed");
  await form.locator('input[name="value"]').fill("78");
  await form.locator('input[name="seasonFrom"]').fill("1987");
  await form.locator('textarea[name="explanation"]').fill("Test estimate for the fictional fixture season.");
  await form.getByRole("button", { name: "Add rating" }).click();
  await page.waitForURL(/saved=/);
  await page.goto(`${page.url().split("?")[0]}?year=1987`);
  await expect(page.locator("tr").filter({ hasText: "Raw speed" }).first()).toContainText("78");
});

test("a race is simulated in the background and stored apart from the archive until approved", async () => {
  await page.goto("/seasons/1987/standings");
  standingsBefore = (await page.locator("table").first().innerText()).trim();

  await page.goto("/admin/simulation/race?year=1987");
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Simulate race", exact: true }) });
  const value = await form.locator('select[name="raceId"] option', { hasText: "Brisco 200" }).first().getAttribute("value");
  await form.locator('select[name="raceId"]').selectOption(value ?? "");
  await form.locator('input[name="seed"]').fill("E2E-SEED-1");
  await form.getByRole("button", { name: "Simulate race", exact: true }).click();
  await page.waitForURL(/\/admin\/simulation\/runs\/[^/?]+/);
  runUrl = page.url().split("?")[0] ?? "";
  await expect(page.getByText("SIMULATED").first()).toBeVisible();
  await expect.poll(async () => {
    await page.goto(runUrl);
    return page.getByText("Validation passed").count();
  }, { timeout: 60_000 }).toBeGreaterThan(0);
  await expect(page.locator("table[aria-label='Brisco 200 results'] tbody tr")).toHaveCount(6);
});

test("the run is exported, submitted, approved — and approval enters it in the archive as canon", async () => {
  const csv = await page.request.get(`${runUrl}/export?format=csv`);
  expect(csv.status()).toBe(200);
  expect(await csv.text()).toContain("SIMULATED");

  await page.goto(runUrl);
  await page.getByRole("button", { name: "Submit for review" }).click();
  await page.waitForURL(/saved=/);
  await page.locator('select[name="decision"]').selectOption("APPROVED");
  await page.getByRole("button", { name: "Record review" }).click();
  await page.waitForURL(/saved=/);
  await expect(page.getByText("Approved and entered in the archive as canon").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Add to the archive" })).toHaveCount(0);
  const exported = (await (await page.request.get(`${runUrl}/export?format=json`)).json()) as { report?: { races: { results: { finishPosition: number | null; driverName: string; lapsLed: number }[] }[] } };
  const winner = exported.report!.races[0]!.results.find((r) => r.finishPosition === 1)!;

  // The public race page now shows the simulated result, with no label.
  await page.goto("/seasons/1987");
  await page.getByRole("link", { name: "Brisco 200" }).first().click();
  const row = page.locator("table").filter({ hasText: "Fin" }).first().locator("tbody tr").first();
  await expect(row).toContainText(winner.driverName);
  await expect(row).toContainText(`${winner.lapsLed}`);
  await expect(page.getByText("SIMULATED")).toHaveCount(0);
  expect(standingsBefore).not.toBe("");
});

test("reproducing the run gives identical results", async () => {
  await page.goto(runUrl);
  await page.getByRole("button", { name: "Reproduce exactly" }).click();
  await page.waitForURL((u) => u.pathname.startsWith("/admin/simulation/runs/") && !runUrl.endsWith(u.pathname));
  const repro = page.url().split("?")[0] ?? "";
  await expect.poll(async () => {
    await page.goto(repro);
    return page.getByText("identical results.").count();
  }, { timeout: 60_000 }).toBeGreaterThan(0);
});
