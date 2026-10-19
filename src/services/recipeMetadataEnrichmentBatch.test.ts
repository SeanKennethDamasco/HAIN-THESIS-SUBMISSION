import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import pool from "../db/neon";
import { requireRole } from "../middleware/requireRole";
import {
  ActiveMetadataEnrichmentRunError,
  acquireMetadataEnrichmentWorkerLease,
  DEFAULT_METADATA_ENRICHMENT_BATCH_SIZE,
  MAX_METADATA_ENRICHMENT_BATCH_SIZE,
  MAX_METADATA_ENRICHMENT_RECIPES,
  parseMetadataEnrichmentBatchSize,
  parseMetadataEnrichmentMaxRecipes,
  retryBackoffMs,
  runMetadataEnrichmentQueue,
  createRecipeMetadataEnrichmentRun,
  type EnrichmentWorkItem,
  type MetadataEnrichmentWorkerPort,
} from "./recipeMetadataEnrichmentBatch";

const makeMemoryPort = (initial: EnrichmentWorkItem[]) => {
  const items = initial.map((item) => ({ ...item, status: "pending" as string }));
  const failures = new Map<number, number>();
  const completed: string[] = [];
  const delays: number[] = [];
  let completionCount = 0;
  let failureCount = 0;
  const port: MetadataEnrichmentWorkerPort = {
    recoverInterrupted: async () => { for (const item of items) if (item.status === "processing") item.status = "pending"; },
    claim: async (_runId, limit) => items.filter((item) => item.status === "pending").slice(0, limit).map((item) => {
      item.status = "processing";
      item.attempt_count += 1;
      if (item.attempt_count > 1) item.retry_count += 1;
      return { item_id: item.item_id, attempt_count: item.attempt_count, retry_count: item.retry_count, failure_streak: item.failure_streak };
    }),
    process: async (_runId, item) => {
      const itemState = items.find((candidate) => candidate.item_id === item.item_id)!;
      const failuresSoFar = failures.get(item.item_id) ?? 0;
      if (failuresSoFar < 2) {
        failures.set(item.item_id, failuresSoFar + 1);
        itemState.status = "pending";
        itemState.failure_streak += 1;
        return { outcome: "retry", retryCount: itemState.failure_streak - 1 };
      }
      itemState.status = "suggested";
      completed.push("suggested");
      return { outcome: "suggested" };
    },
    complete: async () => { completionCount += 1; },
    fail: async () => { failureCount += 1; },
  };
  return { port, items, delays, completed, get completionCount() { return completionCount; }, get failureCount() { return failureCount; } };
};

const invokeRole = async (middleware: ReturnType<typeof requireRole>, role: string) => {
  let status = 200;
  let nextCalled = false;
  await middleware({ user: { role } } as any, { status: (code: number) => { status = code; return { json: () => undefined }; } } as any, () => { nextCalled = true; });
  return { status, nextCalled };
};

