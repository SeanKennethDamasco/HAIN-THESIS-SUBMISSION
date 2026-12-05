// Image-only Ads interaction tests. Every API request is mocked and other
// network traffic is blocked; no backend or database is used.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { chromium } from "playwright";

const root = resolve(process.env.HAIN_TEST_BUILD || "");
if (!process.env.HAIN_TEST_BUILD || !process.env.HAIN_TEST_CHROMIUM) throw Error("Set HAIN_TEST_BUILD and HAIN_TEST_CHROMIUM");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml" };
const tokenFor = (role) => "e30." + Buffer.from(JSON.stringify({ id: 1, role, first_name: "Test", last_name: "Admin", exp: 4102444800 })).toString("base64url") + ".fake";
let browser;
let server;
let base;

before(async () => {
  server = createServer(async (req, res) => {
    const pathname = new URL(req.url, "http://localhost").pathname;
    let path = resolve(root, "." + pathname);
    if (path !== root && !path.startsWith(root + sep)) return res.writeHead(403).end();
    if (!extname(path)) path = resolve(root, "index.html");
    try {
      const body = await readFile(path);
      res.writeHead(200, { "content-type": TYPES[extname(path)] || "application/octet-stream" });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({
    executablePath: process.env.HAIN_TEST_CHROMIUM,
    headless: true,
    args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "--disable-background-networking"],
  });
});

after(async () => {
  await browser?.close();
  if (server) await new Promise((done) => server.close(done));
});

async function open({ view = "ads", role = "super_admin", overrides = {} } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 900 } });
  const calls = [];
  const unexpected = [];
  await ctx.addInitScript(({ token, view }) => {
    localStorage.setItem("token", token);
    localStorage.setItem("token_expiry", String(Date.now() + 3600000));
    localStorage.setItem("hain-admin-active-view", view);
  }, { token: tokenFor(role), view });
  await ctx.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === base && !url.pathname.startsWith("/api/")) return route.continue();
    if (!["xhr", "fetch"].includes(req.resourceType()) || !url.pathname.startsWith("/api/")) return route.abort("blockedbyclient");
    const headers = {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "*",
      "access-control-allow-methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS",
      "content-type": "application/json",
    };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 200, headers, body: "{}" });
    calls.push({ method: req.method(), path: url.pathname, params: Object.fromEntries(url.searchParams) });
    const match = Object.entries(overrides).find(([suffix]) => url.pathname.endsWith(suffix))?.[1];
    if (match) {
      const reply = typeof match === "function" ? match(url, req) : match;
      return route.fulfill({ status: reply.status ?? 200, headers, body: JSON.stringify(reply.body) });
    }
    if (url.pathname.endsWith("/session-status")) return route.fulfill({ status: 200, headers, body: '{"active":true}' });
    if (url.pathname === "/api/ads" || /^\/api\/ads\/[^/]+$/.test(url.pathname) || url.pathname === "/api/ads/capabilities" || url.pathname === "/api/ads/image" || /^\/api\/ads\/[^/]+\/(archive|unarchive)$/.test(url.pathname)) {
      return route.fulfill({ status: 200, headers, body: JSON.stringify({ ads: [], pagination: { total: 0 }, archive: { available: false } }) });
    }
    unexpected.push(`${req.method()} ${url.pathname}`);
    return route.abort("blockedbyclient");
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(`${base}/`);
  return { ctx, page, calls, unexpected };
}

async function close(ctx, unexpected) {
  await ctx.close();
  assert.deepEqual(unexpected, [], "unexpected API requests must remain blocked");
}

const ad = {
  ad_id: "11111111-1111-4111-8111-111111111111",
  title: "Promo",
  image_url: "https://res.cloudinary.com/demo/image/upload/a.jpg",
  image_public_id: "hain/ads/a",
  advertiser_name: "HAIN",
  status: "inactive",
  is_active: false,
  starts_at: null,
  ends_at: null,
  priority: 0,
  impressions: 0,
  clicks: 0,
  ctr: 0,
  action_type: "plans",
  action_value: "basic",
};
const imageAd = { ...ad, ad_id: "22222222-2222-4222-8222-222222222222", title: "Photo promo" };
const secondImageAd = { ...ad, ad_id: "33333333-3333-4333-8333-333333333333", title: "Fresh promo" };
const capabilities = (archive = true) => ({ body: { archive: { available: archive } } });
const listMock = (rows) => (url) => ({
  body: {
    ads: Number(url.searchParams.get("page")) === 2 ? [secondImageAd] : rows,
    pagination: { page: Number(url.searchParams.get("page")), limit: 10, total: 12, totalPages: 2 },
  },
});

