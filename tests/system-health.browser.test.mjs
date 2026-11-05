import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { chromium } from "playwright";

const root = resolve(process.env.HAIN_TEST_BUILD || "");
const executablePath = process.env.HAIN_TEST_CHROMIUM;
if (!process.env.HAIN_TEST_BUILD || !executablePath) throw Error("Set HAIN_TEST_BUILD and HAIN_TEST_CHROMIUM");

const TYPES = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
};
const token = "e30." + Buffer.from(JSON.stringify({
  id: 1,
  role: "admin",
  first_name: "Synthetic",
  last_name: "Admin",
  exp: 4102444800,
})).toString("base64url") + ".test";
let browser;
let server;
let base;

before(async () => {
  server = createServer(async (req, res) => {
    let path = resolve(root, "." + new URL(req.url, "http://127.0.0.1").pathname);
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
  base = "http://127.0.0.1:" + server.address().port;
  browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "--disable-background-networking"],
  });
});

after(async () => {
  await browser?.close();
  if (server) await new Promise((done) => server.close(done));
});

test("System Health is reachable from the sidebar and renders the compatible API contract", async () => {
  const context = await browser.newContext();
  await context.addInitScript(({ tokenValue }) => {
    localStorage.setItem("token", tokenValue);
    localStorage.setItem("token_expiry", String(Date.now() + 60 * 60 * 1000));
    localStorage.setItem("hain-admin-active-view", "dashboard");
  }, { tokenValue: token });

  const page = await context.newPage();
  let healthCalls = 0;
  const unexpected = [];

  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.includes("/api/")) {
      if (url.pathname.endsWith("/api/session-status")) {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ valid: true }) });
      }
      if (url.pathname.endsWith("/api/stats/mobile-health")) {
        healthCalls++;
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            generatedAt: "2026-11-05T00:00:00.000Z",
            health: "operational",
            mobile: { pendingDeletionRequests: 0 },
            content: { pending_review: 0, pendingPosts: 0 },
            reports: { openReports: 0, staleReports: [], resolvedReportsMissingActions: 0 },
            moderation: { pendingFlags: 0, inconsistentFlags: [] },
            ai: { total7d: 4, failed7d: 0, p95ResponseMs: 40 },
            system: {
              dbResponseTimeMs: 25,
              backupHealth: { state: "unknown", reason: "No backup has been independently verified." },
            },
            pipelines: {
              server: { uptimeSeconds: 3600, moderationPollerEnabled: false },
              recipeImport: null,
              vectorSync: null,
              moderation: { pendingPosts: 0, oldestPendingAt: null },
            },
            trends: { activeUsers: [], newUsers: [], postsCreated: [], reports: [], aiRequests: [] },
          }),
        });
      }
      // The home page makes these requests before the lazy System Health view
      // is opened. Keep them isolated and deterministic; the test exercises the
      // separate health endpoint contract below.
      const initialDashboardRequests = [
        "/api/reports",
        "/api/stats/users",
        "/api/stats/recipes",
        "/api/stats/reports",
        "/api/stats/user-tiers",
        "/api/stats/system",
        "/api/stats/active-users",
      ];
      if (initialDashboardRequests.some((path) => url.pathname.endsWith(path))) {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([]) });
      }
      unexpected.push(url.pathname);
      return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ message: "Unexpected API request" }) });
    }
    if (url.hostname !== "127.0.0.1") return route.abort();
    return route.continue();
  });

  await page.goto(base, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "System Health" }).click();
  await page.getByRole("heading", { name: "System health" }).waitFor();
  await page.getByText("Admin server", { exact: true }).waitFor();
  assert.equal(healthCalls, 1);
  assert.deepEqual(unexpected, []);
  const body = await page.locator("body").innerText();
  assert.match(body, /No backup has been independently verified/);
  assert.match(body, /System health/i);
  await context.close();
});
