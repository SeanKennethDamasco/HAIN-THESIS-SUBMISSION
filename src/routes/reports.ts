import { Router, Request, Response } from "express";
import { PoolClient } from "pg";
import pool from "../db/neon";
import { verifyToken } from "../middleware/verifyToken";
import { getAuditRequestDetails, logAdminAction } from "../audit/logAdminAction";

const router = Router();

type ReportType = "post" | "comment" | "recipe" | "user";
type TargetSubtype = "post_comment" | "recipe_comment" | "recipe_master" | "ai_suggestion";

const reportTypes = new Set<ReportType>(["post", "comment", "recipe", "user"]);
const commentSubtypes = new Set<TargetSubtype>(["post_comment", "recipe_comment"]);
const recipeSubtypes = new Set<TargetSubtype>(["recipe_master", "ai_suggestion"]);

const allowedResolutions: Record<ReportType, Set<string>> = {
  post: new Set([
    "warning_issued",
    "content_removed",
    "temporary_suspend_posting",
    "permanent_ban_posting",
    "dismissed",
  ]),
  comment: new Set([
    "warning_issued",
    "remove_comment",
    "ban_user_from_commenting",
    "dismissed",
  ]),
  user: new Set(["warning_issued", "restrict_profile", "ban_user", "dismissed"]),
  recipe: new Set(["keep_recipe", "remove_recipe", "dismissed"]),
};

const uuidRegex =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const getAuthUserId = (req: Request) => {
  const authUser = (req as any).user || {};
  return authUser.user_id || authUser.userId || authUser.sub || authUser.id || null;
};

const normalizeString = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

const getTableColumns = async (tableName: string) => {
  const result = await pool.query(
    `
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
      AND table_name = $1
    `,
    [tableName],
  );

  return new Set(result.rows.map((row) => row.column_name as string));
};

const getFirstColumn = (columns: Set<string>, candidates: string[]) =>
  candidates.find((column) => columns.has(column)) || null;

const ownerSelect = (columns: Set<string>, alias: string) => {
  const ownerColumn = getFirstColumn(columns, [
    "user_id",
    "owner_user_id",
    "created_by_user_id",
    "author_id",
  ]);

  return ownerColumn ? `${alias}.${ownerColumn}::text` : "NULL::text";
};

const optionalTextColumn = (
  columns: Set<string>,
  alias: string,
  column: string,
  jsonKey: string,
) => (columns.has(column) ? `'${jsonKey}', ${alias}.${column}` : `'${jsonKey}', NULL`);

interface ResolvedTarget {
  targetId: string;
  ownerUserId: string | null;
  targetSubtype?: TargetSubtype | null;
}

