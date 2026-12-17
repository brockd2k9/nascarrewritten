import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

/**
 * Phase 3 walkthrough: import the fictional 1987 test season (a fixture —
 * never archive data) through the admin wizard, check that the dry run
 * writes nothing, approve it, and see the public statistics update. Then
 * re-upload one race as CSV with a changed finish and check that the
 * wizard shows the difference and asks for a decision. Runs against the
 * _test database only.
 */

const EMAIL = process.env.E2E_ADMIN_EMAIL ?? "admin@example.com";
const PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? "local-dev-password-1992";
const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const FIXTURE = path.resolve("e2e/fixtures/import/test-season-1987.json");

test.describe.configure({ mode: "serial" });
let page: Page;
let batchUrl = "";

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({ baseURL: BASE_URL });
  page = await context.newPage();
  await page.goto("/login");
  await page.fill('[name="email"]', EMAIL);
  await page.fill('[name="password"]', PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/admin$/);
});

test("templates download for signed-in admins only", async ({ request }) => {
  const anon = await request.get(`${BASE_URL}/admin/import/templates/results.csv`);
  expect(anon.status()).toBe(401);
  const res = await page.request.get("/admin/import/templates/results.csv");
  expect(res.ok()).toBe(true);
  expect((await res.text()).split("\n")[0]).toMatch(/season/i);
  const json = await page.request.get("/admin/import/templates/season.json");
  expect(json.ok()).toBe(true);
  expect(Object.keys(await json.json())).toContain("races");
});

test("upload the season and see the dry run without writing anything", async () => {
  await page.goto("/admin/import");
  await page.locator('input[name="files"]').setInputFiles(FIXTURE);
  await page.locator('input[name="label"]').fill("1987 test season (fixture)");
  await page.getByRole("button", { name: "Upload and continue" }).click();
  await page.waitForURL(/\/admin\/import\/[^/]+\?step=resolve/);
  batchUrl = page.url().split("?")[0] ?? "";
  await expect(page.getByRole("heading", { name: "Needs your decision or check (0)" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /New records to be created \(\d+\)/ })).toBeVisible();
  await page.getByText(/Show \d+ new records/).click();
  await expect(page.getByText("Alton Brisco").first()).toBeVisible();

  // The preview must not have written anything public.
  const before = await page.request.get("/seasons/1987");
  expect(before.status()).toBe(404);

  await page.goto(`${batchUrl}?step=review`);
  await expect(page.getByRole("button", { name: "Approve and commit import" })).toBeVisible();
  await expect(page.getByText("Brisco 200").first()).toBeVisible();
  await expect(page.getByText(/Errors \(block the import\)/)).toHaveCount(0);
});

test("approve without the confirmation box is refused", async () => {
  await page.goto(`${batchUrl}?step=review`);
  await page.getByRole("button", { name: "Approve and commit import" }).click();
  await page.waitForLoadState("networkidle");
  await expect(page.getByText(/confirm/i).first()).toBeVisible();
  expect((await page.request.get("/seasons/1987")).status()).toBe(404);
});

test("approve and commit, then the statistics are rebuilt and verified", async () => {
  await page.goto(`${batchUrl}?step=review`);
  await page.locator('input[name="reason"]').first().fill("Fictional test season for the import walkthrough");
  await page.locator('input[name="confirm"]').check();
  await page.getByRole("button", { name: "Approve and commit import" }).click();
  await page.waitForURL(/step=done/, { timeout: 120_000 });
  await expect(page.getByText("Rebuilt and verified")).toBeVisible();
  await expect(page.getByText(/1987 driver champion: none → Alton Brisco/i)).toBeVisible();
});

