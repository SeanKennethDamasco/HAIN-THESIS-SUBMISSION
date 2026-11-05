// Uses Neon's WebSocket-based driver instead of raw `pg` over TCP. Some
// networks/routers silently drop Postgres's plaintext SSLRequest packet —
// the very first thing the wire protocol sends, before TLS even starts —
// even though a plain TLS handshake to the same host:port succeeds. That
// made every DB connection hang and time out on those networks, with no
// error, even though Neon itself was perfectly reachable. Routing over a
// WebSocket (wss://, port 443) makes the traffic indistinguishable from
// ordinary HTTPS, so it isn't affected by that filtering. The API below
// (`pool.query`, `pool.connect()`, `client.release()`, `types`) is a
// drop-in match for `pg`, so nothing else in the codebase needs to change.
import { Pool, neonConfig, types } from "@neondatabase/serverless";
import ws from "ws";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, ".env") });

neonConfig.webSocketConstructor = ws;

// Force TIMESTAMP WITHOUT TIME ZONE (OID 1114) to be parsed as UTC.
types.setTypeParser(1114, (str) => new Date(str + "Z"));

// Auto-parse JSON (114) and JSONB (3802) columns as JavaScript objects.
// Without this, pg returns them as raw strings.
const parseJson = (val) => {
  try {
    return JSON.parse(val);
  } catch {
    return val;
  }
};
types.setTypeParser(114, parseJson);
types.setTypeParser(3802, parseJson);

const pool = new Pool({
  connectionString: (() => {
    try {
      const u = new URL(process.env.DATABASE_URL);
      u.searchParams.delete("sslmode");
      u.searchParams.delete("channel_binding");
      return u.toString();
    } catch {
      return process.env.DATABASE_URL;
    }
  })(),
  // Connection pool optimization
  max: 10, // Maximum connections in pool
  idleTimeoutMillis: 30000, // Close idle connections after 30s
  connectionTimeoutMillis: 60000, // Neon cold start can take up to 30-40s after long inactivity
});

// Handle pool errors to prevent crashes
pool.on("error", (err) => {
  console.error("Unexpected database pool error:", err.message);
  // Don't exit - the pool will attempt to reconnect
});

// Warm up connection pool on startup — retry up to 5 times for Neon cold start
async function warmUpPool(attempt = 1) {
  try {
    const client = await pool.connect();
    console.log("Database pool connected");
    client.release();
  } catch (err) {
    console.error(`Database connection error: ${err.message}`);
    if (attempt < 5) {
      const delay = 3000 * attempt;
      console.log(`Retrying database connection in ${delay / 1000}s (attempt ${attempt}/5)...`);
      setTimeout(() => warmUpPool(attempt + 1), delay);
    } else {
      console.error("Database failed to connect after 5 attempts. Server will continue and retry on first request.");
    }
  }
}
warmUpPool();

// Keepalive ping every 4 minutes to prevent Neon from going cold. unref():
// the running server stays up because of its HTTP listener, and scripts /
// tests that import this module can still exit when they're done.
setInterval(async () => {
  try {
    await pool.query("SELECT 1");
  } catch (_) {
    // Silent — will reconnect on next real request
  }
}, 4 * 60 * 1000).unref();

// Users already counted today, so each request doesn't write again.
const dauTrackedToday = new Map();

/** Forget that a user was counted today (after they change the analytics setting). */
export function resetDailyActiveTracking(userId) {
  dauTrackedToday.delete(String(userId));
}

// Track daily active users — fire-and-forget, never throws. Skipped for
// users who turned off "Share Anonymous Analytics" (users.share_analytics,
// read via to_jsonb so it works before migration 0004 has run).
export async function trackDailyActiveUser(userId) {
  const today = new Date().toISOString().slice(0, 10);
  const key = String(userId);
  if (dauTrackedToday.get(key) === today) return;
  dauTrackedToday.set(key, today);
  if (dauTrackedToday.size > 50000) dauTrackedToday.clear();
  try {
    await pool.query(
      `INSERT INTO daily_active_users (user_id, activity_date)
       SELECT $1, CURRENT_DATE
       WHERE COALESCE(
         (SELECT (to_jsonb(u) ->> 'share_analytics')::boolean FROM users u WHERE u.user_id = $1),
         TRUE
       )
       ON CONFLICT (user_id, activity_date) DO NOTHING`,
      [userId],
    );
  } catch (_) {
    // Non-fatal — DAU tracking should never break a request
  }
}

