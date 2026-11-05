import { Router, Request, Response } from "express";
import pool from "../db/neon";
import { deriveVerifiedSystemHealth } from "../monitoring/systemHealthSummary";
import { verifyToken } from "../middleware/verifyToken";
import { requireRole } from "../middleware/requireRole";
import { loadBackupHealth } from "../services/backupEvidence";
import { loadPipelineHealth } from "../services/pipelineHealth";
import { getOptionalAllowedValue, parseBoundedInt, parseDateOnly } from "../security";

const router = Router();
const statsAccess = requireRole(["super_admin", "admin"]);

const userStatuses = new Set(["active", "inactive", "suspended", "banned", "pending_deletion"] as const);
const subscriptionTiers = new Set(["free", "basic", "premium"] as const);
const sortDirections = new Set(["asc", "desc"] as const);

const getLatestBackupOrNull = async () => {
  const tableCheck = await pool.query(`
    SELECT
      to_regclass('public.system_backups') IS NOT NULL AS has_system_backups,
      to_regclass('public.settings_backups') IS NOT NULL AS has_settings_backups
  `);
  const hasSystemBackups = Boolean(tableCheck.rows[0]?.has_system_backups);
  const hasSettingsBackups = Boolean(tableCheck.rows[0]?.has_settings_backups);
  const backupSources: string[] = [];

  if (hasSystemBackups) {
    backupSources.push(`
      SELECT
        started_at,
        completed_at,
        status,
        notes,
        created_at,
        'system_backups' AS source
      FROM system_backups
    `);
  }

  if (hasSettingsBackups) {
    backupSources.push(`
      SELECT
        started_at,
        completed_at,
        status,
        notes,
        started_at AS created_at,
        'settings_backups' AS source
      FROM settings_backups
    `);
  }

  if (backupSources.length === 0) {
    return null;
  }

  const result = await pool.query(
    `
      SELECT started_at, completed_at, status, notes, source
      FROM (${backupSources.join(" UNION ALL ")}) backups
      ORDER BY COALESCE(completed_at, started_at, created_at) DESC
      LIMIT 1
    `,
  );

  return result.rows[0] ?? null;
};

const tableExists = async (tableName: string) => {
  const result = await pool.query(
    "SELECT to_regclass($1) IS NOT NULL AS exists",
    [`public.${tableName}`],
  );
  return Boolean(result.rows[0]?.exists);
};

const safeCount = async (query: string, params: unknown[] = []) => {
  try {
    const result = await pool.query(query, params);
    return Number(result.rows[0]?.count ?? 0);
  } catch (err) {
    console.error("Unable to load mobile health count:", err);
    return 0;
  }
};

const safeRows = async <T = any>(query: string, params: unknown[] = []): Promise<T[]> => {
  try {
    const result = await pool.query(query, params);
    return result.rows as T[];
  } catch (err) {
    console.error("Unable to load mobile health rows:", err);
    return [];
  }
};

