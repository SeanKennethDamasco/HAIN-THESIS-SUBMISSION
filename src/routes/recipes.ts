import { Router, Request, Response } from "express";
import pool from "../db/neon";
import { verifyToken } from "../middleware/verifyToken";
import { requireRole } from "../middleware/requireRole";
import { getAuditRequestDetails, logAdminAction } from "../audit/logAdminAction";
import { enqueueRecipeVectorSync } from "../services/recipeVectorQueue";
import { getRecipeDatasetAnalytics } from "../services/recipeDatasetAnalytics";
import { describeRecipeTaxonomy } from "../services/recipeTaxonomyDescriptor";
import {
  getRecipeMetadataReview,
  parseRecipeMetadataReviewFilters,
} from "../services/recipeMetadataReview";
import { createRecipeAiMetadataSuggestion, createRecipeMetadataSuggestion, createRecipeMissingMetadataSuggestion, reviewRecipeMetadataSuggestion, validateMetadataSuggestion } from "../services/recipeMetadataSuggestions";
import { generateRecipeMetadataSuggestions, isMetadataAiEnabled, MistralGenerationError } from "../services/mistralMetadataGenerator";
import { suggestRecipeMetadataFromRules } from "../services/recipeRuleBasedMetadata";
import { normalizeRecipeWithMistralAgent } from "../services/mistralRecipeNormalizer";
import { CONTENT_FIELDS, createRecipeContentNormalization, isNormalizableRecipe, reviewRecipeContentNormalization, storeNormalizationMetadata } from "../services/recipeContentNormalizations";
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
const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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

// Read-only taxonomy descriptor used by the admin policy and taxonomy panels.
router.get("/taxonomy", verifyToken, recipeManagementAccess, (_req: Request, res: Response) => {
  res.json(describeRecipeTaxonomy());
});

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

router.post("/:recipeId/metadata-suggestions", verifyToken, recipeManagementAccess, async (req: Request, res: Response) => {
  const recipeId = req.params.recipeId as string;
  if (!uuidRegex.test(recipeId)) return res.status(400).json({ message: "Invalid recipeId" });
  let suggestions;
  try { suggestions = validateMetadataSuggestion(req.body?.suggestions); }
  catch (err) { return res.status(400).json({ message: err instanceof Error ? err.message : "Invalid metadata suggestions." }); }
  const source = typeof req.body?.source === "string" ? req.body.source.trim() : "manual";
  if (!/^(manual|ai_assisted|imported)$/.test(source)) return res.status(400).json({ message: "Invalid suggestion source." });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const suggestion = await createRecipeMetadataSuggestion(client, recipeId, (req as any).user.id, source, suggestions);
    if (!suggestion) { await client.query("ROLLBACK"); return res.status(404).json({ message: "Recipe not found" }); }
    await logAdminAction({ adminId: (req as any).user.id, module: "recipes", action: "submit_metadata_suggestion", entityType: "recipe", entityId: recipeId, description: "Submitted recipe metadata suggestions.", metadata: { suggestionId: suggestion.suggestion_id, fields: Object.keys(suggestions), source }, ...getAuditRequestDetails(req) }, client);
    await client.query("COMMIT");
    return res.status(201).json({ suggestion });
  } catch (err) { await client.query("ROLLBACK"); console.error("Error submitting recipe metadata suggestion:", err); return res.status(500).json({ message: "Unable to submit metadata suggestion." }); }
  finally { client.release(); }
});

