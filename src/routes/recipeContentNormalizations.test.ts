// HTTP contract tests use an in-memory pool mock and a mocked Mistral response.
// No database or external provider is contacted.
process.env.DATABASE_URL = "postgres://invalid:invalid@127.0.0.1:1/none";
process.env.JWT_SECRET = "recipe-normalization-route-test-secret";

/* eslint-disable @typescript-eslint/no-require-imports */
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

const recipeId = "22222222-2222-4222-8222-222222222222";
const normalizationId = "11111111-1111-4111-8111-111111111111";
const recipe = {
  recipe_id: recipeId, title: "Test recipe", source: "official", user_post_id: null,
  ingredients: [{ name: "Flour", quantity: 1, unit: "cup", preparation: null }],
  instructions: ["Mix flour."], cooking_time: null, servings: null, substitutions: [],
  cuisine: "Filipino", region: null, dietary_tags: [], meal_type: [], course_type: [], food_category: [], allergens: [],
};
const agentOutput = {
  ingredients: recipe.ingredients,
  instructions: ["Sift the flour.", "Mix with water."],
  cooking_time_minutes: 20, servings: 2, substitutions: [], metadata: {}, metadata_evidence: {}, changes: ["Clarified instructions."], warnings: [],
};
const listen = (server: Server) => new Promise<string>((resolve) => server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)));

