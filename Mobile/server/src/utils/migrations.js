import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import pool from "../../db.js";

/**
 * Tracked database migrations. Each file in server/migrations (named
 * "0001_description.sql", "0002_…") runs once, in order, inside a
 * transaction; the schema_migrations table records which have run.
 *
 * Runs automatically when the server starts, and by hand with
 * `npm run migrate`. Each migration's transaction first takes an advisory
 * lock and re-checks schema_migrations, so two servers starting at the same
 * time never run the same migration twice. The lock is transaction-scoped
 * because DATABASE_URL goes through Neon's connection pooler, where a
 * session-level lock can get stuck on a shared connection.
 *
 * New schema changes go here. The older startup code that creates tables
 * with IF NOT EXISTS (feedMigrations, payment, subscriptionLimits, …) still
 * runs as before.
 */

const MIGRATIONS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../migrations");
const LOCK_ID = 7340100;

export async function runMigrations({ log = console.log } = {}) {
  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => /^\d{4}_[\w-]+\.sql$/.test(f))
    .sort();

  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const applied = [];
    for (const file of files) {
      try {
        await client.query("BEGIN");
        // Waits for another server applying migrations; released at COMMIT.
        await client.query("SELECT pg_advisory_xact_lock($1)", [LOCK_ID]);
        const done = await client.query("SELECT 1 FROM schema_migrations WHERE name = $1", [file]);
        if (done.rowCount > 0) {
          await client.query("COMMIT");
          continue;
        }
        await client.query(fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8"));
        await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
        await client.query("COMMIT");
        applied.push(file);
        log(`Migration applied: ${file}`);
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        throw new Error(`Migration ${file} failed: ${err.message}`);
      }
    }
    return applied;
  } finally {
    client.release();
  }
}
