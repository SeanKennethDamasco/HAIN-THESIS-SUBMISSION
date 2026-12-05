// Subscription tier browser checks. All API requests are intercepted; no server or database is contacted.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, extname, sep } from "node:path";
import { chromium } from "playwright";

const root = resolve(process.env.HAIN_TEST_BUILD || "");
if (!process.env.HAIN_TEST_BUILD || !process.env.HAIN_TEST_CHROMIUM) throw Error("Set HAIN_TEST_BUILD and HAIN_TEST_CHROMIUM");
let browser, server, base;

before(async () => {
  server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    let file = resolve(root, "." + (url.pathname === "/" ? "/index.html" : url.pathname));
    if (!file.startsWith(root + sep)) return res.writeHead(403).end();
    if (!extname(file)) file = resolve(root, "index.html");
    try {
      const type = ({ ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml" })[extname(file)] || "application/octet-stream";
      res.writeHead(200, { "content-type": type });
      res.end(await readFile(file));
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ executablePath: process.env.HAIN_TEST_CHROMIUM, headless: true, args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "--disable-background-networking"] });
});

after(async () => {
  await browser?.close();
  if (server) await new Promise((done) => server.close(done));
});

const user = (tier, index = 1) => ({
  user_id: `synthetic-${index}`, first_name: "Synthetic", last_name: "User", display_name: `Synthetic User ${index}`,
  email: `synthetic${index}@example.invalid`, profile_image_url: null, subscription_tier: tier,
  created_at: "2026-10-01T00:00:00.000Z", status: "active", suspended_until: null, ban_type: null,
});

async function open(view, { width = 1280, tierCounts = { free: 63, basic: 15, pro: 25, total: 103, premium: 0 }, legacyPremium = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", acceptDownloads: true });
  const calls = [];
  const token = "e30." + Buffer.from(JSON.stringify({ id: 1, role: "super_admin", first_name: "Synthetic", exp: 4102444800 })).toString("base64url") + ".fixture";
  await context.addInitScript(({ view, token }) => {
    localStorage.setItem("token", token);
    localStorage.setItem("token_expiry", String(Date.now() + 3600000));
    localStorage.setItem("hain-admin-active-view", view);
  }, { view, token });
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/")) {
      if (url.origin === base) return route.continue();
      return route.abort("blockedbyclient");
    }
    calls.push({ method: request.method(), path: url.pathname, query: Object.fromEntries(url.searchParams) });
    let body = {};
    if (url.pathname.endsWith("/session-status")) body = { active: true };
    else if (url.pathname.endsWith("/stats/user-tiers")) body = tierCounts;
    else if (url.pathname.endsWith("/stats/users")) body = { total: 3 };
    else if (url.pathname.endsWith("/stats/recipes")) body = { total: 0, pending: 0, rejected: 0, revision: 0 };
    else if (url.pathname.endsWith("/stats/reports")) body = { total: 0, open: 0, pending: 0, underReview: 0, resolved: 0 };
    else if (url.pathname.endsWith("/stats/system")) body = { health: "operational", activeErrors: 0, warningAlerts: 0, criticalAlerts: 0, api: { status: "online" }, database: { status: "online", responseTime: 12 } };
    else if (url.pathname.endsWith("/stats/active-users")) body = { data: [], avgDaily: 0, peakDaily: 0, total: 0, totalDailyActivity: 0, uniqueUsers: 0 };
    else if (url.pathname.endsWith("/dashboard-export-months")) body = { months: [{ value: "2026-10", label: "October 2026" }] };
    else if (url.pathname.endsWith("/dashboard-export")) body = { exportedAt: "2026-11-01T00:00:00Z", rows: [
      { category: "Users", metric: "Free Tier Users", value: "63" },
      { category: "Users", metric: "Basic Tier Users", value: "15" },
      { category: "Users", metric: "Pro Tier Users", value: "25" },
    ], charts: {} };
    else if (url.pathname.endsWith("/stats/users-list")) {
      const selectedTier = url.searchParams.get("tier");
      const page = Number(url.searchParams.get("page") || 1);
      const tier = selectedTier || (legacyPremium ? "premium" : "free");
      body = { users: [user(tier, page)], total: tier === "pro" ? 12 : 1, counts: { total: 12, active: 12, suspended: 0, banned: 0 } };
    }
    return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "content-type": "application/json" }, body: JSON.stringify(body) });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(base);
  return { context, page, calls, errors };
}

test("tier chart shows dynamic Free/Basic/Pro values and fits desktop and 390px viewports", async () => {
  for (const width of [1280, 1920, 390]) {
    const { context, page, calls, errors } = await open("dashboard", { width });
    try {
      await page.getByRole("heading", { name: "User Tier Distribution" }).waitFor();
      await page.getByText("Active, non-admin accounts by subscription tier.").waitFor();
      for (const value of ["63 users", "15 users", "25 users", "61%", "15%", "24%", "103"]) await page.getByText(value, { exact: true }).first().waitFor();
      assert.equal(await page.getByText(/Premium/i).count(), 0);
      assert.equal(await page.locator("svg[aria-label='Tier distribution for 103 active users']").count(), 1);
      for (const tier of ["free", "basic", "pro"]) {
        const card = page.locator(`[data-tier-card="${tier}"]`);
        const label = await card.locator("[data-tier-label]").boundingBox();
        const percentage = await card.locator("[data-tier-percent]").boundingBox();
        assert.ok(label && percentage && label.x + label.width <= percentage.x, `${tier} label and percentage overlap at ${width}px`);
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `horizontal overflow at ${width}px`);
    } catch (error) { console.error("tier chart diagnostics", { width, calls, errors, body: (await page.locator("body").innerText()).slice(0, 1600) }); throw error; }
    finally { await context.close(); }
  }
});