const run = async () => {
  assert.equal(DEFAULT_METADATA_ENRICHMENT_BATCH_SIZE, 10);
  assert.equal(MAX_METADATA_ENRICHMENT_BATCH_SIZE, 25);
  assert.equal(MAX_METADATA_ENRICHMENT_RECIPES, 25);
  assert.equal(parseMetadataEnrichmentBatchSize(undefined), 10);
  assert.equal(parseMetadataEnrichmentBatchSize(25), 25);
  assert.throws(() => parseMetadataEnrichmentBatchSize(26), /1 to 25/);
  assert.throws(() => parseMetadataEnrichmentBatchSize("10"), /integer/);
  assert.equal(parseMetadataEnrichmentMaxRecipes(5), 5);
  assert.equal(parseMetadataEnrichmentMaxRecipes(25), 25);
  for (const invalid of [undefined, null, 0, -1, 26, 1.5, "5"]) {
    assert.throws(() => parseMetadataEnrichmentMaxRecipes(invalid), /required.*integer from 1 to 25/);
  }
  assert.deepEqual([retryBackoffMs(0), retryBackoffMs(1), retryBackoffMs(3), retryBackoffMs(20)], [500, 1000, 4000, 5000]);

  const retryPort = makeMemoryPort([{ item_id: 1, attempt_count: 0, retry_count: 0, failure_streak: 0 }]);
  const retryDelays: number[] = [];
  await runMetadataEnrichmentQueue("run-1", 10, retryPort.port, async (delay) => { retryDelays.push(delay); });
  assert.deepEqual(retryDelays, [500, 1000], "retry uses bounded exponential backoff");
  assert.equal(retryPort.items[0].status, "suggested");
  assert.equal(retryPort.items[0].attempt_count, 3);
  assert.equal(retryPort.items[0].retry_count, 2);
  assert.equal(retryPort.completionCount, 1);
  assert.equal(retryPort.failureCount, 0);

  const terminalFailurePort = makeMemoryPort([{ item_id: 3, attempt_count: 0, retry_count: 0, failure_streak: 0 }]);
  terminalFailurePort.port.process = async (_runId, item) => {
    const target = terminalFailurePort.items.find((candidate) => candidate.item_id === item.item_id)!;
    target.failure_streak += 1;
    if (target.failure_streak < 3) {
      target.status = "pending";
      return { outcome: "retry", retryCount: target.failure_streak - 1 };
    }
    target.status = "failed";
    return { outcome: "skipped" };
  };
  await runMetadataEnrichmentQueue("failing-run", 10, terminalFailurePort.port, async () => undefined);
  assert.equal(terminalFailurePort.items[0].status, "failed", "three consecutive failures become terminal until an admin resumes");
  assert.equal(terminalFailurePort.items[0].attempt_count, 3);
  assert.equal(terminalFailurePort.items[0].retry_count, 2);

  const interruptedPort = makeMemoryPort([{ item_id: 2, attempt_count: 1, retry_count: 0, failure_streak: 0 }]);
  interruptedPort.items[0].status = "processing";
  interruptedPort.port.process = async (_runId, item) => {
    interruptedPort.items.find((candidate) => candidate.item_id === item.item_id)!.status = "suggested";
    return { outcome: "suggested" };
  };
  const interruptedDelays: number[] = [];
  await runMetadataEnrichmentQueue("run-2", 50, interruptedPort.port, async (delay) => { interruptedDelays.push(delay); });
  assert.equal(interruptedPort.items[0].status, "suggested", "resume recovers a processing item and the worker clamps chunks to 25");
  assert.equal(interruptedPort.items[0].attempt_count, 2);
  assert.equal(interruptedPort.items[0].retry_count, 1);
  assert.deepEqual(interruptedDelays, []);

  const cappedSnapshot = Array.from({ length: 5 }, (_, index) => ({
    item_id: index + 100, attempt_count: index === 0 ? 1 : 0, retry_count: 0, failure_streak: 0,
  }));
  const resumedCappedPort = makeMemoryPort(cappedSnapshot);
  resumedCappedPort.items[0].status = "processing";
  const processedIds: number[] = [];
  resumedCappedPort.port.process = async (_runId, item) => {
    processedIds.push(item.item_id);
    resumedCappedPort.items.find((candidate) => candidate.item_id === item.item_id)!.status = "suggested";
    return { outcome: "suggested" };
  };
  await runMetadataEnrichmentQueue("capped-run", 2, resumedCappedPort.port, async () => undefined);
  assert.equal(resumedCappedPort.items.length, 5, "resume keeps the original five-item snapshot");
  assert.equal(processedIds.length, 5, "a maxRecipes: 5 snapshot processes no more than five recipes after recovery");
  assert.deepEqual(processedIds, [100, 101, 102, 103, 104]);

  const originalConnect = (pool as any).connect;
  const snapshottedRecipeIds: number[] = [];
  let effectiveCap = 0;
  let snapshotSelectionSql = "";
  (pool as any).connect = async () => {
    let runRecord: Record<string, unknown> | undefined;
    const client = {
      query: async (sql: string, values: unknown[] = []) => {
        if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") return { rows: [] };
        if (sql.includes("INSERT INTO recipe_metadata_enrichment_runs")) {
          runRecord = { run_id: "test-run", status: "queued", batch_size: values[1], max_recipes: values[2] };
          return { rows: [runRecord] };
        }
        if (sql.includes("INSERT INTO recipe_metadata_enrichment_items")) {
          snapshotSelectionSql = sql;
          effectiveCap = Number(values[1]);
          snapshottedRecipeIds.push(...Array.from({ length: 30 }, (_, index) => index + 1).slice(0, effectiveCap));
          return { rows: [] };
        }
        if (sql.includes("SELECT COUNT(*)::int AS total")) return { rows: [{ total: snapshottedRecipeIds.length }] };
        if (sql.includes("UPDATE recipe_metadata_enrichment_runs")) return { rows: [] };
        throw new Error(`Unexpected mocked SQL: ${sql}`);
      },
      release: () => undefined,
    };
    return client;
  };
  try {
    const created = await createRecipeMetadataEnrichmentRun(7, 10, 5);
    assert.equal(created.max_recipes, 5);
    assert.equal(effectiveCap, 5, "the recipe limit is bound into the database snapshot query");
    assert.equal(created.total_count, 5, "run response reports the actual capped snapshot count");
    assert.equal(snapshottedRecipeIds.length, 5);
    assert.match(snapshotSelectionSql, /cardinality\(gaps\.fields\) > 0/i, "complete recipes are excluded from the original snapshot");
    assert.match(snapshotSelectionSql, /CASE WHEN \(r\.cuisine IS NULL OR btrim\(r\.cuisine\) = ''\)[\s\S]*?THEN 'cuisine' END/i);
    for (const field of ["region", "dietary_tags", "meal_type", "course_type", "food_category"]) {
      assert.match(snapshotSelectionSql, new RegExp(`THEN '${field}' END`, "i"), `${field} gaps are actionable selection criteria`);
    }
    assert.match(snapshotSelectionSql, /jsonb_object_keys\(pending\.suggestions\)[\s\S]*?pending\.status = 'pending'/i);
    assert.match(snapshotSelectionSql, /NOT \('cuisine' = ANY\(COALESCE\(pending\.fields/i, "a pending suggestion covering a gap prevents duplicate selection for that field");
    assert.match(snapshotSelectionSql, /source\.external_metadata->>'area'[\s\S]*?cardinality\(gaps\.fields\) DESC/i, "source-backed candidates are ranked before other incomplete candidates");
    assert.match(snapshotSelectionSql, /r\.allergen_status IS DISTINCT FROM 'reviewed'[\s\S]*?THEN 'allergens' END/i, "allergen eligibility requires missing declarations, not unknown status alone");
    assert.doesNotMatch(snapshotSelectionSql, /allergen_status\s*=\s*'unknown'/i);
    assert.match(snapshotSelectionSql, /LIMIT \$2\s+ON CONFLICT/i, "the immutable original snapshot remains capped by maxRecipes");
  } finally {
    (pool as any).connect = originalConnect;
  }

  (pool as any).connect = async () => ({
    query: async (sql: string) => {
      if (sql === "BEGIN" || sql === "ROLLBACK") return { rows: [] };
      if (sql.includes("INSERT INTO recipe_metadata_enrichment_runs")) throw Object.assign(new Error("unique active run"), { code: "23505" });
      throw new Error(`Unexpected conflict-test SQL: ${sql}`);
    },
    release: () => undefined,
  });
  try {
    await assert.rejects(
      createRecipeMetadataEnrichmentRun(8, 10, 5),
      (error: unknown) => error instanceof ActiveMetadataEnrichmentRunError,
      "a concurrent active run is translated to a safe conflict result",
    );
  } finally {
    (pool as any).connect = originalConnect;
  }

  const emptyPort = makeMemoryPort([]);
  await runMetadataEnrichmentQueue("empty-run", 10, emptyPort.port, async () => undefined);
  assert.equal(emptyPort.completionCount, 1, "empty eligible datasets complete normally");

  let locked = false;
  const makeLockClient = () => ({
    query: async (sql: string) => {
      if (sql.includes("pg_try_advisory_lock")) {
        if (locked) return { rows: [{ locked: false }] };
        locked = true;
        return { rows: [{ locked: true }] };
      }
      if (sql.includes("pg_advisory_unlock")) { locked = false; return { rows: [{ pg_advisory_unlock: true }] }; }
      return { rows: [] };
    },
    release: () => undefined,
  } as any);
  const firstLease = await acquireMetadataEnrichmentWorkerLease(async () => makeLockClient());
  assert.equal(firstLease.kind, "acquired");
  const competingLease = await acquireMetadataEnrichmentWorkerLease(async () => makeLockClient());
  assert.deepEqual(competingLease, { kind: "busy" }, "only one process acquires the shared worker lock");
  if (firstLease.kind === "acquired") await firstLease.release();
  const afterRelease = await acquireMetadataEnrichmentWorkerLease(async () => makeLockClient());
  assert.equal(afterRelease.kind, "acquired");
  if (afterRelease.kind === "acquired") await afterRelease.release();

  const migration = fs.readFileSync(path.resolve(__dirname, "../../sql/021_recipe_metadata_enrichment_batches.sql"), "utf8");
  assert.match(migration, /CREATE TABLE IF NOT EXISTS recipe_metadata_enrichment_runs/i);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS recipe_metadata_enrichment_items/i);
  assert.match(migration, /UNIQUE INDEX IF NOT EXISTS[\s\S]*WHERE status IN \('queued', 'running'\)/i);
  assert.match(migration, /UNIQUE \(run_id, recipe_id\)/i);
  assert.match(migration, /retry_count INTEGER NOT NULL DEFAULT 0/i);
  assert.match(migration, /last_error TEXT/i);
  assert.match(migration, /max_recipes SMALLINT NOT NULL/i);
  assert.match(migration, /CHECK \(max_recipes BETWEEN 1 AND 25\)/i);
  assert.match(migration, /WHERE status IN \('queued', 'running'\)/i, "the database prevents concurrent active runs");
  const service = fs.readFileSync(path.resolve(__dirname, "./recipeMetadataEnrichmentBatch.ts"), "utf8");
  assert.match(service, /r\.source = 'official'/i);
  assert.match(service, /r\.status::text = 'approved'/i);
  const productionRecipeColumns = new Set([
    "recipe_id", "title", "created_at", "source", "status", "ingredients", "instructions",
    "cuisine", "region", "dietary_tags", "meal_type", "course_type", "food_category", "allergens", "allergen_status",
  ]);
  assert.equal(productionRecipeColumns.has("archived_at"), false, "the production recipes schema has no archived_at column");
  const sqlTemplates = Array.from(service.matchAll(/`([\s\S]*?)`/g), (match) => match[1]);
  const recipeQueries = sqlTemplates.filter((sql) => /\bFROM\s+recipes\s+r\b/i.test(sql));
  assert.equal(recipeQueries.length, 2, "snapshot selection and worker revalidation both use the production recipes schema");
  for (const sql of recipeQueries) {
    for (const [, column] of sql.matchAll(/\br\.([a-z_][a-z0-9_]*)/gi)) {
      assert.ok(productionRecipeColumns.has(column), `batch eligibility query references missing production recipes column r.${column}`);
    }
    assert.match(sql, /r\.source\s*=\s*'official'/i);
    assert.match(sql, /r\.status::text\s*=\s*'approved'/i, "archived rows are excluded by the existing status column");
    assert.doesNotMatch(sql, /archived_at/i);
  }
  const itemQueries = sqlTemplates.filter((sql) => /recipe_metadata_enrichment_items/i.test(sql));
  assert.ok(itemQueries.length > 0);
  for (const sql of itemQueries) {
    assert.doesNotMatch(sql, /\bupdated_at\b/i, "the production enrichment item table has no updated_at column");
  }
  assert.match(service, /LIMIT \$2\s+ON CONFLICT/i, "snapshot selection is capped in PostgreSQL before processing");
  assert.match(service, /"23505"/);
  assert.match(service, /throw new ActiveMetadataEnrichmentRunError\(\)/);
  const resumeImplementation = service.match(/const prepareRun = async[\s\S]*?export const startRecipeMetadataEnrichmentWorker/)?.[0] ?? "";
  assert.doesNotMatch(resumeImplementation, /INSERT INTO recipe_metadata_enrichment_items/i, "resume only requeues items in the immutable original snapshot");
  assert.match(service, /suggestRecipeMetadataFromRules/);
  assert.doesNotMatch(service, /mistral|enqueueRecipeVectorSync/i, "batch suggestions do not call paid AI or queue vectors");

  const routes = fs.readFileSync(path.resolve(__dirname, "../routes/recipeMetadataEnrichment.ts"), "utf8");
  assert.match(routes, /router\.post\("\/runs", verifyToken, superAdminOnly/);
  assert.match(routes, /parseMetadataEnrichmentMaxRecipes\(body\.maxRecipes\)/, "maxRecipes is required at the protected start endpoint");
  assert.match(routes, /maxRecipes: Number\(run\.max_recipes\)/);
  assert.match(routes, /router\.get\("\/runs", verifyToken, recipeManagementAccess/);
  assert.match(routes, /router\.post\("\/runs\/:runId\/resume", verifyToken, superAdminOnly/);
  assert.match(routes, /router\.get\("\/runs\/:runId", verifyToken, recipeManagementAccess/);
  assert.deepEqual(await invokeRole(requireRole(["super_admin"]), "admin"), { status: 403, nextCalled: false });
  assert.deepEqual(await invokeRole(requireRole(["super_admin"]), "super_admin"), { status: 200, nextCalled: true });

  console.log("Recipe metadata enrichment batch tests passed.");
};

run().catch((error) => { console.error(error); process.exitCode = 1; });