const resolveTarget = async (
  client: PoolClient,
  reportType: ReportType,
  targetSubtype: TargetSubtype | null,
  targetId: string,
): Promise<ResolvedTarget | null> => {
  if (reportType === "post") {
    const result = await client.query(
      `
        SELECT id::text AS target_id, user_id::text AS owner_user_id
        FROM posts
        WHERE id = $1
      `,
      [targetId],
    );

    return result.rows[0]
      ? {
          targetId: result.rows[0].target_id,
          ownerUserId: result.rows[0].owner_user_id,
        }
      : null;
  }

  if (reportType === "comment" && targetSubtype !== "recipe_comment") {
    const result = await client.query(
      `
        SELECT id::text AS target_id, user_id::text AS owner_user_id
        FROM post_comments
        WHERE id = $1
      `,
      [targetId],
    );

    const resolved = result.rows[0]
      ? {
          targetId: result.rows[0].target_id,
          ownerUserId: result.rows[0].owner_user_id,
          targetSubtype: "post_comment" as TargetSubtype,
        }
      : null;

    if (resolved || targetSubtype === "post_comment") return resolved;
  }

  if (reportType === "comment" && targetSubtype !== "post_comment") {
    const result = await client.query(
      `
        SELECT comment_id::text AS target_id, user_id::text AS owner_user_id
        FROM comments
        WHERE comment_id = $1
      `,
      [targetId],
    );

    return result.rows[0]
      ? {
          targetId: result.rows[0].target_id,
          ownerUserId: result.rows[0].owner_user_id,
          targetSubtype: "recipe_comment" as TargetSubtype,
        }
      : null;
  }

  if (reportType === "user") {
    const result = await client.query(
      `
        SELECT user_id::text AS target_id, user_id::text AS owner_user_id
        FROM users
        WHERE user_id = $1
        AND deleted_at IS NULL
      `,
      [targetId],
    );

    return result.rows[0]
      ? {
          targetId: result.rows[0].target_id,
          ownerUserId: result.rows[0].owner_user_id,
        }
      : null;
  }

  if (reportType === "recipe" && targetSubtype === "recipe_master") {
    const columns = await getTableColumns("recipes");
    const result = await client.query(
      `
        SELECT recipe_id::text AS target_id, ${ownerSelect(columns, "r")} AS owner_user_id
        FROM recipes r
        WHERE recipe_id = $1
      `,
      [targetId],
    );

    return result.rows[0]
      ? {
          targetId: result.rows[0].target_id,
          ownerUserId: result.rows[0].owner_user_id,
        }
      : null;
  }

  if (reportType === "recipe" && targetSubtype === "ai_suggestion") {
    const columns = await getTableColumns("ai_suggestions");
    const result = await client.query(
      `
        SELECT suggestion_id::text AS target_id, ${ownerSelect(columns, "a")} AS owner_user_id
        FROM ai_suggestions a
        WHERE suggestion_id = $1
      `,
      [targetId],
    );

    return result.rows[0]
      ? {
          targetId: result.rows[0].target_id,
          ownerUserId: result.rows[0].owner_user_id,
        }
      : null;
  }

  return null;
};

const validateCreateReportBody = (body: any) => {
  const reportType = normalizeString(body.report_type) as ReportType;
  const targetSubtype = body.target_subtype
    ? (normalizeString(body.target_subtype) as TargetSubtype)
    : null;
  const targetId = normalizeString(body.target_id);
  const reasonCategory = normalizeString(body.reason_category);
  const reasonText = normalizeString(body.reason_text) || null;

  if (!reportTypes.has(reportType)) {
    return { error: "Invalid report_type" };
  }

  if (!uuidRegex.test(targetId)) {
    return { error: "Invalid target_id" };
  }

  if (!reasonCategory) {
    return { error: "reason_category is required" };
  }

  if (reportType === "comment" && targetSubtype && !commentSubtypes.has(targetSubtype)) {
    return { error: "Invalid target_subtype for comment reports" };
  }

  if (reportType === "recipe" && (!targetSubtype || !recipeSubtypes.has(targetSubtype))) {
    return { error: "target_subtype is required for recipe reports" };
  }

  if ((reportType === "post" || reportType === "user") && targetSubtype) {
    return { error: "target_subtype is not allowed for this report_type" };
  }

  return {
    reportType,
    targetSubtype,
    targetId,
    reasonCategory,
    reasonText,
  };
};

