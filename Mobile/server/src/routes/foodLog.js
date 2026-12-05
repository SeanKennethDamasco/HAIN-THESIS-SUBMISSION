import { Router } from "express";
import { query } from "../../db.js";
import { authMiddleware } from "../middleware/auth.js";
import { getLimits, getUserTier } from "../utils/subscriptionLimits.js";

/**
 * Food Log, saved per account so it's the same on every device.
 * One row per user per day; `data` is the day's log as the app uses it:
 *   { labels: [{ id, label, createdAt, entries: [{ id, text, createdAt, imageUrl?, recipeId? }] }],
 *     completedAt: string | null }
 */
const router = Router();
router.use(authMiddleware);

let ready = null;
function ensureTable() {
  if (!ready) {
    ready = query(`
      CREATE TABLE IF NOT EXISTS food_log_days (
        user_id    TEXT        NOT NULL,
        log_date   DATE        NOT NULL,
        data       JSONB       NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (user_id, log_date)
      )
    `).catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}

const isDateKey = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const toDateKey = (v) => {
  const d = v instanceof Date ? v : new Date(v);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

// Keep only the fields the app uses, with sane limits.
function cleanDay(day) {
  const labels = (Array.isArray(day?.labels) ? day.labels : []).slice(0, 30).map((l) => ({
    id: String(l?.id || "").slice(0, 64),
    label: String(l?.label || "").trim().slice(0, 60),
    createdAt: String(l?.createdAt || new Date().toISOString()),
    entries: (Array.isArray(l?.entries) ? l.entries : []).slice(0, 100).map((e) => ({
      id: String(e?.id || "").slice(0, 64),
      text: String(e?.text || "").trim().slice(0, 200),
      createdAt: String(e?.createdAt || new Date().toISOString()),
      ...(e?.imageUrl ? { imageUrl: String(e.imageUrl).slice(0, 1000) } : {}),
      ...(e?.recipeId ? { recipeId: String(e.recipeId).slice(0, 64) } : {}),
    })).filter((e) => e.text),
  })).filter((l) => l.label);
  return {
    labels,
    completedAt: typeof day?.completedAt === "string" && day.completedAt ? day.completedAt : null,
  };
}

const entryCount = (day) => (day?.labels ?? []).reduce((n, l) => n + (l.entries?.length ?? 0), 0);

// GET /food-log — the last year of days: { days: { "YYYY-MM-DD": day } }
router.get("/", async (req, res) => {
  try {
    await ensureTable();
    const result = await query(
      `SELECT log_date, data FROM food_log_days
       WHERE user_id = $1 AND log_date >= CURRENT_DATE - INTERVAL '366 days'
       ORDER BY log_date`,
      [String(req.user.user_id)],
    );
    const days = {};
    for (const row of result.rows) days[toDateKey(row.log_date)] = row.data;
    res.json({ days });
  } catch (err) {
    console.error("GET /food-log error:", err);
    res.status(500).json({ error: "Failed to load the food log." });
  }
});

// PUT /food-log/:date — save one day (an empty day is removed).
router.put("/:date", async (req, res) => {
  try {
    const { date } = req.params;
    if (!isDateKey(date)) return res.status(400).json({ error: "Date must be YYYY-MM-DD." });
    await ensureTable();
    const day = cleanDay(req.body?.day);
    const userId = String(req.user.user_id);
    if (day.labels.length === 0 && !day.completedAt) {
      await query(`DELETE FROM food_log_days WHERE user_id = $1 AND log_date = $2::date`, [userId, date]);
      return res.json({ ok: true, removed: true });
    }

    // Plan limit: food log entries per day. A save that doesn't add entries
    // (edit, delete, mark complete) is always allowed, even over the cap.
    const cap = getLimits(await getUserTier(req.user.user_id)).food_log_entries_per_day;
    const count = entryCount(day);
    if (cap !== Infinity && count > cap) {
      const saved = await query(
        `SELECT data FROM food_log_days WHERE user_id = $1 AND log_date = $2::date`,
        [userId, date],
      );
      if (count > entryCount(saved.rows[0]?.data)) {
        return res.status(403).json({
          error: `Your plan allows ${cap} food log entries per day. Upgrade for more.`,
          limit_reached: true,
          limit: cap,
          used: count - 1,
          feature: "food_log_entries_per_day",
        });
      }
    }

    await query(
      `INSERT INTO food_log_days (user_id, log_date, data, updated_at)
       VALUES ($1, $2::date, $3::jsonb, NOW())
       ON CONFLICT (user_id, log_date) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
      [userId, date, JSON.stringify(day)],
    );
    res.json({ ok: true });
  } catch (err) {
    console.error("PUT /food-log/:date error:", err);
    res.status(500).json({ error: "Failed to save the food log." });
  }
});

export default router;