const main = async () => {
  const express = require("express");
  const jwt = require("jsonwebtoken");
  const pool = require("../db/neon").default;
  const routes = require("./recipes").default;
  const originalFetch = globalThis.fetch;
  const previousAiEnabled = process.env.METADATA_AI_ENABLED;
  const previousAgent = process.env.MISTRAL_NORMALIZER_AGENT_ID;
  const previousKey = process.env.MISTRAL_API_KEY;
  let pending = false;
  let reviewed = false;
  let failList = false;
  let nonOfficial = false;
  let fetched = false;
  const dbQueries: string[] = [];

  pool.query = async (sql: string) => {
    dbQueries.push(sql);
    if (sql.includes("FROM admin_sessions")) return { rows: [{ is_active: true, invalidation_reason: null, token_expires_at: new Date(Date.now() + 60000).toISOString() }] };
    if (sql.includes("SELECT recipe_id, title, source, user_post_id")) return { rows: [{ ...recipe, source: nonOfficial ? "community" : "official" }] };
    if (sql.includes("SELECT normalization_id FROM recipe_content_normalizations")) return { rows: pending ? [{ normalization_id: normalizationId }] : [] };
    if (sql.includes("FROM recipe_content_normalizations n")) {
      if (failList) throw new Error("simulated schema unavailable");
      return { rows: [{ normalization_id: normalizationId, recipe_id: recipeId, status: "pending" }] };
    }
    throw new Error(`Unexpected route test query: ${sql}`);
  };
  pool.connect = async () => ({
    async query(sql: string) {
      dbQueries.push(sql);
      if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") return { rows: [] };
      if (sql.includes("SELECT n.*, r.title")) return { rows: [{ normalization_id: normalizationId, recipe_id: recipeId, status: reviewed ? "approved" : "pending", original_values: { ingredients: recipe.ingredients, instructions: recipe.instructions, cooking_time: null, servings: null, substitutions: [] }, proposed_values: { ingredients: recipe.ingredients, instructions: agentOutput.instructions, cooking_time: null, servings: null, substitutions: [] }, metadata_suggestion_id: null, allergen_suggestion_id: null, title: recipe.title }] };
      if (sql.includes("to_jsonb(r)")) return { rows: [{ ingredients: recipe.ingredients, instructions: recipe.instructions, cooking_time: recipe.cooking_time, servings: recipe.servings, substitutions: recipe.substitutions, has_updated_at: false }] };
      if (sql.includes("INSERT INTO recipe_content_normalizations")) return { rows: [{ normalization_id: normalizationId, recipe_id: recipeId, status: "pending", proposed_values: agentOutput }] };
      if (sql.includes("FOR UPDATE")) return { rows: [recipe] };
      if (sql.includes("UPDATE recipes SET") || sql.includes("recipe_vector_sync_jobs")) return { rows: [] };
      if (sql.includes("UPDATE recipe_content_normalizations")) { reviewed = true; return { rows: [] }; }
      if (sql.includes("INSERT INTO audit_logs")) return { rows: [] };
      throw new Error(`Unexpected normalization transaction query: ${sql}`);
    },
    release() {},
  });

  process.env.METADATA_AI_ENABLED = "true";
  process.env.MISTRAL_API_KEY = "mock-only-key";
  process.env.MISTRAL_NORMALIZER_AGENT_ID = "mock-only-agent";
  globalThis.fetch = (async () => {
    fetched = true;
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(agentOutput) } }] }), { status: 200 });
  }) as typeof fetch;

  const app = express();
  app.use(express.json());
  app.use("/api/recipes", routes);
  const server = createServer(app);
  const base = await listen(server);
  const token = (role: string) => jwt.sign({ id: 7, sessionId: "session-1", role }, process.env.JWT_SECRET);
  const request = (path: string, role?: string, method = "GET") => originalFetch(`${base}${path}`, { method, headers: role ? { Authorization: `Bearer ${token(role)}` } : {} });
  try {
    assert.equal((await request(`/api/recipes/${recipeId}/normalizations`)).status, 401);
    assert.equal((await request(`/api/recipes/${recipeId}/normalizations`, "moderator")).status, 403);
    const list = await request(`/api/recipes/${recipeId}/normalizations`, "admin");
    assert.equal(list.status, 200);
    const listBody = await list.json() as { normalizations: unknown[]; enabled: boolean };
    assert.deepEqual(listBody.normalizations, [{ normalization_id: normalizationId, recipe_id: recipeId, status: "pending" }]);
    assert.equal(listBody.enabled, true);
    assert.equal((await request("/api/recipes/not-a-uuid/normalizations", "admin")).status, 400);
    assert.equal((await request(`/api/recipes/${recipeId}/normalizations/generate`, "moderator", "POST")).status, 403);
    assert.equal((await request(`/api/recipes/normalizations/${normalizationId}/approve`, "moderator", "POST")).status, 403);

    pending = true;
    assert.equal((await request(`/api/recipes/${recipeId}/normalizations/generate`, "admin", "POST")).status, 409);
    pending = false;
    nonOfficial = true;
    fetched = false;
    assert.equal((await request(`/api/recipes/${recipeId}/normalizations/generate`, "admin", "POST")).status, 403);
    assert.equal(fetched, false, "user-authored recipes are rejected before contacting Mistral");
    nonOfficial = false;

    delete process.env.MISTRAL_API_KEY;
    fetched = false;
    assert.equal((await request(`/api/recipes/${recipeId}/normalizations/generate`, "admin", "POST")).status, 503);
    assert.equal(fetched, false, "missing provider configuration fails without issuing a request");
    process.env.MISTRAL_API_KEY = "mock-only-key";

    const generated = await request(`/api/recipes/${recipeId}/normalizations/generate`, "admin", "POST");
    assert.equal(generated.status, 201);
    assert.equal((await generated.json() as { normalization: { status: string } }).normalization.status, "pending");
    assert.ok(fetched);
    assert.ok(dbQueries.some((sql) => sql.includes("INSERT INTO recipe_content_normalizations")));
    assert.equal(dbQueries.some((sql) => sql.includes("INSERT INTO recipes")), false, "AI generation creates a pending proposal, never a recipe publication");

    const approval = await request(`/api/recipes/normalizations/${normalizationId}/approve`, "admin", "POST");
    assert.equal(approval.status, 200);
    assert.equal((await approval.json() as { status: string }).status, "approved");
    assert.ok(dbQueries.some((sql) => sql.includes("UPDATE recipes SET")), "only approval applies the reviewed content");
    assert.ok(dbQueries.some((sql) => sql.includes("INSERT INTO audit_logs")), "approval is audited");
    const approvalBegin = dbQueries.lastIndexOf("BEGIN");
    const recipeUpdate = dbQueries.findIndex((sql, index) => index > approvalBegin && sql.includes("UPDATE recipes SET"));
    const vectorQueue = dbQueries.findIndex((sql, index) => index > approvalBegin && sql.includes("recipe_vector_sync_jobs"));
    const approvalAudit = dbQueries.findIndex((sql, index) => index > approvalBegin && sql.includes("INSERT INTO audit_logs"));
    const approvalCommit = dbQueries.findIndex((sql, index) => index > approvalBegin && sql === "COMMIT");
    assert.ok(approvalBegin >= 0 && recipeUpdate > approvalBegin && vectorQueue > recipeUpdate && approvalAudit > vectorQueue && approvalCommit > approvalAudit, "recipe update, vector queue, review state, and audit stay inside one approval transaction");
    assert.equal((await request(`/api/recipes/normalizations/${normalizationId}/approve`, "admin", "POST")).status, 409, "repeated approval is rejected as a conflict");

    failList = true;
    const originalConsoleError = console.error;
    try {
      console.error = () => undefined;
      assert.equal((await request(`/api/recipes/${recipeId}/normalizations`, "admin")).status, 503);
    } finally { console.error = originalConsoleError; }
    console.log("Recipe normalization HTTP contract and authorization tests passed.");
  } finally {
    await new Promise((resolve) => server.close(resolve));
    globalThis.fetch = originalFetch;
    if (previousAiEnabled === undefined) delete process.env.METADATA_AI_ENABLED; else process.env.METADATA_AI_ENABLED = previousAiEnabled;
    if (previousAgent === undefined) delete process.env.MISTRAL_NORMALIZER_AGENT_ID; else process.env.MISTRAL_NORMALIZER_AGENT_ID = previousAgent;
    if (previousKey === undefined) delete process.env.MISTRAL_API_KEY; else process.env.MISTRAL_API_KEY = previousKey;
  }
};

main().catch((error) => { console.error(error); process.exitCode = 1; });
