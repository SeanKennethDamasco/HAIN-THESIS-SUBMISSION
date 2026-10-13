import { Router, Request, Response } from "express";
import { PoolClient } from "pg";
import pool from "../db/neon";
import { verifyToken } from "../middleware/verifyToken";
import { requireRole } from "../middleware/requireRole";
import { getAuditRequestDetails, logAdminAction } from "../audit/logAdminAction";
import { enqueueRecipeVectorSync } from "../services/recipeVectorQueue";

const router = Router();
const moderationAccess = requireRole(["super_admin", "admin", "moderator"]);

const hasColumn = (columns: Set<string>, column: string) => columns.has(column);

const columnOrNull = (
  columns: Set<string>,
  tableAlias: string,
  column: string,
  alias = column,
) => (hasColumn(columns, column) ? `${tableAlias}.${column}` : `NULL`) + ` AS ${alias}`;

const columnWithFallbackOrNull = (
  columns: Set<string>,
  tableAlias: string,
  primaryColumn: string,
  fallbackColumn: string,
  alias = primaryColumn,
) => {
  if (hasColumn(columns, primaryColumn)) return `${tableAlias}.${primaryColumn} AS ${alias}`;
  if (hasColumn(columns, fallbackColumn)) return `${tableAlias}.${fallbackColumn} AS ${alias}`;
  return `NULL AS ${alias}`;
};

const getTableColumns = async (tableName: string) => {
  const result = await pool.query(
    `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
    [tableName],
  );
  return new Set(result.rows.map((row) => row.column_name as string));
};

const getActivePostSql = (columns: Set<string>, alias?: string) => {
  const prefix = alias ? `${alias}.` : "";
  if (hasColumn(columns, "deleted_at")) return `${prefix}deleted_at IS NULL`;
  if (hasColumn(columns, "is_active")) return `${prefix}is_active IS DISTINCT FROM FALSE`;
  return "";
};

const getTableColumnMetadata = async (tableName: string) => {
  const result = await pool.query(
    `SELECT column_name, data_type, udt_name
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1`,
    [tableName],
  );

  return new Map(
    result.rows.map((row) => [
      row.column_name as string,
      {
        dataType: row.data_type as string,
        udtName: row.udt_name as string,
      },
    ]),
  );
};

const getPostAuditLabel = (post: { title?: string | null; id?: string | number | null }) => {
  const trimmedTitle = post.title?.trim();
  return trimmedTitle ? `"${trimmedTitle}"` : `#${post.id ?? "unknown"}`;
};

const toNullableString = (value: unknown) => {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
  }
  return String(value);
};

const toJsonStringOrNull = (value: unknown) => {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
  }

  return JSON.stringify(value);
};

const toTextArrayOrNull = (value: unknown) => {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  if (Array.isArray(value)) {
    const items = value.map((item) => String(item ?? "").trim()).filter(Boolean);
    return items.length > 0 ? items : null;
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;

    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        const items = parsed
          .map((item) => String(item ?? "").trim())
          .filter(Boolean);
        return items.length > 0 ? items : null;
      }
    } catch {
      // Fallback to plain text splitting below.
    }

    const items = trimmed
      .split(/\r?\n/)
      .map((item) => item.trim())
      .filter(Boolean);
    return items.length > 0 ? items : [trimmed];
  }

  return [String(value)];
};

const normalizeReviewTextValue = (value: unknown): string => {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) return value.map(normalizeReviewTextValue).join(" ");
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
};

export const getPostReviewText = (post: Record<string, any>) =>
  [
    post.title,
    post.description,
    post.ingredients,
    post.instructions,
    post.substitutions ?? post.substitution,
    post.meal_type,
    post.course_type,
    post.food_category,
    post.allergens,
    post.dietary_tags,
    post.cuisine,
  ]
    .map(normalizeReviewTextValue)
    .join(" ")
    .trim();

const containsBannedWord = (
  text: string,
  bannedWords: { word: string }[],
) => {
  const lower = text.toLowerCase();
  return bannedWords.some((item) => lower.includes(item.word.toLowerCase()));
};

const findBannedWord = (
  text: string,
  bannedWords: { word: string }[],
) => {
  const lower = text.toLowerCase();
  return bannedWords.find((item) => lower.includes(item.word.toLowerCase()));
};

