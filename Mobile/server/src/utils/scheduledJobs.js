import pool from "../../db.js";
import { finalizeScheduledDeletions } from "../controllers/authController.js";
import { expireSubscriptions } from "../routes/payment.js";

/**
 * The hourly background jobs: finishing account deletions whose 30-day grace
 * period has ended, and moving expired paid plans back to free.
 *
 * They run on server start, every hour while the server is awake, and when
 * the GitHub Actions schedule calls POST /internal/run-jobs (Render's free
 * plan sleeps, so the timer alone can miss hours).
 *
 * Each job takes a Postgres advisory lock first, so if several servers (or
 * the timer and the schedule) start the same job at once, only one runs it.
 * The lock is transaction-scoped: DATABASE_URL goes through Neon's
 * connection pooler, which can move a session-level unlock to a different
 * connection and leave the lock stuck. A transaction stays on one
 * connection, and its lock is released when the transaction ends.
 */

// Fixed lock ids — any numbers unique to this app's jobs.
const JOBS = [
  { name: "account_deletions", lockId: 7340101, run: finalizeScheduledDeletions },
  { name: "subscription_expiry", lockId: 7340102, run: expireSubscriptions },
];

/** Runs fn only if no other transaction holds lockId. Returns "ran" or "skipped". */
async function runExclusive(lockId, fn) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query("SELECT pg_try_advisory_xact_lock($1) AS locked", [lockId]);
    if (!rows[0]?.locked) return "skipped";
    await fn();
    return "ran";
  } finally {
    // Ends the transaction, which releases the lock.
    await client.query("COMMIT").catch(() => {});
    client.release();
  }
}

/** Runs every job; one failing doesn't stop the others. */
export async function runScheduledJobs() {
  const results = {};
  for (const job of JOBS) {
    try {
      results[job.name] = await runExclusive(job.lockId, job.run);
    } catch (err) {
      console.error(`${job.name} job failed:`, err.message);
      results[job.name] = "failed";
    }
  }
  return results;
}
