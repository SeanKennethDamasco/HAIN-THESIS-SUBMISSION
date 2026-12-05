// Built React app, synthetic identities, intercepted APIs; no live backend or DB.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { chromium } from "playwright";

if (!process.env.HAIN_TEST_BUILD || !process.env.HAIN_TEST_CHROMIUM) throw Error("Set HAIN_TEST_BUILD and HAIN_TEST_CHROMIUM");
const root = resolve(process.env.HAIN_TEST_BUILD);
let browser, server, base;
before(async () => {
  server = createServer(async (req, res) => {
    const pathname = new URL(req.url, "http://localhost").pathname;
    const path = resolve(root, "." + (pathname === "/" ? "/index.html" : pathname));
    if (!path.startsWith(root + sep)) return res.writeHead(403).end();
    try {
      const body = await readFile(path);
      res.writeHead(200, { "content-type": ({ ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml" })[extname(path)] || "application/octet-stream" });
      res.end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  base = "http://127.0.0.1:" + server.address().port;
  browser = await chromium.launch({ executablePath: process.env.HAIN_TEST_CHROMIUM, headless: true,
    args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "--disable-background-networking"] });
});
after(async () => { await browser?.close(); if (server) await new Promise(done => server.close(done)); });

async function setup(view, role = "admin", type = "post") {
  const ctx = await browser.newContext({ serviceWorkers: "block" });
  const identity = { display_name: "Synthetic account", email: "synthetic@example.invalid", profile_image_url: null };
  const target = { id: "target-1", ...identity, title: "Synthetic post", comment_text: "Synthetic comment", status: "approved", post_type: "standard", created_at: "2026-11-01T00:00:00Z" };
  const report = { report_id: "report-1", report_type: type, target_subtype: "post_comment", reason_category: "spam", reason_text: "Synthetic case reason", status: "pending", resolution: null, created_at: "2026-11-01T00:00:00Z", reporter: identity, target_owner: identity, target };
  const entry = { userId: "test-user", username: "synthetic", displayName: "Synthetic account", email: identity.email, status: "pending_deletion", requestDate: new Date(Date.now() - 86400000).toISOString(), daysRemaining: 29 };
  const flag = { id: "flag-1", content_type: "username", content_id: "test-user", content_text: "Synthetic username", matched_words: ["fixture"], severity: "moderate", created_at: "2026-11-01T00:00:00Z", image_url: null, post_title: null, post_type: null, author: null };
  const state = { report, entry, flag, restored: false, resolved: false, mode: "success", refreshFails: false, calls: [], unexpected: [], release: null };
  const token = "e30." + Buffer.from(JSON.stringify({ id: 1, role, first_name: "Test", last_name: "Admin", exp: 4102444800 })).toString("base64url") + ".fake";
  await ctx.addInitScript(({ token, view }) => {
    localStorage.setItem("token", token); localStorage.setItem("token_expiry", String(Date.now() + 3600000)); localStorage.setItem("hain-admin-active-view", view);
  }, { token, view });
  await ctx.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin === base && !url.pathname.startsWith("/api/") && !["fetch", "xhr"].includes(req.resourceType())) return route.continue();
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PATCH,OPTIONS", "content-type": "application/json" };
    const send = (body, status = 200) => route.fulfill({ status, headers, body: JSON.stringify(body) });
    if (req.method() === "OPTIONS") return send({});
    if (url.pathname === "/health") return send({ status: "ok" });
    if (url.pathname.endsWith("/session-status")) return send({ active: true });
    if (url.pathname.endsWith("/stats/users-list")) return send({ users: [], total: 0, counts: { total: 0, active: 0, suspended: 0, banned: 0 } });
    if (url.pathname.endsWith("/users/deletion-queue")) return state.restored && state.refreshFails ? send({ message: "Refresh failed" }, 500) : send({ users: state.restored ? [] : [state.entry], total: state.restored ? 0 : 1 });
    if (url.pathname.endsWith("/reports") && req.method() === "GET") {
      const rows = url.searchParams.get("report_type") === type ? [state.report] : [];
      return send({ reports: rows, pagination: { page: 1, limit: 7, total: rows.length, totalPages: 1 } });
    }
    if (url.pathname.endsWith("/reports/report-1") && req.method() === "GET") return send({ report: state.report, target, actions: [] });
    if (url.pathname.endsWith("/posts/pending/version")) return send({ version: "1", counts: { standard: 0, recipe: 0, total: 0 } });
    if (url.pathname.endsWith("/posts/pending")) return send({ posts: [], total: 0, counts: { standard: 0, recipe: 0, total: 0 } });
    if (url.pathname.endsWith("/settings/toggles")) return send({ toggles: [] });
    if (url.pathname.endsWith("/moderation/queue") && req.method() === "GET") return send({ items: state.resolved ? [] : [flag], total: state.resolved ? 0 : 1 });
    if (["/users/test-user/restore", "/reports/report-1/resolve", "/moderation/queue/flag-1/resolve"].some(path => url.pathname.endsWith(path))) {
      const body = req.postDataJSON(); state.calls.push(body);
      if (state.mode === "network") return route.abort("failed");
      if (state.mode === "delay") await new Promise(done => { state.release = done; });
      if (typeof state.mode === "number") return send({ message: "Synthetic conflict or failure " + state.mode }, state.mode);
      if (url.pathname.endsWith("/restore")) { state.restored = true; return send({ success: true, user: { status: "active", is_active: true, deletion_requested_at: null } }); }
      if (url.pathname.includes("/moderation/")) { state.resolved = true; return send({ success: true }); }
      if (state.mode === "bad-response") return send({ report: state.report });
      const action = ["temporary_suspend_posting", "restrict_profile"].includes(body.resolution) ? "suspend" : "ban";
      assert.equal(body.sanction_scope, "account");
      state.report = { ...report, status: "resolved", resolution: body.resolution };
      return send({ report: state.report, accountRestriction: { scope: "account", action, status: action === "ban" ? "banned" : "suspended", durationDays: body.durationDays ?? null } });
    }
    if (["xhr", "fetch"].includes(req.resourceType()) || url.pathname.includes("/api/")) state.unexpected.push(req.method() + " " + url.pathname);
    return route.abort("blockedbyclient");
  });
  const page = await ctx.newPage(); page.setDefaultTimeout(6000);
  page.on("dialog", dialog => dialog.accept());
  await page.goto(base);
  return { ctx, page, state };
}
async function close(ctx, state) { state.release?.(); await ctx.close(); assert.deepEqual(state.unexpected, []); }

test("restoration failure stays visible, retry confirms success, refresh failure is separate", async () => {
  const { ctx, page, state } = await setup("users");
  try {
    const button = page.getByRole("button", { name: "Restore Account", exact: true }); await button.waitFor();
    state.mode = 409; await button.click(); await page.getByRole("alert").filter({ hasText: "409" }).waitFor();
    assert.equal(state.restored, false); assert.equal(await page.getByRole("status").count(), 0);
    state.mode = "delay"; state.refreshFails = true; await button.click();
    await page.getByRole("button", { name: "Restoring..." }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Restoring..." }).isDisabled(), true);
    assert.equal(state.calls.length, 2); state.release();
    await page.getByRole("status").filter({ hasText: "Account restored" }).waitFor();
    await page.getByRole("alert").filter({ hasText: "Unable to refresh" }).waitFor();
    assert.equal(state.restored, true); assert.equal(state.calls.length, 2);
  } finally { await close(ctx, state); }
});

for (const [type, tab, label, resolution] of [
  ["post", "Post Reports", "Suspend Account", "temporary_suspend_posting"], ["post", "Post Reports", "Ban Account", "permanent_ban_posting"],
  ["comment", "Comment Reports", "Ban Account", "ban_user_from_commenting"], ["user", "User Reports", "Suspend Account", "restrict_profile"], ["user", "User Reports", "Ban Account", "ban_user"],
]) test(`${type}: ${label} explicitly confirms whole-account scope`, async () => {
  const { ctx, page, state } = await setup("reports", "admin", type);
  try {
    await page.getByRole("tab", { name: tab, exact: true }).click();
    await page.getByRole("button", { name: "View", exact: true }).first().click();
    await page.getByRole("button", { name: /^Actions/ }).click();
    await page.getByRole("button", { name: label, exact: true }).click();
    const dialog = page.getByRole("dialog", { name: label, exact: true }); await dialog.waitFor();
    assert.match(await dialog.innerText(), /entire account/);
    await dialog.getByLabel("Resolution reason (required)").fill("Synthetic case decision reason");
    state.mode = 403; await dialog.getByRole("button", { name: label, exact: true }).click();
    await dialog.getByRole("alert").waitFor(); assert.equal(state.report.status, "pending");
    state.mode = "delay"; await dialog.getByRole("button", { name: label, exact: true }).click();
    await dialog.getByRole("button", { name: "Processing..." }).waitFor();
    await page.keyboard.press("Escape"); assert.equal(await dialog.isVisible(), true);
    assert.equal(state.calls.length, 2); state.release(); await dialog.waitFor({ state: "hidden" });
    await page.getByRole("status").filter({ hasText: label + " completed" }).waitFor();
    assert.deepEqual(state.calls[1], { resolution, resolution_notes: "Synthetic case decision reason", sanction_scope: "account", ...(label === "Suspend Account" ? { durationDays: 7 } : {}) });
  } finally { await close(ctx, state); }
});

test("scanner conflict retains the flag and modal; retry commits once", async () => {
  const { ctx, page, state } = await setup("content");
  try {
    await page.getByRole("tab", { name: "Scanner" }).click();
    await page.getByRole("button", { name: "Details", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Flagged Username" }); await dialog.waitFor();
    state.mode = 409; await dialog.getByRole("button", { name: "Suspend Account (7 days)", exact: true }).click();
    await dialog.getByRole("alert").waitFor(); assert.equal(state.resolved, false);
    state.mode = "delay"; await dialog.getByRole("button", { name: "Suspend Account (7 days)", exact: true }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('[role="dialog"] button')].every(el => el.disabled));
    await page.keyboard.press("Escape"); assert.equal(await dialog.isVisible(), true); assert.equal(state.calls.length, 2);
    state.release(); await dialog.waitFor({ state: "hidden" });
    assert.equal(state.resolved, true); await page.getByText("No flagged items pending review.").waitFor();
  } finally { await close(ctx, state); }
});
test("scanner moderator can clear a flag but cannot request an account suspension", async () => {
  const { ctx, page, state } = await setup("content", "moderator");
  try {
    await page.getByRole("tab", { name: "Scanner" }).click();
    const sanction = page.getByRole("button", { name: "Suspend Account (7 days)", exact: true }); await sanction.waitFor();
    assert.equal(await sanction.isDisabled(), true);
    await page.getByRole("button", { name: "Clear", exact: true }).click();
    await page.getByText("No flagged items pending review.").waitFor(); assert.deepEqual(state.calls, [{ resolution: "cleared" }]);
  } finally { await close(ctx, state); }
});
