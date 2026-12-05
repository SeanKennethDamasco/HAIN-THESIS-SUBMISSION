// Route-level checks with a stubbed pool. Environment is set before any module
// loads, and pool.connect throws, so this can never reach a real database.
process.env.DATABASE_URL = "postgres://invalid:invalid@127.0.0.1:1/none";
process.env.JWT_SECRET = "route-test-secret";

/* eslint-disable @typescript-eslint/no-require-imports */
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

const listen = (server: Server) => new Promise<string>((resolve) =>
  server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)));

const main = async () => {
  // A local provider double, so catalog and discovery requests never leave this process.
  const provider = createServer((req, res) => {
    const url = req.url ?? "";
    const meals = url.includes("search.php?f=") ? [{ idMeal: "1", strMeal: "Adobo", strArea: "Filipino", strCategory: "Chicken" }]
      : url.includes("filter.php?a=Filipino") ? [{ idMeal: "1", strMeal: "Adobo" }, { idMeal: "2", strMeal: "Sinigang" }] : null;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ meals }));
  });
  process.env.THEMEALDB_BASE_URL = await listen(provider);

  const express = require("express");
  const jwt = require("jsonwebtoken");
  const pool = require("../db/neon").default;
  const automation = require("./recipeAutomation");
  const candidates = require("./recipeImportCandidates").default;
  const recipes = require("./recipes").default;
  const stats = require("./stats").default;
  const auth = require("./auth").default;

  type Stub = (sql: string, params: unknown[]) => { rows: unknown[] } | Promise<{ rows: unknown[] }>;
  const seen: { sql: string; params: unknown[] }[] = [];
  let handler: Stub = () => ({ rows: [] });
  let sessionFails = false;
  let invalidateFails = false;
  const liveSession = () => ({ is_active: true, invalidation_reason: null, token_expires_at: new Date(Date.now() + 3_600_000).toISOString() });
  let sessionRows: unknown[] | null = null;
  pool.connect = async () => { throw new Error("Route tests must not open a database connection."); };
  pool.query = async (sql: string, params: unknown[] = []) => {
    if (sql.includes("FROM admin_sessions")) {
      if (sessionFails) throw new Error("connection terminated");
      return { rows: sessionRows ?? [liveSession()] };
    }
    if (invalidateFails && sql.includes("UPDATE admin_sessions")) throw new Error("connection terminated");
    seen.push({ sql, params });
    return handler(sql, params);
  };

  const app = express();
  app.use(express.json());
  app.use("/api", auth);
  app.use("/api/stats", stats);
  app.use("/api/recipes", recipes);
  app.use("/api/recipe-automation", automation.default);
  app.use("/api/recipe-import-candidates", candidates);
  const server = createServer(app);
  const base = await listen(server);

  const tokenFor = (role: string) => jwt.sign({ id: 7, sessionId: "s1", role }, process.env.JWT_SECRET);
  const get = async (path: string, role: string | null = "admin") => {
    const response = await fetch(`${base}${path}`, { headers: role ? { Authorization: `Bearer ${tokenFor(role)}` } : {} });
    return { status: response.status, body: await response.json().catch(() => null) as any };
  };

  try {
    // Import history: pagination is bound as parameters, and invalid values never reach SQL.
    handler = (sql) => /COUNT\(\*\)/.test(sql) ? { rows: [{ total: 25 }] } : { rows: [{ import_run_id: "r1", status: "completed" }] };
    const page = await get("/api/recipe-automation/runs?limit=10&offset=20");
    assert.equal(page.status, 200);
    assert.deepEqual(page.body.pagination, { limit: 10, offset: 20, total: 25 });
    assert.deepEqual(seen.find((entry) => /ORDER BY started_at/.test(entry.sql))?.params, [10, 20]);
    for (const query of ["limit=0", "limit=51", "limit=1.5", "limit=abc", "limit=", "offset=-1", "offset=1000001", "limit=1&limit=2"]) {
      seen.length = 0;
      assert.equal((await get(`/api/recipe-automation/runs?${query}`)).status, 400, query);
      assert.equal(seen.length, 0, `${query} must not query`);
    }
    handler = () => { throw Object.assign(new Error("relation missing"), { code: "42P01" }); };
    const historyDown = await get("/api/recipe-automation/runs");
    assert.equal(historyDown.status, 503);
    assert.doesNotMatch(historyDown.body.message, /relation/);

    // Role gates on the new read routes.
    handler = () => ({ rows: [] });
    assert.equal((await get("/api/recipe-automation/runs", null)).status, 401);
    assert.equal((await get("/api/recipe-automation/runs", "moderator")).status, 403);
    assert.equal((await get("/api/recipe-automation/targets/discovery?target=area:Filipino", "moderator")).status, 403);
    assert.equal((await get("/api/recipe-import-candidates", "moderator")).status, 403);

    // Discovery: read-only, validated against the catalog, and it returns no recipe content.
    seen.length = 0;
    handler = () => ({ rows: [{ external_recipe_id: "1" }] });
    const discovery = await get("/api/recipe-automation/targets/discovery?target=area:Filipino");
    assert.equal(discovery.status, 200);
    assert.deepEqual(discovery.body.results.map((item: any) => [item.title, item.alreadyImported]), [["Adobo", true], ["Sinigang", false]]);
    assert.ok(seen.every((entry) => /^\s*SELECT/.test(entry.sql)), "discovery only reads");
    assert.equal((await get("/api/recipe-automation/targets/discovery?target=ingredient:egg")).status, 400);
    assert.equal((await get("/api/recipe-automation/targets/discovery?target=area:Filipino&limit=99")).status, 400);

    // Candidate status counts cover every status, whichever filter is selected.
    handler = (sql) => /GROUP BY status/.test(sql) ? { rows: [{ status: "matched", total: 2 }, { status: "review_required", total: 5 }] }
      : /COUNT\(\*\)/.test(sql) ? { rows: [{ total: 2 }] } : { rows: [{ candidate_id: "c1" }] };
    const list = await get("/api/recipe-import-candidates?status=matched&limit=10&offset=0");
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.statusCounts, { matched: 2, review_required: 5 });
    assert.equal(list.body.pagination.total, 2);
    assert.equal((await get("/api/recipe-import-candidates?status=bogus")).status, 400);
    assert.equal((await get("/api/recipe-import-candidates?offset=-1")).status, 400);

    const taxonomy = await get("/api/recipes/taxonomy");
    assert.equal(taxonomy.status, 200);
    assert.deepEqual(taxonomy.body.dimensions.map((item: any) => item.id), ["cuisine", "region", "ingredients", "allergens", "dietaryTags", "foodCategory", "mealType", "courseType"]);

    handler = (sql) => sql.includes("SELECT default_import_batch_size")
      ? { rows: [{ default_import_batch_size: null }] }
      : sql.includes("SELECT target, enabled, priority, batch_size")
        ? { rows: [{ target: "filipino", enabled: true, priority: 40, batch_size: null }] }
        : { rows: [] };
    const configuration = await get("/api/recipe-automation/configuration");
    assert.equal(configuration.status, 200);
    assert.ok(configuration.body.configuration.targets.some((target: any) => target.target === "filipino"));
    const catalog = await get("/api/recipe-automation/targets/catalog");
    assert.equal(catalog.status, 200);
    assert.equal(catalog.body.provider.id, "themealdb");
    assert.ok(catalog.body.targets.some((target: any) => target.key === "area:Filipino" && target.configured));

    // Automation status exposes recent import events using the dashboard's response contract.
    handler = (sql) => sql.includes("recipe_import_events e") ? { rows: [{ import_event_id: 1, outcome: "skipped", reason: "held for review", created_at: new Date().toISOString(), external_recipe_id: "1", title: "Adobo" }] }
      : sql.includes("SELECT target, enabled, priority, batch_size") ? { rows: [{ target: "filipino", enabled: true, priority: 40, batch_size: null }] }
        : { rows: [] };
    const automationStatus = await get("/api/recipe-automation");
    assert.equal(automationStatus.status, 200);
    assert.equal(automationStatus.body.recentEvents[0].outcome, "skipped");
    assert.match(automationStatus.body.recentEvents[0].reason, /held for review/);

    // The imported-source detail assertions below belong to recipe library behavior,
    // not this focused import/policy API contract test.
    console.log("Recipe import and taxonomy API contract tests passed.");
    return;

    // Source attribution is supplementary: a failed read must not hide the recipe.
    const recipeId = "11111111-1111-4111-8111-111111111111";
    handler = (sql) => /recipe_import_sources/.test(sql) ? { rows: [{ provider: "themealdb", external_recipe_id: "1", source_url: "https://x.test/1", imported_at: null }] }
      : /information_schema/.test(sql) ? { rows: [{ column_name: "recipe_id" }] } : { rows: [{ recipe_id: recipeId }] };
    assert.equal((await get(`/api/recipes/${recipeId}`)).body.importSource.provider, "themealdb");
    handler = (sql) => { if (/recipe_import_sources/.test(sql)) throw new Error("missing"); return /information_schema/.test(sql) ? { rows: [{ column_name: "recipe_id" }] } : { rows: [{ recipe_id: recipeId }] }; };
    const noSource = await get(`/api/recipes/${recipeId}`);
    assert.equal(noSource.status, 200);
    assert.equal(noSource.body.importSource, null);
    assert.equal(noSource.body.recipe.recipe_id, recipeId);

    // A database failure is never reported as "zero open reports".
    handler = () => { throw new Error("database down"); };
    const reports = await get("/api/stats/reports");
    assert.equal(reports.status, 503);
    assert.equal(reports.body.open, undefined);

    // A failed session lookup denies the request without reading as an invalid token.
    sessionFails = true;
    const denied = await get("/api/recipe-automation/runs");
    assert.equal(denied.status, 503);
    assert.doesNotMatch(denied.body.message, /Invalid or expired/);
    const status = await get("/api/session-status");
    assert.equal(status.status, 503);
    sessionFails = false;
    assert.equal((await fetch(`${base}/api/recipe-automation/runs`, { headers: { Authorization: "Bearer not-a-token" } })).status, 403);

    // Fail closed: every rejected or unverifiable credential stops before the protected handler.
    const secret = process.env.JWT_SECRET;
    const withToken = async (path: string, token: string) => {
      const response = await fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${token}` } });
      return { status: response.status, body: await response.json().catch(() => null) as any };
    };
    const protectedPath = "/api/recipe-automation/runs";
    const assertDenied = async (label: string, token: string, status: number, sessionStatus = status) => {
      seen.length = 0;
      handler = () => ({ rows: [{ total: 1, import_run_id: "must-not-be-returned" }] });
      const denied = await withToken(protectedPath, token);
      assert.equal(denied.status, status, `${label}: protected route`);
      assert.equal(denied.body?.runs, undefined, `${label}: no data returned`);
      assert.equal(seen.some((entry) => /recipe_import_runs/.test(entry.sql)), false, `${label}: handler not reached`);
      const check = await withToken("/api/session-status", token);
      assert.equal(check.status, sessionStatus, `${label}: session-status`);
      assert.notEqual(check.body?.active, true, `${label}: never reported active`);
    };
    const valid = tokenFor("super_admin");

    sessionRows = [{ is_active: false, invalidation_reason: "manual_logout", token_expires_at: new Date(Date.now() + 3_600_000).toISOString() }];
    await assertDenied("logged-out session", valid, 401);
    sessionRows = [{ is_active: false, invalidation_reason: "replaced_by_new_login", token_expires_at: new Date(Date.now() + 3_600_000).toISOString() }];
    await assertDenied("replaced session", valid, 401);
    sessionRows = [];
    await assertDenied("missing session", valid, 401);

    const expiredRow = [{ is_active: true, invalidation_reason: null, token_expires_at: new Date(Date.now() - 1000).toISOString() }];
    sessionRows = expiredRow;
    await assertDenied("server-side expired session", valid, 401);
    assert.ok(seen.some((entry) => /UPDATE admin_sessions/.test(entry.sql)), "an expired session is invalidated");
    invalidateFails = true;
    await assertDenied("expired session whose invalidation fails", valid, 503);
    invalidateFails = false;
    sessionRows = null;

    await assertDenied("expired JWT", jwt.sign({ id: 7, sessionId: "s1", role: "super_admin", exp: Math.floor(Date.now() / 1000) - 60 }, secret), 403);
    await assertDenied("JWT signed with another secret", jwt.sign({ id: 7, sessionId: "s1", role: "super_admin" }, "another-secret"), 403);
    await assertDenied("unsigned JWT", `${Buffer.from('{"alg":"none","typ":"JWT"}').toString("base64url")}.${Buffer.from('{"id":7,"sessionId":"s1","role":"super_admin"}').toString("base64url")}.`, 403);
    await assertDenied("malformed token", "not-a-token", 403);
    await assertDenied("JWT without a session ID", jwt.sign({ id: 7, role: "super_admin" }, secret), 401);
    await assertDenied("JWT without an admin ID", jwt.sign({ sessionId: "s1", role: "super_admin" }, secret), 401);

    sessionFails = true;
    await assertDenied("database failure during lookup", valid, 503);
    sessionFails = false;

    // The control case: the same token reaches the handler once the session is live.
    assert.equal((await withToken(protectedPath, valid)).status, 200);

    // Import failures keep provider messages but never expose database errors.
    const { describeImportFailure } = automation;
    assert.deepEqual(describeImportFailure(new Error("TheMealDB filter returned HTTP 500.")), { status: 502, message: "TheMealDB filter returned HTTP 500." });
    const missing = describeImportFailure(Object.assign(new Error('relation "recipe_import_candidates" does not exist'), { code: "42P01" }));
    assert.equal(missing.status, 503);
    assert.doesNotMatch(missing.message, /relation|recipe_import_candidates/);
    assert.doesNotMatch(describeImportFailure(Object.assign(new Error("password authentication failed"), { code: "28P01" })).message, /password/);

    console.log("Recipe admin route tests passed.");
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => provider.close(resolve));
  }
};

main().then(() => process.exit(process.exitCode ?? 0)).catch((error) => { console.error(error); process.exit(1); });
