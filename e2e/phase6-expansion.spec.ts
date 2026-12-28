import { expect, test } from "@playwright/test";

/**
 * The 1987–1991 expansion's public pages: navigation, the Grand National
 * landing page, the Record Book series selector and the comparisons. Runs
 * after phase 3, whose imported 1987 season gives two drivers with results.
 */
test("navigation offers the Grand National Series and comparisons", async ({ page }) => {
  await page.goto("/");
  const nav = page.getByRole("navigation").first();
  await expect(nav.getByRole("link", { name: "Grand National" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Compare" })).toBeVisible();
  await page.goto("/grand-national");
  await expect(page.getByRole("heading", { name: "NASCAR Grand National Series" })).toBeVisible();
  await page.goto("/compare");
  await expect(page.getByRole("link", { name: "Driver vs. Driver" })).toBeVisible();
});

test("the Record Book takes a series and never breaks on All Series", async ({ page }) => {
  await page.goto("/records");
  await expect(page.getByRole("heading", { name: "Record Book" })).toBeVisible();
  await page.goto("/records?series=all");
  await expect(page.getByRole("heading", { name: "Record Book" })).toBeVisible();
  await page.goto("/records?series=nonsense");
  await expect(page.getByRole("heading", { name: "Record Book" })).toBeVisible();
});

test("two drivers compare head to head, with the method and the races", async ({ page }) => {
  await page.goto("/compare/drivers?a=alton-brisco&b=dewey-hargrove");
  const cmp = page.getByTestId("comparison");
  await expect(cmp).toBeVisible();
  await expect(cmp.getByRole("table", { name: "Career" })).toContainText("Starts");
  await expect(cmp.getByTestId("h2h-summary")).toContainText("Races both started");
  await expect(cmp).toContainText("A shared race weekend is not a shared race");
  await cmp.getByText(/Inspect the \d+ races/).first().click();
  await expect(cmp.getByRole("link", { name: /200/ }).first()).toBeVisible();
  // A single season narrows the scope; an unknown driver asks again.
  await page.goto("/compare/drivers?a=alton-brisco&b=dewey-hargrove&season=1987");
  await expect(page.getByTestId("comparison")).toContainText("1987 SEASON");
  await page.goto("/compare/drivers?a=alton-brisco&b=nobody-at-all");
  await expect(page.getByText("Choose two drivers from the list.")).toBeVisible();
});

test("real-life figures are shown only when verified", async ({ page }) => {
  await page.goto("/compare/real-life");
  await expect(page.getByRole("heading", { name: "Rewritten vs. Real Life" })).toBeVisible();
  // Every driver with archive races can be chosen, even with no real figures on file.
  await expect(page.locator("#real-drivers option[value='alton-brisco']")).toHaveCount(1);
  await expect(page.getByTestId("no-real-figures")).toBeVisible();
  await page.goto("/compare/real-life?driver=alton-brisco");
  // No approved reference lines in this archive: the archive side shows, the real side says so.
  await expect(page.getByTestId("real-life")).toContainText("Historical data unavailable");
});