const hasMinimumAutoApprovalContent = (post: Record<string, any>) => {
  const title = toNullableString(post.title);
  const description = toNullableString(post.description);

  if (post.post_type === "recipe") {
    if (!title || title.length < 3) return false;

    const ingredients = normalizeReviewTextValue(post.ingredients).trim();
    const instructions = normalizeReviewTextValue(post.instructions).trim();
    return ingredients.length >= 10 && instructions.length >= 10;
  }

  const imageUrl = toNullableString(post.image_url);
  return Boolean(
    description &&
      (description.length >= 10 || (imageUrl && description.length >= 3)),
  );
};

export const approvePendingPost = async (
  client: PoolClient,
  post: Record<string, any>,
) => {
  await client.query(
    `UPDATE posts SET status = 'APPROVED', reviewed_at = NOW() WHERE id = $1`,
    [post.id],
  );

  if (post.post_type === "recipe") {
    const recipeId = await syncApprovedRecipe(client, post);
    if (recipeId) await enqueueRecipeVectorSync(client, recipeId);
  }
};

const syncApprovedRecipe = async (
  client: PoolClient,
  post: Record<string, any>,
) => {
  const recipeColumns = await getTableColumns("recipes");
  const recipeColumnMetadata = await getTableColumnMetadata("recipes");
  const recipePayload: Record<string, unknown> = {};
  const substitutionsValue = post.substitutions ?? post.substitution ?? null;

  const assignIfColumnExists = (
    column: string,
    value: unknown,
    formatter?: (input: unknown) => unknown,
  ) => {
    if (!hasColumn(recipeColumns, column)) return;
    const columnMetadata = recipeColumnMetadata.get(column);

    if (formatter) {
      recipePayload[column] = formatter(value);
      return;
    }

    if (columnMetadata?.dataType === "ARRAY" || columnMetadata?.udtName === "_text") {
      recipePayload[column] = toTextArrayOrNull(value);
      return;
    }

    if (columnMetadata?.dataType === "jsonb") {
      recipePayload[column] = toJsonStringOrNull(value);
      return;
    }

    recipePayload[column] = value;
  };

  assignIfColumnExists("title", post.title, toNullableString);
  assignIfColumnExists("ingredients", post.ingredients, toJsonStringOrNull);
  assignIfColumnExists("instructions", post.instructions);
  assignIfColumnExists("food_image", post.image_url, toNullableString);
  assignIfColumnExists("source", "user_post", toNullableString);
  assignIfColumnExists("cuisine", post.cuisine, toNullableString);
  assignIfColumnExists("cooking_time", post.cooking_time, toNullableString);
  assignIfColumnExists("servings", post.servings, toNullableString);
  assignIfColumnExists("meal_type", post.meal_type, toJsonStringOrNull);
  assignIfColumnExists("course_type", post.course_type, toJsonStringOrNull);
  assignIfColumnExists("food_category", post.food_category, toJsonStringOrNull);
  assignIfColumnExists("allergens", post.allergens, toJsonStringOrNull);
  assignIfColumnExists("dietary_tags", post.dietary_tags, toJsonStringOrNull);
  assignIfColumnExists("substitution", substitutionsValue, toJsonStringOrNull);
  assignIfColumnExists("substitutions", substitutionsValue, toJsonStringOrNull);
  assignIfColumnExists("user_post_id", post.id, toNullableString);
  assignIfColumnExists("reviewed_at", { raw: "NOW()" });
  assignIfColumnExists("updated_at", { raw: "NOW()" });
  assignIfColumnExists("rejection_reason", null);

  const payloadEntries = Object.entries(recipePayload);
  if (payloadEntries.length === 0) {
    return null;
  }

  const hasUserPostId = hasColumn(recipeColumns, "user_post_id");
  const existingRecipeId = hasUserPostId
    ? (
        await client.query(
          `SELECT recipe_id FROM recipes WHERE user_post_id::text = $1 LIMIT 1`,
          [String(post.id)],
        )
      ).rows[0]?.recipe_id
    : null;

  if (existingRecipeId) {
    const values: any[] = [existingRecipeId];
    const assignments = payloadEntries.map(([column, value]) => {
      if (value && typeof value === "object" && "raw" in value) {
        return `${column} = ${(value as { raw: string }).raw}`;
      }

      values.push(value);
      return `${column} = $${values.length}`;
    });

    await client.query(
      `UPDATE recipes SET ${assignments.join(", ")} WHERE recipe_id = $1`,
      values,
    );
    return String(existingRecipeId);
  }

  const fieldNames: string[] = [];
  const placeholders: string[] = [];
  const values: any[] = [];

  for (const [column, value] of payloadEntries) {
    fieldNames.push(column);
    if (value && typeof value === "object" && "raw" in value) {
      placeholders.push((value as { raw: string }).raw);
    } else {
      values.push(value);
      placeholders.push(`$${values.length}`);
    }
  }

  const inserted = await client.query<{ recipe_id: string }>(
    `INSERT INTO recipes (${fieldNames.join(", ")}) VALUES (${placeholders.join(", ")}) RETURNING recipe_id`,
    values,
  );
  return inserted.rows[0]?.recipe_id || null;
};

