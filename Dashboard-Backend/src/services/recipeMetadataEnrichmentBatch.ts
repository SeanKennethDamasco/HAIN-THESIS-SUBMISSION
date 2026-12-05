import type { PoolClient } from "pg";
import pool from "../db/neon";
import { createRecipeMissingMetadataSuggestion } from "./recipeMetadataSuggestions";
import { suggestRecipeMetadataFromRules } from "./recipeRuleBasedMetadata";

export const DEFAULT_METADATA_ENRICHMENT_BATCH_SIZE = 10;
export const MAX_METADATA_ENRICHMENT_BATCH_SIZE = 25;
export const MAX_METADATA_ENRICHMENT_RECIPES = 25;
const MAX_AUTOMATIC_ATTEMPTS = 3;
const WORKER_LOCK_KEY = "hain:recipe-metadata-enrichment-worker";

export type MetadataEnrichmentOutcome = "suggested" | "no_evidence" | "skipped";
export interface EnrichmentWorkItem { item_id: number; attempt_count: number; retry_count: number; failure_streak: number; }

export interface MetadataEnrichmentWorkerPort {
  recoverInterrupted(runId: string): Promise<void>;
  claim(runId: string, limit: number): Promise<EnrichmentWorkItem[]>;
  process(runId: string, item: EnrichmentWorkItem): Promise<{ outcome: MetadataEnrichmentOutcome } | { outcome: "retry"; retryCount: number }>;
  complete(runId: string): Promise<void>;
  fail(runId: string, error: unknown): Promise<void>;
}

export const retryBackoffMs = (retryCount: number) => Math.min(500 * (2 ** Math.max(0, retryCount)), 5000);

export const runMetadataEnrichmentQueue = async (
  runId: string,
  batchSize: number,
  port: MetadataEnrichmentWorkerPort,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
) => {
  try {
    await port.recoverInterrupted(runId);
    while (true) {
      const items = await port.claim(runId, Math.min(MAX_METADATA_ENRICHMENT_BATCH_SIZE, Math.max(1, batchSize)));
      if (!items.length) break;
      for (const item of items) {
        const result = await port.process(runId, item);
        if (result.outcome === "retry") await wait(retryBackoffMs(result.retryCount));
      }
    }
    await port.complete(runId);
  } catch (error) {
    await port.fail(runId, error);
    throw error;
  }
};

export class ActiveMetadataEnrichmentRunError extends Error {
  constructor() { super("A metadata enrichment run is already queued or running."); }
}

export const parseMetadataEnrichmentBatchSize = (value: unknown) => {
  if (value === undefined) return DEFAULT_METADATA_ENRICHMENT_BATCH_SIZE;
  if (!Number.isInteger(value) || Number(value) < 1 || Number(value) > MAX_METADATA_ENRICHMENT_BATCH_SIZE) {
    throw new Error("batchSize must be an integer from 1 to 25.");
  }
  return Number(value);
};

export const parseMetadataEnrichmentMaxRecipes = (value: unknown) => {
  if (!Number.isInteger(value) || Number(value) < 1 || Number(value) > MAX_METADATA_ENRICHMENT_RECIPES) {
    throw new Error("maxRecipes is required and must be an integer from 1 to 25.");
  }
  return Number(value);
};

const isMissingTextSql = (column: string) => `(${column} IS NULL OR btrim(${column}) = '')`;
const isMissingJsonbSql = (column: string) => `CASE
  WHEN ${column} IS NULL THEN TRUE
  WHEN jsonb_typeof(${column}) = 'array' THEN jsonb_array_length(${column}) = 0
  WHEN jsonb_typeof(${column}) = 'object' THEN ${column} = '{}'::jsonb
  WHEN jsonb_typeof(${column}) = 'string' THEN btrim(${column} #>> '{}') = ''
  ELSE TRUE
END`;

