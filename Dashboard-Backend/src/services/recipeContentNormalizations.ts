import { PoolClient } from "pg";
import { ProposedRecipeContent } from "./mistralRecipeNormalizer";
import {
  createRecipeMetadataSuggestion, MetadataSuggestion, MetadataSuggestionEvidence, reviewRecipeMetadataSuggestion,
} from "./recipeMetadataSuggestions";

export const CONTENT_FIELDS = ["ingredients", "instructions", "cooking_time", "servings", "substitutions"] as const;
type ContentField = typeof CONTENT_FIELDS[number];
const jsonbFields = new Set<ContentField>(["ingredients", "substitutions"]);
const METADATA_COLUMNS = ["cuisine", "region", "dietary_tags", "meal_type", "course_type", "food_category", "allergens"] as const;

const same = (left: unknown, right: unknown) => JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
const isEmpty = (value: unknown) => value === null || value === undefined || (typeof value === "string" && !value.trim()) || (Array.isArray(value) && !value.length) || (typeof value === "object" && !Array.isArray(value) && !Object.keys(value as object).length);

/** Only official, non-user-authored recipes may have content rewritten by the agent. */
export const isNormalizableRecipe = (recipe: { source?: unknown; user_post_id?: unknown }) =>
  recipe.source === "official" && !recipe.user_post_id;

/**
 * Stores the agent's metadata so one normalization approval can fill every
 * blank field. Older pending suggestions for the same recipe are folded in and
 * superseded instead of blocking the agent's fields. Allergens are split into
 * their own suggestion because only a System Administrator (super_admin) may approve them.
 * Callers must hold the recipe row lock.
 */
export const storeNormalizationMetadata = async (
  client: PoolClient, recipeId: string, actorId: number, metadata: MetadataSuggestion, evidence: MetadataSuggestionEvidence, corrections: string[] = [],
) => {
  const fields = Object.keys(metadata);
  if (!fields.length) return { metadataSuggestionId: null, allergenSuggestionId: null, superseded: [] as string[] };
  const current = await client.query(`SELECT ${METADATA_COLUMNS.map((field) => `"${field}"`).join(", ")} FROM recipes WHERE recipe_id = $1`, [recipeId]);
  const row = current.rows[0] ?? {};
  // Fill blanks only, except explicit corrections such as conflicting dietary tags.
  const merged: MetadataSuggestion = Object.fromEntries(fields.filter((field) => corrections.includes(field) || isEmpty(row[field])).map((field) => [field, metadata[field]]));
  const mergedEvidence: MetadataSuggestionEvidence = Object.fromEntries(Object.keys(merged).map((field) => [field, evidence[field]]).filter(([, item]) => item));

  const pending = await client.query(
    `SELECT suggestion_id, suggestions, evidence FROM recipe_metadata_suggestions WHERE recipe_id = $1 AND status = 'pending' ORDER BY created_at DESC`, [recipeId]);
  const superseded: string[] = [];
  for (const older of pending.rows) {
    const olderFields = older.suggestions && typeof older.suggestions === "object" ? older.suggestions as MetadataSuggestion : {};
    for (const [field, value] of Object.entries(olderFields)) {
      if (field in merged || !(METADATA_COLUMNS as readonly string[]).includes(field) || !isEmpty(row[field])) continue;
      merged[field] = value;
      if (older.evidence?.[field]) mergedEvidence[field] = older.evidence[field];
    }
    superseded.push(older.suggestion_id);
  }
  if (superseded.length) {
    await client.query(
      `UPDATE recipe_metadata_suggestions SET status = 'rejected', reviewed_by = $2, reviewed_at = NOW(), review_note = 'Superseded by AI agent normalization.'
        WHERE suggestion_id = ANY($1::uuid[])`, [superseded, actorId]);
    for (const suggestionId of superseded) {
      await client.query(`INSERT INTO recipe_metadata_suggestion_history (suggestion_id, actor_id, action, details) VALUES ($1, $2, 'superseded', $3::jsonb)`,
        [suggestionId, actorId, JSON.stringify({ reason: "Merged into AI agent normalization." })]);
    }
  }

  const { allergens, ...rest } = merged;
  const pick = (source: MetadataSuggestionEvidence, keys: string[]) => Object.fromEntries(keys.filter((key) => source[key]).map((key) => [key, source[key]]));
  const main = Object.keys(rest).length ? await createRecipeMetadataSuggestion(client, recipeId, actorId, "ai_assisted", rest, pick(mergedEvidence, Object.keys(rest))) : null;
  const allergen = allergens ? await createRecipeMetadataSuggestion(client, recipeId, actorId, "ai_assisted", { allergens }, pick(mergedEvidence, ["allergens"])) : null;
  return { metadataSuggestionId: main?.suggestion_id ?? null, allergenSuggestionId: allergen?.suggestion_id ?? null, superseded };
};

