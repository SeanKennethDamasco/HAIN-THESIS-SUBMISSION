import { PoolClient } from "pg";
import {
  CANONICAL_ALLERGENS, RECIPE_COURSE_TYPES, RECIPE_CUISINES, RECIPE_FOOD_CATEGORIES, RECIPE_REGIONS,
  RECIPE_MEAL_TYPES, RECOMMENDATION_DIETARY_TAGS,
} from "./recipeMetadataTaxonomy";

const allowedValues: Record<string, readonly string[] | null> = {
  cuisine: RECIPE_CUISINES, region: RECIPE_REGIONS,
  dietary_tags: RECOMMENDATION_DIETARY_TAGS,
  meal_type: RECIPE_MEAL_TYPES,
  food_category: RECIPE_FOOD_CATEGORIES,
  course_type: RECIPE_COURSE_TYPES,
  allergens: CANONICAL_ALLERGENS,
};
const arrayFields = new Set(["dietary_tags", "meal_type", "food_category", "course_type", "allergens"]);

export type MetadataSuggestion = Record<string, string | string[]>;
export type MetadataSuggestionEvidence = Record<string, { reasoning: string; evidence: string[] }>;

export const validateMetadataSuggestion = (value: unknown): MetadataSuggestion => {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("suggestions must be an object.");
  const entries = Object.entries(value as Record<string, unknown>);
  if (!entries.length || entries.length > 7) throw new Error("Provide between 1 and 7 metadata suggestions.");
  const result: MetadataSuggestion = {};
  for (const [field, raw] of entries) {
    if (!(field in allowedValues)) throw new Error(`Unsupported metadata field: ${field}.`);
    if (arrayFields.has(field)) {
      if (!Array.isArray(raw) || raw.length > 30 || raw.some((item) => typeof item !== "string" || !item.trim())) {
        throw new Error(`${field} must be an array of non-empty strings.`);
      }
      const values = [...new Set((raw as string[]).map((item) => item.trim()))];
      const valid = allowedValues[field]!;
      const invalid = values.find((item) => !valid.includes(item));
      if (invalid) throw new Error(`Unsupported ${field} value: ${invalid}.`);
      result[field] = values;
    } else {
      if (typeof raw !== "string" || raw.trim().length < 1 || raw.trim().length > 100) throw new Error(`${field} must be a string up to 100 characters.`);
      const normalized = raw.trim();
      const valid = allowedValues[field];
      if (valid && !valid.includes(normalized)) throw new Error(`Unsupported ${field} value: ${normalized}.`);
      result[field] = normalized;
    }
  }
  return result;
};

export const createRecipeMetadataSuggestion = async (
  client: PoolClient, recipeId: string, actorId: number | null, source: string, suggestions: MetadataSuggestion, evidence: MetadataSuggestionEvidence = {},
) => {
  const columns = Object.keys(suggestions);
  const current = await client.query(
    `SELECT ${columns.map((_, index) => `\"${columns[index]}\"`).join(", ")} FROM recipes WHERE recipe_id = $1 FOR UPDATE`, [recipeId],
  );
  if (!current.rows[0]) return null;
  const expected = Object.fromEntries(columns.map((field) => [field, current.rows[0][field] ?? null]));
  const inserted = await client.query(
    `INSERT INTO recipe_metadata_suggestions (recipe_id, suggested_by, suggestions, expected_values, evidence, source)
     VALUES ($1, $2, $3::jsonb, $4::jsonb, $5::jsonb, $6) RETURNING *`,
    [recipeId, actorId, JSON.stringify(suggestions), JSON.stringify(expected), JSON.stringify(evidence), source],
  );
  const suggestion = inserted.rows[0];
  await client.query(`INSERT INTO recipe_metadata_suggestion_history (suggestion_id, actor_id, action, details) VALUES ($1, $2, 'submitted', $3::jsonb)`,
    [suggestion.suggestion_id, actorId, JSON.stringify({ fields: columns, source, evidence })]);
  return suggestion;
};

