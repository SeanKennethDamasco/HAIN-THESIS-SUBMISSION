import { Router, Request, Response } from "express";
import { PoolClient } from "pg";
import pool from "../db/neon";
import { verifyToken } from "../middleware/verifyToken";
import { requireRole } from "../middleware/requireRole";
import { getAuditRequestDetails, logAdminAction } from "../audit/logAdminAction";
import { isUuid, normalizeString, quoteIdentifier } from "../security";
import { applyLegacyModerationAction, LegacyModerationError } from "../moderation/legacyModerationAction";
import { reportSanctionAction } from "../moderation/reportSanction";
import { parseReportPaging, reportPagination } from "./reportListQuery";
import {
  MODERATION_SAFE_THRESHOLD,
  MODERATION_UNSAFE_THRESHOLD,
  classifyContent,
  type ContentClassification,
} from "../moderation/classifyContent";

const router = Router();
const reportAccess = requireRole(["super_admin", "admin", "moderator"]);
const FLAGGED_CONTENT_TOGGLE_KEY = "auto_approve_reject_flagged_content";

type ReportType = "post" | "comment" | "recipe" | "user";
type TargetSubtype = "post_comment" | "recipe_comment" | "recipe_master" | "ai_suggestion";

const reportTypes = new Set<ReportType>(["post", "comment", "recipe", "user"]);
const commentSubtypes = new Set<TargetSubtype>(["post_comment", "recipe_comment"]);
const recipeSubtypes = new Set<TargetSubtype>(["recipe_master", "ai_suggestion"]);
const reportStatuses = new Set(["pending", "under_review", "resolved", "dismissed"]);
const reportPriorities = new Set(["low", "normal", "high", "urgent"]);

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

const resolutionDisplayLabels: Record<string, string> = {
  warning_issued: "warning",
  content_removed: "content removal",
  temporary_suspend_posting: "temporary account suspension",
  permanent_ban_posting: "permanent account ban",
  remove_comment: "comment removal",
  ban_user_from_commenting: "permanent account ban",
  restrict_profile: "temporary account suspension",
  ban_user: "permanent account ban",
  keep_recipe: "recipe kept",
  remove_recipe: "recipe removal",
  dismissed: "dismissal",
  undo_resolution: "report action undo",
};

const getAuthUserId = (req: Request) => {
  const authUser = (req as any).user || {};
  return authUser.user_id || authUser.userId || authUser.sub || authUser.id || null;
};

const isFlaggedContentAutomationEnabled = async (client: PoolClient) => {
  const result = await client.query(
    "SELECT value FROM system_settings WHERE key = $1",
    [FLAGGED_CONTENT_TOGGLE_KEY],
  );
  return Boolean(result.rows[0]?.value);
};

const reportClassificationText = (
  validated: {
    reportType: ReportType;
    targetSubtype: TargetSubtype | null;
    targetId: string;
    reasonCategory: string;
    reasonText: string | null;
  },
  target: ResolvedTarget,
) =>
  [
    validated.reportType,
    validated.targetSubtype,
    validated.reasonCategory,
    validated.reasonText,
    target.targetId,
    target.ownerUserId,
  ]
    .filter(Boolean)
    .join(" ");

const automatedReportStatus = (classification: ContentClassification) => {
  if (classification.decision === "SAFE") {
    return { status: "dismissed", priority: "low" };
  }

  if (classification.decision === "UNSAFE") {
    return { status: "under_review", priority: "high" };
  }

  return { status: "under_review", priority: "normal" };
};

const createReportUserNotification = async (
  client: PoolClient,
  report: any,
  resolution: string,
  adminId: string,
) => {
  const targetUserId = report.target_owner_user_id || report.reporter_user_id;
  if (!targetUserId) return;

  const tableCheck = await client.query(
    "SELECT to_regclass('public.report_user_notifications') AS table_name",
  );

  if (!tableCheck.rows[0]?.table_name) {
    return;
  }

  await client.query(
    `
      INSERT INTO report_user_notifications (
        report_id,
        user_id,
        report_type,
        resolution,
        title,
        message,
        created_by
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7)
    `,
    [
      report.report_id,
      targetUserId,
      report.report_type,
      resolution,
      "Report action completed",
      `An admin completed a ${resolutionDisplayLabels[resolution] ?? resolution.replace(/_/g, " ")} action for a ${report.report_type} report.`,
      adminId,
    ],
  );
};

