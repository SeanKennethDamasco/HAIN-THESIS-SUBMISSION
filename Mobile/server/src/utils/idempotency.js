import { query } from "../../db.js";

/**
 * Duplicate protection for "create" requests the app may retry — mainly
 * offline changes synced over a weak connection, where the server can save
 * an item but the phone never gets the reply, then sends it again.
 *
 * The app sends a unique `Idempotency-Key` header per change. The first
 * successful response is stored; a repeat of the same key (same user) gets
 * that stored response back instead of creating a second item. Requests
 * without the header behave exactly as before. Keys expire after 7 days.
 */

const KEEP_DAYS = 7;
let ready = null;
let lastCleanup = 0;

function ensureTable() {
  if (!ready) {
    ready = query(`
      CREATE TABLE IF NOT EXISTS client_mutations (
        user_id     UUID        NOT NULL,
        client_key  TEXT        NOT NULL,
        scope       TEXT        NOT NULL,
        status_code INTEGER     NOT NULL,
        response    JSONB       NOT NULL,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (user_id, client_key)
      )
    `).catch((err) => {
      ready = null; // retry on the next request
      throw err;
    });
  }
  return ready;
}

function cleanupOccasionally() {
  if (Date.now() - lastCleanup < 60 * 60 * 1000) return;
  lastCleanup = Date.now();
  query(`DELETE FROM client_mutations WHERE created_at < NOW() - ($1 || ' days')::interval`, [String(KEEP_DAYS)])
    .catch((err) => console.error("client_mutations cleanup error:", err));
}

/** Express middleware for create routes, e.g. router.post("/", idempotent("pantry"), handler). */
export function idempotent(scope) {
  return async (req, res, next) => {
    const key = String(req.get("Idempotency-Key") ?? "").trim();
    const userId = req.user?.user_id;
    if (!key || !userId || key.length > 200) return next();

    try {
      await ensureTable();
      cleanupOccasionally();

      const existing = await query(
        `SELECT status_code, response FROM client_mutations WHERE user_id = $1 AND client_key = $2`,
        [userId, key],
      );
      if (existing.rows.length > 0) {
        const row = existing.rows[0];
        res.setHeader("Idempotent-Replay", "true");
        return res.status(row.status_code).json(row.response);
      }
    } catch (err) {
      // Never block the real request because of this safety net.
      console.error("Idempotency lookup error:", err);
      return next();
    }

    // Remember the first successful response for this key.
    const originalJson = res.json.bind(res);
    res.json = (body) => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        query(
          `INSERT INTO client_mutations (user_id, client_key, scope, status_code, response)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (user_id, client_key) DO NOTHING`,
          [userId, key, scope, res.statusCode, JSON.stringify(body ?? null)],
        ).catch((err) => console.error("Idempotency store error:", err));
      }
      return originalJson(body);
    };
    next();
  };
}
