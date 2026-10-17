import { Router, Request, Response } from "express";
import pool from "../db/neon";
import { verifyToken } from "../middleware/verifyToken";
import { requireRole } from "../middleware/requireRole";
import { getAuditRequestDetails, logAdminAction } from "../audit/logAdminAction";
import { enqueueRecipeVectorSync } from "../services/recipeVectorQueue";
import { getRecipeDatasetAnalytics } from "../services/recipeDatasetAnalytics";
import {
  getRecipeMetadataReview,
  parseRecipeMetadataReviewFilters,
} from "../services/recipeMetadataReview";
import {
  getOptionalAllowedValue,
  normalizeString,
  parseBoundedInt,
  quoteIdentifier,
} from "../security";

const router = Router();
const recipeManagementAccess = requireRole(["super_admin", "admin"]);

const RECIPE_FIELDS = [
  "title",
  "cuisine",
  "region",
  "ingredients",
  "instructions",
  "cooking_time",
  "servings",
  "allergens",
  "dietary_tags",
  "meal_type",
  "course_type",
  "food_category",
  "source",
  "food_image",
  "reviewed_at",
  "rejection_reason",
  "recipe_no",
  "ner",
  "user_post_id",
  "status",
  "substitution",
  "substitutions",
] as const;

type RecipeField = (typeof RECIPE_FIELDS)[number];

const ADMIN_MANAGED_RECIPE_FIELDS = new Set<RecipeField>([
  "source",
  "status",
  "rejection_reason",
  "recipe_no",
  "user_post_id",
]);

const recipeStatusFilters = new Set(["active", "archived", "all"] as const);
const recipeIdRegex = /^[A-Za-z0-9_-]{1,100}$/;

const hasColumn = (columns: Set<string>, column: string) => columns.has(column);

