import { Router, Request, Response } from "express";
import pool from "../db/neon";
import { verifyToken } from "../middleware/verifyToken";

const router = Router();

const hasColumn = (columns: Set<string>, column: string) => columns.has(column);

const columnOrNull = (
  columns: Set<string>,
  tableAlias: string,
  column: string,
  alias = column,
) => (hasColumn(columns, column) ? `${tableAlias}.${column}` : `NULL`) + ` AS ${alias}`;

const textColumnOrEmptyArray = (
  columns: Set<string>,
  tableAlias: string,
  column: string,
) =>
  hasColumn(columns, column)
    ? `${tableAlias}.${column}::text AS ${column}`
    : `'[]' AS ${column}`;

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

// GET: Tanging PENDING content lang mula sa staging table
router.get("/pending", verifyToken, async (req: Request, res: Response) => {
  try {
    const { type = "", search = "" } = req.query;
    const params: any[] = [];
    const requestedType = typeof type === "string" ? type : "";
    const searchTerm = typeof search === "string" ? search.trim() : "";

    if (requestedType && !["recipe", "standard"].includes(requestedType)) {
      return res.status(400).json({ message: "Invalid post type" });
    }

    const [postColumns, recipeColumns] = await Promise.all([
      getTableColumns("posts"),
      getTableColumns("recipes"),
    ]);
    const postAuthorColumn = hasColumn(postColumns, "user_id")
      ? "user_id"
      : hasColumn(postColumns, "author_id")
        ? "author_id"
        : null;
    const recipeAuthorColumn = hasColumn(recipeColumns, "user_id")
      ? "user_id"
      : hasColumn(recipeColumns, "author_id")
        ? "author_id"
        : null;
    const postAuthorJoin = postAuthorColumn
      ? `LEFT JOIN users pu ON pu.user_id = p.${postAuthorColumn}`
      : "LEFT JOIN users pu ON false";
    const recipeAuthorJoin = recipeAuthorColumn
      ? `LEFT JOIN users ru ON ru.user_id = r.${recipeAuthorColumn}`
      : "LEFT JOIN users ru ON false";

    const postConditions = ["UPPER(p.status::text) = 'PENDING'"];
    const recipeConditions = ["UPPER(r.status::text) = 'PENDING'"];

    if (requestedType === "standard") {
      postConditions.push("p.post_type = 'standard'");
      recipeConditions.push("false");
    } else if (requestedType === "recipe") {
      postConditions.push("false");
    }

    if (searchTerm) {
      params.push(`%${searchTerm}%`);
      const searchParam = `$${params.length}`;
      postConditions.push(`(
        p.title ILIKE ${searchParam}
        OR p.description ILIKE ${searchParam}
        OR pu.display_name ILIKE ${searchParam}
        OR pu.username ILIKE ${searchParam}
        OR pu.email ILIKE ${searchParam}
      )`);
      recipeConditions.push(`(
        r.title ILIKE ${searchParam}
        OR ${hasColumn(recipeColumns, "description") ? `r.description ILIKE ${searchParam}` : "false"}
        OR ru.display_name ILIKE ${searchParam}
        OR ru.username ILIKE ${searchParam}
        OR ru.email ILIKE ${searchParam}
      )`);
    }

    const query = `
      SELECT *
      FROM (
        SELECT
          p.id::text AS id,
          p.title,
          p.description,
          p.image_url,
          p.post_type,
          UPPER(p.status::text) AS status,
          'user' AS source,
          p.ingredients::text AS ingredients,
          p.instructions::text AS instructions,
          ${columnOrNull(postColumns, "p", "substitution", "substitution")},
          p.created_at::timestamptz AS created_at,
          json_build_object(
            'id', pu.user_id,
            'displayName', COALESCE(pu.display_name, pu.username, pu.email),
            'email', pu.email,
            'profileImageUrl', pu.profile_image_url
          ) AS author
        FROM posts p
        ${postAuthorJoin}
        WHERE ${postConditions.join(" AND ")}

        UNION ALL

        SELECT
          r.recipe_id::text AS id,
          r.title,
          ${columnOrNull(recipeColumns, "r", "description", "description")},
          ${
            hasColumn(recipeColumns, "image_url")
              ? "r.image_url"
              : hasColumn(recipeColumns, "food_image")
                ? "r.food_image"
                : "NULL"
          } AS image_url,
          'recipe' AS post_type,
          UPPER(r.status::text) AS status,
          ${
            hasColumn(recipeColumns, "source")
              ? "COALESCE(r.source, 'user')"
              : "'user'"
          } AS source,
          ${textColumnOrEmptyArray(recipeColumns, "r", "ingredients")},
          ${textColumnOrEmptyArray(recipeColumns, "r", "instructions")},
          ${columnOrNull(recipeColumns, "r", "substitution", "substitution")},
          r.created_at::timestamptz AS created_at,
          json_build_object(
            'id', ru.user_id,
            'displayName', COALESCE(ru.display_name, ru.username, ru.email),
            'email', ru.email,
            'profileImageUrl', ru.profile_image_url
          ) AS author
        FROM recipes r
        ${recipeAuthorJoin}
        WHERE ${recipeConditions.join(" AND ")}
      ) pending_posts
      ORDER BY created_at DESC
    `;

    const countsResult = await pool.query(`
      SELECT
        (
          SELECT COUNT(*)::int
          FROM posts
          WHERE UPPER(status::text) = 'PENDING'
            AND post_type = 'standard'
        ) AS standard,
        (
          SELECT (
            (SELECT COUNT(*) FROM posts WHERE UPPER(status::text) = 'PENDING' AND post_type = 'recipe')
            +
            (SELECT COUNT(*) FROM recipes WHERE UPPER(status::text) = 'PENDING')
          )::int
        ) AS recipe,
        (
          SELECT (
            (SELECT COUNT(*) FROM posts WHERE UPPER(status::text) = 'PENDING')
            +
            (SELECT COUNT(*) FROM recipes WHERE UPPER(status::text) = 'PENDING')
          )::int
        ) AS total
    `);

    const result = await pool.query(query, params);

    res.status(200).json({
      posts: result.rows,
      counts: countsResult.rows[0] || { standard: 0, recipe: 0, total: 0 },
    });
  } catch (error) {
    console.error("[DATABASE ERROR]:", error);
    res.status(500).json({ message: "Internal Server Error" });
  }
});