export const createRecipeMetadataEnrichmentRun = async (createdBy: number, batchSize: number, maxRecipes: number) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const inserted = await client.query(
      `INSERT INTO recipe_metadata_enrichment_runs (created_by, batch_size, max_recipes)
       VALUES ($1, $2, $3) RETURNING *`,
      [createdBy, batchSize, maxRecipes],
    );
    const run = inserted.rows[0];
    await client.query(
      `INSERT INTO recipe_metadata_enrichment_items (run_id, recipe_id, recipe_title)
       SELECT $1, r.recipe_id, r.title
         FROM recipes r
         LEFT JOIN LATERAL (
           SELECT s.external_metadata
             FROM recipe_import_sources s
            WHERE s.recipe_id = r.recipe_id AND s.provider = 'themealdb'
            ORDER BY s.imported_at DESC
            LIMIT 1
         ) source ON TRUE
         LEFT JOIN LATERAL (
           SELECT ARRAY_AGG(DISTINCT suggestion_field.key) AS fields
             FROM recipe_metadata_suggestions pending
             CROSS JOIN LATERAL jsonb_object_keys(pending.suggestions) AS suggestion_field(key)
            WHERE pending.recipe_id = r.recipe_id AND pending.status = 'pending'
         ) pending ON TRUE
         CROSS JOIN LATERAL (
           SELECT ARRAY_REMOVE(ARRAY[
             CASE WHEN ${isMissingTextSql("r.cuisine")} AND NOT ('cuisine' = ANY(COALESCE(pending.fields, ARRAY[]::text[]))) THEN 'cuisine' END,
             CASE WHEN ${isMissingTextSql("r.region")} AND NOT ('region' = ANY(COALESCE(pending.fields, ARRAY[]::text[]))) THEN 'region' END,
             CASE WHEN ${isMissingJsonbSql("r.dietary_tags")} AND NOT ('dietary_tags' = ANY(COALESCE(pending.fields, ARRAY[]::text[]))) THEN 'dietary_tags' END,
             CASE WHEN ${isMissingJsonbSql("r.meal_type")} AND NOT ('meal_type' = ANY(COALESCE(pending.fields, ARRAY[]::text[]))) THEN 'meal_type' END,
             CASE WHEN ${isMissingJsonbSql("r.course_type")} AND NOT ('course_type' = ANY(COALESCE(pending.fields, ARRAY[]::text[]))) THEN 'course_type' END,
             CASE WHEN ${isMissingJsonbSql("r.food_category")} AND NOT ('food_category' = ANY(COALESCE(pending.fields, ARRAY[]::text[]))) THEN 'food_category' END,
             CASE WHEN ${isMissingJsonbSql("r.allergens")} AND r.allergen_status IS DISTINCT FROM 'reviewed'
                        AND NOT ('allergens' = ANY(COALESCE(pending.fields, ARRAY[]::text[]))) THEN 'allergens' END
           ]::text[], NULL) AS fields
         ) gaps
        WHERE r.source = 'official'
          AND r.status::text = 'approved'
          AND cardinality(gaps.fields) > 0
        ORDER BY
          CASE WHEN ('cuisine' = ANY(gaps.fields) AND NULLIF(btrim(source.external_metadata->>'area'), '') IS NOT NULL)
                      OR (gaps.fields && ARRAY['food_category', 'course_type', 'meal_type']::text[]
                          AND NULLIF(btrim(source.external_metadata->>'category'), '') IS NOT NULL)
                      OR (gaps.fields && ARRAY['dietary_tags', 'meal_type']::text[]
                          AND NULLIF(btrim(source.external_metadata->>'tags'), '') IS NOT NULL)
               THEN 1 ELSE 0 END DESC,
          cardinality(gaps.fields) DESC,
          r.created_at ASC NULLS LAST,
          r.recipe_id ASC
       LIMIT $2
       ON CONFLICT (run_id, recipe_id) DO NOTHING`,
      [run.run_id, maxRecipes],
    );
    const total = await client.query("SELECT COUNT(*)::int AS total FROM recipe_metadata_enrichment_items WHERE run_id = $1", [run.run_id]);
    if (total.rows[0].total === 0) {
      await client.query(
        `UPDATE recipe_metadata_enrichment_runs SET status = 'completed', completed_at = NOW(), updated_at = NOW()
         WHERE run_id = $1`, [run.run_id],
      );
      run.status = "completed";
      run.completed_at = new Date();
    }
    await client.query("COMMIT");
    return { ...run, total_count: total.rows[0].total };
  } catch (error) {
    await client.query("ROLLBACK");
    if ((error as { code?: string })?.code === "23505") throw new ActiveMetadataEnrichmentRunError();
    throw error;
  } finally { client.release(); }
};