test("public pages show the imported season", async () => {
  await page.goto("/seasons/1987/standings");
  const row = page.locator("tr").filter({ hasText: "Alton Brisco" }).first();
  await expect(row).toContainText("535");
  await expect(page.locator("tr").filter({ hasText: "Dewey Hargrove" }).first()).toContainText("530");

  await page.goto("/seasons/1987");
  await expect(page.getByText("Harbor 300").first()).toBeVisible();
  await page.getByRole("link", { name: "Harbor 300" }).first().click();
  await expect(page.getByText(/red flag/i).first()).toBeVisible();

  await page.goto("/drivers");
  await page.getByRole("link", { name: /Alton Brisco|Brisco, Alton/ }).first().click();
  await expect(page.getByText("1987").first()).toBeVisible();
});

test("import history lists the batch with a downloadable report", async () => {
  await page.goto("/admin/import");
  const row = page.locator("tr").filter({ hasText: "1987 test season (fixture)" });
  await expect(row).toBeVisible();
  await expect(row).toContainText(/Committed/i);
  const report = await page.request.get(`${batchUrl}/report.csv`);
  expect(report.ok()).toBe(true);
  expect(await report.text()).toMatch(/level/i);
});

test("a conflicting CSV race is compared, decided, committed with a reason and rolled back", async () => {
  const csv = [
    "Season,Race,Round,Fin,Driver,Team,Car,Laps,Status",
    "1987,Brisco 200,1,1,Dewey Hargrove,Hargrove Motorsports,Ford,200,Running",
    "1987,Brisco 200,1,2,Alton Brisco,Brisco Brothers Racing,Chevrolet,200,Running",
  ].join("\n");
  await page.goto("/admin/import");
  await page.locator('input[name="files"]').setInputFiles({ name: "brisco-200-fix.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.locator('select[name="type"]').selectOption("results");
  await page.getByRole("button", { name: "Upload and continue" }).click();
  await page.waitForURL(/step=map/);
  await page.getByRole("button", { name: /Run dry run/ }).first().click();
  await page.waitForURL(/step=(resolve|review)/);
  const url = page.url().split("?")[0] ?? "";
  await page.goto(`${url}?step=review`);

  // The existing race is compared, not overwritten: a decision is required.
  const race = page.locator("tr").filter({ has: page.getByRole("link", { name: /Brisco 200/ }) }).first();
  await expect(race.getByText(/compare archive → import/)).toBeVisible();
  await expect(race.getByText("public")).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve and commit import" })).toHaveCount(0);

  await race.getByLabel("update archive").check();
  await page.getByRole("button", { name: "Save race decisions and re-run dry run" }).click();
  await page.waitForLoadState("networkidle");
  await expect(page.getByText(/changes races whose results are already public/)).toBeVisible();

  // Nothing changed publicly while reviewing.
  await page.goto("/seasons/1987/standings");
  await expect(page.locator("tr").filter({ hasText: "Alton Brisco" }).first()).toContainText("535");

  // Updating published history needs a reason.
  await page.goto(`${url}?step=review`);
  await page.locator('input[name="confirm"]').check();
  await page.getByRole("button", { name: "Approve and commit import" }).click();
  await page.waitForLoadState("networkidle");
  await expect(page.getByText(/reason/i).first()).toBeVisible();
  expect(page.url()).not.toMatch(/step=done/);

  await page.locator('input[name="reason"]').first().fill("Corrected finishing order per the test fixture");
  await page.locator('input[name="confirm"]').check();
  await page.getByRole("button", { name: "Approve and commit import" }).click();
  await page.waitForURL(/step=done/, { timeout: 120_000 });
  await expect(page.getByText("Rebuilt and verified")).toBeVisible();

  await page.goto("/seasons/1987/standings");
  await expect(page.locator("tr").filter({ hasText: "Alton Brisco" }).first()).not.toContainText("535");

  // Roll the correction back: the original standings return.
  await page.goto(`${url}?step=done`);
  await page.locator("form").filter({ has: page.getByRole("button", { name: "Roll back import" }) }).locator('input[name="reason"]').fill("Test rollback");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Roll back import" }).click();
  await page.waitForLoadState("networkidle");
  await expect(page.getByText(/Rolled back/i).first()).toBeVisible();
  await page.goto("/seasons/1987/standings");
  await expect(page.locator("tr").filter({ hasText: "Alton Brisco" }).first()).toContainText("535");
});
