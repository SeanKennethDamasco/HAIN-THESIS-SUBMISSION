// Batch B focused UI checks. All API traffic is intercepted; no service or DB is contacted.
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
    try { res.writeHead(200, { "content-type": ({ ".html": "text/html", ".js": "text/javascript", ".css": "text/css" })[extname(file)] || "application/octet-stream" }); res.end(await readFile(file)); }
    catch { res.writeHead(404).end(); }
  });
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ executablePath: process.env.HAIN_TEST_CHROMIUM, headless: true, args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "--disable-background-networking"] });
});
after(async () => { await browser?.close(); if (server) await new Promise(done => server.close(done)); });

async function open(view, respond = () => ({ body: {} })) {
  const context = await browser.newContext({ serviceWorkers: "block", acceptDownloads: true, timezoneId: "Asia/Manila" });
  const calls = [];
  const token = "e30." + Buffer.from(JSON.stringify({ id: 1, role: "super_admin", first_name: "Synthetic", exp: 4102444800 })).toString("base64url") + ".fixture";
  await context.addInitScript(({ view, token }) => {
    localStorage.setItem("token", token);
    localStorage.setItem("token_expiry", String(Date.now() + 3600000));
    localStorage.setItem("hain-admin-active-view", view);
  }, { view, token });
  await context.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin === base && !url.pathname.startsWith("/api/")) return route.continue();
    if (req.resourceType() !== "fetch" && req.resourceType() !== "xhr") return route.abort("blockedbyclient");
    calls.push({ method: req.method(), path: url.pathname, query: Object.fromEntries(url.searchParams), data: req.postDataJSON?.() });
    const reply = respond(url, req);
    return route.fulfill({ status: reply.status ?? 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "content-type": "application/json" }, body: JSON.stringify(reply.body ?? {}) });
  });
  const page = await context.newPage(); page.setDefaultTimeout(5000);
  const diagnostics = { console: [], pageErrors: [], failed: [], navigations: [] };
  page.on("console", msg => { if (msg.type() === "error") diagnostics.console.push(msg.text()); });
  page.on("pageerror", error => diagnostics.pageErrors.push(error.stack || error.message));
  page.on("requestfailed", request => diagnostics.failed.push(`${request.url()} :: ${request.failure()?.errorText}`));
  page.on("framenavigated", frame => { if (frame === page.mainFrame()) diagnostics.navigations.push(frame.url()); });
  await page.goto(base);
  return { context, page, calls, diagnostics };
}

test("Settings hides the System Backup Status card", async () => {
  const { context, page } = await open("settings", url => url.pathname.endsWith("/settings/overview") ? { body: { reportTypes: [], filters: { statuses: [], defaultStartDate: "2026-11-01", defaultEndDate: "2026-11-30" }, backup: null } } : { body: { backup: null, toggles: [] } });
  try {
    await page.getByRole("button", { name: /System Status/ }).click();
    await page.getByRole("button", { name: "Export CSV" }).waitFor();
    assert.equal(await page.getByText("System Backup Status", { exact: true }).isVisible().catch(() => false), false);
    assert.equal(await page.getByText(/Backup health:/).isVisible().catch(() => false), false);
  } finally { await context.close(); }
});