router.post("/", verifyToken, async (req: Request, res: Response) => {
  const reporterUserId = getAuthUserId(req);

  if (!reporterUserId) {
    return res.status(400).json({ message: "Missing authenticated user id" });
  }

  const validated = validateCreateReportBody(req.body);

  if ("error" in validated) {
    return res.status(400).json({ message: validated.error });
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const target = await resolveTarget(
      client,
      validated.reportType,
      validated.targetSubtype,
      validated.targetId,
    );

    if (!target) {
      await client.query("ROLLBACK");
      return res.status(404).json({ message: "Reported target not found" });
    }

    if (target.ownerUserId && target.ownerUserId === reporterUserId.toString()) {
      await client.query("ROLLBACK");
      return res.status(400).json({ message: "You cannot report your own content" });
    }

    const resolvedTargetSubtype = target.targetSubtype ?? validated.targetSubtype;

    const duplicate = await client.query(
      `
        SELECT report_id
        FROM reports
        WHERE reporter_user_id = $1
        AND report_type = $2
        AND (
          target_subtype IS NOT DISTINCT FROM $3
          OR ($2 = 'comment' AND target_subtype IS NULL AND $3 IN ('post_comment', 'recipe_comment'))
        )
        AND target_id = $4
        AND status IN ('pending', 'under_review')
        LIMIT 1
      `,
      [
        reporterUserId,
        validated.reportType,
        resolvedTargetSubtype,
        validated.targetId,
      ],
    );

    if (duplicate.rowCount && duplicate.rowCount > 0) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        message: "You already have an unresolved report for this target",
        report: duplicate.rows[0],
      });
    }

    const inserted = await client.query(
      `
        INSERT INTO reports (
          report_type,
          target_subtype,
          target_id,
          target_owner_user_id,
          reporter_user_id,
          reason_category,
          reason_text,
          status,
          priority
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending', 'normal')
        RETURNING *
      `,
      [
        validated.reportType,
        resolvedTargetSubtype,
        validated.targetId,
        target.ownerUserId,
        reporterUserId,
        validated.reasonCategory,
        validated.reasonText,
      ],
    );

    await client.query("COMMIT");

    res.status(201).json({
      message: "Report submitted successfully",
      report: inserted.rows[0],
    });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Error creating report:", err);
    res.status(500).json({ message: "Server error" });
  } finally {
    client.release();
  }
});

