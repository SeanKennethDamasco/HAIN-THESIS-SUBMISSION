import assert from "node:assert/strict";
import pool from "../db/neon";
import { fetchTargetedMealBatch, hasNoNewRecipeCandidates } from "./recipeImportTargets";
import { recordExhaustedImport, runTheMealDbImport } from "./recipeImport";
import { normalizeTheMealDbMeal } from "./theMealDbNormalizer";
import { emptyDesiredRecipePolicy } from "./recipeDesiredPolicy";

const response = (body: unknown) => ({ ok: true, status: 200, json: async () => body });

const main = async () => {
  const calls: string[] = [];
  const fetchMock = async (url: string) => {
    calls.push(url);
    if (url.includes("filter.php?c=Breakfast")) {
      return response({ meals: [{ idMeal: "known" }, { idMeal: "new" }, { idMeal: "later" }] });
    }
    if (url.includes("lookup.php?i=new")) {
      return response({ meals: [{ idMeal: "new", strMeal: "New breakfast", strInstructions: "1. Cook.\n2. Serve.", strIngredient1: "Egg", strMeasure1: "2" }] });
    }
    throw new Error(`Unexpected request: ${url}`);
  };

  const batch = await fetchTargetedMealBatch("https://example.test", "breakfast", 0, 1, new Set(["known"]), fetchMock);
  assert.equal(batch.meals.length, 1);
  assert.equal(batch.nextOffset, 2);
  assert.equal(batch.exhausted, false);
  assert.equal(calls.length, 2, "known IDs must not be looked up");

  const empty = await fetchTargetedMealBatch("https://example.test", "vegan", 0, 5, new Set(), async (url) => {
    assert.match(url, /filter\.php\?c=Vegan/);
    return response({ meals: null });
  });
  assert.deepEqual(empty, { meals: [], nextOffset: 0, exhausted: true });
  assert.equal(hasNoNewRecipeCandidates(empty), true, "an empty exhausted target has no candidates");

  let detailLookups = 0;
  const exhausted = await fetchTargetedMealBatch("https://example.test", "filipino", 8, 25, new Set(), async (url) => {
    if (url.includes("lookup.php")) detailLookups += 1;
    else assert.match(url, /filter\.php\?a=Filipino/);
    return response({ meals: Array.from({ length: 8 }, (_, index) => ({ idMeal: String(index + 1) })) });
  });
  assert.deepEqual(exhausted, { meals: [], nextOffset: 8, exhausted: true });
  assert.equal(hasNoNewRecipeCandidates(exhausted), true, "a cursor at the end reports no new candidates");
  assert.equal(detailLookups, 0, "an exhausted cursor does not fetch recipe details");
  assert.equal(hasNoNewRecipeCandidates({ meals: [], nextOffset: 0, exhausted: false }), false,
    "an empty non-exhausted page is not mislabeled as an exhausted target");

  const exhaustedRunCalls: Array<{ sql: string; values: unknown[] }> = [];
  const exhaustedRunClient = { query: async (sql: string, values: unknown[] = []) => {
    exhaustedRunCalls.push({ sql, values });
    return { rows: [] };
  } } as any;
  const exhaustedRun = await recordExhaustedImport(exhaustedRunClient, "run-exhausted", "filipino");
  assert.equal(exhaustedRun.status, "exhausted");
  assert.equal(exhaustedRun.reason, "no_new_candidates");
  assert.match(exhaustedRun.message, /No new candidates remain for the filipino target/);
  assert.deepEqual(
    [exhaustedRun.fetched, exhaustedRun.imported, exhaustedRun.skipped, exhaustedRun.duplicates, exhaustedRun.failed],
    [0, 0, 0, 0, 0],
    "an empty exhausted import reports every result count explicitly",
  );
  assert.match(exhaustedRunCalls[0].sql, /status = 'exhausted'/);
  assert.doesNotMatch(exhaustedRunCalls[0].sql, /status = 'completed'/);
  assert.equal(exhaustedRunCalls[1].values[4], "exhausted", "the import event records an exhausted outcome");
  assert.match(exhaustedRunCalls[1].sql, /INSERT INTO recipe_import_events/);

  const importCalls: Array<{ sql: string; values: unknown[] }> = [];
  let activePolicy = false;
  let candidateTableAvailable = true;
  let providerRequests = 0;
  const importClient = {
    query: async (sql: string, values: unknown[] = []) => {
      importCalls.push({ sql, values });
      if (sql.includes("pg_try_advisory_lock")) return { rows: [{ locked: true }] };
      if (sql.includes("SELECT default_import_batch_size")) return { rows: [{ default_import_batch_size: null }] };
      if (sql.includes("SELECT target, enabled, priority, batch_size")) return { rows: [
        { target: "breakfast", enabled: false, priority: 10, batch_size: null },
        { target: "vegetarian", enabled: false, priority: 20, batch_size: null },
        { target: "vegan", enabled: false, priority: 30, batch_size: null },
        { target: "filipino", enabled: true, priority: 40, batch_size: null },
      ] };
      if (sql.includes("SELECT next_target_index")) return { rows: [{ next_target_index: 0 }] };
      if (sql.includes("FROM recipe_desired_policies WHERE status = 'active'")) return { rows: activePolicy
        ? [{ policy_id: "11111111-1111-4111-8111-111111111111", version: 1, status: "active", criteria: emptyDesiredRecipePolicy() }]
        : [] };
      if (sql.includes("FROM recipe_import_candidates LIMIT 0") && !candidateTableAvailable) throw new Error("Candidate table unavailable.");
      if (sql.includes("INSERT INTO recipe_import_runs")) return { rows: [{ import_run_id: "run-empty-import" }] };
      if (sql.includes("SELECT cursor_offset")) return { rows: [{ cursor_offset: 8 }] };
      return { rows: [] };
    },
    release: () => {},
  };
  const originalConnect = pool.connect;
  const originalFetch = globalThis.fetch;
  (pool as any).connect = async () => importClient;
  globalThis.fetch = (async (input: string | URL | Request) => {
    providerRequests += 1;
    assert.match(String(input), /filter\.php\?a=Filipino/);
    return response({ meals: Array.from({ length: 8 }, (_, index) => ({ idMeal: String(index + 1) })) }) as Response;
  }) as typeof fetch;
  let emptyImportResult;
  try {
    const unavailable = await runTheMealDbImport("manual");
    assert.deepEqual(unavailable, { skipped: true, reason: "no_active_policy", target: "filipino" });
    assert.equal(importCalls.some(({ sql }) => sql.includes("INSERT INTO recipe_import_runs") || sql.includes("FROM recipe_import_candidates")), false,
      "without a policy the run neither stages nor fetches candidates");
    assert.equal(providerRequests, 0);
    activePolicy = true;
    candidateTableAvailable = false;
    await assert.rejects(runTheMealDbImport("manual"), /Candidate table unavailable/);
    assert.equal(providerRequests, 0, "missing candidate schema cannot fetch or advance the cursor");
    candidateTableAvailable = true;
    emptyImportResult = await runTheMealDbImport("manual");
  } finally {
    (pool as any).connect = originalConnect;
    globalThis.fetch = originalFetch;
  }
  if (!emptyImportResult || !("exhausted" in emptyImportResult)) {
    assert.fail("an empty exhausted target must return an explicit exhausted result");
  }
  assert.equal(emptyImportResult.status, "exhausted");
  assert.deepEqual(importCalls.find(({ sql }) => sql.includes("UPDATE recipe_import_target_state"))?.values,
    ["themealdb", "filipino", 8], "the target cursor remains at its existing end offset");
  assert.ok(importCalls.some(({ sql }) => sql.includes("UPDATE recipe_import_rotation_state")),
    "normal target rotation state still advances when no candidates remain");
  assert.equal(importCalls.some(({ sql }) => sql.includes("recipe_vector_sync_jobs")), false,
    "an empty result does not enqueue any vector work");

  const breakfast = normalizeTheMealDbMeal({
    idMeal: "breakfast", strMeal: "Breakfast Eggs", strCategory: "Breakfast",
    strTags: "Brunch,Quick", strInstructions: "1. Cook.\n2. Serve.", strIngredient1: "Egg", strMeasure1: "2",
  });
  assert.deepEqual(breakfast.mealType, ["Breakfast", "Brunch"]);
  const vegetarian = normalizeTheMealDbMeal({
    idMeal: "vegetarian", strMeal: "Vegetable Stew", strCategory: "Vegetarian",
    strInstructions: "1. Cook.\n2. Serve.", strIngredient1: "Beans", strMeasure1: "1 cup",
  });
  assert.deepEqual(vegetarian.mealType, []);
  console.log("Targeted TheMealDB import tests passed.");
};

main().catch((error) => { console.error(error); process.exit(1); });