// GET: Lightweight pending queue version for auto-refresh checks
router.get("/pending/version", verifyToken, moderationAccess, async (_req: Request, res: Response) => {
  try {
    const postColumns = await getTableColumns("posts");
    const activePostFilter = getActivePostSql(postColumns);
    const activePostWhere = activePostFilter ? `AND ${activePostFilter}` : "";
    const result = await pool.query(`
      WITH pending AS (
        SELECT *
        FROM posts
        WHERE UPPER(status::text) IN ('PENDING', 'UNDER_REVIEW')
          ${activePostWhere}
      )
      SELECT
        COUNT(*)::int AS total,
        (COUNT(*) FILTER (WHERE post_type = 'standard'))::int AS standard,
        (COUNT(*) FILTER (WHERE post_type = 'recipe'))::int AS recipe,
        COALESCE(MAX(created_at)::text, '') AS latest_created_at,
        COALESCE(
          MD5(
            COALESCE(
              STRING_AGG(
                ROW_TO_JSON(pending)::text,
                ',' ORDER BY created_at DESC, id::text
              ),
              ''
            )
          ),
          ''
        ) AS signature
      FROM pending
    `);

    res.status(200).json(
      result.rows[0] || {
        total: 0,
        standard: 0,
        recipe: 0,
        latest_created_at: "",
        signature: "",
      },
    );
  } catch (error) {
    console.error("[DATABASE ERROR]:", error);
    res.status(500).json({ message: "Internal Server Error" });
  }
});

