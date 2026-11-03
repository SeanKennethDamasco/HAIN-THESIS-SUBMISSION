import { Router, type Request, type RequestHandler } from "express";
import multer from "multer";

const parsePaging = (
  query: { page?: unknown; limit?: unknown },
  { defaultLimit = 20, maxLimit = 100 }: { defaultLimit?: number; maxLimit?: number } = {},
) => {
  const read = (value: unknown, fallback: number, max: number) => {
    if (value === undefined) return fallback;
    if (typeof value !== "string" || !/^\d+$/.test(value)) return null;
    const parsed = Number(value);
    return parsed >= 1 && parsed <= max ? parsed : null;
  };
  const page = read(query.page, 1, 1_000_000);
  const limit = read(query.limit, defaultLimit, maxLimit);
  return page === null || limit === null ? null : { page, limit, offset: (page - 1) * limit };
};

const paginationOf = (page: number, limit: number, total: number) => ({
  page,
  limit,
  total,
  totalPages: Math.max(1, Math.ceil(total / limit)),
});

/**
 * Admin API for newsfeed ads (table feed_ads, shared with the HAIN app server,
 * which serves live ads to Freemium users from GET /feed/ads).
 *
 *   GET    /admin/ads?status=live|scheduled|ended|inactive|archived|all&search=&sort=&page=&limit=
 *   POST   /admin/ads             create
 *   PATCH  /admin/ads/:id         edit (any subset of fields)
 *   DELETE /admin/ads/:id         delete (and its Cloudinary photo)
 *   POST   /admin/ads/image       upload a photo (multipart "file") → { url, public_id }
 *   GET    /admin/ads/capabilities             available archive support
 *   POST   /admin/ads/:id/archive              hide an ad and switch it off (needs sql/028)
 *   POST   /admin/ads/:id/unarchive            restore an archived ad, still off
 *
 * Column names and validation must stay in step with the HAIN app server.
 *
 */

/** A feed_ads row as Postgres returns it (other queries here return a subset). */
export interface AdRow {
  ad_id?: string;
  title?: string | null;
  is_active?: boolean;
  starts_at?: string | Date | null;
  ends_at?: string | Date | null;
  archived_at?: string | Date | null;
  impressions?: number | string;
  clicks?: number | string;
  media_type?: string | null;
  /** Read-only compatibility for existing rows from the retired format. */
  video_url?: string | null;
  video_public_id?: string | null;
  image_public_id?: string | null;
  action_type?: string | null;
  action_value?: string | null;
  total?: number;
  [column: string]: unknown;
}

type QueryResult = { rows: AdRow[]; rowCount: number | null };

type CloudinaryUploaded = { secure_url: string; public_id: string; width?: number; height?: number };

/** The parts of the Cloudinary v2 SDK this router uses. */
export interface AdsCloudinary {
  config(): { cloud_name?: string; api_key?: string; api_secret?: string } | undefined;
  uploader: {
    destroy(publicId: string): Promise<unknown>;
    upload_stream(
      options: Record<string, unknown>,
      callback: (error: unknown, result: unknown) => void,
    ): { end(buffer: Buffer): unknown };
  };
}

/** A request after verifyToken has run. */
export type AdminRequest = Request & { user?: { id?: number; role?: string } };

/** A JSON request body; every field is checked before use. */
type AdInput = Record<string, unknown>;

export interface AdminAdsRouterDeps {
  query: (sql: string, params?: unknown[]) => Promise<QueryResult>;
  cloudinary: AdsCloudinary;
  requireAdmin: RequestHandler | RequestHandler[];
  getAdminId?: (req: AdminRequest) => unknown;
  /** True once feed_ads has archived_at (sql/028). */
  archive?: { columnsReady: () => Promise<boolean> };
  rateLimits?: { upload?: RequestHandler; write?: RequestHandler };
}