router.get("/", verifyToken, async (req: Request, res: Response) => {
  try {
    const { status = "", report_type = "", priority = "", search = "" } = req.query;
    const params: any[] = [];
    const conditions: string[] = [];

    const statusFilter = normalizeString(status);
    const reportTypeFilter = normalizeString(report_type) as ReportType;
    const priorityFilter = normalizeString(priority);
    const searchTerm = normalizeString(search);

    if (statusFilter) {
      params.push(statusFilter);
      conditions.push(`r.status = $${params.length}`);
    }

    if (reportTypeFilter) {
      if (!reportTypes.has(reportTypeFilter)) {
        return res.status(400).json({ message: "Invalid report_type" });
      }

      params.push(reportTypeFilter);
      conditions.push(`r.report_type = $${params.length}`);
    }

    if (priorityFilter) {
      params.push(priorityFilter);
      conditions.push(`r.priority = $${params.length}`);
    }

    if (searchTerm) {
      params.push(`%${searchTerm}%`);
      const param = `$${params.length}`;
      conditions.push(`(
        r.report_id::text ILIKE ${param}
        OR r.target_id::text ILIKE ${param}
        OR r.reason_category ILIKE ${param}
        OR COALESCE(r.reason_text, '') ILIKE ${param}
        OR COALESCE(reporter.display_name, reporter.username, reporter.email, '') ILIKE ${param}
        OR COALESCE(owner.display_name, owner.username, owner.email, '') ILIKE ${param}
      )`);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

    const result = await pool.query(
      `
        SELECT
          r.*,
          CASE
            WHEN post_target.id IS NULL THEN '{}'::jsonb
            ELSE jsonb_build_object(
              'id', post_target.id,
              'title', post_target.title,
              'description', post_target.description,
              'image_url', post_target.image_url,
              'video_url', post_target.video_url,
              'post_type', post_target.post_type,
              'status', post_target.status,
              'created_at', post_target.created_at
            )
          END
          ||
          CASE
            WHEN recipe_target.recipe_id IS NULL THEN '{}'::jsonb
            ELSE jsonb_build_object(
              'id', recipe_target.recipe_id,
              'title', recipe_target.title,
              'description', NULL,
              'image_url', recipe_target.food_image,
              'target_kind', 'recipe_master',
              'status', recipe_target.status,
              'created_at', recipe_target.created_at
            )
          END
          ||
          CASE
            WHEN ai_target.suggestion_id IS NULL THEN '{}'::jsonb
            ELSE jsonb_build_object(
              'id', ai_target.suggestion_id,
              'title', ai_target.recipe_title,
              'description', ai_target.recipe_description,
              'image_url', NULL,
              'target_kind', 'ai_suggestion',
              'status', NULL,
              'created_at', ai_target.created_at
            )
          END
          ||
          CASE
            WHEN post_comment_target.id IS NULL THEN '{}'::jsonb
            ELSE to_jsonb(post_comment_target) || jsonb_build_object(
              'target_kind', 'post_comment',
              'id', post_comment_target.id,
              'created_at', post_comment_target.created_at
            )
          END
          ||
          CASE
            WHEN recipe_comment_target.comment_id IS NULL THEN '{}'::jsonb
            ELSE to_jsonb(recipe_comment_target) || jsonb_build_object(
              'target_kind', 'recipe_comment',
              'id', recipe_comment_target.comment_id,
              'created_at', recipe_comment_target.created_at
            )
          END
          ||
          CASE
            WHEN user_target.user_id IS NULL THEN '{}'::jsonb
            ELSE jsonb_build_object(
              'id', user_target.user_id,
              'user_id', user_target.user_id,
              'display_name', COALESCE(user_target.display_name, user_target.username, user_target.email),
              'username', user_target.username,
              'first_name', user_target.first_name,
              'last_name', user_target.last_name,
              'email', user_target.email,
              'profile_image_url', user_target.profile_image_url,
              'subscription_tier', COALESCE(user_target.subscription_tier, 'free'),
              'status', user_target.status,
              'is_active', user_target.is_active,
              'created_at', user_target.created_at,
              'last_login_at', user_target.last_login_at,
              'deleted_at', user_target.deleted_at
            )
          END AS target,
          json_build_object(
            'user_id', reporter.user_id,
            'display_name', COALESCE(reporter.display_name, reporter.username, reporter.email),
            'email', reporter.email,
            'profile_image_url', reporter.profile_image_url
          ) AS reporter,
          json_build_object(
            'user_id', owner.user_id,
            'display_name', COALESCE(owner.display_name, owner.username, owner.email),
            'email', owner.email,
            'profile_image_url', owner.profile_image_url
          ) AS target_owner
        FROM reports r
        LEFT JOIN users reporter ON reporter.user_id = r.reporter_user_id
        LEFT JOIN users owner ON owner.user_id = r.target_owner_user_id
        LEFT JOIN posts post_target ON r.report_type = 'post' AND post_target.id = r.target_id
        LEFT JOIN recipes recipe_target
          ON r.report_type = 'recipe'
          AND r.target_subtype = 'recipe_master'
          AND recipe_target.recipe_id = r.target_id
        LEFT JOIN ai_suggestions ai_target
          ON r.report_type = 'recipe'
          AND r.target_subtype = 'ai_suggestion'
          AND ai_target.suggestion_id = r.target_id
        LEFT JOIN post_comments post_comment_target
          ON r.report_type = 'comment'
          AND (r.target_subtype = 'post_comment' OR r.target_subtype IS NULL)
          AND post_comment_target.id = r.target_id
        LEFT JOIN comments recipe_comment_target
          ON r.report_type = 'comment'
          AND (
            r.target_subtype = 'recipe_comment'
            OR (r.target_subtype IS NULL AND post_comment_target.id IS NULL)
          )
          AND recipe_comment_target.comment_id = r.target_id
        LEFT JOIN users user_target
          ON r.report_type = 'user'
          AND user_target.user_id = r.target_id
        ${whereClause}
        ORDER BY r.created_at DESC
        LIMIT 200
      `,
      params,
    );

    res.json({ reports: result.rows });
  } catch (err) {
    console.error("Error fetching reports:", err);
    res.status(500).json({ message: "Server error" });
  }
});

const getTargetSummary = async (report: any) => {
  const reportType = report.report_type as ReportType;
  const targetSubtype = report.target_subtype as TargetSubtype | null;
  const targetId = report.target_id;

  if (reportType === "post") {
    const result = await pool.query(
      `
        SELECT jsonb_build_object(
          'id', p.id,
          'user_id', p.user_id,
          'title', p.title,
          'description', p.description,
          'image_url', p.image_url,
          'video_url', p.video_url,
          'tags', p.tags,
          'likes_count', p.likes_count,
          'comments_count', p.comments_count,
          'is_active', p.is_active,
          'visibility', p.visibility,
          'status', p.status,
          'post_type', p.post_type,
          'admin_remarks', p.admin_remarks,
          'rejection_reason', p.rejection_reason,
          'edit_attempts', p.edit_attempts,
          'reviewed_at', p.reviewed_at,
          'created_at', p.created_at,
          'updated_at', p.updated_at,
          'instructions', p.instructions,
          'ingredients', p.ingredients,
          'cuisine', p.cuisine,
          'cooking_time', p.cooking_time,
          'servings', p.servings,
          'meal_type', p.meal_type,
          'course_type', p.course_type,
          'food_category', p.food_category,
          'allergens', p.allergens,
          'dietary_tags', p.dietary_tags,
          'substitutions', p.substitutions,
          'recipe', CASE
            WHEN r.recipe_id IS NULL THEN NULL
            ELSE to_jsonb(r)
          END
        ) AS target
        FROM posts p
        LEFT JOIN recipes r ON r.user_post_id = p.id
        WHERE p.id = $1
      `,
      [targetId],
    );

    return result.rows[0]?.target || null;
  }

  if (reportType === "user") {
    const result = await pool.query(
      `
        SELECT json_build_object(
          'id', u.user_id,
          'user_id', u.user_id,
          'display_name', COALESCE(u.display_name, u.username, u.email),
          'username', u.username,
          'first_name', u.first_name,
          'last_name', u.last_name,
          'email', u.email,
          'subscription_tier', COALESCE(u.subscription_tier, 'free'),
          'status', u.status,
          'is_active', u.is_active,
          'profile_image_url', u.profile_image_url,
          'created_at', u.created_at,
          'last_login_at', u.last_login_at,
          'deleted_at', u.deleted_at
        ) AS target
        FROM users u
        WHERE u.user_id = $1
      `,
      [targetId],
    );

    return result.rows[0]?.target || null;
  }

  if (reportType === "comment" && targetSubtype !== "recipe_comment") {
    const result = await pool.query(
      `
        SELECT to_jsonb(c) || jsonb_build_object(
          'target_kind', 'post_comment',
          'id', c.id,
          'created_at', c.created_at
        ) AS target
        FROM post_comments c
        WHERE c.id = $1
      `,
      [targetId],
    );

    const target = result.rows[0]?.target || null;
    if (target || targetSubtype === "post_comment") return target;
  }

  if (reportType === "comment" && targetSubtype !== "post_comment") {
    const result = await pool.query(
      `
        SELECT to_jsonb(c) || jsonb_build_object(
          'target_kind', 'recipe_comment',
          'id', c.comment_id,
          'created_at', c.created_at
        ) AS target
        FROM comments c
        WHERE c.comment_id = $1
      `,
      [targetId],
    );

    return result.rows[0]?.target || null;
  }

  if (reportType === "recipe" && targetSubtype === "recipe_master") {
    const result = await pool.query(
      `
        SELECT jsonb_build_object(
          'recipe_id', r.recipe_id,
          'target_kind', 'recipe_master',
          'title', r.title,
          'cuisine', r.cuisine,
          'region', r.region,
          'ingredients', r.ingredients,
          'instructions', r.instructions,
          'cooking_time', r.cooking_time,
          'servings', r.servings,
          'allergens', r.allergens,
          'dietary_tags', r.dietary_tags,
          'meal_type', r.meal_type,
          'substitution', r.substitution,
          'food_image', r.food_image,
          'recipe_no', r.recipe_no,
          'ner', r.ner,
          'food_category', r.food_category,
          'course_type', r.course_type,
          'user_post_id', r.user_post_id,
          'source', r.source,
          'reviewed_at', r.reviewed_at,
          'rejection_reason', r.rejection_reason,
          'status', r.status,
          'substitutions', r.substitutions,
          'created_at', r.created_at
        ) AS target
        FROM recipes r
        WHERE r.recipe_id = $1
      `,
      [targetId],
    );

    return result.rows[0]?.target || null;
  }

  if (reportType === "recipe" && targetSubtype === "ai_suggestion") {
    const result = await pool.query(
      `
        SELECT jsonb_build_object(
          'suggestion_id', a.suggestion_id,
          'target_kind', 'ai_suggestion',
          'request_id', a.request_id,
          'user_id', a.user_id,
          'recipe_title', a.recipe_title,
          'recipe_description', a.recipe_description,
          'ingredients_list', a.ingredients_list,
          'missing_ingredients', a.missing_ingredients,
          'available_ingredients', a.available_ingredients,
          'cooking_instructions', a.cooking_instructions,
          'prep_time_minutes', a.prep_time_minutes,
          'cook_time_minutes', a.cook_time_minutes,
          'servings', a.servings,
          'nutritional_estimate', a.nutritional_estimate,
          'cuisine_type', a.cuisine_type,
          'difficulty_level', a.difficulty_level,
          'estimated_cost_php', a.estimated_cost_php,
          'confidence_score', a.confidence_score,
          'user_accepted', a.user_accepted,
          'user_cooked', a.user_cooked,
          'user_rating', a.user_rating,
          'display_order', a.display_order,
          'created_at', a.created_at
        ) AS target
        FROM ai_suggestions a
        WHERE a.suggestion_id = $1
      `,
      [targetId],
    );

    return result.rows[0]?.target || null;
  }

  return null;
};

router.get("/:reportId", verifyToken, async (req: Request, res: Response) => {
  const reportId = normalizeString(req.params.reportId);

  if (!uuidRegex.test(reportId)) {
    return res.status(400).json({ message: "Invalid reportId" });
  }

  try {
    const reportResult = await pool.query(
      `
        SELECT
          r.*,
          json_build_object(
            'user_id', reporter.user_id,
            'display_name', COALESCE(reporter.display_name, reporter.username, reporter.email),
            'email', reporter.email,
            'profile_image_url', reporter.profile_image_url
          ) AS reporter,
          json_build_object(
            'user_id', owner.user_id,
            'display_name', COALESCE(owner.display_name, owner.username, owner.email),
            'email', owner.email,
            'profile_image_url', owner.profile_image_url
          ) AS target_owner
        FROM reports r
        LEFT JOIN users reporter ON reporter.user_id = r.reporter_user_id
        LEFT JOIN users owner ON owner.user_id = r.target_owner_user_id
        WHERE r.report_id = $1
      `,
      [reportId],
    );

    const report = reportResult.rows[0];

    if (!report) {
      return res.status(404).json({ message: "Report not found" });
    }

    const [actionsResult, target] = await Promise.all([
      pool.query(
        `
          SELECT *
          FROM report_actions
          WHERE report_id = $1
          ORDER BY created_at DESC
        `,
        [reportId],
      ),
      getTargetSummary(report),
    ]);

    res.json({
      report,
      actions: actionsResult.rows,
      target,
    });
  } catch (err) {
    console.error("Error fetching report details:", err);
    res.status(500).json({ message: "Server error" });
  }
});

router.patch("/:reportId/review", verifyToken, async (req: Request, res: Response) => {
  const reportId = normalizeString(req.params.reportId);
  const adminId = getAuthUserId(req);

  if (!uuidRegex.test(reportId)) {
    return res.status(400).json({ message: "Invalid reportId" });
  }

  if (!adminId) {
    return res.status(400).json({ message: "Missing authenticated admin id" });
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const existing = await client.query(
      "SELECT report_id, status FROM reports WHERE report_id = $1 FOR UPDATE",
      [reportId],
    );

    const report = existing.rows[0];

    if (!report) {
      await client.query("ROLLBACK");
      return res.status(404).json({ message: "Report not found" });
    }

    if (report.status !== "pending") {
      await client.query("ROLLBACK");
      return res.status(409).json({ message: "Only pending reports can start review" });
    }

    const updated = await client.query(
      `
        UPDATE reports
        SET status = 'under_review',
            reviewed_by = $2,
            reviewed_at = NOW(),
            updated_at = NOW()
        WHERE report_id = $1
        RETURNING *
      `,
      [reportId, adminId],
    );

    await client.query(
      `
        INSERT INTO report_actions (report_id, admin_id, action_type, notes, metadata)
        VALUES ($1, $2, 'review_started', NULL, NULL)
      `,
      [reportId, adminId],
    );

    await logAdminAction(
      {
        adminId: Number(adminId),
        module: "reports",
        action: "start_review",
        entityType: "report",
        entityId: reportId,
        description: `Started review for ${report.report_type} report ${reportId}.`,
        metadata: {
          reportId,
          reportType: report.report_type,
          previousStatus: report.status,
          nextStatus: "under_review",
        },
        ...getAuditRequestDetails(req),
      },
      client,
    );

    await client.query("COMMIT");
    res.json({ message: "Review started", report: updated.rows[0] });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Error starting report review:", err);
    res.status(500).json({ message: "Server error" });
  } finally {
    client.release();
  }
});

router.patch("/:reportId/resolve", verifyToken, async (req: Request, res: Response) => {
  const reportId = normalizeString(req.params.reportId);
  const adminId = getAuthUserId(req);
  const resolution = normalizeString(req.body.resolution);
  const resolutionNotes = normalizeString(req.body.resolution_notes) || null;

  if (!uuidRegex.test(reportId)) {
    return res.status(400).json({ message: "Invalid reportId" });
  }

  if (!adminId) {
    return res.status(400).json({ message: "Missing authenticated admin id" });
  }

  if (!resolution) {
    return res.status(400).json({ message: "resolution is required" });
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const existing = await client.query(
      "SELECT * FROM reports WHERE report_id = $1 FOR UPDATE",
      [reportId],
    );

    const report = existing.rows[0];

    if (!report) {
      await client.query("ROLLBACK");
      return res.status(404).json({ message: "Report not found" });
    }

    const reportType = report.report_type as ReportType;

    if (!allowedResolutions[reportType]?.has(resolution)) {
      await client.query("ROLLBACK");
      return res.status(400).json({ message: "Invalid resolution for report_type" });
    }

    await client.query(
      `
        INSERT INTO report_actions (report_id, admin_id, action_type, notes, metadata)
        VALUES ($1, $2, 'resolved', $3, $4::jsonb)
      `,
      [
        reportId,
        adminId,
        resolutionNotes,
        JSON.stringify({
          resolution,
          previous_status: report.status,
          report_type: reportType,
        }),
      ],
    );

    const updated = await client.query(
      `
        UPDATE reports
        SET status = 'resolved',
            resolution = $2,
            resolution_notes = $3,
            reviewed_by = COALESCE(reviewed_by, $4),
            reviewed_at = COALESCE(reviewed_at, NOW()),
            updated_at = NOW()
        WHERE report_id = $1
        RETURNING *
      `,
      [reportId, resolution, resolutionNotes, adminId],
    );

    await logAdminAction(
      {
        adminId: Number(adminId),
        module: "reports",
        action: "resolve_report",
        entityType: "report",
        entityId: reportId,
        description: `Resolved ${reportType} report ${reportId} as ${resolution}.`,
        metadata: {
          reportId,
          reportType,
          previousStatus: report.status,
          nextStatus: "resolved",
          resolution,
          resolutionNotes,
        },
        ...getAuditRequestDetails(req),
      },
      client,
    );

    await client.query("COMMIT");

    res.json({
      message: "Report resolved",
      report: updated.rows[0],
    });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Error resolving report:", err);
    res.status(500).json({ message: "Server error" });
  } finally {
    client.release();
  }
});

export default router;