const safeFailureDetails = (error: unknown) => {
  const value = error instanceof Error ? `${error.name}: ${error.message}` : "Unknown processing failure";
  return value
    .replace(/(password|token|secret|api[_-]?key)\s*[:=]\s*\S+/gi, "$1=[redacted]")
    .replace(/\s+/g, " ").trim().slice(0, 500);
};

const recoverInterrupted = async (runId: string) => {
  await pool.query(
    `UPDATE recipe_metadata_enrichment_items
        SET status = 'pending', last_error = COALESCE(last_error, 'Recovered after an interrupted worker.')
      WHERE run_id = $1 AND status = 'processing'`,
    [runId],
  );
};

const claim = async (runId: string, limit: number): Promise<EnrichmentWorkItem[]> => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const selected = await client.query(
      `SELECT item_id, attempt_count, retry_count, failure_streak
         FROM recipe_metadata_enrichment_items
        WHERE run_id = $1 AND status = 'pending'
        ORDER BY item_id
        LIMIT $2
        FOR UPDATE SKIP LOCKED`,
      [runId, limit],
    );
    if (!selected.rows.length) { await client.query("COMMIT"); return []; }
    const firstAttempts = selected.rows.filter((row) => Number(row.attempt_count) === 0).length;
    const ids = selected.rows.map((row) => row.item_id);
    const updated = await client.query(
      `UPDATE recipe_metadata_enrichment_items
          SET status = 'processing',
              attempt_count = attempt_count + 1,
              retry_count = retry_count + CASE WHEN attempt_count > 0 THEN 1 ELSE 0 END,
              started_at = COALESCE(started_at, NOW())
        WHERE item_id = ANY($1::bigint[])
        RETURNING item_id, attempt_count, retry_count, failure_streak`,
      [ids],
    );
    if (firstAttempts) {
      await client.query(
        `UPDATE recipe_metadata_enrichment_runs SET scanned_count = scanned_count + $2, updated_at = NOW() WHERE run_id = $1`,
        [runId, firstAttempts],
      );
    }
    await client.query("COMMIT");
    return updated.rows;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
};

const markOutcome = async (
  client: PoolClient,
  runId: string,
  itemId: number,
  outcome: MetadataEnrichmentOutcome,
  suggestionId: string | null = null,
) => {
  const counter = outcome === "suggested" ? "suggested_count" : outcome === "no_evidence" ? "no_evidence_count" : "skipped_count";
  await client.query(
    `UPDATE recipe_metadata_enrichment_items
        SET status = $2, suggestion_id = $3, failure_streak = 0, completed_at = NOW()
      WHERE item_id = $1`,
    [itemId, outcome, suggestionId],
  );
  await client.query(
    `UPDATE recipe_metadata_enrichment_runs SET ${counter} = ${counter} + 1, updated_at = NOW() WHERE run_id = $1`,
    [runId],
  );
};