router.post("/:recipeId/metadata-suggestions/generate", verifyToken, recipeManagementAccess, async (req: Request, res: Response) => {
  const recipeId = req.params.recipeId as string;
  if (!uuidRegex.test(recipeId)) return res.status(400).json({ message: "Invalid recipeId" });
  if (!isMetadataAiEnabled()) return res.status(503).json({ message: "AI metadata generation is disabled." });
  try {
    const recipeResult = await pool.query(`SELECT recipe_id, title, ingredients, instructions, cuisine, region, dietary_tags, meal_type, food_category, allergens FROM recipes WHERE recipe_id = $1`, [recipeId]);
    const recipe = recipeResult.rows[0];
    if (!recipe) return res.status(404).json({ message: "Recipe not found" });
    const generated = await generateRecipeMetadataSuggestions(recipe);
    if (!Object.keys(generated.suggestions).length) return res.status(409).json({ message: "No missing metadata fields were eligible for suggestions." });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await createRecipeAiMetadataSuggestion(client, recipeId, (req as any).user.id, generated.suggestions, generated.evidence);
      if (result.kind !== "created") {
        await client.query("ROLLBACK");
        if (result.kind === "not_found") return res.status(404).json({ message: "Recipe not found" });
        return res.status(409).json({ message: "The eligible metadata was filled while suggestions were being generated. No suggestion was stored." });
      }
      await logAdminAction({ adminId: (req as any).user.id, module: "recipes", action: "generate_metadata_suggestion", entityType: "recipe", entityId: recipeId, description: "Generated recipe metadata suggestions for human review.", metadata: { suggestionId: result.suggestion.suggestion_id, fields: Object.keys(generated.suggestions), model: process.env.MISTRAL_MODEL || "mistral-small-latest" }, ...getAuditRequestDetails(req) }, client);
      await client.query("COMMIT");
      return res.status(201).json({ suggestion: result.suggestion });
    } catch (err) { await client.query("ROLLBACK"); throw err; }
    finally { client.release(); }
  } catch (err) {
    if (err instanceof MistralGenerationError) {
      const statuses = { disabled: 503, not_configured: 503, timeout: 504, rate_limited: 429, upstream: 502, invalid_response: 502 } as const;
      const status = statuses[err.kind];
      return res.status(status).json({ message: err.kind === "disabled" ? "AI metadata generation is disabled." : err.kind === "not_configured" ? "AI metadata suggestions are not configured." : err.kind === "timeout" ? "The AI suggestion request timed out. Try again." : err.kind === "rate_limited" ? "The AI service is rate limited. Try again shortly." : "The AI service could not return valid metadata suggestions." });
    }
    console.error("Error generating recipe metadata suggestions.");
    return res.status(500).json({ message: "Unable to generate metadata suggestions." });
  }
});

router.post("/:recipeId/metadata-suggestions/generate-rule-based", verifyToken, recipeManagementAccess, async (req: Request, res: Response) => {
  const recipeId = req.params.recipeId as string;
  if (!uuidRegex.test(recipeId)) return res.status(400).json({ message: "Invalid recipeId" });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const recipeResult = await client.query(`SELECT recipe_id, title, ingredients, instructions, cuisine, region, dietary_tags, meal_type, food_category, course_type, allergens, allergen_status,
        (SELECT external_metadata FROM recipe_import_sources WHERE recipe_id = recipes.recipe_id AND provider = 'themealdb' ORDER BY imported_at DESC LIMIT 1) AS source_metadata
      FROM recipes WHERE recipe_id = $1 FOR UPDATE`, [recipeId]);
    const recipe = recipeResult.rows[0];
    if (!recipe) { await client.query("ROLLBACK"); return res.status(404).json({ message: "Recipe not found" }); }
    const sourceMetadata = recipe.source_metadata && typeof recipe.source_metadata === "object" ? recipe.source_metadata : {};
    const generated = suggestRecipeMetadataFromRules({
      ...recipe,
      sourceArea: sourceMetadata.area,
      sourceCategory: sourceMetadata.category,
      sourceTags: sourceMetadata.tags,
    });
    if (!Object.keys(generated.suggestions).length) {
      await client.query("ROLLBACK");
      return res.json({ suggestion: null, message: "No metadata suggestions were supported by clear local evidence." });
    }
    const stored = await createRecipeMissingMetadataSuggestion(client, recipeId, (req as any).user.id, "rule_based", generated.suggestions, generated.evidence);
    if (stored.kind === "already_pending") {
      await client.query("COMMIT");
      return res.status(200).json({ suggestion: stored.suggestion, reused: true });
    }
    if (stored.kind !== "created") {
      await client.query("ROLLBACK");
      if (stored.kind === "not_found") return res.status(404).json({ message: "Recipe not found" });
      return res.status(409).json({ message: "Recipe metadata changed while suggestions were being generated." });
    }
    await logAdminAction({ adminId: (req as any).user.id, module: "recipes", action: "generate_rule_based_metadata_suggestion", entityType: "recipe", entityId: recipeId, description: "Generated local rule-based metadata suggestions for human review.", metadata: { suggestionId: stored.suggestion.suggestion_id, fields: Object.keys(generated.suggestions) }, ...getAuditRequestDetails(req) }, client);
    await client.query("COMMIT");
    return res.status(201).json({ suggestion: stored.suggestion });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Error generating rule-based metadata suggestions:", err);
    return res.status(500).json({ message: "Unable to generate rule-based metadata suggestions." });
  } finally { client.release(); }
});