test("zero counts render a consistent empty distribution", async () => {
  const { context, page } = await open("dashboard", { tierCounts: { free: 0, basic: 0, pro: 0, total: 0 } });
  try {
    await page.getByRole("heading", { name: "User Tier Distribution" }).waitFor();
    assert.equal(await page.getByText("0%", { exact: true }).count(), 3);
    assert.equal(await page.getByText("0 users", { exact: true }).count(), 3);
    assert.equal(await page.getByText(/NaN/).count(), 0);
  } finally { await context.close(); }
});

test("Dashboard PDF export uses Free, Basic, and Pro tier rows", async () => {
  const { context, page, calls, errors } = await open("dashboard");
  const output = await mkdtemp(`${tmpdir()}\\hain-subscription-tier-`);
  try {
    await page.getByRole("button", { name: "Export Report" }).click();
    await page.getByRole("heading", { name: /Export Dashboard Report/ }).waitFor();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Continue Export" }).click();
    const download = await downloadPromise;
    assert.match(download.suggestedFilename(), /^dashboard_overview_.*\.pdf$/);
    const apiCall = calls.find((call) => call.path.endsWith("/dashboard-export"));
    assert.ok(apiCall, "the PDF must be based on the analytics export API");
    const file = `${output}\\${download.suggestedFilename()}`;
    await download.saveAs(file);
    const pdf = (await readFile(file)).toString("latin1");
    assert.match(pdf, /Basic/);
    assert.match(pdf, /Pro/);
    assert.doesNotMatch(pdf, /Premium/);
  } catch (error) { console.error("PDF diagnostics", { calls, errors, body: (await page.locator("body").innerText()).slice(-1200) }); throw error; }
  finally { await context.close(); await rm(output, { recursive: true, force: true }); }
});

test("Users tier filter offers only All, Free, Basic, Pro and preserves legacy records and combined query filters", async () => {
  const { context, page, calls, errors } = await open("users", { legacyPremium: true });
  try {
    const selects = page.locator("select");
    const status = selects.nth(0), tier = selects.nth(1), sort = selects.nth(2);
    await page.locator("tbody tr").first().waitFor();
    await page.getByText("Premium (legacy)", { exact: true }).waitFor();
    assert.deepEqual(await tier.locator("option").evaluateAll((options) => options.map((option) => [option.value, option.textContent.trim()])), [
      ["", "All"], ["free", "Free"], ["basic", "Basic"], ["pro", "Pro"],
    ]);
    for (const value of ["free", "basic", "pro", ""]) {
      const response = page.waitForResponse((response) => {
        const url = new URL(response.url());
        return url.pathname.endsWith("/stats/users-list") && (url.searchParams.get("tier") || "") === value;
      });
      await tier.selectOption(value);
      await response;
    }
    await tier.selectOption("pro");
    await page.getByPlaceholder("Search for name or email...").fill("Synthetic");
    await status.selectOption("active");
    await sort.selectOption("desc");
    await page.locator('input[type="date"]').nth(0).fill("2026-10-01");
    const firstPageResponse = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname.endsWith("/stats/users-list") && url.searchParams.get("tier") === "pro" && url.searchParams.get("search") === "Synthetic" && url.searchParams.get("status") === "active" && url.searchParams.get("tierSort") === "desc" && url.searchParams.get("page") === "1";
    });
    await page.locator('input[type="date"]').nth(1).fill("2026-10-31");
    await firstPageResponse;
    const next = page.getByRole("button", { name: /Next/i });
    const secondPageResponse = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname.endsWith("/stats/users-list") && url.searchParams.get("tier") === "pro" && url.searchParams.get("search") === "Synthetic" && url.searchParams.get("status") === "active" && url.searchParams.get("tierSort") === "desc" && url.searchParams.get("dateFrom") === "2026-10-01" && url.searchParams.get("dateTo") === "2026-10-31" && url.searchParams.get("page") === "2";
    });
    await next.click();
    await secondPageResponse;
    assert.ok(calls.some((call) => call.path.endsWith("/stats/users-list") && call.query.tier === "free"));
    assert.ok(calls.some((call) => call.path.endsWith("/stats/users-list") && call.query.tier === "basic"));
    assert.ok(calls.some((call) => call.path.endsWith("/stats/users-list") && call.query.tier === "pro"));
  } catch (error) { console.error("user filter diagnostics", { calls, errors, body: (await page.locator("body").innerText()).slice(-1600) }); throw error; }
  finally { await context.close(); }
});