const processItem = async (runId: string, item: EnrichmentWorkItem) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const itemResult = await client.query(
      `SELECT recipe_id, recipe_title FROM recipe_metadata_enrichment_items
        WHERE item_id = $1 AND run_id = $2 FOR UPDATE`,
      [item.item_id, runId],
    );
    const itemRow = itemResult.rows[0];
    const recipeResult = itemRow?.recipe_id ? await client.query(
      `SELECT r.recipe_id AS eligible_recipe_id, r.title, r.ingredients, r.instructions,
              r.cuisine, r.region, r.dietary_tags, r.meal_type, r.course_type, r.food_category,
              r.allergens, r.allergen_status,
              (SELECT s.external_metadata FROM recipe_import_sources s
                WHERE s.recipe_id = r.recipe_id AND s.provider = 'themealdb'
                ORDER BY s.imported_at DESC LIMIT 1) AS source_metadata
         FROM recipes r
        WHERE r.recipe_id = $1 AND r.source = 'official'
          AND r.status::text = 'approved'
        FOR UPDATE OF r`,
      [itemRow.recipe_id],
    ) : { rows: [] };
    const row = recipeResult.rows[0];
    if (!itemRow || !row?.eligible_recipe_id) {
      await markOutcome(client, runId, item.item_id, "skipped");
      await client.query("COMMIT");
      return { outcome: "skipped" as const };
    }

    const pendingResult = await client.query(
      `SELECT suggestions FROM recipe_metadata_suggestions WHERE recipe_id = $1 AND status = 'pending'`,
      [row.eligible_recipe_id],
    );
    const pendingFields = new Set(pendingResult.rows.flatMap((pending) =>
      pending.suggestions && typeof pending.suggestions === "object" && !Array.isArray(pending.suggestions)
        ? Object.keys(pending.suggestions as Record<string, unknown>)
        : [],
    ));
    const sourceMetadata = row.source_metadata && typeof row.source_metadata === "object" ? row.source_metadata : {};
    const generated = suggestRecipeMetadataFromRules({
      ...row,
      sourceArea: sourceMetadata.area,
      sourceCategory: sourceMetadata.category,
      sourceTags: sourceMetadata.tags,
    });
    const stored = Object.keys(generated.suggestions).length
      ? await createRecipeMissingMetadataSuggestion(client, row.eligible_recipe_id, null, "rule_based", generated.suggestions, generated.evidence)
      : { kind: "empty" as const };
    const outcome: MetadataEnrichmentOutcome = stored.kind === "created"
      ? "suggested"
      : stored.kind === "empty"
        ? (hasUncoveredMissingMetadata(row, pendingFields) ? "no_evidence" : "skipped")
        : "skipped";
    await markOutcome(client, runId, item.item_id, outcome, stored.kind === "created" ? stored.suggestion.suggestion_id : null);
    await client.query("COMMIT");
    return { outcome } as const;
  } catch (error) {
    await client.query("ROLLBACK");
    const failureStreak = item.failure_streak + 1;
    const exhausted = failureStreak >= MAX_AUTOMATIC_ATTEMPTS;
    const failClient = await pool.connect();
    try {
      await failClient.query("BEGIN");
      await failClient.query(
        `UPDATE recipe_metadata_enrichment_items
            SET status = $2, failure_streak = $4, last_error = $3,
                completed_at = CASE WHEN $2 = 'failed' THEN NOW() ELSE NULL END
          WHERE item_id = $1 AND status = 'processing'`,
        [item.item_id, exhausted ? "failed" : "pending", safeFailureDetails(error), failureStreak],
      );
      if (exhausted) {
        await failClient.query(
          `UPDATE recipe_metadata_enrichment_runs SET failed_count = failed_count + 1, updated_at = NOW() WHERE run_id = $1`,
          [runId],
        );
      }
      await failClient.query("COMMIT");
    } catch (persistError) {
      await failClient.query("ROLLBACK");
      throw persistError;
    } finally { failClient.release(); }
    return exhausted
      ? { outcome: "skipped" as const }
      : { outcome: "retry" as const, retryCount: failureStreak - 1 };
  } finally { client.release(); }
};