const dashboardMock = payload => url => {
  if (url.pathname.endsWith("/stats/system")) return { body: payload };
  if (url.pathname.endsWith("/session-status")) return { body: { active: true } };
  if (url.pathname.endsWith("/stats/users")) return { body: { total: 3 } };
  if (url.pathname.endsWith("/stats/recipes")) return { body: { total: 2, pending: 0, rejected: 0, revision: 0 } };
  if (url.pathname.endsWith("/stats/reports")) return { body: { total: 0, open: 0, pending: 0, underReview: 0, resolved: 0 } };
  if (url.pathname.endsWith("/stats/user-tiers")) return { body: { free: 2, premium: 1, total: 3 } };
  if (url.pathname.endsWith("/stats/active-users")) return { body: { data: [], avgDaily: 0, peakDaily: 0, total: 0, totalDailyActivity: 0, uniqueUsers: 0 } };
  return { body: {} };
};
for (const [name, payload, expected] of [
  ["operational", { health: "operational", activeErrors: 0, warningAlerts: 0, criticalAlerts: 0, diagnosticsAvailable: true, api: { status: "online" }, database: { status: "online", responseTime: 20 }, backupWarning: false }, "OPERATIONAL"],
  ["critical", { health: "critical", activeErrors: 2, warningAlerts: 0, criticalAlerts: 2, api: { status: "online" }, database: { status: "online", responseTime: 20 } }, "CRITICAL"],
  ["missing diagnostics", { health: "unknown", activeErrors: null, warningAlerts: 0, criticalAlerts: 0, diagnosticsAvailable: false, api: { status: "online" }, database: { status: "online", responseTime: 20 } }, "UNVERIFIED"],
]) test(`System Health renders ${name} diagnostics`, async () => {
  const { context, page, calls, diagnostics } = await open("dashboard", dashboardMock(payload));
  try { await page.getByText(expected, { exact: true }).waitFor(); }
  catch (error) { console.error("BATCH B DEBUG", JSON.stringify({ url: page.url(), body: (await page.locator("body").innerText()).slice(0, 1200), calls, diagnostics })); throw error; }
  finally { await context.close(); }
});

test("System Health failed request does not display Healthy or Operational", async () => {
  const { context, page } = await open("dashboard", url => url.pathname.endsWith("/stats/system") ? { status: 503, body: { message: "fixture unavailable" } } : dashboardMock({} )(url));
  try {
    await page.getByText("System Status Unavailable").waitFor();
    assert.equal(await page.getByText("OPERATIONAL", { exact: true }).count(), 0);
  } finally { await context.close(); }
});

test("System Health distinguishes unverified backups from an unavailable health request", async () => {
  const { context, page } = await open("dashboard", url => dashboardMock({
    health: "unknown", activeErrors: 0, warningAlerts: 0, criticalAlerts: 0,
    diagnosticsAvailable: true,
    api: { status: "online" }, database: { status: "online", responseTime: 58 },
    backupHealth: { state: "unknown", reason: "Backup records have not been independently verified.", verifiedAt: null },
  })(url));
  try {
    await page.getByText("OPERATIONAL", { exact: true }).waitFor();
    await page.getByText("API Status: Online").waitFor();
    await page.getByText("Database: Online").waitFor();
    assert.equal(await page.getByText(/Backup health:/).count(), 0);
    assert.equal(await page.getByText("HEALTHY", { exact: true }).count(), 0);
    assert.equal(await page.getByText("UNAVAILABLE", { exact: true }).count(), 0);
    assert.equal(await page.getByText(/backup verification is unverified:/).count(), 0);
  } finally { await context.close(); }
});