export const createRecipeContentNormalization = async (
  client: PoolClient,
  input: { recipeId: string; actorId: number; agentId: string; original: Record<string, unknown>; proposed: ProposedRecipeContent; changes: string[]; warnings: string[]; metadataSuggestionId: string | null; allergenSuggestionId: string | null },
) => {
  const inserted = await client.query(
    `INSERT INTO recipe_content_normalizations
       (recipe_id, requested_by, agent_id, original_values, proposed_values, changes, warnings, metadata_suggestion_id, allergen_suggestion_id)
     VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb, $7::jsonb, $8, $9)
     RETURNING *`,
    [input.recipeId, input.actorId, input.agentId, JSON.stringify(input.original), JSON.stringify(input.proposed),
      JSON.stringify(input.changes), JSON.stringify(input.warnings), input.metadataSuggestionId, input.allergenSuggestionId],
  );
  return inserted.rows[0];
};

export const reviewRecipeContentNormalization = async (
  client: PoolClient, normalizationId: string, actor: { id: number; role: string }, decision: "approved" | "rejected", note: string | null,
) => {
  const selected = await client.query(
    `SELECT n.*, r.title FROM recipe_content_normalizations n JOIN recipes r USING (recipe_id)
      WHERE n.normalization_id = $1 FOR UPDATE OF n, r`, [normalizationId],
  );
  const row = selected.rows[0];
  if (!row) return { kind: "not_found" as const };
  if (row.status !== "pending") return { kind: "conflict" as const, status: row.status as string };
  const original = row.original_values as Record<string, unknown>;
  const proposed = row.proposed_values as Record<string, unknown>;
  const fields: string[] = CONTENT_FIELDS.filter((field) => field in proposed && !same(proposed[field], original[field]));
  if (decision === "approved" && fields.length) {
    const current = await client.query(
      `SELECT ${CONTENT_FIELDS.map((field) => `"${field}"`).join(", ")}, (to_jsonb(r) ? 'updated_at') AS has_updated_at
         FROM recipes r WHERE recipe_id = $1`, [row.recipe_id],
    );
    const now = current.rows[0];
    const stale = CONTENT_FIELDS.filter((field) => !same(now[field], original[field]));
    if (stale.length) return { kind: "stale" as const, fields: stale };
    const assignments = fields.map((field, index) =>
      `"${field}" = $${index + 2}${jsonbFields.has(field as ContentField) ? "::jsonb" : field === "instructions" ? "::text[]" : ""}`);
    const values = [row.recipe_id, ...fields.map((field) => jsonbFields.has(field as ContentField) ? JSON.stringify(proposed[field]) : proposed[field])];
    await client.query(`UPDATE recipes SET ${assignments.join(", ")}${now.has_updated_at === true ? ", updated_at = NOW()" : ""} WHERE recipe_id = $1`, values);
    const { enqueueRecipeVectorSync } = await import("./recipeVectorQueue");
    await enqueueRecipeVectorSync(client, row.recipe_id);
  }

  // Linked metadata follows the normalization decision. Allergens still need a
  // System Administrator (super_admin); for anyone else they stay pending in Metadata Suggestions.
  const metadataFields: string[] = [];
  const skippedMetadata: string[] = [];
  let allergensPending = false;
  const linked = [
    { id: row.metadata_suggestion_id as string | null, allergen: false },
    { id: row.allergen_suggestion_id as string | null, allergen: true },
  ].filter((item) => item.id);
  for (const item of linked) {
    if (decision === "approved" && item.allergen && actor.role !== "super_admin") { allergensPending = true; continue; }
    const outcome = await reviewRecipeMetadataSuggestion(client, item.id!, actor.id, decision, note ?? `${decision === "approved" ? "Approved" : "Rejected"} with AI agent normalization.`);
    if (outcome.kind === "reviewed" && decision === "approved") metadataFields.push(...outcome.fields);
    if (outcome.kind === "stale") skippedMetadata.push(...outcome.fields);
  }

  await client.query(
    `UPDATE recipe_content_normalizations SET status = $2, reviewed_by = $3, reviewed_at = NOW(), review_note = $4 WHERE normalization_id = $1`,
    [normalizationId, decision, actor.id, note],
  );
  return { kind: "reviewed" as const, recipeId: row.recipe_id as string, title: row.title as string | null, fields, metadataFields, skippedMetadata, allergensPending };
};