const getTableColumns = async (tableName: string) => {
  const result = await pool.query(
    `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
    [tableName],
  );

  return new Set(result.rows.map((row) => row.column_name as string));
};

const toJsonStringOrNull = (value: unknown) => {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  if (typeof value === "string") {
    return value.trim() ? value.trim() : null;
  }

  return JSON.stringify(value);
};

const toInstructionsArrayOrNull = (value: unknown) => {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  if (Array.isArray(value)) {
    return value.map((item) => String(item ?? "").trim()).filter(Boolean);
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;

    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.map((item) => String(item ?? "").trim()).filter(Boolean);
      }
    } catch {
      // Fallback to newline-separated text.
    }

    return trimmed
      .split(/\r?\n/)
      .map((item) => item.trim())
      .filter(Boolean);
  }

  return [String(value)];
};

const getRecipeTitle = (recipe: { title?: string | null; recipe_id?: string | number | null }) => {
  const title = recipe.title?.trim();
  return title ? `"${title}"` : `#${recipe.recipe_id ?? "unknown"}`;
};

const extractRecipePayload = (
  body: Record<string, unknown>,
  columns: Set<string>,
  allowedFields?: Set<RecipeField>,
) => {
  const payload: Partial<Record<RecipeField, unknown>> = {};

  for (const field of RECIPE_FIELDS) {
    if (allowedFields && !allowedFields.has(field)) {
      continue;
    }

    if (!hasColumn(columns, field) || !(field in body)) {
      continue;
    }

    const rawValue = body[field];

    if (
      field === "ingredients" ||
      field === "allergens" ||
      field === "dietary_tags" ||
      field === "meal_type" ||
      field === "course_type" ||
      field === "food_category" ||
      field === "substitution" ||
      field === "substitutions" ||
      field === "ner"
    ) {
      payload[field] = toJsonStringOrNull(rawValue);
      continue;
    }

    if (field === "instructions") {
      payload[field] = toInstructionsArrayOrNull(rawValue);
      continue;
    }

    if (
      field === "title" ||
      field === "cuisine" ||
      field === "region" ||
      field === "source" ||
      field === "status" ||
      field === "food_image" ||
      field === "rejection_reason" ||
      field === "user_post_id"
    ) {
      payload[field] = rawValue === null ? null : normalizeString(rawValue) || null;
      continue;
    }

    if (field === "recipe_no") {
      const numericValue = normalizeString(rawValue);
      payload[field] = numericValue ? Number(numericValue) : null;
      continue;
    }

    payload[field] = rawValue ?? null;
  }

  return payload;
};

const getRecipeSelect = (columns: Set<string>) => {
  const selectColumn = (column: string) =>
    hasColumn(columns, column)
      ? `r.${quoteIdentifier(column)} AS ${quoteIdentifier(column)}`
      : `NULL AS ${quoteIdentifier(column)}`;

  const statusExpression = hasColumn(columns, "status")
    ? `COALESCE(r.status::text, CASE WHEN ${hasColumn(columns, "archived_at") ? "r.archived_at IS NOT NULL" : "FALSE"} THEN 'archived' ELSE 'active' END) AS status`
    : `${hasColumn(columns, "archived_at") ? "CASE WHEN r.archived_at IS NOT NULL THEN 'archived' ELSE 'active' END" : "'active'"} AS status`;

  return `
    SELECT
      r.${quoteIdentifier("recipe_id")},
      ${selectColumn("title")},
      ${selectColumn("cuisine")},
      ${selectColumn("region")},
      ${selectColumn("ingredients")},
      ${selectColumn("instructions")},
      ${selectColumn("cooking_time")},
      ${selectColumn("servings")},
      ${selectColumn("allergens")},
      ${selectColumn("dietary_tags")},
      ${selectColumn("meal_type")},
      ${selectColumn("course_type")},
      ${selectColumn("food_category")},
      ${selectColumn("source")},
      ${selectColumn("food_image")},
      ${selectColumn("reviewed_at")},
      ${selectColumn("rejection_reason")},
      ${selectColumn("recipe_no")},
      ${selectColumn("ner")},
      ${selectColumn("user_post_id")},
      ${selectColumn("substitution")},
      ${selectColumn("substitutions")},
      ${selectColumn("created_at")},
      ${selectColumn("updated_at")},
      ${selectColumn("archived_at")},
      ${selectColumn("archived_by")},
      ${statusExpression}
    FROM recipes r
  `;
};

const getRecipeSortExpression = (columns: Set<string>) =>
  hasColumn(columns, "updated_at")
    ? "COALESCE(r.updated_at, r.created_at) DESC NULLS LAST, r.recipe_id DESC"
    : "r.created_at DESC NULLS LAST, r.recipe_id DESC";

router.get("/dataset/analytics", verifyToken, recipeManagementAccess, async (_req: Request, res: Response) => {
  try {
    res.json(await getRecipeDatasetAnalytics());
  } catch (err) {
    console.error("Error loading recipe dataset analytics:", err);
    res.status(503).json({ message: "Recipe dataset analytics are unavailable. Verify the recipe import and vector-sync schemas are applied." });
  }
});

router.get("/metadata-review", verifyToken, recipeManagementAccess, async (req: Request, res: Response) => {
  let filters;
  try {
    filters = parseRecipeMetadataReviewFilters(req.query as Record<string, unknown>);
  } catch (err) {
    return res.status(400).json({ message: err instanceof Error ? err.message : "Invalid metadata review filters." });
  }

  try {
    return res.json(await getRecipeMetadataReview(filters));
  } catch (err) {
    console.error("Error loading recipe metadata review:", err);
    return res.status(503).json({ message: "Recipe metadata review is unavailable. Verify the recipe import schema is applied." });
  }
});

router.get("/", verifyToken, recipeManagementAccess, async (req: Request, res: Response) => {
  try {
    const columns = await getTableColumns("recipes");
    const page = parseBoundedInt(req.query.page, 1, 1, 10_000);
    const limit = parseBoundedInt(req.query.limit, 10, 1, 100);
    const offset = (page - 1) * limit;
    const search = normalizeString(req.query.search);
    const cuisine = normalizeString(req.query.cuisine);
    const source = normalizeString(req.query.source);
    const requestedStatusFilter = getOptionalAllowedValue(req.query.status, recipeStatusFilters);

    if (requestedStatusFilter === null) {
      return res.status(400).json({ message: "Invalid status filter" });
    }

    const statusFilter = requestedStatusFilter || "active";

    const params: any[] = [];
    const conditions: string[] = [];

    if (hasColumn(columns, "archived_at")) {
      if (statusFilter === "archived") {
        conditions.push("r.archived_at IS NOT NULL");
      } else if (statusFilter !== "all") {
        conditions.push("r.archived_at IS NULL");
      }
    }

    if (search) {
      params.push(`%${search}%`);
      const searchParam = `$${params.length}`;
      conditions.push(`(
        COALESCE(r.title, '') ILIKE ${searchParam}
        OR COALESCE(r.cuisine, '') ILIKE ${searchParam}
        OR COALESCE(r.region, '') ILIKE ${searchParam}
        OR COALESCE(r.source, '') ILIKE ${searchParam}
        OR r.recipe_id::text ILIKE ${searchParam}
      )`);
    }

    if (cuisine && hasColumn(columns, "cuisine")) {
      params.push(`%${cuisine}%`);
      conditions.push(`COALESCE(r.cuisine, '') ILIKE $${params.length}`);
    }

    if (source && hasColumn(columns, "source")) {
      params.push(`%${source}%`);
      conditions.push(`COALESCE(r.source, '') ILIKE $${params.length}`);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const baseSelect = getRecipeSelect(columns);

    const [listResult, countResult, summaryResult] = await Promise.all([
      pool.query(
        `
          ${baseSelect}
          ${whereClause}
          ORDER BY ${getRecipeSortExpression(columns)}
          LIMIT $${params.length + 1}
          OFFSET $${params.length + 2}
        `,
        [...params, limit, offset],
      ),
      pool.query(
        `SELECT COUNT(*)::int AS total FROM recipes r ${whereClause}`,
        params,
      ),
      pool.query(
        `
          SELECT
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE ${hasColumn(columns, "archived_at") ? "archived_at IS NULL" : "TRUE"})::int AS active,
            COUNT(*) FILTER (WHERE ${hasColumn(columns, "archived_at") ? "archived_at IS NOT NULL" : "FALSE"})::int AS archived
          FROM recipes
        `,
      ),
    ]);

    const total = countResult.rows[0]?.total ?? 0;

    res.json({
      recipes: listResult.rows,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      summary: summaryResult.rows[0] || { total: 0, active: 0, archived: 0 },
    });
  } catch (err) {
    console.error("Error fetching recipes:", err);
    res.status(500).json({ message: "Server error" });
  }
});

router.get("/:recipeId", verifyToken, recipeManagementAccess, async (req: Request, res: Response) => {
  const recipeId = Array.isArray(req.params.recipeId)
    ? req.params.recipeId[0]
    : req.params.recipeId;

  if (!recipeIdRegex.test(recipeId)) {
    return res.status(400).json({ message: "Invalid recipeId" });
  }

  try {
    const columns = await getTableColumns("recipes");
    const result = await pool.query(
      `
        ${getRecipeSelect(columns)}
        WHERE r.recipe_id::text = $1
        LIMIT 1
      `,
      [recipeId],
    );

    if (!result.rows[0]) {
      return res.status(404).json({ message: "Recipe not found" });
    }

    res.json({ recipe: result.rows[0] });
  } catch (err) {
    console.error("Error fetching recipe details:", err);
    res.status(500).json({ message: "Server error" });
  }
});

router.post("/", verifyToken, recipeManagementAccess, async (req: Request, res: Response) => {
  const adminId = (req as any).user?.id ?? null;
  const title = normalizeString(req.body.title);

  if (!title) {
    return res.status(400).json({ message: "Recipe title is required" });
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const columns = await getTableColumns("recipes");
    const payload = extractRecipePayload(req.body, columns);

    if (hasColumn(columns, "title")) {
      payload.title = title;
    }

    if (hasColumn(columns, "source") && !payload.source) {
      payload.source = "admin_dashboard";
    }

    const insertFields = Object.entries(payload).filter(([, value]) => value !== undefined);

    if (hasColumn(columns, "archived_at")) {
      insertFields.push(["archived_at", null]);
    }

    if (hasColumn(columns, "archived_by")) {
      insertFields.push(["archived_by", null]);
    }

    if (hasColumn(columns, "updated_at")) {
      insertFields.push(["updated_at", { raw: "NOW()" }]);
    }

    const fieldNames: string[] = [];
    const placeholders: string[] = [];
    const values: any[] = [];

    for (const [field, value] of insertFields) {
      fieldNames.push(quoteIdentifier(field));
      if (value && typeof value === "object" && "raw" in value) {
        placeholders.push(String((value as { raw: string }).raw));
      } else {
        values.push(value);
        placeholders.push(`$${values.length}`);
      }
    }

    const result = await client.query(
      `
        INSERT INTO recipes (${fieldNames.join(", ")})
        VALUES (${placeholders.join(", ")})
        RETURNING recipe_id, title
      `,
      values,
    );

    const createdRecipe = result.rows[0];

    await logAdminAction(
      {
        adminId,
        module: "recipes",
        action: "create_recipe",
        entityType: "recipe",
        entityId: createdRecipe.recipe_id,
        description: `Created recipe ${getRecipeTitle(createdRecipe)}.`,
        metadata: {
          recipeId: createdRecipe.recipe_id,
          title: createdRecipe.title,
        },
        ...getAuditRequestDetails(req),
      },
      client,
    );
    await enqueueRecipeVectorSync(client, createdRecipe.recipe_id);

    await client.query("COMMIT");
    res.status(201).json({ recipe: createdRecipe });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Error creating recipe:", err);
    res.status(500).json({ message: "Server error" });
  } finally {
    client.release();
  }
});

router.patch("/:recipeId", verifyToken, recipeManagementAccess, async (req: Request, res: Response) => {
  const adminId = (req as any).user?.id ?? null;
  const recipeId = Array.isArray(req.params.recipeId)
    ? req.params.recipeId[0]
    : req.params.recipeId;

  if (!recipeIdRegex.test(recipeId)) {
    return res.status(400).json({ message: "Invalid recipeId" });
  }
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const columns = await getTableColumns("recipes");
    const existingResult = await client.query(
      `SELECT recipe_id, title FROM recipes WHERE recipe_id::text = $1 FOR UPDATE`,
      [recipeId],
    );

    const existingRecipe = existingResult.rows[0];

    if (!existingRecipe) {
      await client.query("ROLLBACK");
      return res.status(404).json({ message: "Recipe not found" });
    }

    const payload = extractRecipePayload(
      req.body,
      columns,
      ADMIN_MANAGED_RECIPE_FIELDS,
    );
    const updates = Object.entries(payload).filter(([, value]) => value !== undefined);

    if (hasColumn(columns, "updated_at")) {
      updates.push(["updated_at", { raw: "NOW()" }]);
    }

    if (updates.length === 0) {
      await client.query("ROLLBACK");
      return res.status(400).json({ message: "No valid recipe fields to update" });
    }

    const values: any[] = [];
    const setClauses = updates.map(([field, value]) => {
      if (value && typeof value === "object" && "raw" in value) {
        return `${quoteIdentifier(field)} = ${(value as { raw: string }).raw}`;
      }

      values.push(value);
      return `${quoteIdentifier(field)} = $${values.length}`;
    });

    values.push(recipeId);

    const updatedResult = await client.query(
      `
        UPDATE recipes
        SET ${setClauses.join(", ")}
        WHERE recipe_id::text = $${values.length}
        RETURNING recipe_id, title
      `,
      values,
    );

    const updatedRecipe = updatedResult.rows[0];

    await logAdminAction(
      {
        adminId,
        module: "recipes",
        action: "update_recipe",
        entityType: "recipe",
        entityId: updatedRecipe.recipe_id,
        description: `Updated recipe ${getRecipeTitle(updatedRecipe)}.`,
        metadata: {
          recipeId: updatedRecipe.recipe_id,
          title: updatedRecipe.title,
          updatedFields: updates
            .map(([field]) => field)
            .filter((field) => field !== "updated_at"),
        },
        ...getAuditRequestDetails(req),
      },
      client,
    );
    await enqueueRecipeVectorSync(client, updatedRecipe.recipe_id);

    await client.query("COMMIT");
    res.json({ recipe: updatedRecipe });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Error updating recipe:", err);
    res.status(500).json({ message: "Server error" });
  } finally {
    client.release();
  }
});

router.patch("/:recipeId/archive", verifyToken, recipeManagementAccess, async (req: Request, res: Response) => {
  const adminId = (req as any).user?.id ?? null;
  const recipeId = Array.isArray(req.params.recipeId)
    ? req.params.recipeId[0]
    : req.params.recipeId;

  if (!recipeIdRegex.test(recipeId)) {
    return res.status(400).json({ message: "Invalid recipeId" });
  }
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const columns = await getTableColumns("recipes");
    const existingResult = await client.query(
      `SELECT recipe_id, title, ${hasColumn(columns, "archived_at") ? "archived_at" : "NULL AS archived_at"} FROM recipes WHERE recipe_id::text = $1 FOR UPDATE`,
      [recipeId],
    );

    const existingRecipe = existingResult.rows[0];

    if (!existingRecipe) {
      await client.query("ROLLBACK");
      return res.status(404).json({ message: "Recipe not found" });
    }

    if (existingRecipe.archived_at) {
      await client.query("ROLLBACK");
      return res.status(409).json({ message: "Recipe is already archived" });
    }

    const setClauses: string[] = [];
    const values: any[] = [];

    if (hasColumn(columns, "archived_at")) {
      setClauses.push("archived_at = NOW()");
    }

    if (hasColumn(columns, "archived_by")) {
      values.push(adminId);
      setClauses.push(`archived_by = $${values.length}`);
    }

    if (hasColumn(columns, "updated_at")) {
      setClauses.push("updated_at = NOW()");
    }

    if (setClauses.length === 0) {
      await client.query("ROLLBACK");
      return res.status(500).json({ message: "Recipe archive fields are not available" });
    }

    values.push(recipeId);

    await client.query(
      `
        UPDATE recipes
        SET ${setClauses.join(", ")}
        WHERE recipe_id::text = $${values.length}
      `,
      values,
    );

    await logAdminAction(
      {
        adminId,
        module: "recipes",
        action: "archive_recipe",
        entityType: "recipe",
        entityId: existingRecipe.recipe_id,
        description: `Archived recipe ${getRecipeTitle(existingRecipe)}.`,
        metadata: {
          recipeId: existingRecipe.recipe_id,
          title: existingRecipe.title,
        },
        ...getAuditRequestDetails(req),
      },
      client,
    );
    await enqueueRecipeVectorSync(client, existingRecipe.recipe_id);

    await client.query("COMMIT");
    res.json({ success: true });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Error archiving recipe:", err);
    res.status(500).json({ message: "Server error" });
  } finally {
    client.release();
  }
});

export default router;
