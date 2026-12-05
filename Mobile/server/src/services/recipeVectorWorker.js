import crypto from "crypto";
import { query } from "../../db.js";
import { syncRecipeVector } from "./recipeVectorSync.js";
import { recipeVectorRetryDelay } from "./recipeVectorRetry.js";

const enabled = () => process.env.RECIPE_VECTOR_SYNC_ENABLED?.trim().toLowerCase() === "true";
const setting = (name, fallback, min, max) => {
  const value = Number.parseInt(process.env[name] || "", 10);
  return Number.isFinite(value) ? Math.max(min, Math.min(value, max)) : fallback;
};
const pollMs = () => setting("RECIPE_VECTOR_SYNC_POLL_MS", 15000, 1000, 300000);
const batchSize = () => setting("RECIPE_VECTOR_SYNC_BATCH_SIZE", 5, 1, 25);
const baseDelayMs = () => setting("RECIPE_VECTOR_SYNC_BASE_DELAY_MS", 30000, 1000, 3600000);
const maxDelayMs = () => setting("RECIPE_VECTOR_SYNC_MAX_DELAY_MS", 3600000, 1000, 86400000);

const claimJob = async () => {
  const leaseToken = crypto.randomUUID();
  const result = await query(
    `WITH next_job AS (
       SELECT recipe_id, generation, attempts FROM recipe_vector_sync_jobs
        WHERE completed_generation < generation AND next_attempt_at <= NOW()
          AND (locked_until IS NULL OR locked_until < NOW())
        ORDER BY next_attempt_at, updated_at LIMIT 1 FOR UPDATE SKIP LOCKED
     )
     UPDATE recipe_vector_sync_jobs job
        SET lease_token = $1::uuid, locked_until = NOW() + INTERVAL '5 minutes', updated_at = NOW()
       FROM next_job WHERE job.recipe_id = next_job.recipe_id
     RETURNING job.recipe_id, next_job.generation, next_job.attempts`,
    [leaseToken],
  );
  return result.rows[0] ? { ...result.rows[0], leaseToken } : null;
};

const finishJob = (job) => query(
  `UPDATE recipe_vector_sync_jobs
      SET completed_generation = CASE WHEN generation = $2 THEN $2 ELSE completed_generation END,
          attempts = CASE WHEN generation = $2 THEN 0 ELSE attempts END,
          next_attempt_at = NOW(), locked_until = NULL, lease_token = NULL,
          last_error = NULL, updated_at = NOW()
    WHERE recipe_id = $1 AND lease_token = $3::uuid`,
  [job.recipe_id, job.generation, job.leaseToken],
);

const failJob = (job, error) => {
  const delay = recipeVectorRetryDelay(job.attempts, baseDelayMs(), maxDelayMs());
  const message = (error instanceof Error ? error.message : "Unknown vector-sync failure.").slice(0, 2000);
  return query(
    `UPDATE recipe_vector_sync_jobs
        SET attempts = CASE WHEN generation = $2 THEN attempts + 1 ELSE 0 END,
            next_attempt_at = CASE WHEN generation = $2
              THEN NOW() + ($4::text || ' milliseconds')::interval ELSE NOW() END,
            locked_until = NULL, lease_token = NULL, last_error = $5,
            last_error_at = NOW(), updated_at = NOW()
      WHERE recipe_id = $1 AND lease_token = $3::uuid`,
    [job.recipe_id, job.generation, job.leaseToken, delay, message],
  );
};

let running = false;
export async function processRecipeVectorJobs() {
  if (running) return;
  running = true;
  try {
    for (let count = 0; count < batchSize(); count += 1) {
      const job = await claimJob();
      if (!job) break;
      try {
        await syncRecipeVector(job.recipe_id);
        await finishJob(job);
      } catch (error) {
        console.error(`Recipe vector sync failed for ${job.recipe_id}:`, error.message);
        await failJob(job, error);
      }
    }
  } finally {
    running = false;
  }
}

export async function startRecipeVectorWorker() {
  if (!enabled()) {
    console.log("Recipe vector-sync worker disabled (set RECIPE_VECTOR_SYNC_ENABLED=true to enable).");
    return;
  }
  try {
    const table = await query(`SELECT to_regclass('public.recipe_vector_sync_jobs') AS name`);
    if (!table.rows[0]?.name) throw new Error("queue migration is missing from this database");
  } catch (error) {
    console.error("Recipe vector-sync worker disabled:", error.message);
    return;
  }
  console.log(`Recipe vector-sync worker enabled: polling every ${pollMs()}ms, batch size ${batchSize()}.`);
  processRecipeVectorJobs().catch((error) => console.error("Recipe vector-sync worker startup failed:", error.message));
  setInterval(() => processRecipeVectorJobs().catch((error) => console.error("Recipe vector-sync worker failed:", error.message)), pollMs()).unref();
}