const hasUncoveredMissingMetadata = (recipe: Record<string, any>, pendingFields: Set<string>) => {
  const missing = (value: unknown) => value === null || value === undefined || (typeof value === "string" && !value.trim()) || (Array.isArray(value) && value.length === 0);
  const fields: Array<[string, unknown]> = [
    ["cuisine", recipe.cuisine], ["region", recipe.region], ["dietary_tags", recipe.dietary_tags],
    ["meal_type", recipe.meal_type], ["course_type", recipe.course_type], ["food_category", recipe.food_category],
  ];
  if (recipe.allergen_status !== "reviewed") fields.push(["allergens", recipe.allergens]);
  return fields.some(([field, value]) => missing(value) && !pendingFields.has(field));
};

const postgresWorkerPort: MetadataEnrichmentWorkerPort = {
  recoverInterrupted,
  claim,
  process: processItem,
  complete: async (runId) => {
    const result = await pool.query(
      `UPDATE recipe_metadata_enrichment_runs
          SET status = CASE WHEN failed_count > 0 THEN 'completed_with_failures' ELSE 'completed' END,
              completed_at = NOW(), updated_at = NOW()
        WHERE run_id = $1 AND status = 'running'
      RETURNING status`,
      [runId],
    );
    if (!result.rows[0]) throw new Error("Metadata enrichment run could not be finalized.");
  },
  fail: async (runId, error) => {
    await pool.query(
      `UPDATE recipe_metadata_enrichment_runs SET status = 'failed', last_error = $2, updated_at = NOW() WHERE run_id = $1`,
      [runId, safeFailureDetails(error)],
    );
  },
};

const prepareRun = async (runId: string, resume: boolean) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const selected = await client.query("SELECT * FROM recipe_metadata_enrichment_runs WHERE run_id = $1 FOR UPDATE", [runId]);
    const run = selected.rows[0];
    if (!run) { await client.query("ROLLBACK"); return { kind: "not_found" as const }; }
    if (resume) {
      if (!["queued", "running", "failed", "completed_with_failures"].includes(run.status)) {
        await client.query("ROLLBACK");
        return { kind: "conflict" as const, status: run.status };
      }
      await client.query(
        `UPDATE recipe_metadata_enrichment_items
            SET status = 'pending', failure_streak = 0, completed_at = NULL
          WHERE run_id = $1 AND status IN ('processing', 'failed')`, [runId],
      );
      await client.query(
        `UPDATE recipe_metadata_enrichment_runs SET status = 'running', failed_count = 0, last_error = NULL,
            completed_at = NULL, started_at = COALESCE(started_at, NOW()), updated_at = NOW()
          WHERE run_id = $1`, [runId],
      );
    } else {
      if (run.status !== "queued") {
        await client.query("ROLLBACK");
        return { kind: "conflict" as const, status: run.status };
      }
      await client.query(
        `UPDATE recipe_metadata_enrichment_runs SET status = 'running', started_at = NOW(), updated_at = NOW() WHERE run_id = $1`,
        [runId],
      );
    }
    await client.query("COMMIT");
    return { kind: "ready" as const, batchSize: Number(run.batch_size) };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
};

export const startRecipeMetadataEnrichmentWorker = async (runId: string, resume = false) => {
  const lease = await acquireMetadataEnrichmentWorkerLease();
  if (lease.kind === "busy") return { kind: "busy" as const };
  const lockClient = lease.client;
  try {
    // Prepare synchronously so callers receive an accurate conflict/not-found result.
    const prepared = await prepareRun(runId, resume);
    if (prepared.kind !== "ready") {
      await lease.release();
      return prepared;
    }
    void runPreparedWithLock(runId, prepared.batchSize, lease);
    return { kind: "started" as const };
  } catch (error) {
    await lease.release();
    throw error;
  }
};

export interface MetadataEnrichmentWorkerLease {
  kind: "acquired";
  client: PoolClient;
  release: () => Promise<void>;
}

