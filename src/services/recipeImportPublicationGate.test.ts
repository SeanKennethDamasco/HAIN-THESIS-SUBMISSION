import assert from "node:assert/strict";
import pool from "../db/neon";
import { emptyDesiredRecipePolicy } from "./recipeDesiredPolicy";
import { runTheMealDbImport } from "./recipeImport";

const response = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as Response;
const rawMeal = {
  idMeal: "fixture-101", strMeal: "Fixture soup", strArea: "Filipino", strCategory: "Seafood",
  strInstructions: "1. Prepare. 2. Cook.", strIngredient1: "Fish", strMeasure1: "1 cup",
};
const policy = { policy_id: "policy-1", version: 1, status: "active", criteria: emptyDesiredRecipePolicy() };

const makeClient = (options: { activePolicy?: boolean; schemaAvailable?: boolean; failStage?: boolean } = {}) => {
  const calls: Array<{ sql: string; values: unknown[] }> = [];
  const client = {
    query: async (sql: string, values: unknown[] = []) => {
      calls.push({ sql, values });
      if (sql.includes("pg_try_advisory_lock")) return { rows: [{ locked: true }] };
      if (sql.includes("SELECT default_import_batch_size")) return { rows: [{ default_import_batch_size: 1 }] };
      if (sql.includes("SELECT target, enabled, priority, batch_size")) return { rows: [
        { target: "filipino", enabled: true, priority: 1, batch_size: 1 },
      ] };
      if (sql.includes("SELECT next_target_index")) return { rows: [{ next_target_index: 0 }] };
      if (sql.includes("FROM recipe_desired_policies WHERE status = 'active'")) return { rows: options.activePolicy ? [policy] : [] };
      if (sql.includes("FROM recipe_import_candidates LIMIT 0")) {
        if (options.schemaAvailable === false) throw new Error("candidate schema unavailable");
        return { rows: [] };
      }
      if (sql.includes("INSERT INTO recipe_import_runs")) return { rows: [{ import_run_id: "run-1" }] };
      if (sql.includes("SELECT cursor_offset")) return { rows: [{ cursor_offset: 0 }] };
      if (sql.includes("INSERT INTO recipe_import_candidates")) {
        if (options.failStage) throw new Error("candidate insert failed");
        return { rows: [{ candidate_id: "candidate-1", status: values[11], evaluation_result: values[10] }] };
      }
      if (sql.includes("SELECT candidate_id, status, evaluation_result")) return { rows: [] };
      if (sql.includes("SELECT DISTINCT external_recipe_id")) return { rows: [] };
      return { rows: [] };
    },
    release: () => {},
  };
  return { client, calls };
};

const run = async () => {
  const originalConnect = pool.connect;
  const originalFetch = globalThis.fetch;
  let active = makeClient();
  let providerRequests = 0;
  (pool as any).connect = async () => active.client;
  globalThis.fetch = (async (input: string | URL | Request) => {
    providerRequests += 1;
    if (String(input).includes("filter.php")) return response({ meals: [{ idMeal: "fixture-101" }] });
    if (String(input).includes("lookup.php")) return response({ meals: [rawMeal] });
    throw new Error(`Unexpected provider request: ${String(input)}`);
  }) as typeof fetch;
  try {
    // Both public entry modes share the same fail-closed service.
    for (const trigger of ["manual", "scheduled"] as const) {
      active = makeClient({ activePolicy: false });
      providerRequests = 0;
      const result = await runTheMealDbImport(trigger);
      assert.deepEqual(result, { skipped: true, reason: "no_active_policy", target: "breakfast" });
      assert.equal(providerRequests, 0);
      assert(!active.calls.some(({ sql }) => /cursor_offset =|recipe_import_runs/.test(sql)));

      active = makeClient({ activePolicy: true, schemaAvailable: false });
      providerRequests = 0;
      await assert.rejects(runTheMealDbImport(trigger), /candidate schema unavailable/);
      assert.equal(providerRequests, 0);
      assert(!active.calls.some(({ sql }) => /cursor_offset =/.test(sql)));

      active = makeClient({ activePolicy: true, schemaAvailable: true, failStage: true });
      providerRequests = 0;
      await assert.rejects(runTheMealDbImport(trigger), /candidate insert failed/);
      assert(active.calls.some(({ sql }) => sql === "ROLLBACK"));
      assert(!active.calls.some(({ sql }) => /cursor_offset =/.test(sql)));
      assert(active.calls.some(({ sql }) => /status = 'failed'/.test(sql)), "failed staging remains visible in import history");
      assert(!active.calls.some(({ sql }) => /INSERT INTO recipes|recipe_vector_sync_jobs/i.test(sql)));
    }

    // A valid staging write preserves a policy MATCH as a candidate, never a publication.
    active = makeClient({ activePolicy: true, schemaAvailable: true });
    const result = await runTheMealDbImport("manual");
    assert(result && "status" in result && result.status === "completed");
    const insert = active.calls.find(({ sql }) => sql.includes("INSERT INTO recipe_import_candidates"));
    assert(insert);
    assert.equal(insert.values[11], "matched");
    assert.equal(insert.values[10], "MATCH");
    assert(!active.calls.some(({ sql }) => /INSERT INTO recipes|recipe_vector_sync_jobs/i.test(sql)));

    // Incomplete instructions stage only as review_required, with no publication side effects.
    active = makeClient({ activePolicy: true, schemaAvailable: true });
    const originalRaw = rawMeal.strInstructions;
    rawMeal.strInstructions = "";
    try {
      await runTheMealDbImport("scheduled");
      const invalidInsert = active.calls.find(({ sql }) => sql.includes("INSERT INTO recipe_import_candidates"));
      assert(invalidInsert);
      assert.equal(invalidInsert.values[11], "review_required");
      assert.equal(invalidInsert.values[10], "REVIEW_REQUIRED");
      assert(!active.calls.some(({ sql }) => /INSERT INTO recipes|recipe_vector_sync_jobs/i.test(sql)));
    } finally { rawMeal.strInstructions = originalRaw; }
  } finally {
    (pool as any).connect = originalConnect;
    globalThis.fetch = originalFetch;
  }
};

run().then(() => console.log("manual and scheduled recipe publication-gate tests passed"))
  .catch((error) => { console.error(error); process.exitCode = 1; });