// GET: Pending posts — all pending content lives in posts table only
router.get("/pending", verifyToken, moderationAccess, async (req: Request, res: Response) => {
  try {
    const { type = "", search = "" } = req.query;
    const params: any[] = [];
    const requestedType = typeof type === "string" ? type : "";
    const searchTerm = typeof search === "string" ? search.trim() : "";

    if (requestedType && !["recipe", "standard"].includes(requestedType)) {
      return res.status(400).json({ message: "Invalid post type" });
    }

    const postColumns = await getTableColumns("posts");

    const authorColumn = hasColumn(postColumns, "user_id")
      ? "user_id"
      : hasColumn(postColumns, "author_id")
        ? "author_id"
        : null;

    const authorJoin = authorColumn
      ? `LEFT JOIN users u ON u.user_id = p.${authorColumn}`
      : "LEFT JOIN users u ON false";

    const conditions = ["UPPER(p.status::text) IN ('PENDING', 'UNDER_REVIEW')"];
    const activePostFilter = getActivePostSql(postColumns, "p");
    if (activePostFilter) conditions.push(activePostFilter);

    if (requestedType) {
      params.push(requestedType);
      conditions.push(`p.post_type = $${params.length}`);
    }

    if (searchTerm) {
      params.push(`%${searchTerm}%`);
      const sp = `$${params.length}`;
      conditions.push(`(
        p.title ILIKE ${sp}
        OR p.description ILIKE ${sp}
        OR u.display_name ILIKE ${sp}
        OR u.username ILIKE ${sp}
        OR u.email ILIKE ${sp}
      )`);
    }

    const query = `
      SELECT
        p.id::text AS id,
        p.title,
        p.description,
        p.image_url,
        p.post_type,
        UPPER(p.status::text) AS status,
        'user' AS source,
        ${columnOrNull(postColumns, "p", "visibility")},
        p.ingredients::text AS ingredients,
        p.instructions::text AS instructions,
        ${columnWithFallbackOrNull(postColumns, "p", "substitutions", "substitution")},
        ${columnOrNull(postColumns, "p", "meal_type")},
        ${columnOrNull(postColumns, "p", "course_type")},
        ${columnOrNull(postColumns, "p", "food_category")},
        ${columnOrNull(postColumns, "p", "allergens")},
        ${columnOrNull(postColumns, "p", "dietary_tags")},
        ${columnOrNull(postColumns, "p", "cuisine")},
        ${columnOrNull(postColumns, "p", "cooking_time")},
        ${columnOrNull(postColumns, "p", "servings")},
        p.created_at::timestamptz AS created_at,
        json_build_object(
          'id', u.user_id,
          'displayName', COALESCE(u.display_name, u.username, u.email),
          'email', u.email,
          'profileImageUrl', u.profile_image_url
        ) AS author
      FROM posts p
      ${authorJoin}
      WHERE ${conditions.join(" AND ")}
      ORDER BY p.created_at DESC
    `;
    const activeCountFilter = getActivePostSql(postColumns);
    const activeCountWhere = activeCountFilter ? `AND ${activeCountFilter}` : "";

    const [result, countsResult] = await Promise.all([
      pool.query(query, params),
      pool.query(`
        SELECT
          (SELECT COUNT(*)::int FROM posts WHERE UPPER(status::text) IN ('PENDING', 'UNDER_REVIEW') ${activeCountWhere} AND post_type = 'standard') AS standard,
          (SELECT COUNT(*)::int FROM posts WHERE UPPER(status::text) IN ('PENDING', 'UNDER_REVIEW') ${activeCountWhere} AND post_type = 'recipe') AS recipe,
          (SELECT COUNT(*)::int FROM posts WHERE UPPER(status::text) IN ('PENDING', 'UNDER_REVIEW') ${activeCountWhere}) AS total
      `),
    ]);

    res.status(200).json({
      posts: result.rows,
      counts: countsResult.rows[0] || { standard: 0, recipe: 0, total: 0 },
    });
  } catch (error) {
    console.error("[DATABASE ERROR]:", error);
    res.status(500).json({ message: "Internal Server Error" });
  }
});

router.post("/pending/auto-approve", verifyToken, moderationAccess, async (req: Request, res: Response) => {
  const adminId = (req as any).user?.id ?? null;
  const requestedType = typeof req.body?.type === "string" ? req.body.type : "";

  if (requestedType && !["recipe", "standard"].includes(requestedType)) {
    return res.status(400).json({ message: "Invalid post type" });
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const postColumns = await getTableColumns("posts");
    const activePostFilter = getActivePostSql(postColumns);
    const activePostWhere = activePostFilter ? `AND ${activePostFilter}` : "";

    const params: any[] = [];
    const typeFilter = requestedType
      ? (params.push(requestedType), `AND post_type = $${params.length}`)
      : "";

    const pendingResult = await client.query(
      `SELECT *
       FROM posts
       WHERE UPPER(status::text) = 'PENDING'
       ${activePostWhere}
       ${typeFilter}
       ORDER BY created_at ASC
       FOR UPDATE SKIP LOCKED`,
      params,
    );

    const bannedWordsResult = await client.query(
      `SELECT word FROM banned_words ORDER BY LENGTH(word) DESC`,
    );
    const bannedWords: { word: string }[] = bannedWordsResult.rows;
    const approved: { id: string; type: string; title: string | null }[] = [];
    const skipped = {
      insufficientContent: 0,
      bannedWords: 0,
    };

    for (const post of pendingResult.rows) {
      if (!hasMinimumAutoApprovalContent(post)) {
        skipped.insufficientContent += 1;
        continue;
      }

      if (containsBannedWord(getPostReviewText(post), bannedWords)) {
        skipped.bannedWords += 1;
        continue;
      }

      await approvePendingPost(client, post);
      const postAuditLabel = getPostAuditLabel({
        title: typeof post.title === "string" ? post.title : null,
        id: post.id,
      });
      const isRecipe = post.post_type === "recipe";

      await logAdminAction(
        {
          adminId,
          module: isRecipe ? "recipes" : "moderation",
          action: isRecipe ? "auto_approve_recipe" : "auto_approve_post",
          entityType: isRecipe ? "recipe_submission" : "post",
          entityId: post.id,
          description: `${isRecipe ? "Recipe" : "Standard post"} ${postAuditLabel} auto-approved after passing appropriateness checks.`,
          metadata: {
            postId: String(post.id),
            postType: post.post_type,
            title: post.title ?? null,
            previousStatus: post.status,
            nextStatus: "APPROVED",
            checks: {
              bannedWords: "passed",
              minimumContent: "passed",
            },
            autoApprovalNote:
              "Content was auto-approved because it passed the configured appropriateness checks.",
          },
          ...getAuditRequestDetails(req),
        },
        client,
      );
      approved.push({
        id: String(post.id),
        type: post.post_type,
        title: typeof post.title === "string" ? post.title : null,
      });
    }

    if (approved.length > 0) {
      await logAdminAction(
        {
          adminId,
          module: "moderation",
          action: "auto_approve_posts",
          entityType: "post",
          entityId: null,
          description: `Auto-approved ${approved.length} pending post${approved.length === 1 ? "" : "s"}.`,
          metadata: {
            requestedType: requestedType || "all",
            approved,
            skipped,
          },
          ...getAuditRequestDetails(req),
        },
        client,
      );
    }

    await client.query("COMMIT");
    res.status(200).json({
      approved: approved.length,
      skipped,
    });
  } catch (error: any) {
    await client.query("ROLLBACK");
    console.error("[ERROR]: Auto-approve failed:", error);
    res.status(500).json({ message: error.message || "Auto-approve failed" });
  } finally {
    client.release();
  }
});