const getTableColumns = async (tableName: string, client?: PoolClient) => {
  const executor = client ?? pool;
  const result = await executor.query(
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

const hasColumn = (columns: Set<string>, column: string) => columns.has(column);

interface EnforcementEffect {
  id: string;
  previous: Record<string, unknown> | null;
  action: string;
}

const restorableEffects: Record<string, { table: string; idColumn: string }> = {
  remove_post_content: { table: "posts", idColumn: "id" },
  remove_post_comment: { table: "post_comments", idColumn: "id" },
  remove_recipe_comment: { table: "comments", idColumn: "comment_id" },
  remove_recipe: { table: "recipes", idColumn: "recipe_id" },
  remove_ai_suggestion: { table: "ai_suggestions", idColumn: "suggestion_id" },
};

const selectForRestore = async (
  client: PoolClient,
  table: string,
  idColumn: string,
  id: string,
  columns: Set<string>,
) => {
  const selectColumns = [idColumn, ...[...columns].filter((column) => column !== idColumn)]
    .map((column) => quoteIdentifier(column))
    .join(", ");

  const result = await client.query(
    `SELECT ${selectColumns} FROM ${quoteIdentifier(table)} WHERE ${quoteIdentifier(idColumn)}::text = $1 FOR UPDATE`,
    [id],
  );

  return result.rows[0] ?? null;
};

const updateFromSnapshot = async (
  client: PoolClient,
  effect: EnforcementEffect,
) => {
  const restorable = restorableEffects[effect.action];
  if (!restorable) return;

  if (!effect.previous) {
    await client.query(
      `DELETE FROM ${quoteIdentifier(restorable.table)} WHERE ${quoteIdentifier(restorable.idColumn)}::text = $1`,
      [effect.id],
    );
    return;
  }

  const columns = Object.keys(effect.previous).filter(
    (column) => column !== restorable.idColumn,
  );
  if (columns.length === 0) return;

  const values = columns.map((column) => effect.previous?.[column] ?? null);
  const setClauses = columns.map((column, index) => `${quoteIdentifier(column)} = $${index + 1}`);
  values.push(effect.id);

  await client.query(
    `UPDATE ${quoteIdentifier(restorable.table)} SET ${setClauses.join(", ")} WHERE ${quoteIdentifier(restorable.idColumn)}::text = $${values.length}`,
    values,
  );
};

const toAuditEffect = (effect: EnforcementEffect) => ({
  action: effect.action,
  id: effect.id,
  previous: effect.previous,
});

const applyPostRemoval = async (
  client: PoolClient,
  report: any,
): Promise<EnforcementEffect[]> => {
  const columns = await getTableColumns("posts", client);
  const previous = await selectForRestore(client, "posts", "id", String(report.target_id), columns);
  if (!previous) return [];

  const setClauses: string[] = [];
  const values: any[] = [String(report.target_id)];

  if (hasColumn(columns, "status")) {
    values.push("REJECTED");
    setClauses.push(`status = $${values.length}`);
  }
  if (hasColumn(columns, "is_active")) {
    values.push(false);
    setClauses.push(`is_active = $${values.length}`);
  }
  if (hasColumn(columns, "rejection_reason")) {
    values.push(`Removed after report resolution ${report.report_id}.`);
    setClauses.push(`rejection_reason = $${values.length}`);
  }
  if (hasColumn(columns, "reviewed_at")) {
    setClauses.push("reviewed_at = NOW()");
  }
  if (hasColumn(columns, "updated_at")) {
    setClauses.push("updated_at = NOW()");
  }

  if (setClauses.length > 0) {
    await client.query(
      `UPDATE posts SET ${setClauses.join(", ")} WHERE id::text = $1`,
      values,
    );
  }

  return [{
    id: String(report.target_id),
    previous,
    action: "remove_post_content",
  }];
};

const applyPostCommentRemoval = async (
  client: PoolClient,
  commentId: string,
): Promise<EnforcementEffect[]> => {
  const columns = await getTableColumns("post_comments", client);
  const previous = await selectForRestore(client, "post_comments", "id", commentId, columns);
  if (!previous) return [];

  const setClauses: string[] = [];

  if (hasColumn(columns, "is_active")) setClauses.push("is_active = FALSE");
  if (hasColumn(columns, "updated_at")) setClauses.push("updated_at = NOW()");

  if (setClauses.length > 0) {
    await client.query(
      `UPDATE post_comments SET ${setClauses.join(", ")} WHERE id::text = $1`,
      [commentId],
    );
  }

  return [{
    id: commentId,
    previous,
    action: "remove_post_comment",
  }];
};

const applyRecipeCommentRemoval = async (
  client: PoolClient,
  commentId: string,
): Promise<EnforcementEffect[]> => {
  const columns = await getTableColumns("comments", client);
  const previous = await selectForRestore(client, "comments", "comment_id", commentId, columns);
  if (!previous) return [];

  const setClauses: string[] = [];

  if (hasColumn(columns, "is_hidden")) setClauses.push("is_hidden = TRUE");
  if (hasColumn(columns, "is_flagged")) setClauses.push("is_flagged = TRUE");
  if (hasColumn(columns, "deleted_at")) setClauses.push("deleted_at = COALESCE(deleted_at, NOW())");
  if (hasColumn(columns, "updated_at")) setClauses.push("updated_at = NOW()");

  if (setClauses.length > 0) {
    await client.query(
      `UPDATE comments SET ${setClauses.join(", ")} WHERE comment_id::text = $1`,
      [commentId],
    );
  }

  return [{
    id: commentId,
    previous,
    action: "remove_recipe_comment",
  }];
};

const applyCommentRemoval = async (
  client: PoolClient,
  report: any,
): Promise<EnforcementEffect[]> => {
  const targetSubtype = report.target_subtype as TargetSubtype | null;
  const commentId = String(report.target_id);

  if (targetSubtype === "post_comment") {
    return applyPostCommentRemoval(client, commentId);
  }

  if (targetSubtype === "recipe_comment") {
    return applyRecipeCommentRemoval(client, commentId);
  }

  const postEffects = await applyPostCommentRemoval(client, commentId);
  return postEffects.length > 0
    ? postEffects
    : applyRecipeCommentRemoval(client, commentId);
};

const applyRecipeRemoval = async (
  client: PoolClient,
  report: any,
  adminId: string,
): Promise<EnforcementEffect[]> => {
  const table = report.target_subtype === "ai_suggestion" ? "ai_suggestions" : "recipes";
  const idColumn = report.target_subtype === "ai_suggestion" ? "suggestion_id" : "recipe_id";
  const columns = await getTableColumns(table, client);
  const previous = await selectForRestore(client, table, idColumn, String(report.target_id), columns);
  if (!previous) return [];

  const setClauses: string[] = [];
  const values: any[] = [String(report.target_id)];

  if (hasColumn(columns, "archived_at")) setClauses.push("archived_at = NOW()");
  if (hasColumn(columns, "archived_by")) {
    values.push(adminId);
    setClauses.push(`archived_by = $${values.length}`);
  }
  if (hasColumn(columns, "status")) {
    values.push("archived");
    setClauses.push(`status = $${values.length}`);
  }
  if (hasColumn(columns, "deleted_at")) setClauses.push("deleted_at = COALESCE(deleted_at, NOW())");
  if (hasColumn(columns, "updated_at")) setClauses.push("updated_at = NOW()");

  if (setClauses.length > 0) {
    await client.query(
      `UPDATE ${quoteIdentifier(table)} SET ${setClauses.join(", ")} WHERE ${quoteIdentifier(idColumn)}::text = $1`,
      values,
    );
  }

  return [{
    id: String(report.target_id),
    previous,
    action: report.target_subtype === "ai_suggestion" ? "remove_ai_suggestion" : "remove_recipe",
  }];
};

const applyReportResolutionEffects = async (
  client: PoolClient,
  report: any,
  resolution: string,
  adminId: string,
  reason: string,
  durationDays: number | null,
  req: Request,
): Promise<EnforcementEffect[]> => {
  const reportType = report.report_type as ReportType;

  if (reportType === "post") {
    if (resolution === "content_removed") return applyPostRemoval(client, report);
  }

  if (reportType === "comment") {
    if (resolution === "remove_comment") return applyCommentRemoval(client, report);
  }

  if (reportType === "recipe" && resolution === "remove_recipe") {
    return applyRecipeRemoval(client, report, adminId);
  }

  const accountAction = reportSanctionAction(reportType, resolution);
  if (accountAction) {
    const offenderId = report.report_type === "user" ? report.target_id : report.target_owner_user_id;
    if (!offenderId) throw new LegacyModerationError(409, "The reported account is no longer available for moderation.");
    const userId = String(offenderId);
    const result = await applyLegacyModerationAction(client, {
      userId,
      adminId: Number(adminId),
      action: accountAction,
      reason,
      durationDays: accountAction === "suspend" ? durationDays : null,
    }, async (event) => logAdminAction({
      adminId: Number(adminId),
      module: "moderation",
      action: event.action,
      entityType: "user",
      entityId: userId,
      description: event.description,
      metadata: { ...event.metadata, reportId: report.report_id },
      ...getAuditRequestDetails(req),
    }, client));
    return [{ id: userId, previous: null, action: `account_${accountAction}` }, { id: userId, previous: null, action: `revoked_refresh_tokens_${result.revokedRefreshTokens}` }];
  }

  return [];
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

  if (!isUuid(targetId)) {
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

router.post("/", verifyToken, reportAccess, async (req: Request, res: Response) => {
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

    const automationEnabled = await isFlaggedContentAutomationEnabled(client);
    const classification = automationEnabled
      ? await classifyContent(reportClassificationText(validated, target), client)
      : null;
    const automatedState = classification
      ? automatedReportStatus(classification)
      : { status: "pending", priority: "normal" };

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
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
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
        automatedState.status,
        automatedState.priority,
      ],
    );

    if (classification) {
      await logAdminAction(
        {
          adminId: null,
          module: "reports",
          action: "automated_moderation_decision",
          entityType: "report",
          entityId: inserted.rows[0].report_id,
          description: `Report ${inserted.rows[0].report_id} auto-classified as ${classification.decision}.`,
          metadata: {
            actor: "system",
            reportId: inserted.rows[0].report_id,
            reportType: validated.reportType,
            targetSubtype: resolvedTargetSubtype,
            targetId: validated.targetId,
            status: automatedState.status,
            priority: automatedState.priority,
            decision: classification.decision,
            layer: classification.layer,
            matchedWords: classification.matchedWords,
            maxScore: classification.maxScore ?? null,
            maxCategory: classification.maxCategory ?? null,
            thresholds: {
              safe: MODERATION_SAFE_THRESHOLD,
              unsafe: MODERATION_UNSAFE_THRESHOLD,
            },
            toggleKey: FLAGGED_CONTENT_TOGGLE_KEY,
            error: classification.error ?? null,
          },
          ...getAuditRequestDetails(req),
        },
        client,
      );
    }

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

router.get("/", verifyToken, reportAccess, async (req: Request, res: Response) => {
  try {
    const { status = "", report_type = "", priority = "", search = "" } = req.query;
    const paging = parseReportPaging(req.query);
    if (paging.error !== undefined) return res.status(400).json({ message: paging.error });
    const params: any[] = [];
    const conditions: string[] = [];

    const statusFilter = normalizeString(status);
    const reportTypeFilter = normalizeString(report_type) as ReportType;
    const priorityFilter = normalizeString(priority);
    const searchTerm = normalizeString(search);

    if (statusFilter) {
      if (!reportStatuses.has(statusFilter)) {
        return res.status(400).json({ message: "Invalid status filter" });
      }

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
      if (!reportPriorities.has(priorityFilter)) {
        return res.status(400).json({ message: "Invalid priority filter" });
      }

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

    const countResult = await pool.query(
      `SELECT COUNT(*)::int AS total
       FROM reports r
       LEFT JOIN users reporter ON reporter.user_id = r.reporter_user_id
       LEFT JOIN users owner ON owner.user_id = r.target_owner_user_id
       ${whereClause}`,
      params,
    );
    const total = Number(countResult.rows[0]?.total ?? 0);
    const paginatedParams = [...params, paging.limit, paging.offset];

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
        ORDER BY ${paging.orderBy}
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}
      `,
      paginatedParams,
    );

    res.json({ reports: result.rows, pagination: reportPagination(paging.page, paging.limit, total) });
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

router.get("/:reportId", verifyToken, reportAccess, async (req: Request, res: Response) => {
  const reportId = normalizeString(req.params.reportId);

  if (!isUuid(reportId)) {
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

router.patch("/:reportId/review", verifyToken, reportAccess, async (req: Request, res: Response) => {
  const reportId = normalizeString(req.params.reportId);
  const adminId = getAuthUserId(req);

  if (!isUuid(reportId)) {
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

router.patch("/:reportId/resolve", verifyToken, reportAccess, async (req: Request, res: Response) => {
  const reportId = normalizeString(req.params.reportId);
  const adminId = getAuthUserId(req);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const resolution = normalizeString(body.resolution);
  const resolutionNotes = normalizeString(body.resolution_notes);
  const suspensionResolutions = new Set(["temporary_suspend_posting", "restrict_profile"]);
  const isAccountSanction = reportSanctionAction("post", resolution) !== null ||
    reportSanctionAction("comment", resolution) !== null ||
    reportSanctionAction("user", resolution) !== null;

  if (!isUuid(reportId)) {
    return res.status(400).json({ message: "Invalid reportId" });
  }

  if (!adminId) {
    return res.status(400).json({ message: "Missing authenticated admin id" });
  }

  if (!resolution) {
    return res.status(400).json({ message: "resolution is required" });
  }
  if (resolutionNotes.length < 10 || resolutionNotes.length > 2000) {
    return res.status(400).json({ message: "A resolution reason between 10 and 2000 characters is required" });
  }
  const rawDuration = body.durationDays;
  const durationDays = rawDuration == null ? null : typeof rawDuration === "number" ? rawDuration : Number(rawDuration);
  if (suspensionResolutions.has(resolution) && (!Number.isInteger(durationDays) || durationDays! < 1 || durationDays! > 90)) {
    return res.status(400).json({ message: "Suspension duration must be a whole number from 1 to 90 days" });
  }
  if (!suspensionResolutions.has(resolution) && rawDuration != null) {
    return res.status(400).json({ message: "durationDays is only valid for an account suspension" });
  }
  if (isAccountSanction && !["super_admin", "admin"].includes(String((req as any).user?.role ?? ""))) {
    return res.status(403).json({ message: "Only an administrator can apply account restrictions from a report" });
  }

  // Historical database resolution identifiers are retained, but callers must explicitly
  // acknowledge their account-wide meaning. Older ambiguous clients fail safely.
  if (isAccountSanction && body.sanction_scope !== "account") {
    return res.status(400).json({ message: "This action restricts the whole account. Confirm sanction_scope as account to continue." });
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

    if (report.status === "resolved" || report.status === "dismissed") {
      await client.query("ROLLBACK");
      return res.status(409).json({ message: "Report is already closed" });
    }

    const reportType = report.report_type as ReportType;

    if (!allowedResolutions[reportType]?.has(resolution)) {
      await client.query("ROLLBACK");
      return res.status(400).json({ message: "Invalid resolution for report_type" });
    }

    const accountAction = reportSanctionAction(reportType, resolution);
    const accountRestriction = accountAction ? {
      scope: "account", action: accountAction,
      status: accountAction === "ban" ? "banned" : "suspended",
      durationDays: accountAction === "suspend" ? durationDays : null,
    } : null;
    const enforcementEffects = await applyReportResolutionEffects(
      client,
      report,
      resolution,
      adminId,
      resolutionNotes,
      durationDays,
      req,
    );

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
          moderation_sanction: isAccountSanction,
          account_restriction: accountRestriction,
          enforcement_effects: enforcementEffects.map(toAuditEffect),
        }),
      ],
    );

    const updated = await client.query(
      `
        UPDATE reports
        SET status = $5,
            resolution = $2,
            resolution_notes = $3,
            reviewed_by = COALESCE(reviewed_by, $4),
            reviewed_at = COALESCE(reviewed_at, NOW()),
            updated_at = NOW()
        WHERE report_id = $1
        RETURNING *
      `,
      [reportId, resolution, resolutionNotes, adminId, resolution === "dismissed" ? "dismissed" : "resolved"],
    );

    await createReportUserNotification(client, report, resolution, adminId);

    await logAdminAction(
      {
        adminId: Number(adminId),
        module: "reports",
        action: "resolve_report",
        entityType: "report",
        entityId: reportId,
        description: `Resolved ${reportType} report ${reportId} as ${resolutionDisplayLabels[resolution] ?? resolution}.`,
        metadata: {
          reportId,
          reportType,
          previousStatus: report.status,
          nextStatus: resolution === "dismissed" ? "dismissed" : "resolved",
          resolution,
          resolutionNotes,
          enforcementEffects,
          accountRestriction,
        },
        ...getAuditRequestDetails(req),
      },
      client,
    );

    await client.query("COMMIT");

    res.json({
      message: resolution === "dismissed" ? "Report dismissed" : "Report resolved",
      report: updated.rows[0],
      accountRestriction,
    });
  } catch (err) {
    await client.query("ROLLBACK");
    if (err instanceof LegacyModerationError) return res.status(err.statusCode).json({ message: err.message });
    console.error("Error resolving report:", err);
    res.status(500).json({ message: "Server error" });
  } finally {
    client.release();
  }
});

router.patch("/:reportId/undo-resolution", verifyToken, reportAccess, async (req: Request, res: Response) => {
  const reportId = normalizeString(req.params.reportId);
  const adminId = getAuthUserId(req);

  if (!isUuid(reportId)) {
    return res.status(400).json({ message: "Invalid reportId" });
  }

  if (!adminId) {
    return res.status(400).json({ message: "Missing authenticated admin id" });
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

    if (report.status !== "resolved") {
      await client.query("ROLLBACK");
      return res.status(409).json({ message: "Only resolved reports can be undone" });
    }

    const latestResolution = await client.query(
      `
        SELECT *
        FROM report_actions
        WHERE report_id = $1
        AND action_type = 'resolved'
        ORDER BY created_at DESC
        LIMIT 1
      `,
      [reportId],
    );

    const previousStatus =
      latestResolution.rows[0]?.metadata?.previous_status === "pending"
        ? "pending"
        : "under_review";
    if (latestResolution.rows[0]?.metadata?.moderation_sanction === true) {
      await client.query("ROLLBACK");
      return res.status(409).json({ message: "Account restrictions cannot be undone from a report. Use User Management to lift the restriction with a reason." });
    }
    const enforcementEffects = Array.isArray(
      latestResolution.rows[0]?.metadata?.enforcement_effects,
    )
      ? (latestResolution.rows[0].metadata.enforcement_effects as EnforcementEffect[])
      : [];

    for (const effect of [...enforcementEffects].reverse()) {
      await updateFromSnapshot(client, effect);
    }

    await client.query(
      `
        INSERT INTO report_actions (report_id, admin_id, action_type, notes, metadata)
        VALUES ($1, $2, 'undo_resolution', $3, $4::jsonb)
      `,
      [
        reportId,
        adminId,
        "Admin undid the previous report action.",
        JSON.stringify({
          previous_status: report.status,
          restored_status: previousStatus,
          previous_resolution: report.resolution,
          report_type: report.report_type,
          restored_enforcement_effects: enforcementEffects.map(toAuditEffect),
        }),
      ],
    );

    const updated = await client.query(
      `
        UPDATE reports
        SET status = $2,
            resolution = NULL,
            resolution_notes = NULL,
            updated_at = NOW()
        WHERE report_id = $1
        RETURNING *
      `,
      [reportId, previousStatus],
    );

    await createReportUserNotification(client, report, "undo_resolution", adminId);

    await logAdminAction(
      {
        adminId: Number(adminId),
        module: "reports",
        action: "undo_report_resolution",
        entityType: "report",
        entityId: reportId,
        description: `Undid resolution for ${report.report_type} report ${reportId}.`,
        metadata: {
          reportId,
          reportType: report.report_type,
          previousStatus: report.status,
          nextStatus: previousStatus,
          previousResolution: report.resolution,
          restoredEnforcementEffects: enforcementEffects,
        },
        ...getAuditRequestDetails(req),
      },
      client,
    );

    await client.query("COMMIT");

    res.json({
      message: "Report action undone",
      report: updated.rows[0],
    });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Error undoing report resolution:", err);
    res.status(500).json({ message: "Server error" });
  } finally {
    client.release();
  }
});

export default router;