const SORTS: Record<string, string> = {
  newest: "created_at DESC, ad_id DESC",
  oldest: "created_at ASC, ad_id ASC",
  priority: "priority DESC, created_at DESC, ad_id DESC",
  title: "title ASC, ad_id ASC",
  impressions: "impressions DESC, created_at DESC, ad_id DESC",
};
const NON_IMAGE_MEDIA_FILE_RE = /\.(mp4|m4v|mov|webm|avi|mkv)(\?|#|$)/i;

/** The file's own bytes decide its type; the browser's declared type can say anything. */
export const detectImageType = (buffer: Buffer): "jpeg" | "png" | "webp" | null => {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "jpeg";
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (buffer.length >= 12 && buffer.toString("latin1", 0, 4) === "RIFF" && buffer.toString("latin1", 8, 12) === "WEBP") return "webp";
  return null;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTION_TYPES = ["plans", "url", "recipe"];
const LIMITS: Record<string, number> = { title: 60, body: 160, cta_label: 24, badge: 20, price_text: 20, advertiser_name: 40 };

const isHttps = (v: unknown): v is string => typeof v === "string" && /^https:\/\/\S+$/i.test(v.trim());
const text = (v: unknown, max: number) => (v == null ? null : String(v).replace(/\s+/g, " ").trim().slice(0, max) || null);

// A live ad: switched on, started, not ended.
const LIVE_SQL = `is_active AND (starts_at IS NULL OR starts_at <= NOW()) AND (ends_at IS NULL OR ends_at > NOW())`;

const withStatus = (row: AdRow) => {
  // Do not expose retired media metadata from databases where the old columns remain.
  const safeRow = Object.fromEntries(Object.entries(row).filter(([key]) => key !== "media_type" && !key.startsWith("video_")));
  return {
    ...safeRow,
    status: row.archived_at
      ? "archived"
      : !row.is_active
      ? "inactive"
      : row.starts_at && new Date(row.starts_at) > new Date()
        ? "scheduled"
        : row.ends_at && new Date(row.ends_at) <= new Date()
          ? "ended"
          : "live",
    ctr: Number(row.impressions) > 0 ? Number(((Number(row.clicks) / Number(row.impressions)) * 100).toFixed(1)) : 0,
  };
};

export function createAdminAdsRouter({
  query,
  cloudinary,
  requireAdmin,
  getAdminId = () => null,
  archive = { columnsReady: async () => false },
  rateLimits = {},
}: AdminAdsRouterDeps) {
  /**
   * Checks and cleans the fields an admin sent. `partial` = PATCH (only the
   * fields present are checked). Returns { values } or { error }.
   */
  async function cleanAdInput(
    body: AdInput,
    { partial = false, existing = null }: { partial?: boolean; existing?: AdRow | null } = {},
  ): Promise<{ values: Record<string, unknown>; error?: undefined } | { error: string; values?: undefined }> {
    const has = (k: string) => Object.prototype.hasOwnProperty.call(body, k);
    const out: Record<string, unknown> = {};
    if (Object.keys(body).some((key) => key.startsWith("video_")) || has("video_url")) return { error: "Only image ads are supported." };
    if (body.media_type != null && body.media_type !== "image") return { error: "Only image ads are supported." };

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
      if (NON_IMAGE_MEDIA_FILE_RE.test(body.image_url.trim())) return { error: "image_url must link to an image file." };
      out.image_url = body.image_url.trim();
    }
    if (has("image_public_id")) out.image_public_id = text(body.image_public_id, 200);
    if (has("advertiser_logo_url")) {
      const logoUrl = body.advertiser_logo_url;
      if (logoUrl && !isHttps(logoUrl)) {
        return { error: "advertiser_logo_url must be an https link." };
      }
      out.advertiser_logo_url = isHttps(logoUrl) ? logoUrl.trim() : null;
    }

    // Action: what tapping the ad does in the app.
    //   plans  → Subscriptions screen; action_value "basic" | "pro"
    //   url    → opens a website;     action_value "https://…"
    //   recipe → opens a HAIN recipe; action_value = recipes.recipe_id
    const actionType = has("action_type") ? String(body.action_type) : existing?.action_type ?? "plans";
    const actionValue = has("action_value")
      ? body.action_value == null ? null : String(body.action_value).trim()
      : existing?.action_value ?? null;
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
        // Same coercion as before typing: Date parses whatever JSON sent and rejects what it can't.
        const d = new Date(body[key] as string | number);
        if (Number.isNaN(d.getTime())) return { error: `${key} must be a date (ISO 8601).` };
        out[key] = d.toISOString();
      }
    }
    // out.starts_at / out.ends_at were set above as ISO strings or null.
    const starts = (has("starts_at") ? out.starts_at : existing?.starts_at) as string | Date | null | undefined;
    const ends = (has("ends_at") ? out.ends_at : existing?.ends_at) as string | Date | null | undefined;
    if (starts && ends && new Date(ends) <= new Date(starts)) return { error: "ends_at must be after starts_at." };
    if (has("is_active")) {
      // Boolean("false") is true, which would put an ad live by accident.
      if (typeof body.is_active !== "boolean") return { error: "is_active must be true or false." };
      out.is_active = body.is_active;
    }
    if (has("priority")) {
      const p = Math.round(Number(body.priority));
      if (!Number.isFinite(p) || p < -100 || p > 100) return { error: "priority must be a number from -100 to 100." };
      out.priority = p;
    }
    return { values: out };
  }

  const router = Router();
  router.use(requireAdmin);
  if (rateLimits.write) {
    const writeLimit = rateLimits.write;
    router.use((req, res, next) => (req.method === "GET" ? next() : writeLimit(req, res, next)));
  }
  const uploadLimit: RequestHandler = rateLimits.upload ?? ((_req, _res, next) => next());

  const imageUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (_req, file, cb) =>
      file.mimetype.startsWith("image/") ? cb(null, true) : cb(new Error("Only image files are allowed")),
  });

  router.get("/capabilities", async (_req, res) => {
    try {
      res.json({
        archive: { available: await archive.columnsReady() },
      });
    } catch (err) {
      console.error("GET /admin/ads/capabilities error:", err);
      res.status(500).json({ error: "Failed to load ad capabilities." });
    }
  });

  router.post("/image", uploadLimit, imageUpload.single("file"), async (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ error: "No file uploaded (field name: file)." });
      const file = req.file;
      if (!detectImageType(file.buffer)) return res.status(400).json({ error: "Only JPG, PNG, or WebP images are allowed." });
      const result = await new Promise<CloudinaryUploaded>((resolve, reject) => {
        cloudinary.uploader
          .upload_stream(
            {
              folder: "hain/ads",
              resource_type: "image",
              transformation: [{ width: 1200, height: 1200, crop: "limit" }, { quality: "auto" }, { fetch_format: "auto" }],
            },
            (error: unknown, uploaded: unknown) => (error ? reject(error) : resolve(uploaded as CloudinaryUploaded)),
          )
          .end(file.buffer);
      });
      res.json({ url: result.secure_url, public_id: result.public_id, width: result.width, height: result.height });
    } catch (err) {
      console.error("POST /admin/ads/image error:", err);
      res.status(500).json({ error: "Failed to upload the image." });
    }
  });

  router.get("/", async (req, res) => {
    try {
      const status = String(req.query.status || "all").toLowerCase();
      const statusSql = ({
        live: LIVE_SQL,
        scheduled: `is_active AND starts_at > NOW()`,
        ended: `is_active AND ends_at <= NOW()`,
        inactive: `NOT is_active`,
        archived: "",
        all: "",
      } as Record<string, string>)[status];
      if (statusSql === undefined) return res.status(400).json({ error: "status must be live, scheduled, ended, inactive, archived or all." });
      if (req.query.media_type != null) return res.status(400).json({ error: "Only image ads are supported." });
      const sort = String(req.query.sort || "newest");
      if (!Object.prototype.hasOwnProperty.call(SORTS, sort)) return res.status(400).json({ error: "sort must be newest, oldest, priority, title or impressions." });
      const paging = parsePaging(req.query, { defaultLimit: 20, maxLimit: 100 });
      if (!paging) return res.status(400).json({ error: "Invalid pagination values." });
      const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 100) : "";

      const archiveReady = await archive.columnsReady();
      const empty = () => res.json({ ads: [], pagination: paginationOf(paging.page, paging.limit, 0) });
      if (status === "archived" && !archiveReady) return empty();

      const params: unknown[] = [];
      const conditions: string[] = [];
      if (statusSql) conditions.push(statusSql);
      if (archiveReady) conditions.push(status === "archived" ? "archived_at IS NOT NULL" : "archived_at IS NULL");
      if (search) {
        params.push(`%${search.replace(/[\\%_]/g, "\\$&")}%`);
        conditions.push(`(title ILIKE $${params.length} OR COALESCE(advertiser_name, '') ILIKE $${params.length})`);
      }
      const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
      const [rows, count] = await Promise.all([
        query(`SELECT * FROM feed_ads ${where} ORDER BY ${SORTS[sort]} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [...params, paging.limit, paging.offset]),
        query(`SELECT COUNT(*)::int AS total FROM feed_ads ${where}`, params),
      ]);
      res.json({ ads: rows.rows.map(withStatus), pagination: paginationOf(paging.page, paging.limit, Number(count.rows[0]?.total ?? 0)) });
    } catch (err) {
      console.error("GET /admin/ads error:", err);
      res.status(500).json({ error: "Failed to load ads." });
    }
  });

  // Archiving switches the ad off, so the app stops serving it without any app change.
  const setArchived = (archived: boolean): RequestHandler => async (req, res) => {
    try {
      if (!UUID_RE.test(String(req.params.id))) return res.status(404).json({ error: "Ad not found." });
      if (!(await archive.columnsReady())) return res.status(409).json({ error: "Archiving needs the feed_ads archive migration (sql/028_feed_ads_archive.sql) first." });
      const result = await query(
        archived
          ? `UPDATE feed_ads SET archived_at = NOW(), is_active = FALSE, updated_at = NOW() WHERE ad_id = $1 RETURNING *`
          : `UPDATE feed_ads SET archived_at = NULL, updated_at = NOW() WHERE ad_id = $1 RETURNING *`,
        [req.params.id],
      );
      if (result.rowCount === 0) return res.status(404).json({ error: "Ad not found." });
      res.json({ ad: withStatus(result.rows[0]) });
    } catch (err) {
      console.error("POST /admin/ads/:id/archive error:", err);
      res.status(500).json({ error: "Failed to update the ad." });
    }
  };
  router.post("/:id/archive", setArchived(true));
  router.post("/:id/unarchive", setArchived(false));

  router.post("/", async (req, res) => {
    try {
      const body: AdInput = req.body ?? {};
      const { values, error } = await cleanAdInput(body);
      if (error) return res.status(400).json({ error });
      const adminId = getAdminId(req);
      values!.created_by = UUID_RE.test(String(adminId ?? "")) ? adminId : null;
      const keys = Object.keys(values!);
      const result = await query(
        `INSERT INTO feed_ads (${keys.join(", ")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING *`,
        keys.map((k) => values![k]),
      );
      res.status(201).json({ ad: withStatus(result.rows[0]) });
    } catch (err) {
      console.error("POST /admin/ads error:", err);
      res.status(500).json({ error: "Failed to create the ad." });
    }
  });

  router.patch("/:id", async (req, res) => {
    try {
      if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: "Ad not found." });
      const current = await query(`SELECT * FROM feed_ads WHERE ad_id = $1`, [req.params.id]);
      if (current.rowCount === 0) return res.status(404).json({ error: "Ad not found." });
      const body: AdInput = req.body ?? {};
      const existing = current.rows[0];
      const turningOn = Object.prototype.hasOwnProperty.call(body, "is_active") && body.is_active === true;
      if (existing.archived_at && turningOn) return res.status(400).json({ error: "Restore this ad from the archive before activating it." });
      if (existing.media_type === "video" && turningOn) return res.status(409).json({ error: "This retired ad format cannot be activated. Create an image ad instead." });

      const { values, error } = await cleanAdInput(body, { partial: true, existing });
      if (error) return res.status(400).json({ error });
      const keys = Object.keys(values!);
      if (keys.length === 0) return res.json({ ad: withStatus(current.rows[0]) });
      const result = await query(
        `UPDATE feed_ads SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(", ")}, updated_at = NOW()
         WHERE ad_id = $1 RETURNING *`,
        [req.params.id, ...keys.map((k) => values![k])],
      );
      // Replaced image is no longer used by anything. A failed delete leaves a stray file, not a broken ad.
      if (Object.prototype.hasOwnProperty.call(values!, "image_public_id") && existing.image_public_id && values!.image_public_id !== existing.image_public_id) {
        cloudinary.uploader.destroy(existing.image_public_id).catch(() => {});
      }
      res.json({ ad: withStatus(result.rows[0]) });
    } catch (err) {
      console.error("PATCH /admin/ads/:id error:", err);
      res.status(500).json({ error: "Failed to update the ad." });
    }
  });

  router.delete("/:id", async (req, res) => {
    try {
      if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: "Ad not found." });
      const deleted = await query(`DELETE FROM feed_ads WHERE ad_id = $1 RETURNING *`, [req.params.id]);
      if (deleted.rowCount === 0) return res.status(404).json({ error: "Ad not found." });
      const { image_public_id: publicId } = deleted.rows[0];
      if (publicId) cloudinary.uploader.destroy(publicId).catch(() => {});
      res.json({ deleted: req.params.id });
    } catch (err) {
      console.error("DELETE /admin/ads/:id error:", err);
      res.status(500).json({ error: "Failed to delete the ad." });
    }
  });

  return router;
}