router.post("/pending/auto-reject", verifyToken, moderationAccess, async (req: Request, res: Response) => {
  const adminId = (req as any).user?.id ?? null;
  const requestedType = typeof req.body?.type === "string" ? req.body.type : "";

  if (requestedType && !["recipe", "standard"].includes(requestedType)) {
    return res.status(400).json({ message: "Invalid post type" });
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const postColumns = await getTableColumns("posts");
    const activePostFilter = getActivePostSql(postColumns);
    const activePostWhere = activePostFilter ? `AND ${activePostFilter}` : "";

    const params: any[] = [];
    const typeFilter = requestedType
      ? (params.push(requestedType), `AND post_type = $${params.length}`)
      : "";

    const pendingResult = await client.query(
      `SELECT *
       FROM posts
       WHERE UPPER(status::text) = 'PENDING'
       ${activePostWhere}
       ${typeFilter}
       ORDER BY created_at ASC
       FOR UPDATE SKIP LOCKED`,
      params,
    );

    const bannedWordsResult = await client.query(
      `SELECT word FROM banned_words ORDER BY LENGTH(word) DESC`,
    );
    const bannedWords: { word: string }[] = bannedWordsResult.rows;
    const rejected: {
      id: string;
      type: string;
      title: string | null;
      matchedWord: string;
    }[] = [];
    const skipped = { clean: 0 };

    for (const post of pendingResult.rows) {
      const matchedWord = findBannedWord(getPostReviewText(post), bannedWords);

      if (!matchedWord) {
        skipped.clean += 1;
        continue;
      }

      const rejectionReason = `Auto-rejected because the content matched a configured banned word: ${matchedWord.word}`;
      await client.query(
        `UPDATE posts SET status = 'REJECTED', rejection_reason = $2, reviewed_at = NOW() WHERE id = $1`,
        [post.id, rejectionReason],
      );

      const postAuditLabel = getPostAuditLabel({
        title: typeof post.title === "string" ? post.title : null,
        id: post.id,
      });
      const isRecipe = post.post_type === "recipe";

      await logAdminAction(
        {
          adminId,
          module: isRecipe ? "recipes" : "moderation",
          action: isRecipe ? "auto_reject_recipe" : "auto_reject_post",
          entityType: isRecipe ? "recipe_submission" : "post",
          entityId: post.id,
          description: `${isRecipe ? "Recipe" : "Standard post"} ${postAuditLabel} auto-rejected after banned-word detection.`,
          metadata: {
            postId: String(post.id),
            postType: post.post_type,
            title: post.title ?? null,
            previousStatus: post.status,
            nextStatus: "REJECTED",
            matchedWord: matchedWord.word,
            rejectionReason,
          },
          ...getAuditRequestDetails(req),
        },
        client,
      );

      rejected.push({
        id: String(post.id),
        type: post.post_type,
        title: typeof post.title === "string" ? post.title : null,
        matchedWord: matchedWord.word,
      });
    }

    if (rejected.length > 0) {
      await logAdminAction(
        {
          adminId,
          module: "moderation",
          action: "auto_reject_posts",
          entityType: "post",
          entityId: null,
          description: `Auto-rejected ${rejected.length} pending post${rejected.length === 1 ? "" : "s"} after banned-word detection.`,
          metadata: {
            requestedType: requestedType || "all",
            rejected,
            skipped,
          },
          ...getAuditRequestDetails(req),
        },
        client,
      );
    }

    await client.query("COMMIT");
    res.status(200).json({
      rejected: rejected.length,
      skipped,
    });
  } catch (error: any) {
    await client.query("ROLLBACK");
    console.error("[ERROR]: Auto-reject failed:", error);
    res.status(500).json({ message: error.message || "Auto-reject failed" });
  } finally {
    client.release();
  }
});