test("Overview KPI cards use live responses, keyboard-operable navigation, and fit a phone viewport", async () => {
  const { context, page } = await open("dashboard", url => {
    if (url.pathname.endsWith("/stats/users")) return { body: { total: 104 } };
    if (url.pathname.endsWith("/stats/recipes")) return { body: { total: 661, pending: 0, rejected: 2, revision: 0 } };
    if (url.pathname.endsWith("/stats/reports")) return { body: { total: 6, open: 6, pending: 3, underReview: 3, resolved: 0 } };
    return dashboardMock({ health: "operational", activeErrors: 0, warningAlerts: 0, criticalAlerts: 0, api: { status: "online" }, database: { status: "online", responseTime: 10 } })(url);
  });
  try {
    await page.getByText("Total Registered Users").waitFor();
    await page.getByText("661", { exact: true }).waitFor();
    await page.getByText("Open Reports", { exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Open users module" }).count(), 1);
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await page.getByRole("button", { name: "Open reports module" }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("heading", { name: "Reports" }).waitFor();
  } finally { await context.close(); }
});

test("Overview KPI icons share the same top-right geometry on desktop and mobile", async () => {
  const payloads = {
    health: "operational", activeErrors: 0, warningAlerts: 0, criticalAlerts: 0,
    api: { status: "online" }, database: { status: "online", responseTime: 10 },
  };
  const { context, page } = await open("dashboard", url => {
    if (url.pathname.endsWith("/stats/users")) return { body: { total: 104 } };
    if (url.pathname.endsWith("/stats/recipes")) return { body: { total: 661, pending: 0, rejected: 2, revision: 0 } };
    if (url.pathname.endsWith("/stats/reports")) return { body: { total: 6, open: 6, pending: 3, underReview: 3, resolved: 0 } };
    return dashboardMock(payloads)(url);
  });
  try {
    await page.getByText("Total Registered Users").waitFor();
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(250);
      const geometry = await page.evaluate(() => {
        return ["users", "content", "reports"].map((target) => {
            const container = document.querySelector(`[aria-label="${target === "users" ? "Open users module" : target === "content" ? "Open recipe moderation queue" : "Open reports module"}"] span[aria-hidden="true"]`);
            const icon = container?.querySelector("svg");
            if (!container || !icon) return null;
            const rect = container.getBoundingClientRect();
            const iconRect = icon.getBoundingClientRect();
            const artwork = icon.getBBox();
            const matrix = icon.getScreenCTM();
            const points = [
              [artwork.x, artwork.y], [artwork.x + artwork.width, artwork.y],
              [artwork.x, artwork.y + artwork.height], [artwork.x + artwork.width, artwork.y + artwork.height],
            ].map(([x, y]) => new DOMPoint(x, y).matrixTransform(matrix));
            const artworkWidth = Math.max(...points.map(({ x }) => x)) - Math.min(...points.map(({ x }) => x));
            const artworkHeight = Math.max(...points.map(({ y }) => y)) - Math.min(...points.map(({ y }) => y));
            const card = container.closest(`[aria-label="${target === "users" ? "Open users module" : target === "content" ? "Open recipe moderation queue" : "Open reports module"}"]`);
            if (!card) return null;
            const cardRect = card.getBoundingClientRect();
            return {
              width: rect.width, height: rect.height, top: rect.top - cardRect.top, right: cardRect.right - rect.right,
              svgWidth: iconRect.width, svgHeight: iconRect.height,
              svgCenterX: iconRect.left + iconRect.width / 2 - (rect.left + rect.width / 2),
              svgCenterY: iconRect.top + iconRect.height / 2 - (rect.top + rect.height / 2),
              artworkWidth, artworkHeight,
            };
          });
      });
      assert.equal(geometry.length, 3);
      assert.equal(new Set(geometry.map(({ width: w, height: h }) => `${w}x${h}`)).size, 1);
      assert.equal(new Set(geometry.map(({ top }) => Math.round(top))).size, 1);
      assert.equal(new Set(geometry.map(({ right }) => Math.round(right))).size, 1);
      assert.equal(new Set(geometry.map(({ svgWidth: w, svgHeight: h }) => `${w}x${h}`)).size, 1);
      assert.ok(geometry.every(({ svgWidth, svgHeight, svgCenterX, svgCenterY }) => svgWidth === 24 && svgHeight === 24 && svgCenterX === 0 && svgCenterY === 0));
      assert.ok(geometry.every(({ artworkWidth, artworkHeight }) => Math.abs(artworkWidth - 20) < 0.1 && Math.abs(artworkHeight - 20) < 0.1));
      assert.ok(Math.max(...geometry.map(({ artworkWidth }) => artworkWidth)) - Math.min(...geometry.map(({ artworkWidth }) => artworkWidth)) < 0.1);
      assert.ok(Math.max(...geometry.map(({ artworkHeight }) => artworkHeight)) - Math.min(...geometry.map(({ artworkHeight }) => artworkHeight)) < 0.1);
    }
  } finally { await context.close(); }
});

const syntheticUser = { user_id: "u-100", first_name: "Synthetic", last_name: "Tester", display_name: "Synthetic Tester", email: "synthetic@example.invalid", profile_image_url: null, subscription_tier: "free", created_at: "2026-01-01T00:00:00Z", status: "active", suspended_until: null, ban_type: null };
async function openUserProfile(last_login_at, profileStatus = 200) {
  return open("users", url => {
    if (url.pathname.endsWith("/session-status")) return { body: { active: true } };
    if (url.pathname.endsWith("/stats/users-list")) return { body: { users: [syntheticUser], total: 1, counts: { total: 1, active: 1, suspended: 0, banned: 0 } } };
    if (url.pathname.endsWith("/u-100/profile")) return profileStatus === 200 ? { body: { user: { ...syntheticUser, last_login_at }, posts: [] } } : { status: profileStatus, body: { message: "Profile unavailable" } };
    return { body: {} };
  });
}
for (const [label, timestamp, expected] of [
  ["valid", "2026-10-30T12:34:56.000Z", /Last login:.*Oct 30, 2026/],
  ["null", null, /No login recorded/],
  ["invalid", "invalid date fixture", /No login recorded/],
]) test(`User Profile renders ${label} last-login data safely`, async () => {
  const { context, page } = await openUserProfile(timestamp);
  try {
    await page.locator("tbody tr").first().click();
    await page.getByText(expected).waitFor();
    await page.getByText("No posts yet.").waitFor();
  } finally { await context.close(); }
});

test("User Profile shows an authorized-load failure instead of stale profile data", async () => {
  const { context, page } = await openUserProfile(null, 500);
  try {
    await page.locator("tbody tr").first().click();
    await page.getByText(/Unable to load|Something went wrong|profile/i).last().waitFor();
  } finally { await context.close(); }
});

test("Dashboard PDF and CSV request the same selected analytics period and CSV cells are safe", async () => {
  const exportCalls = [];
  const payload = { exportedAt: "2026-11-01T00:00:00Z", rows: [{ category: "Reports", metric: "Open Reports", value: "=1+1" }, { category: "Users", metric: "Name, quoted", value: "ñ" }], charts: {} };
  const { context, page } = await open("dashboard", url => {
    const common = dashboardMock({ health: "operational", activeErrors: 0, warningAlerts: 0, criticalAlerts: 0, api: { status: "online" }, database: { status: "online", responseTime: 10 } })(url);
    if (url.pathname.endsWith("/dashboard-export-months")) return { body: { months: [{ value: "2026-10", label: "October 2026" }] } };
    if (url.pathname.endsWith("/dashboard-export")) { exportCalls.push(url.searchParams.toString()); return { body: payload }; }
    return common;
  });
  const downloadDir = await mkdtemp(`${tmpdir()}\\hain-b4-`);
  try {
    for (const format of ["pdf", "csv"]) {
      await page.getByRole("button", { name: format === "pdf" ? "Export Report" : "Export CSV" }).click();
      await page.locator("select").last().selectOption("2026-10");
      const downloadPromise = page.waitForEvent("download");
      await page.getByRole("button", { name: /Export/ }).last().click();
      const download = await downloadPromise;
      if (format === "csv") {
        const file = `${downloadDir}\\${download.suggestedFilename()}`;
        await download.saveAs(file);
        const csv = await readFile(file, "utf8");
        assert.match(csv, /' =1\+1|"'=1\+1"/);
        assert.match(csv, /Name, quoted/);
        assert.match(csv, /2026-10/);
      } else assert.match(download.suggestedFilename(), /dashboard_overview_.*\.pdf/);
    }
    assert.equal(exportCalls.length, 2);
    assert.deepEqual(exportCalls[0], exportCalls[1]);
    assert.match(exportCalls[0], /startDate=2026-10-01/);
    assert.match(exportCalls[0], /endDate=2026-10-31/);
  } finally { await context.close(); await rm(downloadDir, { recursive: true, force: true }); }
});

test("Dashboard analytics API failure shows an error and creates no CSV download", async () => {
  const { context, page } = await open("dashboard", url => {
    if (url.pathname.endsWith("/dashboard-export-months")) return { body: { months: [{ value: "2026-10", label: "October 2026" }] } };
    if (url.pathname.endsWith("/dashboard-export")) return { status: 503, body: { message: "fixture failure" } };
    return dashboardMock({ health: "unknown", activeErrors: null, warningAlerts: 0, criticalAlerts: 0, api: { status: "online" }, database: { status: "online", responseTime: 10 } })(url);
  });
  let downloaded = false;
  page.on("download", () => { downloaded = true; });
  try {
    await page.getByRole("button", { name: "Export CSV" }).click();
    await page.locator("select").last().selectOption("2026-10");
    await page.getByRole("button", { name: /Export/ }).last().click();
    await page.getByRole("alert").waitFor();
    assert.equal(downloaded, false);
  } finally { await context.close(); }
});

const systemOverview = {
  reportTypes: [{ key: "diagnostics", label: "System Diagnostics", description: "System diagnostics", exportColumns: ["Status", "Error Message"] }],
  filters: { statuses: [{ value: "All", label: "All" }], defaultStatus: "All", defaultStartDate: "2026-10-01", defaultEndDate: "2026-10-31", pageSize: 5 },
  backup: null,
};
async function openSettingsExport(exportStatus = 200) {
  const exportCalls = [];
  const result = await open("settings", url => {
    if (url.pathname.endsWith("/settings/overview")) return { body: systemOverview };
    if (url.pathname.endsWith("/settings/backup-status")) return { body: { backup: null } };
    if (url.pathname.endsWith("/settings/diagnostics")) return { body: { diagnostics: [] } };
    if (url.pathname.endsWith("/settings/export-months")) return { body: { months: [{ value: "2026-10", label: "October 2026" }] } };
    if (url.pathname.endsWith("/settings/export")) {
      exportCalls.push(url.searchParams.toString());
      return { status: exportStatus, body: exportStatus === 200 ? { data: [{ status: "CRITICAL", error_message: "Synthetic" }], exportedAt: "2026-11-01T00:00:00Z" } : { message: "fixture failure" } };
    }
    return { body: { active: true, toggles: [] } };
  });
  return { ...result, exportCalls };
}
test("Settings CSV retains selected report type and month filters; failed exports show an error", async () => {
  const { context, page, exportCalls } = await openSettingsExport(503);
  try {
    await page.getByRole("button", { name: /System Status/ }).click();
    await page.locator('input[type="date"]').nth(0).fill("2026-10-03");
    await page.locator('input[type="date"]').nth(1).fill("2026-10-28");
    await page.getByRole("button", { name: "Export CSV" }).click();
    await page.locator("select").last().selectOption("2026-10");
    await page.getByRole("button", { name: "Export CSV" }).last().click();
    await page.getByRole("alert").waitFor();
    assert.equal(exportCalls.length, 1);
    assert.match(exportCalls[0], /reportType=System\+Diagnostics|reportType=System%20Diagnostics/);
    assert.match(exportCalls[0], /startDate=2026-10-01/);
    assert.match(exportCalls[0], /endDate=2026-10-31/);
  } finally { await context.close(); }
});

// Dashboard Overview regression: malformed secondary metrics remain unavailable,
// while unrelated KPI cards and navigation stay usable. All API responses are mocked.
test("Overview isolates malformed tier and activity metrics without blanking valid KPIs", async () => {
  const healthy = { health: "operational", activeErrors: 0, warningAlerts: 0, criticalAlerts: 0, api: { status: "online" }, database: { status: "online", responseTime: 20 }, backupWarning: false };
  const respond = url => {
    if (url.pathname.endsWith("/stats/user-tiers")) return { body: {} };
    if (url.pathname.endsWith("/stats/active-users")) return { body: { data: [null], uniqueUsers: 4 } };
    return dashboardMock(healthy)(url);
  };
  const { context, page, diagnostics } = await open("dashboard", respond);
  try {
    await page.getByText("Total Registered Users").waitFor();
    await page.getByText("Tier Distribution Unavailable").waitFor();
    await page.getByText("Trend Unavailable").waitFor();
    assert.equal(await page.getByText("Total Registered Users").count(), 1);
    assert.deepEqual(diagnostics.pageErrors, []);
  } finally {
    await context.close();
  }
});