export const createRecipeMissingMetadataSuggestion = async (
  client: PoolClient, recipeId: string, actorId: number | null, source: "ai_assisted" | "rule_based", suggestions: MetadataSuggestion, evidence: MetadataSuggestionEvidence,
) => {
  const columns = Object.keys(suggestions);
  if (!columns.length) return { kind: "empty" as const };
  const current = await client.query(`SELECT ${columns.map((field) => `\"${field}\"`).join(", ")} FROM recipes WHERE recipe_id = $1 FOR UPDATE`, [recipeId]);
  if (!current.rows[0]) return { kind: "not_found" as const };
  const isEmpty = (value: unknown) => value === null || value === undefined || (typeof value === "string" && !value.trim()) || (Array.isArray(value) && !value.length) || (typeof value === "object" && !Array.isArray(value) && !Object.keys(value as object).length);
  const candidateFields = columns.filter((field) => isEmpty(current.rows[0][field]));
  if (!candidateFields.length) return { kind: "already_present" as const };
  // The recipe row lock serializes this field-level de-duplication with manual,
  // AI-assisted, and batch rule generation.
  const pending = await client.query(
    `SELECT suggestion_id, suggestions FROM recipe_metadata_suggestions
      WHERE recipe_id = $1 AND status = 'pending'
      ORDER BY created_at DESC`,
    [recipeId],
  );
  const pendingFields = new Set(pending.rows.flatMap((row) =>
    row.suggestions && typeof row.suggestions === "object" && !Array.isArray(row.suggestions)
      ? Object.keys(row.suggestions as Record<string, unknown>)
      : [],
  ));
  const stillMissing = Object.fromEntries(candidateFields.filter((field) => !pendingFields.has(field)).map((field) => [field, suggestions[field]]));
  if (!Object.keys(stillMissing).length) {
    const matchingPending = pending.rows.find((row) =>
      row.suggestions && typeof row.suggestions === "object" && columns.some((field) => Object.prototype.hasOwnProperty.call(row.suggestions, field)),
    );
    return matchingPending
      ? { kind: "already_pending" as const, suggestion: matchingPending }
      : { kind: "already_present" as const };
  }
  const filteredEvidence = Object.fromEntries(Object.keys(stillMissing).map((field) => [field, evidence[field]]));
  const suggestion = await createRecipeMetadataSuggestion(client, recipeId, actorId, source, stillMissing, filteredEvidence);
  return suggestion ? { kind: "created" as const, suggestion } : { kind: "not_found" as const };
};

export const createRecipeAiMetadataSuggestion = (
  client: PoolClient, recipeId: string, actorId: number, suggestions: MetadataSuggestion, evidence: MetadataSuggestionEvidence,
) => createRecipeMissingMetadataSuggestion(client, recipeId, actorId, "ai_assisted", suggestions, evidence);

export const reviewRecipeMetadataSuggestion = async (
  client: PoolClient, suggestionId: string, actorId: number, decision: "approved" | "rejected", note: string | null,
) => {
  const selected = await client.query(
    `SELECT s.*, r.title FROM recipe_metadata_suggestions s JOIN recipes r USING (recipe_id)
     WHERE s.suggestion_id = $1 FOR UPDATE OF s, r`, [suggestionId],
  );
  const row = selected.rows[0];
  if (!row) return { kind: "not_found" as const };
  if (row.status !== "pending") return { kind: "conflict" as const, status: row.status };
  const suggestions = validateMetadataSuggestion(row.suggestions);
  const expected = row.expected_values as Record<string, unknown>;
  const fields = Object.keys(suggestions);
  if (decision === "approved") {
    const current = await client.query(`SELECT ${fields.map((field) => `\"${field}\"`).join(", ")}, (to_jsonb(r) ? 'updated_at') AS has_updated_at, (to_jsonb(r) ? 'reviewed_at') AS has_reviewed_at FROM recipes r WHERE recipe_id = $1`, [row.recipe_id]);
    const now = current.rows[0];
    const stale = fields.filter((field) => JSON.stringify(now[field] ?? null) !== JSON.stringify(expected[field] ?? null));
    if (stale.length) return { kind: "stale" as const, fields: stale };
    const assignments = fields.map((field, index) => `\"${field}\" = $${index + 2}${arrayFields.has(field) ? "::jsonb" : ""}`);
    const values = [row.recipe_id, ...fields.map((field) => arrayFields.has(field) ? JSON.stringify(suggestions[field]) : suggestions[field])];
    const allergenVerified = fields.includes("allergens");
    await client.query(`UPDATE recipes SET ${assignments.join(", ")}${allergenVerified ? ", allergen_status = 'reviewed'" : ""}${fields.includes("allergens") && now.has_reviewed_at === true ? ", reviewed_at = NOW()" : ""}${now.has_updated_at === true ? ", updated_at = NOW()" : ""} WHERE recipe_id = $1`, values);
    // Every approved metadata field may be copied into Pinecone metadata.
    const { enqueueRecipeVectorSync } = await import("./recipeVectorQueue");
    await enqueueRecipeVectorSync(client, row.recipe_id);
  }
  await client.query(
    `UPDATE recipe_metadata_suggestions SET status = $2, reviewed_by = $3, reviewed_at = NOW(), review_note = $4 WHERE suggestion_id = $1`,
    [suggestionId, decision, actorId, note],
  );
  await client.query(`INSERT INTO recipe_metadata_suggestion_history (suggestion_id, actor_id, action, details) VALUES ($1, $2, $3, $4::jsonb)`,
    [suggestionId, actorId, decision, JSON.stringify({ fields, note })]);
  return { kind: "reviewed" as const, recipeId: row.recipe_id, title: row.title, fields };
};
