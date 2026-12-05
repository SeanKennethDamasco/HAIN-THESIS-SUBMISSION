import { Router } from "express";
import multer from "multer";
import cloudinary from "../config/cloudinary.js";
import { query } from "../../db.js";
import { authMiddleware } from "../middleware/auth.js";
import { adminAuth } from "./admin.js";
import { getLimits, getUserTier } from "../utils/subscriptionLimits.js";

/**
 * Newsfeed ads (table feed_ads, migrations/0005_feed_ads.sql).
 *
 *   adminAdsRouter — mounted at /admin/ads, for the admin panel:
 *     GET    /admin/ads?status=live|scheduled|ended|inactive|all
 *     POST   /admin/ads            create
 *     PATCH  /admin/ads/:id        edit (any subset of fields)
 *     DELETE /admin/ads/:id        delete (and its Cloudinary photo)
 *     POST   /admin/ads/image      upload a photo (multipart "file") → { url, public_id }
 *   Auth: an admin JWT (Authorization: Bearer …) or the panel's x-admin-api-key.
 *
 *   feedAdsRouter — mounted at /feed/ads, for the app (signed-in users):
 *     GET  /feed/ads                    live ads; [] for plans without ads
 *     POST /feed/ads/:id/impression     the card was shown
 *     POST /feed/ads/:id/click          the card was tapped
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTION_TYPES = ["plans", "url", "recipe"];
const LIMITS = { title: 60, body: 160, cta_label: 24, badge: 20, price_text: 20, advertiser_name: 40 };

const isHttps = (v) => typeof v === "string" && /^https:\/\/\S+$/i.test(v.trim());
const text = (v, max) => (v == null ? null : String(v).replace(/\s+/g, " ").trim().slice(0, max) || null);

// A live ad: switched on, started, not ended.
const LIVE_SQL = `is_active AND (starts_at IS NULL OR starts_at <= NOW()) AND (ends_at IS NULL OR ends_at > NOW())`;

/**
 * Checks and cleans the fields an admin sent. `partial` = PATCH (only the
 * fields present are checked). Returns { values } or { error }.
 */
async function cleanAdInput(body, { partial = false, existing = null } = {}) {
  const has = (k) => Object.prototype.hasOwnProperty.call(body, k);
  const out = {};

  for (const key of ["title", "body", "cta_label", "badge", "price_text", "advertiser_name"]) {
    if (has(key)) out[key] = text(body[key], LIMITS[key]);
  }
  if (!partial || has("title")) {
    if (!out.title) return { error: "Title is required (up to 60 characters)." };
  }
  if (has("cta_label") && !out.cta_label) out.cta_label = "Learn more";
  if (has("advertiser_name") && !out.advertiser_name) out.advertiser_name = "HAIN";

  if (!partial || has("image_url")) {
    if (!isHttps(body.image_url)) return { error: "image_url must be an https link (upload it with POST /admin/ads/image)." };
    out.image_url = body.image_url.trim();
  }
  if (has("image_public_id")) out.image_public_id = text(body.image_public_id, 200);
  if (has("advertiser_logo_url")) {
    if (body.advertiser_logo_url && !isHttps(body.advertiser_logo_url)) {
      return { error: "advertiser_logo_url must be an https link." };
    }
    out.advertiser_logo_url = body.advertiser_logo_url ? body.advertiser_logo_url.trim() : null;
  }

  // Action: what tapping the ad does.
  const actionType = has("action_type") ? String(body.action_type) : existing?.action_type ?? "plans";
  const actionValue = has("action_value") ? (body.action_value == null ? null : String(body.action_value).trim()) : existing?.action_value ?? null;
  if (has("action_type") || has("action_value") || !partial) {
    if (!ACTION_TYPES.includes(actionType)) return { error: "action_type must be plans, url or recipe." };
    if (actionType === "plans" && !["basic", "pro"].includes(actionValue ?? "basic")) {
      return { error: "For action_type plans, action_value must be basic or pro." };
    }
    if (actionType === "url" && !isHttps(actionValue)) return { error: "For action_type url, action_value must be an https link." };
    if (actionType === "recipe") {
      if (!UUID_RE.test(actionValue ?? "")) return { error: "For action_type recipe, action_value must be a recipe_id." };
      const found = await query(`SELECT 1 FROM recipes WHERE recipe_id = $1`, [actionValue]);
      if (found.rowCount === 0) return { error: "That recipe_id doesn't exist." };
    }
    out.action_type = actionType;
    out.action_value = actionType === "plans" ? actionValue ?? "basic" : actionValue;
  }

  // Schedule and priority.
  for (const key of ["starts_at", "ends_at"]) {
    if (!has(key)) continue;
    if (body[key] == null || body[key] === "") {
      out[key] = null;
    } else {
      const d = new Date(body[key]);
      if (Number.isNaN(d.getTime())) return { error: `${key} must be a date (ISO 8601).` };
      out[key] = d.toISOString();
    }
  }
  const starts = has("starts_at") ? out.starts_at : existing?.starts_at;
  const ends = has("ends_at") ? out.ends_at : existing?.ends_at;
  if (starts && ends && new Date(ends) <= new Date(starts)) return { error: "ends_at must be after starts_at." };
  if (has("is_active")) out.is_active = Boolean(body.is_active);
  if (has("priority")) {
    const p = Math.round(Number(body.priority));
    if (!Number.isFinite(p) || p < -100 || p > 100) return { error: "priority must be a number from -100 to 100." };
    out.priority = p;
  }
  return { values: out };
}

