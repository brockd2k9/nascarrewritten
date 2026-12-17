import { deflateSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";

/**
 * Phase 4 walkthrough: write, fact-check and publish an in-universe article,
 * see it in the public news archive; keep a future-dated article hidden;
 * upload a photograph and place it; add a timeline event; generate an
 * archive draft that still needs approval. Builds on the fictional 1987
 * test season imported by the Phase 3 walkthrough.
 */

const EMAIL = process.env.E2E_ADMIN_EMAIL ?? "admin@example.com";
const PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? "local-dev-password-1992";
const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const RUN = Date.now().toString(36).slice(-4);

test.describe.configure({ mode: "serial" });
let page: Page;
let articleUrl = "";

function png(w: number, h: number, seed: number) {
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Buffer) => {
    let c = 0xffffffff;
    for (const x of b) c = table[(c ^ x) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  const raw = Buffer.alloc((w + 1) * h, seed);
  for (let y = 0; y < h; y++) raw[y * (w + 1)] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

async function submit(p: Page, label: string | RegExp) {
  await p.getByRole("button", { name: label }).first().click();
  await p.waitForLoadState("networkidle");
}

async function newArticle(title: string, slug: string, date: string) {
  await page.goto("/admin/content/new?kind=ARTICLE");
  await page.locator('main [name="title"]').fill(title);
  await page.locator('main [name="slug"]').fill(slug);
  await page.locator('main [name="inUniverseDate"]').fill(date);
  await submit(page, "Create and open editor");
  await page.waitForURL(/\/admin\/content\/(?!new)[^/?]+$/);
}

async function publish() {
  page.once("dialog", (d) => d.accept());
  await submit(page, "Publish this draft");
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

test("article: preview, fact check, details, publish, and the news archive", async () => {
  await newArticle(`Brisco Clinches ${RUN}`, `brisco-clinches-${RUN}`, "1987-05-18");
  articleUrl = page.url();
  await page.locator('textarea[name="section.body"]').fill("Alton Brisco is the 1987 champion after {{starts driver:alton-brisco}} starts.");
  await page.getByRole("button", { name: "Preview & check facts" }).click();
  await expect(page.getByText("Alton Brisco is the 1987 champion after 3 starts.")).toBeVisible();
  await submit(page, "Save draft");
  await expect(page.getByText("Saved.")).toBeVisible();

  const details = page.locator("main form").filter({ has: page.getByRole("button", { name: "Save details" }) });
  await details.locator('[name="subtitle"]').fill("The title is settled at Pinecrest");
  await details.locator('[name="byline"]').fill("By the Staff");
  await details.locator('[name="category"]').selectOption("CHAMPIONSHIP_UPDATE");
  await details.locator('[name="tags"]').fill("title, pinecrest");
  await submit(page, "Save details");
  await page.locator('main [name="ref"]').fill("driver:alton-brisco");
  await submit(page, /^Add$/);
  await expect(page.getByText("driver:alton-brisco", { exact: true })).toBeVisible();

  await publish();
  await expect(page.getByText(/^Published\./)).toBeVisible();

  const pub = await page.context().newPage();
  await pub.goto("/news");
  await expect(pub.getByRole("link", { name: `Brisco Clinches ${RUN}` }).first()).toBeVisible();
  await pub.goto("/news?category=CHAMPIONSHIP_UPDATE&driver=alton-brisco");
  await expect(pub.getByRole("link", { name: `Brisco Clinches ${RUN}` }).first()).toBeVisible();
  await pub.goto("/news?q=nothing-matches-this");
  await expect(pub.getByRole("link", { name: `Brisco Clinches ${RUN}` })).toHaveCount(0);
  await pub.goto(`/news/brisco-clinches-${RUN}`);
  await expect(pub.getByRole("heading", { name: `Brisco Clinches ${RUN}` })).toBeVisible();
  await expect(pub.getByText("By the Staff")).toBeVisible();
  await expect(pub.getByText("after 3 starts")).toBeVisible();
  await expect(pub.getByRole("link", { name: "Alton Brisco" }).first()).toBeVisible();
  await pub.close();
});

test("a text that contradicts the results cannot be published", async () => {
  await newArticle(`Wrong Champion ${RUN}`, `wrong-champion-${RUN}`, "1987-05-18");
  await page.locator('textarea[name="section.body"]').fill("Dewey Hargrove won the 1987 championship.");
  await submit(page, "Save draft");
  await expect(page.getByText(/fact-check error/)).toBeVisible();
  await publish();
  await expect(page.locator('main [role="alert"]').first()).toContainText("cannot be published");
  const res = await page.request.get(`/news/wrong-champion-${RUN}`);
  expect(res.status()).toBe(404);
});

test("an article dated after the present stays hidden", async () => {
  await newArticle(`Spring Preview ${RUN}`, `spring-preview-${RUN}`, "1992-03-01");
  await page.locator('textarea[name="section.body"]').fill("The new season opens soon.");
  await submit(page, "Save draft");
  await publish();
  await expect(page.getByText(/^Published\./)).toBeVisible();
  const anon = await page.context().browser()!.newContext({ baseURL: BASE_URL });
  const res = await anon.request.get(`/news/spring-preview-${RUN}`);
  expect(res.status()).toBe(404);
  const list = await (await anon.request.get("/news")).text();
  expect(list).not.toContain(`Spring Preview ${RUN}`);
  await anon.close();
});

test("photographs: upload, credit left unknown, placed on the article", async () => {
  await page.goto("/admin/media");
  const form = page.locator("main form").filter({ has: page.getByRole("button", { name: "Upload" }) });
  await form.locator('input[type="file"]').setInputFiles({ name: "victory.png", mimeType: "image/png", buffer: png(8, 6, Number.parseInt(RUN, 36) % 200) });
  await form.locator('[name="title"]').fill(`Victory lane ${RUN}`);
  await form.locator('[name="slug"]').fill(`victory-lane-${RUN}`);
  await form.locator('[name="caption"]').fill("Alton Brisco in victory lane");
  await form.locator('[name="year"]').fill("1987");
  await submit(page, "Upload");
  await page.waitForURL(/\/admin\/media\/[^/?]+/);

  await page.goto(articleUrl);
  const place = page.locator("main form").filter({ has: page.getByRole("button", { name: "Place photo" }) });
  await place.locator('[name="media"]').fill(`victory-lane-${RUN}`);
  await place.locator('[name="role"]').selectOption("PRIMARY");
  await submit(page, "Place photo");

  const pub = await page.context().newPage();
  await pub.goto(`/news/brisco-clinches-${RUN}`);
  const fig = pub.locator("figure").first();
  await expect(fig).toContainText("Alton Brisco in victory lane");
  await expect(fig).toContainText("Photographer unknown");
  const src = await fig.locator("img").getAttribute("src");
  expect((await pub.request.get(src!)).headers()["content-type"]).toBe("image/png");
  await pub.close();
});

test("timeline: a curated event appears on the public timeline", async () => {
  await page.goto("/admin/timeline");
  const form = page.locator("main form").filter({ has: page.getByRole("button", { name: "Add event" }) });
  await form.locator('[name="year"]').fill("1987");
  await form.locator('[name="category"]').selectOption("RULE_CHANGE");
  await form.locator('[name="title"]').fill(`Pit road speed limit adopted ${RUN}`);
  await submit(page, "Add event");
  const pub = await page.context().newPage();
  await pub.goto("/timeline?category=RULE_CHANGE&detail=3");
  await expect(pub.getByText(`Pit road speed limit adopted ${RUN}`)).toBeVisible();
  await pub.goto("/timeline?decade=1980&detail=1");
  await expect(pub.getByRole("link", { name: "Alton Brisco wins the 1987 championship" })).toBeVisible();
  await pub.close();
});

test("drafting assistant: an archive draft is saved unpublished and needs approval", async () => {
  await page.goto("/admin/content/new?kind=MANUFACTURER_HISTORY");
  await page.locator('main [name="targetId"]').selectOption({ label: "Ford" });
  await page.locator('main [name="title"]').fill("Ford in the Premier Series");
  await submit(page, "Create and open editor");
  await page.waitForURL(/\/admin\/content\/(?!new)[^/?]+$/);
  await submit(page, "Generate draft");
  await expect(page.getByText(/A generated draft was saved/)).toBeVisible();
  await expect(page.getByText("FACTS AS OF", { exact: false }).first()).toBeAttached();
  await publish();
  await expect(page.locator('main [role="alert"]').first()).toContainText("AI-assisted");
  await page.locator('input[name="confirmAiReview"]').check();
  await publish();
  await expect(page.getByText(/^Published\./)).toBeVisible();
});

test("front page shows the featured story and the archive links", async () => {
  const pub = await page.context().newPage();
  await pub.goto("/");
  await expect(pub.getByRole("link", { name: "The news archive →" })).toBeVisible();
  await expect(pub.getByRole("link", { name: `Brisco Clinches ${RUN}` }).first()).toBeVisible();
  await pub.close();
});