const mistralErrorResponse = (err: MistralGenerationError) => {
  const statuses = { disabled: 503, not_configured: 503, timeout: 504, rate_limited: 429, upstream: 502, invalid_response: 502 } as const;
  const messages = {
    disabled: "AI recipe normalization is disabled.",
    not_configured: "AI recipe normalization is not configured. Set MISTRAL_API_KEY and MISTRAL_NORMALIZER_AGENT_ID.",
    timeout: "The AI agent request timed out. Try again.",
    rate_limited: "The AI service is rate limited. Try again shortly.",
    upstream: "The AI agent could not be reached.",
    invalid_response: "The AI agent returned an invalid normalization. Try again.",
  } as const;
  return { status: statuses[err.kind], message: messages[err.kind] };
};

router.post("/:recipeId/normalizations/generate", verifyToken, recipeManagementAccess, async (req: Request, res: Response) => {
  const recipeId = req.params.recipeId as string;
  if (!uuidRegex.test(recipeId)) return res.status(400).json({ message: "Invalid recipeId" });
  if (!isMetadataAiEnabled()) return res.status(503).json({ message: "AI recipe normalization is disabled." });
  const contentColumns = CONTENT_FIELDS.map((field) => `"${field}"`).join(", ");
  try {
    const recipeResult = await pool.query(
      `SELECT recipe_id, title, source, user_post_id, ${contentColumns}, cuisine, region, dietary_tags, meal_type, course_type, food_category, allergens
         FROM recipes WHERE recipe_id = $1`, [recipeId]);
    const recipe = recipeResult.rows[0];
    if (!recipe) return res.status(404).json({ message: "Recipe not found" });
    if (!isNormalizableRecipe(recipe)) return res.status(403).json({ message: "Only official recipes can be normalized. User-authored content stays read-only." });
    const pending = await pool.query(`SELECT normalization_id FROM recipe_content_normalizations WHERE recipe_id = $1 AND status = 'pending' LIMIT 1`, [recipeId]);
    if (pending.rows[0]) return res.status(409).json({ message: "This recipe already has a pending AI normalization. Approve or reject it first." });

    const generated = await normalizeRecipeWithMistralAgent(recipe);
    const original = Object.fromEntries(CONTENT_FIELDS.map((field) => [field, recipe[field] ?? null]));
    const contentChanged = CONTENT_FIELDS.some((field) => JSON.stringify(generated.proposed[field] ?? null) !== JSON.stringify(original[field]));
    if (!contentChanged && !Object.keys(generated.metadata).length) {
      return res.json({ normalization: null, message: "The AI agent found nothing to normalize or fill for this recipe." });
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const locked = await client.query(`SELECT ${contentColumns} FROM recipes WHERE recipe_id = $1 FOR UPDATE`, [recipeId]);
      if (!locked.rows[0]) { await client.query("ROLLBACK"); return res.status(404).json({ message: "Recipe not found" }); }
      if (CONTENT_FIELDS.some((field) => JSON.stringify(locked.rows[0][field] ?? null) !== JSON.stringify(original[field]))) {
        await client.query("ROLLBACK");
        return res.status(409).json({ message: "The recipe changed while the AI agent was working. Try again." });
      }
      const hasDietaryTags = Array.isArray(recipe.dietary_tags) && recipe.dietary_tags.length > 0;
      const stored = await storeNormalizationMetadata(client, recipeId, (req as any).user.id, generated.metadata, generated.metadataEvidence, hasDietaryTags ? ["dietary_tags"] : []);
      if (!contentChanged && !stored.metadataSuggestionId && !stored.allergenSuggestionId) {
        await client.query("ROLLBACK");
        return res.json({ normalization: null, message: "The AI agent found nothing to normalize or fill for this recipe." });
      }
      const normalization = await createRecipeContentNormalization(client, {
        recipeId, actorId: (req as any).user.id, agentId: process.env.MISTRAL_NORMALIZER_AGENT_ID as string,
        original, proposed: generated.proposed, changes: generated.changes, warnings: generated.warnings,
        metadataSuggestionId: stored.metadataSuggestionId, allergenSuggestionId: stored.allergenSuggestionId,
      });
      await logAdminAction({ adminId: (req as any).user.id, module: "recipes", action: "generate_ai_recipe_normalization", entityType: "recipe", entityId: recipeId, description: "Generated an AI recipe normalization for human review.", metadata: { normalizationId: normalization.normalization_id, metadataSuggestionId: stored.metadataSuggestionId, allergenSuggestionId: stored.allergenSuggestionId, supersededSuggestions: stored.superseded, metadataFields: Object.keys(generated.metadata), warnings: generated.warnings.length }, ...getAuditRequestDetails(req) }, client);
      await client.query("COMMIT");
      return res.status(201).json({ normalization, warnings: generated.warnings });
    } catch (err) {
      await client.query("ROLLBACK");
      if ((err as { code?: string })?.code === "23505") return res.status(409).json({ message: "This recipe already has a pending AI normalization." });
      throw err;
    } finally { client.release(); }
  } catch (err) {
    if (err instanceof MistralGenerationError) {
      const { status, message } = mistralErrorResponse(err);
      return res.status(status).json({ message });
    }
    console.error("Error generating AI recipe normalization:", err);
    return res.status(500).json({ message: "Unable to generate an AI recipe normalization. Verify the content normalization migration is applied." });
  }
});

