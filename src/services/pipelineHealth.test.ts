import assert from "node:assert/strict";
import { loadPipelineHealth, VECTOR_FAILING_ATTEMPTS } from "./pipelineHealth";

const main = async () => {
  const seen: string[] = [];
  const tables = new Set(["recipe_import_runs", "recipe_vector_sync_jobs", "posts"]);
  const startedAt = new Date("2026-10-26T06:35:44Z");
  const query = async (sql: string, params: unknown[] = []) => {
    seen.push(sql);
    if (sql.includes("to_regclass")) return { rows: [{ present: tables.has(String(params[0]).replace("public.", "")) }] };
    if (sql.includes("FROM recipe_import_runs")) return { rows: [{ status: "exhausted", import_target: "filipino", started_at: startedAt, completed_at: null, imported_count: "0" }] };
    if (sql.includes("FROM recipe_vector_sync_jobs")) {
      assert.deepEqual(params, [VECTOR_FAILING_ATTEMPTS]);
      return { rows: [{ pending: 4, failing: 1, oldest: startedAt }] };
    }
    if (sql.includes("FROM posts")) return { rows: [{ pending: "2", oldest: "2026-10-25T00:00:00Z" }] };
    throw new Error(`unexpected ${sql}`);
  };

  let health = await loadPipelineHealth(query, 3600);
  assert.equal(health.server.uptimeSeconds, 3600);
  assert.equal(typeof health.server.moderationPollerEnabled, "boolean");
  assert.deepEqual(health.recipeImport?.lastRun, { status: "exhausted", target: "filipino", startedAt: startedAt.toISOString(), completedAt: null, imported: 0 });
  assert.deepEqual(health.vectorSync, { pending: 4, failing: 1, oldestPendingAt: startedAt.toISOString() });
  assert.deepEqual(health.moderation, { pendingPosts: 2, oldestPendingAt: "2026-10-25T00:00:00Z" });
  for (const sql of seen) {
    assert.match(sql, /^\s*SELECT\b/i, "pipeline health is read-only");
    assert.doesNotMatch(sql, /\b(INSERT|UPDATE|DELETE|ALTER|CREATE|DROP|TRUNCATE)\b/i);
  }

  // Missing tables report null instead of failing.
  tables.clear();
  health = await loadPipelineHealth(query, 1);
  assert.equal(health.recipeImport, null);
  assert.equal(health.vectorSync, null);
  assert.equal(health.moderation, null);

  // One failing signal does not hide the others.
  tables.add("recipe_import_runs").add("recipe_vector_sync_jobs").add("posts");
  const flaky = async (sql: string, params: unknown[] = []) => {
    if (sql.includes("FROM recipe_vector_sync_jobs")) throw new Error("permission denied");
    return query(sql, params);
  };
  const originalError = console.error;
  console.error = () => {};
  health = await loadPipelineHealth(flaky, 1);
  console.error = originalError;
  assert.equal(health.vectorSync, null);
  assert.equal(health.recipeImport?.lastRun?.status, "exhausted");
  assert.equal(health.moderation?.pendingPosts, 2);

  // No import runs yet.
  const empty = async (sql: string, params: unknown[] = []) => (sql.includes("FROM recipe_import_runs") ? { rows: [] } : query(sql, params));
  assert.deepEqual((await loadPipelineHealth(empty, 1)).recipeImport, { lastRun: null });

  console.log("Pipeline health tests passed.");
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