// PATCH: Accept, reject, or request revision for a pending post
router.patch("/:id/status", verifyToken, moderationAccess, async (req: Request, res: Response) => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const adminId = (req as any).user?.id ?? null;
  const {
    newStatus: legacyStatus,
    status: bodyStatus,
    type,
    rejection_reason,
    revision_notes,
  } = req.body;

  const newStatus = (bodyStatus || legacyStatus)?.toUpperCase();

  if (!["APPROVED", "REJECTED", "REVISION"].includes(newStatus)) {
    return res.status(400).json({ message: "Invalid status" });
  }

  if (!["standard", "recipe"].includes(type)) {
    return res.status(400).json({ message: "Invalid post type" });
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const postColumns = await getTableColumns("posts");
    const activePostFilter = getActivePostSql(postColumns);
    const activePostWhere = activePostFilter ? `AND ${activePostFilter}` : "";

    const { rows } = await client.query(
      `SELECT *
       FROM posts
       WHERE id = $1
         AND post_type = $2
         AND UPPER(status::text) IN ('PENDING', 'UNDER_REVIEW')
         ${activePostWhere}
       FOR UPDATE`,
      [id, type],
    );

    const post = rows[0];
    if (!post) throw new Error("Post not found or already reviewed");

    if (newStatus === "APPROVED") {
      await approvePendingPost(client, post);
    } else if (newStatus === "REJECTED") {
      await client.query(
        `UPDATE posts SET status = 'REJECTED', rejection_reason = $2, reviewed_at = NOW() WHERE id = $1`,
        [id, rejection_reason ?? null],
      );
    } else if (newStatus === "REVISION") {
      await client.query(
        `UPDATE posts SET status = 'REVISION', admin_remarks = $2, reviewed_at = NOW() WHERE id = $1`,
        [id, revision_notes ?? null],
      );
    }

    const moduleName = type === "recipe" ? "recipes" : "moderation";
    const actionName =
      newStatus === "APPROVED"
        ? "approve_post"
        : newStatus === "REJECTED"
          ? "reject_post"
          : "request_revision";
    const postAuditLabel = getPostAuditLabel({
      title: typeof post.title === "string" ? post.title : null,
      id,
    });

    await logAdminAction(
      {
        adminId,
        module: moduleName,
        action: actionName,
        entityType: type === "recipe" ? "recipe_submission" : "post",
        entityId: id,
        description: `${type === "recipe" ? "Recipe" : "Post"} ${postAuditLabel} marked as ${newStatus}.`,
        metadata: {
          postId: id,
          postType: type,
          title: post.title,
          previousStatus: post.status,
          nextStatus: newStatus,
          rejectionReason: rejection_reason ?? null,
          revisionNotes: revision_notes ?? null,
        },
        ...getAuditRequestDetails(req),
      },
      client,
    );

    await client.query("COMMIT");
    res.status(200).json({ id, type, status: newStatus });
  } catch (error: any) {
    await client.query("ROLLBACK");
    console.error("[ERROR]: Moderation failed:", error);
    res.status(500).json({ message: error.message || "Update failed" });
  } finally {
    client.release();
  }
});

export default router;