/**
 * Idempotent schema migrations — runs at server startup.
 * Each migration is safe to run multiple times (IF EXISTS / DO NOTHING guards).
 */
export async function runMigrations() {
  try {
    // Migration 001: Allow multiple pantry entries for the same ingredient.
    //
    // The original schema had UNIQUE(user_id, ingredient_id) on user_pantry,
    // which caused the POST /pantry route to silently UPSERT (merge) duplicate
    // items instead of inserting them. Adding "Soy" twice would overwrite the
    // first entry and return the same pantry_id — causing React duplicate-key
    // warnings and confusing UI behaviour.
    //
    // We drop that constraint so each pantry row is independently addressable
    // by its own pantry_id (which is always gen_random_uuid()).
    await pool.query(`
      DO $$
      DECLARE
        v_constraint text;
      BEGIN
        -- Find a UNIQUE constraint on user_pantry that covers both
        -- user_id and ingredient_id (regardless of its exact name).
        SELECT tc.constraint_name INTO v_constraint
        FROM information_schema.table_constraints tc
        WHERE tc.table_name    = 'user_pantry'
          AND tc.constraint_type = 'UNIQUE'
          AND tc.constraint_name IN (
            SELECT kcu.constraint_name
            FROM information_schema.key_column_usage kcu
            WHERE kcu.table_name = 'user_pantry'
              AND kcu.column_name = 'user_id'
            INTERSECT
            SELECT kcu.constraint_name
            FROM information_schema.key_column_usage kcu
            WHERE kcu.table_name = 'user_pantry'
              AND kcu.column_name = 'ingredient_id'
          )
        LIMIT 1;

        IF v_constraint IS NOT NULL THEN
          EXECUTE 'ALTER TABLE user_pantry DROP CONSTRAINT ' || quote_ident(v_constraint);
          RAISE NOTICE 'Migration 001: dropped unique constraint % from user_pantry', v_constraint;
        END IF;
      END $$;
    `);

    // Migration 002: Allow multiple grocery entries for the same ingredient.
    //
    // grocery_lists may have a UNIQUE(user_id, ingredient_id) constraint (implicit
    // or explicit) that caused the POST /grocery route to detect an "existing" row
    // and reuse its grocery_item_id — making duplicate items share the same id.
    // This caused React duplicate-key warnings and checkbox state to bleed across
    // identically-named items (e.g. two "Soy" items both toggling together).
    await pool.query(`
      DO $$
      DECLARE
        v_constraint text;
      BEGIN
        SELECT tc.constraint_name INTO v_constraint
        FROM information_schema.table_constraints tc
        WHERE tc.table_name    = 'grocery_lists'
          AND tc.constraint_type = 'UNIQUE'
          AND tc.constraint_name IN (
            SELECT kcu.constraint_name
            FROM information_schema.key_column_usage kcu
            WHERE kcu.table_name = 'grocery_lists'
              AND kcu.column_name = 'user_id'
            INTERSECT
            SELECT kcu.constraint_name
            FROM information_schema.key_column_usage kcu
            WHERE kcu.table_name = 'grocery_lists'
              AND kcu.column_name = 'ingredient_id'
          )
        LIMIT 1;

        IF v_constraint IS NOT NULL THEN
          EXECUTE 'ALTER TABLE grocery_lists DROP CONSTRAINT ' || quote_ident(v_constraint);
          RAISE NOTICE 'Migration 002: dropped unique constraint % from grocery_lists', v_constraint;
        END IF;
      END $$;
    `);

    console.log("Database migrations completed.");
  } catch (err) {
    // Migrations failing must not crash the server — log and continue.
    console.error("Migration error (non-fatal):", err.message);
  }
}

// Simple helper for queries with retry logic
export async function query(text, params, retries = 2) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await pool.query(text, params);
      return res;
    } catch (err) {
      if (attempt === retries) throw err;
      // Wait before retry on connection errors
      if (
        err.code === "ECONNRESET" ||
        err.message.includes("Connection terminated") ||
        err.message.includes("timeout")
      ) {
        console.log(
          `Database query failed, retrying (${attempt}/${retries})...`,
        );
        await new Promise((r) => setTimeout(r, 2000 * attempt));
      } else {
        throw err;
      }
    }
  }
}

export default pool;