const withStatus = (row) => ({
  ...row,
  status: !row.is_active
    ? "inactive"
    : row.starts_at && new Date(row.starts_at) > new Date()
      ? "scheduled"
      : row.ends_at && new Date(row.ends_at) <= new Date()
        ? "ended"
        : "live",
  ctr: row.impressions > 0 ? Number(((row.clicks / row.impressions) * 100).toFixed(1)) : 0,
});

// ─── Admin ───────────────────────────────────────────────────────────────────

export const adminAdsRouter = Router();
adminAdsRouter.use(adminAuth);

const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) =>
    file.mimetype.startsWith("image/") ? cb(null, true) : cb(new Error("Only image files are allowed"), false),
});

adminAdsRouter.post("/image", imageUpload.single("file"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "No file uploaded (field name: file)." });
    const result = await new Promise((resolve, reject) => {
      cloudinary.uploader
        .upload_stream(
          {
            folder: "hain/ads",
            resource_type: "image",
            transformation: [{ width: 1200, height: 1200, crop: "limit" }, { quality: "auto" }, { fetch_format: "auto" }],
          },
          (error, uploaded) => (error ? reject(error) : resolve(uploaded)),
        )
        .end(req.file.buffer);
    });
    res.json({ url: result.secure_url, public_id: result.public_id, width: result.width, height: result.height });
  } catch (err) {
    console.error("POST /admin/ads/image error:", err);
    res.status(500).json({ error: "Failed to upload the image." });
  }
});

adminAdsRouter.get("/", async (req, res) => {
  try {
    const status = String(req.query.status || "all").toLowerCase();
    const where = {
      live: `WHERE ${LIVE_SQL}`,
      scheduled: `WHERE is_active AND starts_at > NOW()`,
      ended: `WHERE is_active AND ends_at <= NOW()`,
      inactive: `WHERE NOT is_active`,
      all: "",
    }[status];
    if (where === undefined) return res.status(400).json({ error: "status must be live, scheduled, ended, inactive or all." });
    const result = await query(`SELECT * FROM feed_ads ${where} ORDER BY priority DESC, created_at DESC`);
    res.json({ ads: result.rows.map(withStatus) });
  } catch (err) {
    console.error("GET /admin/ads error:", err);
    res.status(500).json({ error: "Failed to load ads." });
  }
});

adminAdsRouter.post("/", async (req, res) => {
  try {
    const { values, error } = await cleanAdInput(req.body ?? {});
    if (error) return res.status(400).json({ error });
    values.created_by = UUID_RE.test(req.user?.user_id ?? "") ? req.user.user_id : null;
    const keys = Object.keys(values);
    const result = await query(
      `INSERT INTO feed_ads (${keys.join(", ")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING *`,
      keys.map((k) => values[k]),
    );
    res.status(201).json({ ad: withStatus(result.rows[0]) });
  } catch (err) {
    console.error("POST /admin/ads error:", err);
    res.status(500).json({ error: "Failed to create the ad." });
  }
});

adminAdsRouter.patch("/:id", async (req, res) => {
  try {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: "Ad not found." });
    const current = await query(`SELECT * FROM feed_ads WHERE ad_id = $1`, [req.params.id]);
    if (current.rowCount === 0) return res.status(404).json({ error: "Ad not found." });
    const { values, error } = await cleanAdInput(req.body ?? {}, { partial: true, existing: current.rows[0] });
    if (error) return res.status(400).json({ error });
    const keys = Object.keys(values);
    if (keys.length === 0) return res.json({ ad: withStatus(current.rows[0]) });
    const result = await query(
      `UPDATE feed_ads SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(", ")}, updated_at = NOW()
       WHERE ad_id = $1 RETURNING *`,
      [req.params.id, ...keys.map((k) => values[k])],
    );
    res.json({ ad: withStatus(result.rows[0]) });
  } catch (err) {
    console.error("PATCH /admin/ads/:id error:", err);
    res.status(500).json({ error: "Failed to update the ad." });
  }
});

adminAdsRouter.delete("/:id", async (req, res) => {
  try {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: "Ad not found." });
    const deleted = await query(`DELETE FROM feed_ads WHERE ad_id = $1 RETURNING image_public_id`, [req.params.id]);
    if (deleted.rowCount === 0) return res.status(404).json({ error: "Ad not found." });
    const publicId = deleted.rows[0].image_public_id;
    if (publicId) cloudinary.uploader.destroy(publicId).catch(() => {});
    res.json({ deleted: req.params.id });
  } catch (err) {
    console.error("DELETE /admin/ads/:id error:", err);
    res.status(500).json({ error: "Failed to delete the ad." });
  }
});

// ─── App ─────────────────────────────────────────────────────────────────────

export const feedAdsRouter = Router();
feedAdsRouter.use(authMiddleware);

feedAdsRouter.get("/", async (req, res) => {
  try {
    // Basic and Pro are ad-free.
    if (!getLimits(await getUserTier(req.user.user_id)).show_ads) return res.json({ ads: [] });
    const result = await query(
      `SELECT ad_id, advertiser_name, advertiser_logo_url, badge, title, body, image_url,
              cta_label, price_text, action_type, action_value
       FROM feed_ads WHERE ${LIVE_SQL}
       ORDER BY priority DESC, created_at DESC
       LIMIT 10`,
    );
    res.json({ ads: result.rows });
  } catch (err) {
    console.error("GET /feed/ads error:", err);
    res.json({ ads: [] }); // the app falls back to its built-in ads
  }
});

const countEvent = (column) => async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.status(404).end();
  await query(`UPDATE feed_ads SET ${column} = ${column} + 1 WHERE ad_id = $1`, [req.params.id]).catch(() => {});
  res.status(204).end();
};
feedAdsRouter.post("/:id/impression", countEvent("impressions"));
feedAdsRouter.post("/:id/click", countEvent("clicks"));