// PATCH: Update status and Transfer logic
router.patch("/:id/status", verifyToken, async (req: Request, res: Response) => {
  const { id } = req.params;
  const { newStatus: legacyStatus, status: bodyStatus, type } = req.body;
  const newStatus = bodyStatus || legacyStatus;

  if (!["APPROVED", "REJECTED"].includes(newStatus)) {
    return res.status(400).json({ message: "Invalid post status" });
  }

  if (!["standard", "recipe"].includes(type)) {
    return res.status(400).json({ message: "Invalid post type" });
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    let submissionResult;
    let sourceTable: "posts" | "recipes" = "posts";

    if (type === "recipe") {
      submissionResult = await client.query(
        `
        SELECT *
        FROM recipes
        WHERE recipe_id = $1
          AND UPPER(status::text) = 'PENDING'
        FOR UPDATE
      `,
        [id],
      );

      if (submissionResult.rowCount === 0) {
        submissionResult = await client.query(
          `
          SELECT *
          FROM posts
          WHERE id = $1
            AND post_type = 'recipe'
            AND UPPER(status::text) = 'PENDING'
          FOR UPDATE
        `,
          [id],
        );
      } else {
        sourceTable = "recipes";
      }
    } else {
      submissionResult = await client.query(
        `
        SELECT *
        FROM posts
        WHERE id = $1
          AND post_type = 'standard'
          AND UPPER(status::text) = 'PENDING'
        FOR UPDATE
      `,
        [id],
      );
    }

    const post = submissionResult.rows[0];

    if (!post) {
      throw new Error("Post not found");
    }

    if (newStatus === "APPROVED") {
      if (sourceTable === "recipes") {
        await client.query(
          `
          UPDATE recipes
          SET status = 'APPROVED'
          WHERE recipe_id = $1
            AND UPPER(status::text) = 'PENDING'
        `,
          [id],
        );
      } else if (type === "recipe") {
        await client.query(
          `
          INSERT INTO recipes (title, ingredients, instructions, food_image, source, created_at)
          VALUES ($1, $2, $3, $4, $5, NOW())
        `,
          [
            post.title,
            // SIGURADUHIN na naka-stringify kung sakaling magka-error sa insertion
            JSON.stringify(post.ingredients),
            JSON.stringify(post.instructions),
            post.image_url,
            "user",
          ],
        );
      }

      if (sourceTable === "posts") {
        await client.query(
          `
          UPDATE posts
          SET status = 'APPROVED'
          WHERE id = $1
            AND post_type = $2
            AND UPPER(status::text) = 'PENDING'
        `,
          [id, type],
        );
      }
    } else {
      await client.query(
        `
        INSERT INTO rejected_submissions (original_data)
        VALUES ($1::jsonb)
      `,
        [JSON.stringify(post)],
      );

      if (sourceTable === "recipes") {
        await client.query(
          `DELETE FROM recipes WHERE recipe_id = $1 AND UPPER(status::text) = 'PENDING'`,
          [id],
        );
      } else {
        await client.query(
          `DELETE FROM posts WHERE id = $1 AND post_type = $2 AND UPPER(status::text) = 'PENDING'`,
          [id, type],
        );
      }
    }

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
