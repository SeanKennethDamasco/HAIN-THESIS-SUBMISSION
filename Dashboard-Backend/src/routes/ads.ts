import { ErrorRequestHandler, RequestHandler, Router } from "express";
import multer from "multer";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import pool from "../db/neon";
import cloudinary from "../services/cloudinary";
import { verifyToken } from "../middleware/verifyToken";
import { requireRole } from "../middleware/requireRole";
import { getAuditRequestDetails, logAdminAction } from "../audit/logAdminAction";
import { createAdminAdsRouter, type AdminRequest } from "./adminAds";

const requireAdsAdmin: RequestHandler[] = [verifyToken, requireRole(["super_admin", "admin"])];

const actionFor = (method: string, path: string) => {
  if (method === "POST" && path === "/image") return "upload_ad_image";
  if (method === "POST" && path === "/") return "create_ad";
  if (method === "PATCH") return "update_ad";
  if (method === "POST" && /\/archive$/.test(path)) return "archive_ad";
  if (method === "POST" && /\/unarchive$/.test(path)) return "unarchive_ad";
  if (method === "DELETE") return "delete_ad";
  return null;
};

// The fields of the ads router's JSON responses that the audit log records.
type AdResponse = {
  ad?: { ad_id?: string; title?: string | null; is_active?: boolean };
  deleted?: string;
  public_id?: string;
};

// Records successful ad changes in the audit log without changing the shared
// ads router. Audit failures are logged and never fail the request.
export const auditAdChanges: RequestHandler = (req, res, next) => {
  let action = actionFor(req.method, req.path);
  if (!action) return next();

  let body: AdResponse | null = null;
  const json = res.json.bind(res);
  res.json = (payload: unknown) => {
    body = payload && typeof payload === "object" ? (payload as AdResponse) : null;
    return json(payload);
  };

  res.on("finish", () => {
    const user = (req as AdminRequest).user;
    if (res.statusCode >= 300 || !user) return;

    const ad = body?.ad;
    const changedFields = req.method === "PATCH" ? Object.keys(req.body ?? {}) : undefined;
    if (action === "update_ad" && changedFields?.length === 1 && changedFields[0] === "is_active") {
      action = ad?.is_active ? "activate_ad" : "deactivate_ad";
    }
    const label = ad?.title ? ` "${ad.title}"` : "";
    const descriptions: Record<string, string> = {
      upload_ad_image: "Uploaded a newsfeed ad photo.",
      create_ad: `Created newsfeed ad${label}.`,
      update_ad: `Updated newsfeed ad${label}.`,
      activate_ad: `Activated newsfeed ad${label}.`,
      deactivate_ad: `Deactivated newsfeed ad${label}.`,
      delete_ad: "Deleted a newsfeed ad.",
      archive_ad: `Archived newsfeed ad${label}.`,
      unarchive_ad: `Restored newsfeed ad${label} from the archive.`,
    };

    logAdminAction({
      adminId: user.id ?? null,
      module: "ads",
      action: action!,
      entityType: action === "upload_ad_image" ? "ad_image" : "ad",
      entityId: ad?.ad_id ?? body?.deleted ?? body?.public_id ?? null,
      description: descriptions[action!],
      metadata: {
        adId: ad?.ad_id ?? body?.deleted ?? null,
        title: ad?.title ?? null,
        changedFields,
        publicId: body?.public_id,
      },
      ...getAuditRequestDetails(req),
    }).catch((error) => console.error("[ads] Audit log failed:", error));
  });

  next();
};

// Upload problems (too large, not an image) are the admin's to fix, so they
// get a 400 with a readable message instead of the global 500.
export const uploadErrors: ErrorRequestHandler = (err, _req, res, next) => {
  if (err instanceof multer.MulterError) {
    res.status(400).json({
      error: err.code === "LIMIT_FILE_SIZE" ? "Image must be 10 MB or smaller." : `Upload failed: ${err.message}`,
    });
    return;
  }
  if (err instanceof Error && err.message === "Only image files are allowed") {
    res.status(400).json({ error: "Only image files are allowed." });
    return;
  }
  next(err);
};

// The archive column is checked before use so regular Ads work before migration 028.
let archiveColumnReady = false;
let archiveColumnCheckedAt = 0;
export const feedAdsArchiveColumnReady = async () => {
  if (archiveColumnReady || Date.now() - archiveColumnCheckedAt < 60_000) return archiveColumnReady;
  archiveColumnCheckedAt = Date.now();
  const result = await pool.query(
    `SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'feed_ads' AND column_name = 'archived_at'`,
  );
  archiveColumnReady = (result.rowCount ?? 0) > 0;
  return archiveColumnReady;
};

/** Per admin, so one account cannot exhaust uploads or signatures. */
export const createAdRateLimit = (limit: number, message: string, windowMs = 15 * 60_000): RequestHandler =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator: (req) => `ads:${(req as AdminRequest).user?.id ?? ipKeyGenerator(req.ip ?? "")}`,
    message: { error: message },
  });

const router = Router();
router.use(auditAdChanges);
router.use(
  createAdminAdsRouter({
    query: (sql, params) => pool.query(sql, params),
    cloudinary,
    requireAdmin: requireAdsAdmin,
    getAdminId: (req) => req.user?.id ?? null,
    archive: { columnsReady: feedAdsArchiveColumnReady },
    rateLimits: {
      upload: createAdRateLimit(30, "Too many uploads. Please wait a few minutes."),
      write: createAdRateLimit(120, "Too many ad changes. Please wait a few minutes."),
    },
  }),
);
router.use(uploadErrors);

export default router;
