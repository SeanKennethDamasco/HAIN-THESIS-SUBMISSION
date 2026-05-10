import { Router, Request, Response } from "express";
import pool from "../db/neon";
import { verifyToken } from "../middleware/verifyToken";
import { getAuditRequestDetails, logAdminAction } from "../audit/logAdminAction";

const router = Router();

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

const getPostAuditLabel = (post: { title?: string | null; id?: string | number | null }) => {
  const trimmedTitle = post.title?.trim();
  return trimmedTitle ? `"${trimmedTitle}"` : `#${post.id ?? "unknown"}`;
};

// GET: Lightweight pending queue version for auto-refresh checks
router.get("/pending/version", verifyToken, async (_req: Request, res: Response) => {
  try {
    const result = await pool.query(`
      WITH pending AS (
        SELECT *
        FROM posts
        WHERE UPPER(status::text) = 'PENDING'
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
router.get("/pending", verifyToken, async (req: Request, res: Response) => {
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

    const conditions = ["UPPER(p.status::text) = 'PENDING'"];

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

    const [result, countsResult] = await Promise.all([
      pool.query(query, params),
      pool.query(`
        SELECT
          (SELECT COUNT(*)::int FROM posts WHERE UPPER(status::text) = 'PENDING' AND post_type = 'standard') AS standard,
          (SELECT COUNT(*)::int FROM posts WHERE UPPER(status::text) = 'PENDING' AND post_type = 'recipe') AS recipe,
          (SELECT COUNT(*)::int FROM posts WHERE UPPER(status::text) = 'PENDING') AS total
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

// PATCH: Accept, reject, or request revision for a pending post
router.patch("/:id/status", verifyToken, async (req: Request, res: Response) => {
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

    const { rows } = await client.query(
      `SELECT * FROM posts WHERE id = $1 AND post_type = $2 AND UPPER(status::text) = 'PENDING' FOR UPDATE`,
      [id, type],
    );

    const post = rows[0];
    if (!post) throw new Error("Post not found or already reviewed");

    if (newStatus === "APPROVED") {
      await client.query(
        `UPDATE posts SET status = 'APPROVED', reviewed_at = NOW() WHERE id = $1`,
        [id],
      );

      // Copy accepted recipe to the recipes dataset table
      if (type === "recipe") {
        await client.query(
          `INSERT INTO recipes (
            title, ingredients, instructions, food_image, source,
            cuisine, cooking_time, servings,
            meal_type, course_type, food_category,
            allergens, dietary_tags, substitution,
            user_post_id, created_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,NOW())`,
          [
            post.title,
            JSON.stringify(post.ingredients),
            JSON.stringify(post.instructions),
            post.image_url,
            "user_post",
            post.cuisine ?? null,
            post.cooking_time?.toString() ?? null,
            post.servings?.toString() ?? null,
            JSON.stringify(post.meal_type),
            JSON.stringify(post.course_type),
            JSON.stringify(post.food_category),
            JSON.stringify(post.allergens),
            JSON.stringify(post.dietary_tags),
            JSON.stringify(post.substitutions),
            post.id,
          ],
        );
      }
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