test("the Ads page searches, sorts, and pages through the server", async () => {
  const { ctx, page, calls, unexpected } = await open({ overrides: { "/ads/capabilities": capabilities(), "/ads": listMock([imageAd]) } });
  const adCalls = () => calls.filter((call) => call.path.endsWith("/api/ads"));
  try {
    await page.getByText("Photo promo", { exact: true }).waitFor();
    await page.getByRole("button", { name: "2", exact: true }).click();
    await page.getByText("Fresh promo", { exact: true }).waitFor();
    assert.equal(adCalls().at(-1).params.page, "2");
    await page.getByRole("tab", { name: "Scheduled" }).click();
    await page.getByLabel("Sort ads").selectOption("priority");
    await page.getByLabel("Search ads").fill("promo");
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Search ads");
    await page.waitForTimeout(500);
    const last = adCalls().at(-1).params;
    assert.deepEqual([last.status, last.sort, last.search, last.page], ["scheduled", "priority", "promo", "1"]);
    assert.ok(adCalls().every((call) => Number(call.params.limit) === 10));
  } finally {
    await close(ctx, unexpected);
  }
});

test("image upload, preview, confirmation, and create use the image Ads contract", async () => {
  const posts = [];
  const { ctx, page, unexpected } = await open({ overrides: {
    "/ads/capabilities": capabilities(false),
    "/ads/image": { body: { url: ad.image_url, public_id: ad.image_public_id, width: 1, height: 1 } },
    "/ads": (url, req) => {
      if (req.method() === "POST") {
        posts.push(req.postDataJSON());
        return { status: 201, body: { ad: { ...imageAd, title: "Fresh" } } };
      }
      return listMock([])(url);
    },
  } });
  try {
    await page.getByRole("button", { name: "New ad" }).click();
    await page.locator('input[type="file"]').setInputFiles({ name: "a.png", mimeType: "image/png", buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]) });
    await page.getByAltText("Ad photo").waitFor();
    await page.getByRole("textbox", { name: /Title/ }).fill("Fresh");
    await page.getByRole("button", { name: "Create ad" }).click();
    await page.getByRole("button", { name: "Cancel" }).last().click();
    assert.deepEqual(posts, [], "cancelling the confirmation saves nothing");
    await page.getByRole("button", { name: "Create ad" }).click();
    await page.getByRole("button", { name: "Create and activate" }).click();
    await page.getByText('"Fresh" created.').waitFor();
    assert.equal(posts.length, 1);
    assert.equal(posts[0].is_active, true);
    assert.equal(posts[0].image_url, ad.image_url);
    assert.equal(posts[0].media_type, undefined);
  } finally {
    await close(ctx, unexpected);
  }
});

test("archive and delete require confirmation, and restore returns an inactive ad", async () => {
  const actions = [];
  const archived = { ...imageAd, status: "archived", archived_at: "2026-11-01T00:00:00Z" };
  const { ctx, page, unexpected } = await open({ overrides: {
    "/ads/capabilities": capabilities(),
    [`/ads/${imageAd.ad_id}/archive`]: () => { actions.push("archive"); return { body: { ad: archived } }; },
    [`/ads/${imageAd.ad_id}/unarchive`]: () => { actions.push("unarchive"); return { body: { ad: imageAd } }; },
    [`/ads/${imageAd.ad_id}`]: (_url, req) => { actions.push(req.method()); return { body: { deleted: imageAd.ad_id } }; },
    "/ads": (url) => listMock(url.searchParams.get("status") === "archived" ? [archived] : [imageAd])(url),
  } });
  try {
    await page.getByText("Photo promo", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Archive", exact: true }).click();
    await page.getByRole("button", { name: "Cancel" }).click();
    assert.deepEqual(actions, []);
    await page.getByRole("button", { name: "Archive", exact: true }).click();
    await page.getByRole("button", { name: "Archive ad" }).click();
    await page.getByText('"Photo promo" archived.').waitFor();
    await page.getByRole("tab", { name: "Archived" }).click();
    const row = page.getByRole("row").filter({ hasText: "Photo promo" });
    await row.getByRole("button", { name: "Restore" }).waitFor();
    assert.equal(await row.getByRole("button", { name: "Activate", exact: true }).count(), 0);
    assert.equal(await row.getByRole("button", { name: "Edit" }).count(), 0);
    await row.getByRole("button", { name: "Restore" }).click();
    await page.getByRole("button", { name: "Restore ad" }).click();
    await page.getByText(/restored as inactive/).waitFor();
    await row.getByRole("button", { name: "Delete" }).click();
    await page.getByRole("button", { name: "Delete ad" }).click();
    await page.getByText('"Photo promo" deleted.').waitFor();
    assert.deepEqual(actions, ["archive", "unarchive", "DELETE"]);
  } finally {
    await close(ctx, unexpected);
  }
});

test("image ad edit failures are visible and the Ads page works at phone width", async () => {
  const { ctx, page, unexpected } = await open({ overrides: {
    "/ads/capabilities": capabilities(),
    [`/ads/${imageAd.ad_id}`]: { status: 400, body: { error: "Unable to save ad." } },
    "/ads": listMock([imageAd]),
  } });
  try {
    await page.getByRole("button", { name: "Edit" }).click();
    await page.getByRole("button", { name: "Save changes" }).click();
    await page.getByRole("alert").getByText("Unable to save ad.").waitFor();
    await page.getByRole("button", { name: "Cancel" }).click();
    await page.setViewportSize({ width: 390, height: 800 });
    await page.getByRole("list", { name: "Ads" }).waitFor();
    assert.equal(await page.getByRole("table").count(), 0);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0, `overflow ${overflow}px`);
  } finally {
    await close(ctx, unexpected);
  }
});