router.get("/users", verifyToken, statsAccess, async (req: Request, res: Response) => {
  try {
    const result = await pool.query(
      "SELECT COUNT(*) FROM users WHERE deleted_at IS NULL",
    );
    res.json({ total: parseInt(result.rows[0].count) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

router.get("/recipes", verifyToken, statsAccess, async (req: Request, res: Response) => {
  try {
    const result = await pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM recipes) AS total,
        (SELECT COUNT(*)::int FROM posts WHERE UPPER(status::text) = 'PENDING' AND post_type = 'recipe') AS pending,
        (SELECT COUNT(*)::int FROM posts WHERE UPPER(status::text) = 'REJECTED' AND post_type = 'recipe') AS rejected,
        (SELECT COUNT(*)::int FROM posts WHERE UPPER(status::text) = 'REVISION' AND post_type = 'recipe') AS revision
    `);

    res.json({
      total: Number(result.rows[0]?.total ?? 0),
      pending: Number(result.rows[0]?.pending ?? 0),
      rejected: Number(result.rows[0]?.rejected ?? 0),
      revision: Number(result.rows[0]?.revision ?? 0),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

router.get("/reports", verifyToken, statsAccess, async (req: Request, res: Response) => {
  try {
    const result = await pool.query(`
      SELECT 
        COUNT(*) as total,
        COUNT(*) FILTER (WHERE status = 'pending') as pending,
        COUNT(*) FILTER (WHERE status = 'under_review') as under_review,
        COUNT(*) FILTER (WHERE status = 'resolved') as resolved
      FROM reports
    `);

    const pending = parseInt(result.rows[0].pending) || 0;
    const underReview = parseInt(result.rows[0].under_review) || 0;

    res.json({
      total: parseInt(result.rows[0].total) || 0,
      open: pending + underReview,
      pending,
      underReview,
      resolved: parseInt(result.rows[0].resolved) || 0,
    });
  } catch (err: any) {
    console.error("DETAILED ERROR IN REPORTS:", err.message);

    res.json({ total: 0, open: 0, pending: 0, underReview: 0, resolved: 0 });
  }
});

router.get("/mobile-health", verifyToken, statsAccess, async (_req: Request, res: Response) => {
  try {
    const [
      hasDailyActiveUsers,
      hasAccountDeletions,
      hasUserPushTokens,
      hasNotifications,
      hasAiRequests,
      hasAiSuggestions,
      hasFeatureUsage,
      hasPendingPayments,
      hasSystemBackups,
      hasFlaggedContent,
      hasReportActions,
    ] = await Promise.all([
      tableExists("daily_active_users"),
      tableExists("account_deletions"),
      tableExists("user_push_tokens"),
      tableExists("notifications"),
      tableExists("ai_requests"),
      tableExists("ai_suggestions"),
      tableExists("feature_usage"),
      tableExists("pending_payments"),
      tableExists("system_backups"),
      tableExists("flagged_content"),
      tableExists("report_actions"),
    ]);

    const [
      userSummaryRows,
      activeUsers7d,
      activeUsers30d,
      pendingDeletionRequests,
      pushTokenUsers,
      notifications24h,
      unreadNotifications,
      aiSummaryRows,
      aiTypeRows,
      aiSuggestionRows,
      recentAiErrors,
      featureEvents7d,
      pendingPayments,
      postSummaryRows,
      pendingPosts,
      stalePosts,
      reportSummaryRows,
      staleReports,
      resolvedReportsMissingActions,
      flaggedSummaryRows,
      flaggedInconsistentRows,
      userModerationRows,
      recentAuditRows,
      latestBackupRows,
    ] = await Promise.all([
      safeRows<{
        total_users: number;
        active_users: number;
        inactive_users: number;
        suspended_users: number;
        banned_users: number;
        pending_deletion_users: number;
        deleted_users: number;
        new_users_7d: number;
        new_users_30d: number;
      }>(`
        SELECT
          COUNT(*) FILTER (WHERE deleted_at IS NULL)::int AS total_users,
          COUNT(*) FILTER (WHERE deleted_at IS NULL AND is_active IS TRUE AND status = 'active')::int AS active_users,
          COUNT(*) FILTER (WHERE deleted_at IS NULL AND (is_active IS FALSE OR status = 'inactive'))::int AS inactive_users,
          COUNT(*) FILTER (WHERE deleted_at IS NULL AND status = 'suspended')::int AS suspended_users,
          COUNT(*) FILTER (WHERE deleted_at IS NULL AND status = 'banned')::int AS banned_users,
          COUNT(*) FILTER (WHERE deleted_at IS NULL AND status = 'pending_deletion')::int AS pending_deletion_users,
          COUNT(*) FILTER (WHERE deleted_at IS NOT NULL)::int AS deleted_users,
          COUNT(*) FILTER (WHERE deleted_at IS NULL AND created_at >= NOW() - INTERVAL '7 days')::int AS new_users_7d,
          COUNT(*) FILTER (WHERE deleted_at IS NULL AND created_at >= NOW() - INTERVAL '30 days')::int AS new_users_30d
        FROM users
      `),
      hasDailyActiveUsers
        ? safeCount("SELECT COUNT(DISTINCT user_id)::int AS count FROM daily_active_users WHERE activity_date >= (NOW() AT TIME ZONE 'Asia/Manila')::date - 6")
        : Promise.resolve(0),
      hasDailyActiveUsers
        ? safeCount("SELECT COUNT(DISTINCT user_id)::int AS count FROM daily_active_users WHERE activity_date >= (NOW() AT TIME ZONE 'Asia/Manila')::date - 29")
        : Promise.resolve(0),
      hasAccountDeletions
        ? safeCount("SELECT COUNT(*)::int AS count FROM account_deletions WHERE status = 'pending'")
        : Promise.resolve(0),
      hasUserPushTokens
        ? safeCount("SELECT COUNT(DISTINCT user_id)::int AS count FROM user_push_tokens")
        : Promise.resolve(0),
      hasNotifications
        ? safeCount("SELECT COUNT(*)::int AS count FROM notifications WHERE created_at >= NOW() - INTERVAL '24 hours'")
        : Promise.resolve(0),
      hasNotifications
        ? safeCount("SELECT COUNT(*)::int AS count FROM notifications WHERE COALESCE(is_read, FALSE) = FALSE")
        : Promise.resolve(0),
      hasAiRequests
        ? safeRows<{
          total_all_time: number;
          total_7d: number;
          successful_7d: number;
          failed_7d: number;
          avg_response_ms: number | null;
          p95_response_ms: number | null;
          tokens_7d: number;
          users_7d: number;
          avg_rating_30d: number | null;
          latest_request_at: string | null;
        }>(`
          SELECT
            COUNT(*)::int AS total_all_time,
            COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days')::int AS total_7d,
            COUNT(*) FILTER (
              WHERE created_at >= NOW() - INTERVAL '7 days'
                AND is_successful IS TRUE
            )::int AS successful_7d,
            COUNT(*) FILTER (
              WHERE created_at >= NOW() - INTERVAL '7 days'
                AND (is_successful IS FALSE OR error_message IS NOT NULL)
            )::int AS failed_7d,
            ROUND(AVG(response_time_ms) FILTER (
              WHERE created_at >= NOW() - INTERVAL '7 days'
                AND response_time_ms IS NOT NULL
            ))::int AS avg_response_ms,
            percentile_disc(0.95) WITHIN GROUP (ORDER BY response_time_ms) FILTER (
              WHERE created_at >= NOW() - INTERVAL '7 days'
                AND response_time_ms IS NOT NULL
            )::int AS p95_response_ms,
            COALESCE(SUM(tokens_used) FILTER (
              WHERE created_at >= NOW() - INTERVAL '7 days'
            ), 0)::int AS tokens_7d,
            COUNT(DISTINCT user_id) FILTER (
              WHERE created_at >= NOW() - INTERVAL '7 days'
            )::int AS users_7d,
            ROUND(AVG(feedback_rating) FILTER (
              WHERE created_at >= NOW() - INTERVAL '30 days'
                AND feedback_rating IS NOT NULL
            ), 2)::numeric AS avg_rating_30d,
            MAX(created_at)::text AS latest_request_at
          FROM ai_requests
        `)
        : Promise.resolve([]),
      hasAiRequests
        ? safeRows<{
          request_type: string;
          total: number;
          failed: number;
          avg_response_ms: number | null;
        }>(`
          SELECT
            request_type,
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE is_successful IS FALSE OR error_message IS NOT NULL)::int AS failed,
            ROUND(AVG(response_time_ms) FILTER (WHERE response_time_ms IS NOT NULL))::int AS avg_response_ms
          FROM ai_requests
          WHERE created_at >= NOW() - INTERVAL '30 days'
          GROUP BY request_type
          ORDER BY total DESC, request_type
          LIMIT 8
        `)
        : Promise.resolve([]),
      hasAiSuggestions
        ? safeRows<{
          generated_30d: number;
          accepted_30d: number;
          cooked_30d: number;
          avg_confidence_30d: number | null;
          avg_rating_30d: number | null;
          latest_suggestion_at: string | null;
        }>(`
          SELECT
            COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '30 days')::int AS generated_30d,
            COUNT(*) FILTER (
              WHERE created_at >= NOW() - INTERVAL '30 days'
                AND user_accepted IS TRUE
            )::int AS accepted_30d,
            COUNT(*) FILTER (
              WHERE created_at >= NOW() - INTERVAL '30 days'
                AND user_cooked IS TRUE
            )::int AS cooked_30d,
            ROUND(AVG(confidence_score) FILTER (
              WHERE created_at >= NOW() - INTERVAL '30 days'
                AND confidence_score IS NOT NULL
            ), 2)::numeric AS avg_confidence_30d,
            ROUND(AVG(user_rating) FILTER (
              WHERE created_at >= NOW() - INTERVAL '30 days'
                AND user_rating IS NOT NULL
            ), 2)::numeric AS avg_rating_30d,
            MAX(created_at)::text AS latest_suggestion_at
          FROM ai_suggestions
        `)
        : Promise.resolve([]),
      hasAiRequests
        ? safeRows<{
          request_id: string;
          request_type: string;
          model_version: string | null;
          response_time_ms: number | null;
          error_message: string | null;
          created_at: string | null;
        }>(`
          SELECT
            request_id::text,
            request_type,
            model_version,
            response_time_ms,
            LEFT(COALESCE(error_message, 'Request marked unsuccessful'), 180) AS error_message,
            created_at::text
          FROM ai_requests
          WHERE is_successful IS FALSE OR error_message IS NOT NULL
          ORDER BY created_at DESC
          LIMIT 8
        `)
        : Promise.resolve([]),
      hasFeatureUsage
        ? safeCount("SELECT COUNT(*)::int AS count FROM feature_usage WHERE created_at >= NOW() - INTERVAL '7 days'")
        : Promise.resolve(0),
      hasPendingPayments
        ? safeCount("SELECT COUNT(*)::int AS count FROM pending_payments WHERE LOWER(COALESCE(status::text, 'pending')) = 'pending'")
        : Promise.resolve(0),
      safeRows<{
        approved_active: number;
        pending_review: number;
        rejected: number;
        revision: number;
        inactive_posts: number;
        missing_owner: number;
        missing_type: number;
        approved_without_media_or_text: number;
        recipe_posts_without_recipe: number;
      }>(`
        SELECT
          COUNT(*) FILTER (WHERE is_active IS DISTINCT FROM FALSE AND UPPER(status::text) = 'APPROVED')::int AS approved_active,
          COUNT(*) FILTER (WHERE is_active IS DISTINCT FROM FALSE AND UPPER(status::text) IN ('PENDING', 'UNDER_REVIEW'))::int AS pending_review,
          COUNT(*) FILTER (WHERE is_active IS DISTINCT FROM FALSE AND UPPER(status::text) = 'REJECTED')::int AS rejected,
          COUNT(*) FILTER (WHERE is_active IS DISTINCT FROM FALSE AND UPPER(status::text) = 'REVISION')::int AS revision,
          COUNT(*) FILTER (WHERE is_active IS FALSE)::int AS inactive_posts,
          COUNT(*) FILTER (WHERE is_active IS DISTINCT FROM FALSE AND UPPER(status::text) = 'APPROVED' AND user_id IS NULL)::int AS missing_owner,
          COUNT(*) FILTER (WHERE is_active IS DISTINCT FROM FALSE AND UPPER(status::text) = 'APPROVED' AND post_type IS NULL)::int AS missing_type,
          COUNT(*) FILTER (
            WHERE is_active IS DISTINCT FROM FALSE
              AND UPPER(status::text) = 'APPROVED'
              AND COALESCE(title, '') = ''
              AND COALESCE(description, '') = ''
              AND COALESCE(image_url, '') = ''
              AND COALESCE(video_url, '') = ''
          )::int AS approved_without_media_or_text,
          COUNT(*) FILTER (
            WHERE is_active IS DISTINCT FROM FALSE
              AND UPPER(status::text) = 'APPROVED'
              AND post_type = 'recipe'
              AND NOT EXISTS (
                SELECT 1 FROM recipes r
                WHERE r.user_post_id::text = posts.id::text
              )
          )::int AS recipe_posts_without_recipe
        FROM posts
      `),
      safeRows<{
        id: string;
        title: string | null;
        post_type: string | null;
        status: string | null;
        created_at: string | null;
      }>(`
        SELECT id::text, title, post_type, status, created_at::text
        FROM posts
        WHERE is_active IS DISTINCT FROM FALSE
          AND UPPER(status::text) IN ('PENDING', 'UNDER_REVIEW')
        ORDER BY created_at DESC
        LIMIT 10
      `),
      safeRows<{
        id: string;
        title: string | null;
        post_type: string | null;
        status: string | null;
        created_at: string | null;
      }>(`
        SELECT id::text, title, post_type, status, created_at::text
        FROM posts
        WHERE is_active IS DISTINCT FROM FALSE
          AND UPPER(status::text) IN ('PENDING', 'UNDER_REVIEW')
          AND created_at < NOW() - INTERVAL '24 hours'
        ORDER BY created_at ASC
        LIMIT 10
      `),
      safeRows<{
        status: string;
        report_type: string | null;
        target_subtype: string | null;
        count: number;
      }>(`
        SELECT status, report_type, target_subtype, COUNT(*)::int AS count
        FROM reports
        GROUP BY status, report_type, target_subtype
        ORDER BY status, report_type, target_subtype
      `),
      safeRows<{
        report_id: string;
        report_type: string | null;
        target_subtype: string | null;
        status: string;
        created_at: string | null;
      }>(`
        SELECT report_id::text, report_type, target_subtype, status, created_at::text
        FROM reports
        WHERE status IN ('pending', 'under_review')
          AND created_at < NOW() - INTERVAL '24 hours'
        ORDER BY created_at ASC
        LIMIT 10
      `),
      hasReportActions
        ? safeCount(`
          SELECT COUNT(*)::int AS count
          FROM reports r
          WHERE r.status NOT IN ('pending', 'under_review')
            AND NOT EXISTS (
              SELECT 1 FROM report_actions a
              WHERE a.report_id = r.report_id
            )
        `)
        : Promise.resolve(0),
      hasFlaggedContent
        ? safeRows<{
          content_type: string;
          status: string;
          resolution: string | null;
          count: number;
        }>(`
          SELECT content_type, status, resolution, COUNT(*)::int AS count
          FROM flagged_content
          GROUP BY content_type, status, resolution
          ORDER BY content_type, status, resolution
        `)
        : Promise.resolve([]),
      hasFlaggedContent
        ? safeRows<{
          id: number;
          content_type: string;
          content_id: string;
          status: string;
          resolution: string | null;
          resolved_at: string | null;
        }>(`
          SELECT id, content_type, content_id, status, resolution, resolved_at::text
          FROM flagged_content
          WHERE
            (status = 'resolved' AND (resolution IS NULL OR resolved_at IS NULL))
            OR (status IN ('pending', 'under_review') AND (resolution IS NOT NULL OR resolved_at IS NOT NULL))
          ORDER BY created_at DESC
          LIMIT 10
        `)
        : Promise.resolve([]),
      safeRows<{
        status: string;
        ban_type: string | null;
        count: number;
      }>(`
        SELECT status, ban_type, COUNT(*)::int AS count
        FROM user_moderation
        GROUP BY status, ban_type
        ORDER BY status, ban_type
      `),
      safeRows<{
        id: number;
        admin_id: number | null;
        admin_email: string | null;
        module: string;
        action: string;
        description: string;
        created_at: string | null;
      }>(`
        SELECT l.id, l.admin_id, a.email AS admin_email, l.module, l.action, l.description, l.created_at::text
        FROM audit_logs l
        LEFT JOIN admins a ON a.id = l.admin_id
        ORDER BY l.created_at DESC
        LIMIT 8
      `),
      hasSystemBackups
        ? safeRows<{
          status: string | null;
          integrity_status: string | null;
          started_at: string | null;
          completed_at: string | null;
        }>(`
          SELECT status, integrity_status, started_at::text, completed_at::text
          FROM system_backups
          ORDER BY COALESCE(completed_at, started_at, created_at) DESC
          LIMIT 1
        `)
        : Promise.resolve([]),
    ]);

    const dbStart = Date.now();
    await pool.query("SELECT 1");
    const dbResponseTimeMs = Date.now() - dbStart;

    const users = userSummaryRows[0] ?? {
      total_users: 0,
      active_users: 0,
      inactive_users: 0,
      suspended_users: 0,
      banned_users: 0,
      pending_deletion_users: 0,
      deleted_users: 0,
      new_users_7d: 0,
      new_users_30d: 0,
    };
    const posts = postSummaryRows[0] ?? {
      approved_active: 0,
      pending_review: 0,
      rejected: 0,
      revision: 0,
      inactive_posts: 0,
      missing_owner: 0,
      missing_type: 0,
      approved_without_media_or_text: 0,
      recipe_posts_without_recipe: 0,
    };
    const openReports = reportSummaryRows
      .filter((row) => ["pending", "under_review"].includes(String(row.status)))
      .reduce((sum, row) => sum + Number(row.count || 0), 0);
    const pendingFlags = flaggedSummaryRows
      .filter((row) => ["pending", "under_review"].includes(String(row.status)))
      .reduce((sum, row) => sum + Number(row.count || 0), 0);
    const suspendedUsers = userModerationRows
      .filter((row) => row.status === "suspend")
      .reduce((sum, row) => sum + Number(row.count || 0), 0);
    const bannedUsers = userModerationRows
      .filter((row) => row.status === "ban")
      .reduce((sum, row) => sum + Number(row.count || 0), 0);
    const latestBackup = latestBackupRows[0] ?? null;
    const aiSummary = aiSummaryRows[0] ?? {
      total_all_time: 0,
      total_7d: 0,
      successful_7d: 0,
      failed_7d: 0,
      avg_response_ms: 0,
      p95_response_ms: 0,
      tokens_7d: 0,
      users_7d: 0,
      avg_rating_30d: null,
      latest_request_at: null,
    };
    const aiSuggestions = aiSuggestionRows[0] ?? {
      generated_30d: 0,
      accepted_30d: 0,
      cooked_30d: 0,
      avg_confidence_30d: null,
      avg_rating_30d: null,
      latest_suggestion_at: null,
    };
    const aiRequests7d = Number(aiSummary.total_7d ?? 0);
    const failedAiRequests7d = Number(aiSummary.failed_7d ?? 0);
    const successfulAiRequests7d = Number(aiSummary.successful_7d ?? 0);
    const aiSuccessRate7d = aiRequests7d > 0 ? Math.round((successfulAiRequests7d / aiRequests7d) * 100) : 100;
    const aiSuggestionAcceptanceRate30d = Number(aiSuggestions.generated_30d ?? 0) > 0
      ? Math.round((Number(aiSuggestions.accepted_30d ?? 0) / Number(aiSuggestions.generated_30d ?? 0)) * 100)
      : 0;
    const aiP95ResponseMs = Number(aiSummary.p95_response_ms ?? 0);
    const [activeUserTrend, newUserTrend, postTrend, reportTrend, aiRequestTrend] = await Promise.all([
      hasDailyActiveUsers
        ? safeRows(`
          WITH days AS (
            SELECT generate_series(
              (NOW() AT TIME ZONE 'Asia/Manila')::date - 13,
              (NOW() AT TIME ZONE 'Asia/Manila')::date,
              INTERVAL '1 day'
            )::date AS day
          ),
          counts AS (
            SELECT activity_date::date AS day, COUNT(DISTINCT user_id)::int AS value
            FROM daily_active_users
            WHERE activity_date >= (NOW() AT TIME ZONE 'Asia/Manila')::date - 13
            GROUP BY activity_date::date
          )
          SELECT TO_CHAR(days.day, 'Mon DD') AS label, COALESCE(counts.value, 0)::int AS value
          FROM days
          LEFT JOIN counts ON counts.day = days.day
          ORDER BY days.day ASC
        `)
        : Promise.resolve([]),
      safeRows(`
        WITH days AS (
          SELECT generate_series(
            (NOW() AT TIME ZONE 'Asia/Manila')::date - 13,
            (NOW() AT TIME ZONE 'Asia/Manila')::date,
            INTERVAL '1 day'
          )::date AS day
        ),
        counts AS (
          SELECT (created_at AT TIME ZONE 'Asia/Manila')::date AS day, COUNT(*)::int AS value
          FROM users
          WHERE deleted_at IS NULL
            AND created_at >= NOW() - INTERVAL '14 days'
          GROUP BY (created_at AT TIME ZONE 'Asia/Manila')::date
        )
        SELECT TO_CHAR(days.day, 'Mon DD') AS label, COALESCE(counts.value, 0)::int AS value
        FROM days
        LEFT JOIN counts ON counts.day = days.day
        ORDER BY days.day ASC
      `),
      safeRows(`
        WITH days AS (
          SELECT generate_series(
            (NOW() AT TIME ZONE 'Asia/Manila')::date - 13,
            (NOW() AT TIME ZONE 'Asia/Manila')::date,
            INTERVAL '1 day'
          )::date AS day
        ),
        counts AS (
          SELECT (created_at AT TIME ZONE 'Asia/Manila')::date AS day, COUNT(*)::int AS value
          FROM posts
          WHERE created_at >= NOW() - INTERVAL '14 days'
          GROUP BY (created_at AT TIME ZONE 'Asia/Manila')::date
        )
        SELECT TO_CHAR(days.day, 'Mon DD') AS label, COALESCE(counts.value, 0)::int AS value
        FROM days
        LEFT JOIN counts ON counts.day = days.day
        ORDER BY days.day ASC
      `),
      safeRows(`
        WITH days AS (
          SELECT generate_series(
            (NOW() AT TIME ZONE 'Asia/Manila')::date - 13,
            (NOW() AT TIME ZONE 'Asia/Manila')::date,
            INTERVAL '1 day'
          )::date AS day
        ),
        opened AS (
          SELECT (created_at AT TIME ZONE 'Asia/Manila')::date AS day, COUNT(*)::int AS opened
          FROM reports
          WHERE created_at >= NOW() - INTERVAL '14 days'
          GROUP BY (created_at AT TIME ZONE 'Asia/Manila')::date
        ),
        resolved AS (
          SELECT (reviewed_at AT TIME ZONE 'Asia/Manila')::date AS day, COUNT(*)::int AS resolved
          FROM reports
          WHERE reviewed_at >= NOW() - INTERVAL '14 days'
          GROUP BY (reviewed_at AT TIME ZONE 'Asia/Manila')::date
        )
        SELECT
          TO_CHAR(days.day, 'Mon DD') AS label,
          COALESCE(opened.opened, 0)::int AS opened,
          COALESCE(resolved.resolved, 0)::int AS resolved
        FROM days
        LEFT JOIN opened ON opened.day = days.day
        LEFT JOIN resolved ON resolved.day = days.day
        ORDER BY days.day ASC
      `),
      hasAiRequests
        ? safeRows(`
          WITH days AS (
            SELECT generate_series(
              (NOW() AT TIME ZONE 'Asia/Manila')::date - 13,
              (NOW() AT TIME ZONE 'Asia/Manila')::date,
              INTERVAL '1 day'
            )::date AS day
          ),
          counts AS (
            SELECT
              (created_at AT TIME ZONE 'Asia/Manila')::date AS day,
              COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE is_successful IS TRUE)::int AS successful,
              COUNT(*) FILTER (WHERE is_successful IS FALSE OR error_message IS NOT NULL)::int AS failed
            FROM ai_requests
            WHERE created_at >= NOW() - INTERVAL '14 days'
            GROUP BY (created_at AT TIME ZONE 'Asia/Manila')::date
          )
          SELECT
            TO_CHAR(days.day, 'Mon DD') AS label,
            COALESCE(counts.total, 0)::int AS total,
            COALESCE(counts.successful, 0)::int AS successful,
            COALESCE(counts.failed, 0)::int AS failed
          FROM days
          LEFT JOIN counts ON counts.day = days.day
          ORDER BY days.day ASC
        `)
        : Promise.resolve([]),
    ]);

    const pipelines = await loadPipelineHealth();

    const warnings = [
      posts.pending_review > 0 ? `${posts.pending_review} content item(s) still need moderation.` : null,
      openReports > 0 ? `${openReports} report(s) are open.` : null,
      staleReports.length > 0 ? `${staleReports.length} open report sample(s) are older than 24 hours.` : null,
      pendingFlags > 0 ? `${pendingFlags} scanner flag(s) are pending.` : null,
      flaggedInconsistentRows.length > 0 ? `${flaggedInconsistentRows.length} scanner flag sample(s) have inconsistent resolution state.` : null,
      posts.missing_owner > 0 ? `${posts.missing_owner} approved post(s) are missing user_id.` : null,
      posts.missing_type > 0 ? `${posts.missing_type} approved post(s) are missing post_type.` : null,
      pendingDeletionRequests > 0 ? `${pendingDeletionRequests} account deletion request(s) are pending.` : null,
      failedAiRequests7d > 0 ? `${failedAiRequests7d} AI request(s) failed in the last 7 days.` : null,
      aiP95ResponseMs >= 5000 ? `AI p95 response time is ${aiP95ResponseMs}ms.` : null,
      dbResponseTimeMs >= 1000 ? `Database response time is ${dbResponseTimeMs}ms.` : null,
    ].filter(Boolean);

    res.json({
      generatedAt: new Date().toISOString(),
      health: warnings.length > 0 ? "warning" : "operational",
      pipelines,
      warnings,
      mobile: {
        totalUsers: Number(users.total_users ?? 0),
        activeUsers: Number(users.active_users ?? 0),
        inactiveUsers: Number(users.inactive_users ?? 0),
        suspendedUsers: Number(users.suspended_users ?? 0),
        bannedUsers: Number(users.banned_users ?? 0),
        pendingDeletionUsers: Number(users.pending_deletion_users ?? 0),
        deletedUsers: Number(users.deleted_users ?? 0),
        newUsers7d: Number(users.new_users_7d ?? 0),
        newUsers30d: Number(users.new_users_30d ?? 0),
        activeUsers7d,
        activeUsers30d,
        pendingDeletionRequests,
        pushTokenUsers,
      },
      content: {
        ...posts,
        pendingPosts,
        stalePosts,
      },
      reports: {
        openReports,
        staleReports,
        resolvedReportsMissingActions,
        summary: reportSummaryRows,
      },
      moderation: {
        pendingFlags,
        inconsistentFlags: flaggedInconsistentRows,
        flaggedSummary: flaggedSummaryRows,
        suspendedUsers,
        bannedUsers,
        userModerationSummary: userModerationRows,
      },
      engagement: {
        notifications24h,
        unreadNotifications,
        aiRequests7d,
        failedAiRequests7d,
        featureEvents7d,
        pendingPayments,
      },
      ai: {
        totalAllTime: Number(aiSummary.total_all_time ?? 0),
        total7d: aiRequests7d,
        successful7d: successfulAiRequests7d,
        failed7d: failedAiRequests7d,
        successRate7d: aiSuccessRate7d,
        avgResponseMs: Number(aiSummary.avg_response_ms ?? 0),
        p95ResponseMs: aiP95ResponseMs,
        tokens7d: Number(aiSummary.tokens_7d ?? 0),
        users7d: Number(aiSummary.users_7d ?? 0),
        avgRating30d: aiSummary.avg_rating_30d === null ? null : Number(aiSummary.avg_rating_30d),
        latestRequestAt: aiSummary.latest_request_at,
        suggestionsGenerated30d: Number(aiSuggestions.generated_30d ?? 0),
        suggestionsAccepted30d: Number(aiSuggestions.accepted_30d ?? 0),
        suggestionsCooked30d: Number(aiSuggestions.cooked_30d ?? 0),
        suggestionAcceptanceRate30d: aiSuggestionAcceptanceRate30d,
        avgConfidence30d: aiSuggestions.avg_confidence_30d === null ? null : Number(aiSuggestions.avg_confidence_30d),
        avgSuggestionRating30d: aiSuggestions.avg_rating_30d === null ? null : Number(aiSuggestions.avg_rating_30d),
        latestSuggestionAt: aiSuggestions.latest_suggestion_at,
        requestTypes: aiTypeRows,
        recentErrors: recentAiErrors,
      },
      system: {
        dbResponseTimeMs,
        latestBackup,
        backupHealth: await loadBackupHealth((sql) => pool.query(sql)),
        recentAudit: recentAuditRows,
      },
      trends: {
        activeUsers: activeUserTrend,
        newUsers: newUserTrend,
        postsCreated: postTrend,
        reports: reportTrend,
        aiRequests: aiRequestTrend,
      },
    });
  } catch (err) {
    console.error("Error fetching mobile health:", err);
    res.status(500).json({ message: "Server error" });
  }
});

router.get("/user-tiers", verifyToken, statsAccess, async (req: Request, res: Response) => {
  try {
    const result = await pool.query(`
      SELECT subscription_tier, COUNT(*) 
      FROM users 
      WHERE deleted_at IS NULL
      GROUP BY subscription_tier
    `);

    const tiers = result.rows.reduce((acc: Record<string, number>, row) => {
      acc[row.subscription_tier] = parseInt(row.count);
      return acc;
    }, {});

    res.json({
      free: tiers["free"] || 0,
      premium: tiers["premium"] || 0,
      total: Object.values(tiers).reduce((a, b) => a + b, 0),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

router.get("/dashboard-export-months", verifyToken, statsAccess, async (_req: Request, res: Response) => {
  try {
    const sources: string[] = [];

    if (await tableExists("users")) {
      sources.push("SELECT created_at::timestamptz AS occurred_at FROM users WHERE created_at IS NOT NULL");
    }
    if (await tableExists("posts")) {
      sources.push("SELECT created_at::timestamptz AS occurred_at FROM posts WHERE created_at IS NOT NULL");
    }
    if (await tableExists("recipes")) {
      sources.push("SELECT created_at::timestamptz AS occurred_at FROM recipes WHERE created_at IS NOT NULL");
    }
    if (await tableExists("reports")) {
      sources.push("SELECT created_at::timestamptz AS occurred_at FROM reports WHERE created_at IS NOT NULL");
    }
    if (await tableExists("daily_active_users")) {
      sources.push("SELECT activity_date::timestamptz AS occurred_at FROM daily_active_users WHERE activity_date IS NOT NULL");
    }
    if (await tableExists("system_diagnostics")) {
      sources.push("SELECT logged_at::timestamptz AS occurred_at FROM system_diagnostics WHERE logged_at IS NOT NULL");
    }

    if (sources.length === 0) {
      return res.json({ months: [] });
    }

    const result = await pool.query(
      `
        SELECT
          TO_CHAR(DATE_TRUNC('month', occurred_at), 'YYYY-MM') AS value,
          TO_CHAR(DATE_TRUNC('month', occurred_at), 'FMMonth, YYYY') AS label,
          COUNT(*)::int AS count
        FROM (${sources.join(" UNION ALL ")}) dashboard_events
        GROUP BY DATE_TRUNC('month', occurred_at)
        ORDER BY DATE_TRUNC('month', occurred_at) DESC
      `,
    );

    res.json({ months: result.rows });
  } catch (err) {
    console.error("Error fetching dashboard export months:", err);
    res.status(500).json({ message: "Failed to fetch dashboard export months" });
  }
});

router.get("/dashboard-export", verifyToken, statsAccess, async (req: Request, res: Response) => {
  try {
    const startDate = typeof req.query.startDate === "string" ? req.query.startDate : "";
    const endDate = typeof req.query.endDate === "string" ? req.query.endDate : "";
    const hasDateRange = Boolean(startDate && endDate);
    const dateParams = hasDateRange
      ? [`${startDate}T00:00:00.000Z`, `${endDate}T23:59:59.999Z`]
      : [];
    const dateFilter = (column: string) =>
      hasDateRange ? `AND ${column} >= $1::timestamptz AND ${column} <= $2::timestamptz` : "";
    const dateWhere = (column: string, baseCondition = "TRUE") =>
      `WHERE ${baseCondition} ${dateFilter(column)}`;
    const hasDailyActiveUsers = await tableExists("daily_active_users");
    const hasAiRequests = await tableExists("ai_requests");
    const hasAiSuggestions = await tableExists("ai_suggestions");
    const hasFlaggedContent = await tableExists("flagged_content");
    const hasAccountDeletions = await tableExists("account_deletions");
    const hasNotifications = await tableExists("notifications");
    const startExpr = hasDateRange
      ? "$1::date"
      : "(NOW() AT TIME ZONE 'Asia/Manila')::date - 13";
    const endExpr = hasDateRange
      ? "$2::date"
      : "(NOW() AT TIME ZONE 'Asia/Manila')::date";

    const [
      usersResult,
      recipesResult,
      reportsResult,
      tiersResult,
      latestBackup,
      mobileContentResult,
      pendingDeletionRequests,
      notifications24h,
      flaggedSummaryRows,
      aiSummaryRows,
      aiSuggestionRows,
    ] = await Promise.all([
      pool.query(
        `SELECT COUNT(*)::int AS total
         FROM users
         ${dateWhere("created_at", "deleted_at IS NULL")}`,
        dateParams,
      ),
      pool.query(`
        SELECT
          (SELECT COUNT(*)::int FROM recipes ${dateWhere("created_at")}) AS total,
          (SELECT COUNT(*)::int FROM posts ${dateWhere("created_at", "UPPER(status::text) = 'PENDING' AND post_type = 'recipe'")}) AS pending,
          (SELECT COUNT(*)::int FROM posts ${dateWhere("created_at", "UPPER(status::text) = 'REJECTED' AND post_type = 'recipe'")}) AS rejected,
          (SELECT COUNT(*)::int FROM posts ${dateWhere("created_at", "UPPER(status::text) = 'REVISION' AND post_type = 'recipe'")}) AS revision
      `, dateParams),
      pool.query(`
        SELECT 
          COUNT(*)::int as total,
          COUNT(*) FILTER (WHERE status = 'pending')::int as pending,
          COUNT(*) FILTER (WHERE status = 'under_review')::int as under_review,
          COUNT(*) FILTER (WHERE status = 'resolved')::int as resolved,
          COUNT(*) FILTER (
            WHERE status IN ('pending', 'under_review')
            AND priority = 'high'
          )::int AS high_priority
        FROM reports
        ${hasDateRange ? "WHERE created_at >= $1::timestamptz AND created_at <= $2::timestamptz" : ""}
      `, dateParams),
      pool.query(`
        SELECT subscription_tier, COUNT(*)::int AS count
        FROM users
        ${dateWhere("created_at", "deleted_at IS NULL")}
        GROUP BY subscription_tier
      `, dateParams),
      getLatestBackupOrNull(),
      pool.query(`
        SELECT
          COUNT(*) FILTER (WHERE is_active IS DISTINCT FROM FALSE AND UPPER(status::text) = 'APPROVED')::int AS approved_active,
          COUNT(*) FILTER (WHERE is_active IS DISTINCT FROM FALSE AND UPPER(status::text) IN ('PENDING', 'UNDER_REVIEW'))::int AS pending_review,
          COUNT(*) FILTER (WHERE is_active IS DISTINCT FROM FALSE AND UPPER(status::text) = 'APPROVED' AND user_id IS NULL)::int AS missing_owner,
          COUNT(*) FILTER (WHERE is_active IS DISTINCT FROM FALSE AND UPPER(status::text) = 'APPROVED' AND post_type IS NULL)::int AS missing_type,
          COUNT(*) FILTER (
            WHERE is_active IS DISTINCT FROM FALSE
              AND UPPER(status::text) = 'APPROVED'
              AND post_type = 'recipe'
              AND NOT EXISTS (
                SELECT 1 FROM recipes r
                WHERE r.user_post_id::text = posts.id::text
              )
          )::int AS recipe_posts_without_recipe
        FROM posts
      `),
      hasAccountDeletions
        ? safeCount("SELECT COUNT(*)::int AS count FROM account_deletions WHERE status = 'pending'")
        : Promise.resolve(0),
      hasNotifications
        ? safeCount("SELECT COUNT(*)::int AS count FROM notifications WHERE created_at >= NOW() - INTERVAL '24 hours'")
        : Promise.resolve(0),
      hasFlaggedContent
        ? safeRows<{
          pending_flags: number;
          inconsistent_flags: number;
        }>(`
          SELECT
            COUNT(*) FILTER (WHERE status IN ('pending', 'under_review'))::int AS pending_flags,
            COUNT(*) FILTER (
              WHERE
                (status = 'resolved' AND (resolution IS NULL OR resolved_at IS NULL))
                OR (status IN ('pending', 'under_review') AND (resolution IS NOT NULL OR resolved_at IS NOT NULL))
            )::int AS inconsistent_flags
          FROM flagged_content
        `)
        : Promise.resolve([]),
      hasAiRequests
        ? safeRows<{
          total_7d: number;
          successful_7d: number;
          failed_7d: number;
          avg_response_ms: number | null;
          p95_response_ms: number | null;
          tokens_7d: number;
          latest_request_at: string | null;
        }>(`
          SELECT
            COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days')::int AS total_7d,
            COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days' AND is_successful IS TRUE)::int AS successful_7d,
            COUNT(*) FILTER (
              WHERE created_at >= NOW() - INTERVAL '7 days'
                AND (is_successful IS FALSE OR error_message IS NOT NULL)
            )::int AS failed_7d,
            ROUND(AVG(response_time_ms) FILTER (
              WHERE created_at >= NOW() - INTERVAL '7 days'
                AND response_time_ms IS NOT NULL
            ))::int AS avg_response_ms,
            percentile_disc(0.95) WITHIN GROUP (ORDER BY response_time_ms) FILTER (
              WHERE created_at >= NOW() - INTERVAL '7 days'
                AND response_time_ms IS NOT NULL
            )::int AS p95_response_ms,
            COALESCE(SUM(tokens_used) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days'), 0)::int AS tokens_7d,
            MAX(created_at)::text AS latest_request_at
          FROM ai_requests
        `)
        : Promise.resolve([]),
      hasAiSuggestions
        ? safeRows<{
          generated_30d: number;
          accepted_30d: number;
          cooked_30d: number;
        }>(`
          SELECT
            COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '30 days')::int AS generated_30d,
            COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '30 days' AND user_accepted IS TRUE)::int AS accepted_30d,
            COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '30 days' AND user_cooked IS TRUE)::int AS cooked_30d
          FROM ai_suggestions
        `)
        : Promise.resolve([]),
    ]);

    const dbStart = Date.now();
    await pool.query("SELECT 1");
    const dbResponseTime = Date.now() - dbStart;

    const pendingReports = Number(reportsResult.rows[0]?.pending ?? 0);
    const underReviewReports = Number(reportsResult.rows[0]?.under_review ?? 0);
    const resolvedReports = Number(reportsResult.rows[0]?.resolved ?? 0);
    const highPriorityReports = Number(reportsResult.rows[0]?.high_priority ?? 0);
    const lastBackup = latestBackup?.started_at ? String(latestBackup.started_at) : null;
    const backupAgeHours = lastBackup
      ? (Date.now() - new Date(lastBackup).getTime()) / (1000 * 60 * 60)
      : null;
    const backupState = String(latestBackup?.status ?? "").toLowerCase();
    const backupWarning =
      !lastBackup ||
      backupState === "failed" ||
      backupState === "error" ||
      (backupAgeHours !== null && backupAgeHours > 24);
    const performanceWarning = dbResponseTime >= 1000;
    const criticalAlerts =
      backupState === "failed" || backupState === "error" ? 1 : 0;
    const warningAlerts =
      (backupWarning ? 1 : 0) +
      (performanceWarning ? 1 : 0);
    const health =
      criticalAlerts > 0 ? "critical" : warningAlerts > 0 ? "warning" : "operational";

    const tierMap = tiersResult.rows.reduce(
      (acc: Record<string, number>, row) => {
        acc[String(row.subscription_tier)] = Number(row.count) || 0;
        return acc;
      },
      {},
    );

    const activeUsersResult = hasDateRange
      ? await pool.query(
        `
          SELECT COUNT(DISTINCT user_id)::int AS unique_users,
                 COUNT(*)::int AS activity_count,
                 COALESCE(MAX(daily_count), 0)::int AS peak_daily
          FROM (
            SELECT activity_date, user_id, COUNT(*) OVER (PARTITION BY activity_date)::int AS daily_count
            FROM daily_active_users
            WHERE activity_date >= $1::date AND activity_date <= $2::date
          ) activity
        `,
        [startDate, endDate],
      )
      : await pool.query(
        `
        WITH date_series AS (
          SELECT generate_series(
            (NOW() AT TIME ZONE 'Asia/Manila')::date - (28 - 1),
            (NOW() AT TIME ZONE 'Asia/Manila')::date,
            INTERVAL '1 day'
          )::date AS activity_date
        ),
        daily_counts AS (
          SELECT
            activity_date,
            COUNT(DISTINCT user_id)::int AS active_users
          FROM daily_active_users
          WHERE activity_date >= (NOW() AT TIME ZONE 'Asia/Manila')::date - (28 - 1)
          GROUP BY activity_date
        )
        SELECT COALESCE(dc.active_users, 0)::int AS active_users
        FROM date_series ds
        LEFT JOIN daily_counts dc ON dc.activity_date = ds.activity_date
        ORDER BY ds.activity_date ASC
      `,
      );

    const activeUserValues = hasDateRange
      ? [Number(activeUsersResult.rows[0]?.unique_users ?? 0)]
      : activeUsersResult.rows.map((row) => Number(row.active_users) || 0);
    const activeUsersTotal = hasDateRange
      ? Number(activeUsersResult.rows[0]?.unique_users ?? 0)
      : activeUserValues.reduce((sum, value) => sum + value, 0);
    const rangeDayCount = hasDateRange
      ? Math.max(
        1,
        Math.round(
          (new Date(`${endDate}T00:00:00.000Z`).getTime() -
            new Date(`${startDate}T00:00:00.000Z`).getTime()) /
            (1000 * 60 * 60 * 24),
        ) + 1,
      )
      : activeUserValues.length;
    const activeUsersAvgDaily =
      hasDateRange
        ? Math.round(Number(activeUsersResult.rows[0]?.activity_count ?? 0) / rangeDayCount)
        : activeUserValues.length > 0
          ? Math.round(activeUsersTotal / activeUserValues.length)
          : 0;
    const activeUsersPeakDaily =
      hasDateRange
        ? Number(activeUsersResult.rows[0]?.peak_daily ?? 0)
        : activeUserValues.length > 0 ? Math.max(...activeUserValues) : 0;
    const mobileContent = mobileContentResult.rows[0] ?? {
      approved_active: 0,
      pending_review: 0,
      missing_owner: 0,
      missing_type: 0,
      recipe_posts_without_recipe: 0,
    };
    const flaggedSummary = flaggedSummaryRows[0] ?? {
      pending_flags: 0,
      inconsistent_flags: 0,
    };
    const aiSummary = aiSummaryRows[0] ?? {
      total_7d: 0,
      successful_7d: 0,
      failed_7d: 0,
      avg_response_ms: 0,
      p95_response_ms: 0,
      tokens_7d: 0,
      latest_request_at: null,
    };
    const aiSuggestions = aiSuggestionRows[0] ?? {
      generated_30d: 0,
      accepted_30d: 0,
      cooked_30d: 0,
    };
    const aiTotal7d = Number(aiSummary.total_7d ?? 0);
    const aiSuccessRate7d = aiTotal7d > 0
      ? Math.round((Number(aiSummary.successful_7d ?? 0) / aiTotal7d) * 100)
      : 0;

    const [
      activeUsersTrend,
      newUsersTrend,
      postsCreatedTrend,
      reportsTrend,
      aiRequestsTrend,
    ] = await Promise.all([
      hasDailyActiveUsers
        ? safeRows(`
          WITH days AS (
            SELECT generate_series(${startExpr}, ${endExpr}, INTERVAL '1 day')::date AS day
          ),
          counts AS (
            SELECT activity_date::date AS day, COUNT(DISTINCT user_id)::int AS value
            FROM daily_active_users
            WHERE activity_date >= ${startExpr} AND activity_date <= ${endExpr}
            GROUP BY activity_date::date
          )
          SELECT TO_CHAR(days.day, 'Mon DD') AS label, COALESCE(counts.value, 0)::int AS value
          FROM days
          LEFT JOIN counts ON counts.day = days.day
          ORDER BY days.day ASC
        `, dateParams)
        : Promise.resolve([]),
      safeRows(`
        WITH days AS (
          SELECT generate_series(${startExpr}, ${endExpr}, INTERVAL '1 day')::date AS day
        ),
        counts AS (
          SELECT (created_at AT TIME ZONE 'Asia/Manila')::date AS day, COUNT(*)::int AS value
          FROM users
          WHERE deleted_at IS NULL
            AND (created_at AT TIME ZONE 'Asia/Manila')::date >= ${startExpr}
            AND (created_at AT TIME ZONE 'Asia/Manila')::date <= ${endExpr}
          GROUP BY (created_at AT TIME ZONE 'Asia/Manila')::date
        )
        SELECT TO_CHAR(days.day, 'Mon DD') AS label, COALESCE(counts.value, 0)::int AS value
        FROM days
        LEFT JOIN counts ON counts.day = days.day
        ORDER BY days.day ASC
      `, dateParams),
      safeRows(`
        WITH days AS (
          SELECT generate_series(${startExpr}, ${endExpr}, INTERVAL '1 day')::date AS day
        ),
        counts AS (
          SELECT (created_at AT TIME ZONE 'Asia/Manila')::date AS day, COUNT(*)::int AS value
          FROM posts
          WHERE (created_at AT TIME ZONE 'Asia/Manila')::date >= ${startExpr}
            AND (created_at AT TIME ZONE 'Asia/Manila')::date <= ${endExpr}
          GROUP BY (created_at AT TIME ZONE 'Asia/Manila')::date
        )
        SELECT TO_CHAR(days.day, 'Mon DD') AS label, COALESCE(counts.value, 0)::int AS value
        FROM days
        LEFT JOIN counts ON counts.day = days.day
        ORDER BY days.day ASC
      `, dateParams),
      safeRows(`
        WITH days AS (
          SELECT generate_series(${startExpr}, ${endExpr}, INTERVAL '1 day')::date AS day
        ),
        opened AS (
          SELECT (created_at AT TIME ZONE 'Asia/Manila')::date AS day, COUNT(*)::int AS opened
          FROM reports
          WHERE (created_at AT TIME ZONE 'Asia/Manila')::date >= ${startExpr}
            AND (created_at AT TIME ZONE 'Asia/Manila')::date <= ${endExpr}
          GROUP BY (created_at AT TIME ZONE 'Asia/Manila')::date
        ),
        resolved AS (
          SELECT (reviewed_at AT TIME ZONE 'Asia/Manila')::date AS day, COUNT(*)::int AS resolved
          FROM reports
          WHERE reviewed_at IS NOT NULL
            AND (reviewed_at AT TIME ZONE 'Asia/Manila')::date >= ${startExpr}
            AND (reviewed_at AT TIME ZONE 'Asia/Manila')::date <= ${endExpr}
          GROUP BY (reviewed_at AT TIME ZONE 'Asia/Manila')::date
        )
        SELECT
          TO_CHAR(days.day, 'Mon DD') AS label,
          COALESCE(opened.opened, 0)::int AS opened,
          COALESCE(resolved.resolved, 0)::int AS resolved
        FROM days
        LEFT JOIN opened ON opened.day = days.day
        LEFT JOIN resolved ON resolved.day = days.day
        ORDER BY days.day ASC
      `, dateParams),
      hasAiRequests
        ? safeRows(`
          WITH days AS (
            SELECT generate_series(${startExpr}, ${endExpr}, INTERVAL '1 day')::date AS day
          ),
          counts AS (
            SELECT
              (created_at AT TIME ZONE 'Asia/Manila')::date AS day,
              COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE is_successful IS TRUE)::int AS successful,
              COUNT(*) FILTER (WHERE is_successful IS FALSE OR error_message IS NOT NULL)::int AS failed
            FROM ai_requests
            WHERE (created_at AT TIME ZONE 'Asia/Manila')::date >= ${startExpr}
              AND (created_at AT TIME ZONE 'Asia/Manila')::date <= ${endExpr}
            GROUP BY (created_at AT TIME ZONE 'Asia/Manila')::date
          )
          SELECT
            TO_CHAR(days.day, 'Mon DD') AS label,
            COALESCE(counts.total, 0)::int AS total,
            COALESCE(counts.successful, 0)::int AS successful,
            COALESCE(counts.failed, 0)::int AS failed
          FROM days
          LEFT JOIN counts ON counts.day = days.day
          ORDER BY days.day ASC
        `, dateParams)
        : Promise.resolve([]),
    ]);

    const rows = [
      { category: "Users", metric: "Total Registered Users", value: String(Number(usersResult.rows[0]?.total ?? 0)) },
      { category: "Recipes", metric: "Published Recipes", value: String(Number(recipesResult.rows[0]?.total ?? 0)) },
      { category: "Recipes", metric: "Pending Recipe Posts", value: String(Number(recipesResult.rows[0]?.pending ?? 0)) },
      { category: "Recipes", metric: "Rejected Recipe Posts", value: String(Number(recipesResult.rows[0]?.rejected ?? 0)) },
      { category: "Recipes", metric: "Revision Requested Recipes", value: String(Number(recipesResult.rows[0]?.revision ?? 0)) },
      { category: "Reports", metric: "Open Reports", value: String(pendingReports + underReviewReports) },
      { category: "Reports", metric: "Pending Reports", value: String(pendingReports) },
      { category: "Reports", metric: "Reports Under Review", value: String(underReviewReports) },
      { category: "Reports", metric: "Resolved Reports", value: String(resolvedReports) },
      { category: "Reports", metric: "High Priority Reports", value: String(highPriorityReports) },
      { category: "Users", metric: "Free Tier Users", value: String(tierMap.free || 0) },
      { category: "Users", metric: "Premium Tier Users", value: String(tierMap.premium || 0) },
      { category: "System", metric: "System Health", value: health },
      { category: "System", metric: "Database Response Time", value: `${dbResponseTime} ms` },
      { category: "System", metric: "Critical Alerts", value: String(criticalAlerts) },
      { category: "System", metric: "Warning Alerts", value: String(warningAlerts) },
      { category: "System", metric: "Last Backup", value: lastBackup ?? "No backup recorded" },
      { category: "System", metric: "Last Backup Status", value: latestBackup?.status ?? "unknown" },
      { category: "Engagement", metric: "Active Users (Last 28 Days)", value: String(activeUsersTotal) },
      { category: "Engagement", metric: "Average Daily Active Users", value: String(activeUsersAvgDaily) },
      { category: "Engagement", metric: "Peak Daily Active Users", value: String(activeUsersPeakDaily) },
      { category: "Mobile Health", metric: "Approved Feed Items", value: String(Number(mobileContent.approved_active ?? 0)) },
      { category: "Mobile Health", metric: "Content Waiting For Moderation", value: String(Number(mobileContent.pending_review ?? 0)) },
      { category: "Mobile Health", metric: "Approved Posts Missing Owner", value: String(Number(mobileContent.missing_owner ?? 0)) },
      { category: "Mobile Health", metric: "Approved Posts Missing Type", value: String(Number(mobileContent.missing_type ?? 0)) },
      { category: "Mobile Health", metric: "Recipe Sync Gaps", value: String(Number(mobileContent.recipe_posts_without_recipe ?? 0)) },
      { category: "Mobile Health", metric: "Pending Account Deletion Requests", value: String(pendingDeletionRequests) },
      { category: "Mobile Health", metric: "Notifications Sent (Last 24 Hours)", value: String(notifications24h) },
      { category: "Mobile Health", metric: "Scanner Pending Flags", value: String(Number(flaggedSummary.pending_flags ?? 0)) },
      { category: "Mobile Health", metric: "Scanner Inconsistent Flags", value: String(Number(flaggedSummary.inconsistent_flags ?? 0)) },
      { category: "AI Health", metric: "AI Requests (Last 7 Days)", value: String(aiTotal7d) },
      { category: "AI Health", metric: "AI Successful Requests (Last 7 Days)", value: String(Number(aiSummary.successful_7d ?? 0)) },
      { category: "AI Health", metric: "AI Failed Requests (Last 7 Days)", value: String(Number(aiSummary.failed_7d ?? 0)) },
      { category: "AI Health", metric: "AI Success Rate (Last 7 Days)", value: `${aiSuccessRate7d}%` },
      { category: "AI Health", metric: "AI Average Response Time", value: `${Number(aiSummary.avg_response_ms ?? 0)} ms` },
      { category: "AI Health", metric: "AI P95 Response Time", value: `${Number(aiSummary.p95_response_ms ?? 0)} ms` },
      { category: "AI Health", metric: "AI Tokens Used (Last 7 Days)", value: String(Number(aiSummary.tokens_7d ?? 0)) },
      { category: "AI Health", metric: "Latest AI Request", value: aiSummary.latest_request_at ?? "No AI request logs" },
      { category: "AI Health", metric: "AI Suggestions Generated (Last 30 Days)", value: String(Number(aiSuggestions.generated_30d ?? 0)) },
      { category: "AI Health", metric: "AI Suggestions Accepted (Last 30 Days)", value: String(Number(aiSuggestions.accepted_30d ?? 0)) },
      { category: "AI Health", metric: "AI Suggestions Cooked (Last 30 Days)", value: String(Number(aiSuggestions.cooked_30d ?? 0)) },
    ];

    res.json({
      exportedAt: new Date().toISOString(),
      rows,
      charts: {
        activeUsers: activeUsersTrend,
        newUsers: newUsersTrend,
        postsCreated: postsCreatedTrend,
        reports: reportsTrend,
        aiRequests: aiRequestsTrend,
      },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to build dashboard export" });
  }
});

router.get("/system", verifyToken, statsAccess, async (req: Request, res: Response) => {
  try {
    const dbStart = Date.now();
    await pool.query("SELECT 1");
    const dbResponseTime = Date.now() - dbStart;

    const latestBackup = await getLatestBackupOrNull();

    const diagnosticsAvailable = await tableExists("system_diagnostics");
    const diagnosticsResult = diagnosticsAvailable
      ? await pool.query(
          `SELECT COUNT(*)::int AS active_errors FROM system_diagnostics
           WHERE UPPER(status) IN ('ERROR', 'CRITICAL')
             AND COALESCE(logged_at, created_at) >= NOW() - INTERVAL '24 hours'`,
        )
      : null;
    const activeErrors = diagnosticsResult ? Number(diagnosticsResult.rows[0]?.active_errors ?? 0) : null;

    const lastBackup = latestBackup?.started_at
      ? String(latestBackup.started_at)
      : null;
    const backupHealth = await loadBackupHealth((sql) => pool.query(sql));
    const performanceWarning = dbResponseTime >= 1000;
    const { criticalAlerts, warningAlerts, health } = deriveVerifiedSystemHealth({
      diagnosticsAvailable,
      activeErrors,
      backupState: backupHealth.state,
      performanceWarning,
    });
    const backupWarning = backupHealth.state === "warning" || backupHealth.state === "critical";

    res.json({
      api: { status: "online" },
      database: {
        status: "online",
        responseTime: dbResponseTime,
      },
      health,
      activeErrors,
      warningAlerts,
      criticalAlerts,
      pendingReports: 0,
      underReviewReports: 0,
      highPriorityReports: 0,
      backupWarning,
      backupHealth,
      diagnosticsAvailable,
      performanceWarning,
      lastBackup,
      lastBackupStatus: latestBackup?.status ?? null,
      lastBackupNotes: latestBackup?.notes ?? null,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({
      api: { status: "online" },
      database: { status: "offline", responseTime: null },
      health: "unknown",
      activeErrors: null,
      warningAlerts: 0,
      criticalAlerts: 1,
      diagnosticsAvailable: false,
      pendingReports: 0,
      underReviewReports: 0,
      highPriorityReports: 0,
      lastBackup: null,
      lastBackupStatus: null,
      lastBackupNotes: null,
    });
  }
});

router.get(
  "/active-users",
  verifyToken,
  statsAccess,
  async (req: Request, res: Response) => {
    try {
      const requestedRange = parseInt((req.query.range as string) || "28", 10);
      const days = Math.min(Math.max(requestedRange || 28, 1), 365);

      const result = await pool.query(
        `
        WITH date_series AS (
          SELECT generate_series(
            (NOW() AT TIME ZONE 'Asia/Manila')::date - ($1::int - 1),
            (NOW() AT TIME ZONE 'Asia/Manila')::date,
            INTERVAL '1 day'
          )::date AS activity_date
        ),
        daily_counts AS (
          SELECT
            activity_date,
            COUNT(DISTINCT user_id)::int AS active_users
          FROM daily_active_users
          WHERE activity_date >= (NOW() AT TIME ZONE 'Asia/Manila')::date - ($1::int - 1)
          GROUP BY activity_date
        )
        SELECT
          ds.activity_date,
          TO_CHAR(ds.activity_date, 'Mon DD') AS label,
          COALESCE(dc.active_users, 0)::int AS active_users
        FROM date_series ds
        LEFT JOIN daily_counts dc ON dc.activity_date = ds.activity_date
        ORDER BY ds.activity_date ASC
      `,
        [days],
      );

      const uniqueUsersResult = await pool.query(
        `
          SELECT COUNT(DISTINCT user_id)::int AS unique_users
          FROM daily_active_users
          WHERE activity_date >= (NOW() AT TIME ZONE 'Asia/Manila')::date - ($1::int - 1)
        `,
        [days],
      );

      const allDates: { date: string; users: number }[] = result.rows.map(
        (row) => ({
          date: row.label,
          users: Number(row.active_users) || 0,
        }),
      );

      const avgDaily = Math.round(
        allDates.reduce((sum, d) => sum + d.users, 0) / allDates.length,
      );

      const peakDaily = Math.max(...allDates.map((d) => d.users));

      res.json({
        data: allDates,
        avgDaily,
        peakDaily,
        total: allDates.reduce((sum, d) => sum + d.users, 0),
        totalDailyActivity: allDates.reduce((sum, d) => sum + d.users, 0),
        uniqueUsers: Number(uniqueUsersResult.rows[0]?.unique_users ?? 0),
      });
    } catch (err) {
      console.error(err);
      res.status(500).json({ message: "Server error" });
    }
  },
);

router.post(
  "/active-users/track",
  verifyToken,
  statsAccess,
  async (req: Request, res: Response) => {
    const authUser = (req as any).user || {};
    const userId =
      authUser.user_id || authUser.userId || authUser.sub || authUser.id;

    if (!userId) {
      return res.status(400).json({ message: "Missing authenticated user id" });
    }

    try {
      const userResult = await pool.query(
        "SELECT user_id FROM users WHERE user_id = $1 AND deleted_at IS NULL",
        [userId],
      );

      if (userResult.rowCount === 0) {
        return res.status(404).json({ message: "User not found" });
      }

      await pool.query(
        `
        INSERT INTO daily_active_users (user_id, activity_date)
        VALUES ($1, (NOW() AT TIME ZONE 'Asia/Manila')::date)
        ON CONFLICT (user_id, activity_date)
        DO UPDATE SET last_seen_at = NOW()
      `,
        [userId],
      );

      res.json({ ok: true });
    } catch (err) {
      console.error(err);
      res.status(500).json({ message: "Server error" });
    }
  },
);

router.get("/users-list", verifyToken, statsAccess, async (req: Request, res: Response) => {
  try {
    const {
      search = "",
      status = "",
      tier = "",
      tierSort = "",
      dateFrom = "",
      dateTo = "",
      page = "1",
      limit = "10",
    } = req.query;
    const currentPage = parseBoundedInt(page, 1, 1, 10_000);
    const pageLimit = parseBoundedInt(limit, 10, 1, 100);
    const offset = (currentPage - 1) * pageLimit;

    const params: any[] = [];
    let paramCount = 1;
    let conditions = ["u.deleted_at IS NULL"];
    const normalizedTierSort = getOptionalAllowedValue(tierSort, sortDirections);
    const normalizedStatus = getOptionalAllowedValue(status, userStatuses);
    const normalizedTier = getOptionalAllowedValue(tier, subscriptionTiers);
    const normalizedDateFrom = parseDateOnly(dateFrom);
    const normalizedDateTo = parseDateOnly(dateTo);

    if (
      normalizedTierSort === null ||
      normalizedStatus === null ||
      normalizedTier === null ||
      normalizedDateFrom === null ||
      normalizedDateTo === null
    ) {
      return res.status(400).json({ message: "Invalid users-list filter" });
    }

    const orderBy =
      normalizedTierSort === "asc" || normalizedTierSort === "desc"
        ? `ORDER BY CASE LOWER(COALESCE(u.subscription_tier, 'free'))
             WHEN 'free' THEN 1
             WHEN 'basic' THEN 2
             WHEN 'premium' THEN 3
             ELSE 4
           END ${normalizedTierSort === "desc" ? "DESC" : "ASC"}, u.created_at DESC`
        : "ORDER BY u.created_at DESC";

    if (search) {
      conditions.push(
        `(u.first_name ILIKE $${paramCount} OR u.last_name ILIKE $${paramCount} OR u.email ILIKE $${paramCount} OR u.display_name ILIKE $${paramCount})`,
      );
      params.push(`%${search}%`);
      paramCount++;
    }

    if (normalizedStatus) {
      conditions.push(`u.status = $${paramCount}`);
      params.push(normalizedStatus);
      paramCount++;
    }

    if (normalizedTier) {
      conditions.push(`LOWER(COALESCE(u.subscription_tier, 'free')) = $${paramCount}`);
      params.push(normalizedTier);
      paramCount++;
    }

    if (normalizedDateFrom) {
      conditions.push(`u.created_at >= $${paramCount}`);
      params.push(`${normalizedDateFrom}T00:00:00.000Z`);
      paramCount++;
    }
    if (normalizedDateTo) {
      conditions.push(`u.created_at <= $${paramCount}`);
      params.push(`${normalizedDateTo}T23:59:59.999Z`);
      paramCount++;
    }

    const whereClause = `WHERE ${conditions.join(" AND ")}`;

    const result = await pool.query(
      `
    SELECT 
      u.user_id, 
      u.first_name, 
      u.last_name, 
      u.display_name, 
      u.email,
      u.profile_image_url, 
      COALESCE(u.subscription_tier, 'free') AS subscription_tier, 
      u.created_at, 
      u.last_login_at,
      COALESCE(u.status, 'inactive') AS status,
      um.suspended_until, 
      um.ban_type, 
      um.reason
    FROM users u
    LEFT JOIN user_moderation um ON u.user_id = um.user_id
    ${whereClause}
    ${orderBy}
    LIMIT $${paramCount} OFFSET $${paramCount + 1}
  `,
      [...params, pageLimit, offset],
    );

    const countResult = await pool.query(
      `SELECT COUNT(*)::int AS total FROM users u ${whereClause}`,
      params,
    );

    const countsResult = await pool.query(`
      SELECT 
        COUNT(*) FILTER (WHERE status = 'active') as active,
        COUNT(*) FILTER (WHERE status = 'suspended') as suspended,
        COUNT(*) FILTER (WHERE status = 'banned') as banned,
        COUNT(*) FILTER (WHERE status = 'pending_deletion') as pending_deletion,
        COUNT(*) FILTER (WHERE status = 'inactive') as inactive, 
        COUNT(*) as total
      FROM users
      WHERE deleted_at IS NULL
    `);

    res.json({
      users: result.rows,
      total: parseInt(countResult.rows[0].total),
      counts: {
        total: parseInt(countsResult.rows[0].total),
        active: parseInt(countsResult.rows[0].active),
        suspended: parseInt(countsResult.rows[0].suspended),
        banned: parseInt(countsResult.rows[0].banned),
        inactive: parseInt(countsResult.rows[0].inactive),
        pendingDeletion: parseInt(countsResult.rows[0].pending_deletion),
      },
      page: currentPage,
      limit: pageLimit,
      totalPages: Math.max(
        1,
        Math.ceil(parseInt(countResult.rows[0].total) / pageLimit),
      ),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

export default router;