router.get("/:recipeId/normalizations", verifyToken, recipeManagementAccess, async (req: Request, res: Response) => {
  const recipeId = req.params.recipeId as string;
  if (!uuidRegex.test(recipeId)) return res.status(400).json({ message: "Invalid recipeId" });
  try {
    const result = await pool.query(
      `SELECT n.*,
              m.suggestions AS metadata_suggestions, m.expected_values AS metadata_expected_values, m.evidence AS metadata_evidence, m.status AS metadata_status,
              a.suggestions AS allergen_suggestions, a.evidence AS allergen_evidence, a.status AS allergen_status
         FROM recipe_content_normalizations n
         LEFT JOIN recipe_metadata_suggestions m ON m.suggestion_id = n.metadata_suggestion_id
         LEFT JOIN recipe_metadata_suggestions a ON a.suggestion_id = n.allergen_suggestion_id
        WHERE n.recipe_id = $1 ORDER BY n.created_at DESC LIMIT 20`, [recipeId]);
    return res.json({ normalizations: result.rows, enabled: isMetadataAiEnabled() && !!process.env.MISTRAL_NORMALIZER_AGENT_ID?.trim() });
  } catch (err) { console.error("Error loading AI recipe normalizations:", err); return res.status(503).json({ message: "AI recipe normalizations are unavailable. Verify the content normalization migration is applied." }); }
});

router.post("/normalizations/:normalizationId/:decision", verifyToken, recipeManagementAccess, async (req: Request, res: Response) => {
  const normalizationId = req.params.normalizationId as string;
  const decision = req.params.decision as string;
  if (!uuidRegex.test(normalizationId)) return res.status(400).json({ message: "Invalid normalizationId" });
  if (decision !== "approve" && decision !== "reject") return res.status(404).json({ message: "Review action not found." });
  const actor = (req as any).user;
  const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 1000) || null : null;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const outcome = await reviewRecipeContentNormalization(client, normalizationId, { id: actor.id, role: actor.role }, decision === "approve" ? "approved" : "rejected", note);
    if (outcome.kind === "not_found") { await client.query("ROLLBACK"); return res.status(404).json({ message: "Normalization not found" }); }
    if (outcome.kind === "conflict") { await client.query("ROLLBACK"); return res.status(409).json({ message: `Normalization is already ${outcome.status}.` }); }
    if (outcome.kind === "stale") { await client.query("ROLLBACK"); return res.status(409).json({ message: "Recipe content changed since this normalization was generated. Reject it and generate a new one.", staleFields: outcome.fields }); }
    await logAdminAction({ adminId: actor.id, module: "recipes", action: `${decision}_ai_recipe_normalization`, entityType: "recipe", entityId: outcome.recipeId, description: `${decision === "approve" ? "Approved" : "Rejected"} AI recipe normalization for ${getRecipeTitle({ recipe_id: outcome.recipeId, title: outcome.title })}.`, metadata: { normalizationId, fields: outcome.fields, metadataFields: outcome.metadataFields, skippedMetadata: outcome.skippedMetadata, allergensPending: outcome.allergensPending, note }, ...getAuditRequestDetails(req) }, client);
    await client.query("COMMIT");
    return res.json({ success: true, status: decision === "approve" ? "approved" : "rejected", fields: outcome.fields, metadataFields: outcome.metadataFields, skippedMetadata: outcome.skippedMetadata, allergensPending: outcome.allergensPending });
  } catch (err) { await client.query("ROLLBACK"); console.error("Error reviewing AI recipe normalization:", err); return res.status(500).json({ message: "Unable to review AI recipe normalization." }); }
  finally { client.release(); }
});