export const acquireMetadataEnrichmentWorkerLease = async (
  connect: () => Promise<PoolClient> = () => pool.connect(),
): Promise<MetadataEnrichmentWorkerLease | { kind: "busy" }> => {
  const client = await connect();
  try {
    const result = await client.query("SELECT pg_try_advisory_lock(hashtext($1)) AS locked", [WORKER_LOCK_KEY]);
    if (!result.rows[0]?.locked) { client.release(); return { kind: "busy" }; }
    return {
      kind: "acquired",
      client,
      release: async () => {
        try { await client.query("SELECT pg_advisory_unlock(hashtext($1))", [WORKER_LOCK_KEY]); }
        catch { /* closing the connection also releases the session advisory lock */ }
        finally { client.release(); }
      },
    };
  } catch (error) {
    client.release();
    throw error;
  }
};

const runPreparedWithLock = async (runId: string, batchSize: number, lease: MetadataEnrichmentWorkerLease) => {
  try {
    await runMetadataEnrichmentQueue(runId, batchSize, postgresWorkerPort);
  } catch (error) {
    console.error("[recipe-metadata-enrichment] Batch worker failed:", safeFailureDetails(error));
  } finally {
    await lease.release();
  }
};

export const getRecipeMetadataEnrichmentRun = async (runId: string, limit: number, offset: number) => {
  const runResult = await pool.query("SELECT * FROM recipe_metadata_enrichment_runs WHERE run_id = $1", [runId]);
  if (!runResult.rows[0]) return null;
  const [totalResult, itemsResult] = await Promise.all([
    pool.query("SELECT COUNT(*)::int AS total FROM recipe_metadata_enrichment_items WHERE run_id = $1", [runId]),
    pool.query(
      `SELECT item_id, recipe_id, recipe_title, status, attempt_count, retry_count, suggestion_id, last_error, started_at, completed_at
         FROM recipe_metadata_enrichment_items WHERE run_id = $1
        ORDER BY item_id LIMIT $2 OFFSET $3`, [runId, limit, offset],
    ),
  ]);
  const pending = await pool.query(
    `SELECT COUNT(*) FILTER (WHERE status = 'pending' AND attempt_count = 0)::int AS pending_count,
            COUNT(*) FILTER (WHERE status = 'pending' AND attempt_count > 0)::int AS retrying_count,
            COUNT(*) FILTER (WHERE status = 'processing')::int AS processing_count
       FROM recipe_metadata_enrichment_items WHERE run_id = $1`, [runId],
  );
  return {
    ...runResult.rows[0],
    total_count: totalResult.rows[0].total,
    pending_count: pending.rows[0].pending_count,
    retrying_count: pending.rows[0].retrying_count,
    processing_count: pending.rows[0].processing_count,
    items: itemsResult.rows,
    pagination: { limit, offset, total: totalResult.rows[0].total },
  };
};

export const listRecipeMetadataEnrichmentRuns = async (limit: number, offset: number) => {
  const result = await pool.query(
    `SELECT r.*,
            COUNT(i.item_id)::int AS total_count,
            COUNT(i.item_id) FILTER (WHERE i.status = 'pending' AND i.attempt_count = 0)::int AS pending_count,
            COUNT(i.item_id) FILTER (WHERE i.status = 'pending' AND i.attempt_count > 0)::int AS retrying_count,
            COUNT(i.item_id) FILTER (WHERE i.status = 'processing')::int AS processing_count
       FROM recipe_metadata_enrichment_runs r
       LEFT JOIN recipe_metadata_enrichment_items i USING (run_id)
      GROUP BY r.run_id ORDER BY r.created_at DESC LIMIT $1 OFFSET $2`,
    [limit, offset],
  );
  const count = await pool.query("SELECT COUNT(*)::int AS total FROM recipe_metadata_enrichment_runs");
  return { runs: result.rows, pagination: { limit, offset, total: count.rows[0].total } };
};