router.get("/metadata-suggestions", verifyToken, recipeManagementAccess, async (req: Request, res: Response) => {
  const status = req.query.status === undefined ? "pending" : req.query.status;
  if (!['pending', 'approved', 'rejected', 'all'].includes(String(status))) return res.status(400).json({ message: "Invalid suggestion status." });
  try {
    const result = await pool.query(`SELECT s.*, r.title FROM recipe_metadata_suggestions s JOIN recipes r USING (recipe_id) ${status === "all" ? "" : "WHERE s.status = $1"} ORDER BY s.created_at DESC LIMIT 100`, status === "all" ? [] : [status]);
    return res.json({ suggestions: result.rows });
  } catch (err) { console.error("Error loading metadata suggestions:", err); return res.status(503).json({ message: "Metadata suggestions are unavailable. Verify the recipe metadata suggestion migration is applied." }); }
});

router.get("/metadata-suggestions/:suggestionId/history", verifyToken, recipeManagementAccess, async (req: Request, res: Response) => {
  if (!uuidRegex.test(req.params.suggestionId as string)) return res.status(400).json({ message: "Invalid suggestionId" });
  try {
    const result = await pool.query("SELECT * FROM recipe_metadata_suggestion_history WHERE suggestion_id = $1 ORDER BY created_at, history_id", [req.params.suggestionId]);
    return res.json({ history: result.rows });
  } catch (err) { console.error("Error loading metadata suggestion history:", err); return res.status(503).json({ message: "Metadata suggestion history is unavailable." }); }
});

router.post("/metadata-suggestions/:suggestionId/:decision", verifyToken, recipeManagementAccess, async (req: Request, res: Response) => {
  const suggestionId = req.params.suggestionId as string;
  const decision = req.params.decision as string;
  if (!uuidRegex.test(suggestionId)) return res.status(400).json({ message: "Invalid suggestionId" });
  if (decision !== "approve" && decision !== "reject") return res.status(404).json({ message: "Review action not found." });
  const actor = (req as any).user;
  const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 1000) || null : null;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const suggestionFields = await client.query("SELECT suggestions FROM recipe_metadata_suggestions WHERE suggestion_id = $1", [suggestionId]);
    if (!suggestionFields.rows[0]) { await client.query("ROLLBACK"); return res.status(404).json({ message: "Suggestion not found" }); }
    const fields = Object.keys(validateMetadataSuggestion(suggestionFields.rows[0].suggestions));
    if (decision === "approve" && fields.includes("allergens") && actor.role !== "super_admin") {
      await client.query("ROLLBACK"); return res.status(403).json({ message: "Only a Super Admin can verify allergen metadata." });
    }
    const outcome = await reviewRecipeMetadataSuggestion(client, suggestionId, actor.id, decision === "approve" ? "approved" : "rejected", note);
    if (outcome.kind === "not_found") { await client.query("ROLLBACK"); return res.status(404).json({ message: "Suggestion not found" }); }
    if (outcome.kind === "conflict") { await client.query("ROLLBACK"); return res.status(409).json({ message: `Suggestion is already ${outcome.status}.` }); }
    if (outcome.kind === "stale") { await client.query("ROLLBACK"); return res.status(409).json({ message: "Recipe metadata changed since this suggestion was created.", staleFields: outcome.fields }); }
    await logAdminAction({ adminId: actor.id, module: "recipes", action: `${decision}_metadata_suggestion`, entityType: "recipe", entityId: outcome.recipeId, description: `${decision === "approve" ? "Approved" : "Rejected"} recipe metadata suggestion for ${getRecipeTitle({ recipe_id: outcome.recipeId, title: outcome.title })}.`, metadata: { suggestionId, fields: outcome.fields, note }, ...getAuditRequestDetails(req) }, client);
    await client.query("COMMIT");
    return res.json({ success: true, status: decision === "approve" ? "approved" : "rejected" });
  } catch (err) { await client.query("ROLLBACK"); console.error("Error reviewing metadata suggestion:", err); return res.status(500).json({ message: "Unable to review metadata suggestion." }); }
  finally { client.release(); }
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
