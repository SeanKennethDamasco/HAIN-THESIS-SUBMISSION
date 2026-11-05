import { PoolClient } from "pg";
import pool from "../db/neon";
import { enqueueRecipeVectorSync } from "./recipeVectorQueue";
import { createRecipeMissingMetadataSuggestion } from "./recipeMetadataSuggestions";
import { suggestRecipeMetadataFromRules } from "./recipeRuleBasedMetadata";
import {
  ingredientSimilarity,
  normalizeTheMealDbMeal,
  validateImportedRecipe,
} from "./theMealDbNormalizer";
import {
  fetchTargetedMealBatch,
  hasNoNewRecipeCandidates,
  type RecipeImportTarget,
} from "./recipeImportTargets";
import {
  batchSizeForTarget,
  configuredImportBatchSize,
  getRecipeImportConfiguration,
  selectConfiguredTarget,
} from "./recipeImportConfiguration";
import { prepareRecipeImportCandidate, type CandidatePolicySnapshot, type ReviewedRecipeMetadata } from "./recipeImportCandidateGate";
import { saveRecipeImportCandidate } from "./recipeImportCandidateStore";
import { readActiveCandidatePolicy } from "./recipeImportCandidateStaging";

const PROVIDER = "themealdb";
const SIMILARITY_THRESHOLD = 0.8;

export interface RecipeImportResult {
  runId: string;
  status: "completed";
  fetched: number;
  imported: number;
  skipped: number;
  duplicates: number;
  failed: number;
  target: RecipeImportTarget;
}

export interface RecipeImportExhaustedResult {
  runId: string;
  status: "exhausted";
  exhausted: true;
  reason: "no_new_candidates";
  message: string;
  fetched: 0;
  imported: 0;
  skipped: 0;
  duplicates: 0;
  failed: 0;
  target: RecipeImportTarget;
}

export const noNewRecipeCandidatesMessage = (target: RecipeImportTarget) =>
  `No new candidates remain for the ${target} target. No recipes were fetched or changed.`;

export interface RecipeImportSkippedResult {
  skipped: true;
  reason: "no_enabled_targets" | "target_disabled" | "no_active_policy";
  target?: RecipeImportTarget;
}

type TargetState = { cursor_offset: number };

const configuredBaseUrl = () =>
  (process.env.THEMEALDB_BASE_URL || "https://www.themealdb.com/api/json/v1/1").replace(/\/+$/, "");

export { configuredImportBatchSize } from "./recipeImportConfiguration";

/** Runtime-compatible parser for legacy array, JSON-text, and grouped ingredients. */
export const parseIngredients = (value: unknown): Array<{ name?: unknown }> => {
  const parseText = (text: string): unknown => {
    try { return JSON.parse(text); } catch {
      const repaired = text.replace(/("quantity"\s*:\s*)([0-9][0-9./ ]*[0-9]|[0-9])(\s*[,}])/g, '$1"$2"$3');
      try { return JSON.parse(repaired); } catch { return []; }
    }
  };
  const flatten = (raw: unknown): unknown[] => {
    if (typeof raw === "string") return flatten(parseText(raw));
    if (Array.isArray(raw)) {
      return raw.flatMap((entry) =>
        entry && typeof entry === "object" && !Array.isArray(entry) && Array.isArray((entry as any).items) && !(entry as any).name
          ? (entry as any).items
          : [entry],
      );
    }
    if (raw && typeof raw === "object") {
      return Object.values(raw as Record<string, unknown>).flatMap((section) => Array.isArray(section) ? section : []);
    }
    return [];
  };
  return flatten(value).filter((ingredient): ingredient is { name?: unknown } => Boolean(ingredient && typeof ingredient === "object"));
};

const logEvent = async (
  client: PoolClient,
  runId: string,
  externalId: string | null,
  recipeId: string | null,
  outcome: "imported" | "skipped" | "duplicate" | "failed" | "exhausted",
  reason: string | null,
  details: Record<string, unknown> = {},
) => {
  await client.query(
    `INSERT INTO recipe_import_events
       (import_run_id, provider, external_recipe_id, recipe_id, outcome, reason, details)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [runId, PROVIDER, externalId, recipeId, outcome, reason, JSON.stringify(details)],
  );
};

export const recordExhaustedImport = async (
  client: PoolClient,
  runId: string,
  target: RecipeImportTarget,
): Promise<RecipeImportExhaustedResult> => {
  const message = noNewRecipeCandidatesMessage(target);
  await client.query(
    `UPDATE recipe_import_runs
        SET fetched_count = 0, imported_count = 0, skipped_count = 0,
            duplicate_count = 0, failed_count = 0, status = 'exhausted',
            completed_at = NOW()
      WHERE import_run_id = $1`,
    [runId],
  );
  await logEvent(client, runId, null, null, "exhausted", message, {
    target,
    reason: "no_new_candidates",
  });
  return {
    runId,
    target,
    status: "exhausted",
    exhausted: true,
    reason: "no_new_candidates",
    message,
    fetched: 0,
    imported: 0,
    skipped: 0,
    duplicates: 0,
    failed: 0,
  };
};

const getTargetState = async (client: PoolClient, target: RecipeImportTarget): Promise<TargetState> => {
  await client.query(
    `INSERT INTO recipe_import_target_state (provider, target) VALUES ($1, $2) ON CONFLICT (provider, target) DO NOTHING`,
    [PROVIDER, target],
  );
  const result = await client.query<TargetState>(
    `SELECT cursor_offset FROM recipe_import_target_state WHERE provider = $1 AND target = $2`,
    [PROVIDER, target],
  );
  return result.rows[0] || { cursor_offset: 0 };
};

const getRotationIndex = async (client: PoolClient): Promise<number> => {
  await client.query(
    `INSERT INTO recipe_import_rotation_state (provider) VALUES ($1) ON CONFLICT (provider) DO NOTHING`,
    [PROVIDER],
  );
  const result = await client.query<{ next_target_index: number }>(
    `SELECT next_target_index FROM recipe_import_rotation_state WHERE provider = $1`, [PROVIDER],
  );
  return Math.abs(Number(result.rows[0]?.next_target_index || 0));
};

const importedExternalIds = async (client: PoolClient) => {
  const result = await client.query<{ external_recipe_id: string }>(
    `SELECT external_recipe_id FROM recipe_import_sources WHERE provider = $1`, [PROVIDER],
  );
  return new Set(result.rows.map((row) => row.external_recipe_id));
};

const findSimilarRecipe = async (client: PoolClient, title: string, ingredients: Array<{ name?: unknown }>) => {
  const result = await client.query<{ recipe_id: string; title: string; ingredients: unknown }>(
    `SELECT recipe_id, title, ingredients
     FROM recipes
     WHERE TRIM(REGEXP_REPLACE(LOWER(COALESCE(title, '')), '[^a-z0-9]+', ' ', 'g'))
       = TRIM(REGEXP_REPLACE(LOWER($1), '[^a-z0-9]+', ' ', 'g'))`,
    [title],
  );

  return result.rows.find((candidate) =>
    ingredientSimilarity(ingredients, parseIngredients(candidate.ingredients)) >= SIMILARITY_THRESHOLD,
  ) || null;
};

export const withRecipeImportTransaction = async <T>(client: PoolClient, operation: () => Promise<T>): Promise<T> => {
  await client.query("BEGIN");
  try {
    const result = await operation();
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
};

type MetadataEnrichmentStatus =
  | { status: "created"; fields: string[] }
  | { status: "already_pending" }
  | { status: "no_suggestions" }
  | { status: "already_present" }
  | { status: "failed"; message: string };

const enrichImportedRecipe = async (client: PoolClient, recipeId: string, recipe: ReturnType<typeof normalizeTheMealDbMeal>): Promise<MetadataEnrichmentStatus> => {
  let savepointActive = false;
  try {
    await client.query("SAVEPOINT recipe_metadata_enrichment");
    savepointActive = true;

    const generated = suggestRecipeMetadataFromRules({
      title: recipe.title,
      ingredients: recipe.ingredients,
      instructions: recipe.instructions,
      sourceArea: recipe.externalMetadata.area,
      sourceCategory: recipe.externalMetadata.category,
      sourceTags: recipe.externalMetadata.tags,
      cuisine: recipe.cuisine,
      region: recipe.region,
      dietary_tags: recipe.dietaryTags,
      meal_type: recipe.mealType,
      food_category: recipe.foodCategory,
      allergens: recipe.allergens,
    });

    if (!Object.keys(generated.suggestions).length) {
      await client.query("RELEASE SAVEPOINT recipe_metadata_enrichment");
      savepointActive = false;
      return { status: "no_suggestions" };
    }

    const stored = await createRecipeMissingMetadataSuggestion(
      client, recipeId, null, "rule_based", generated.suggestions, generated.evidence,
    );
    await client.query("RELEASE SAVEPOINT recipe_metadata_enrichment");
    savepointActive = false;
    if (stored.kind === "created") return { status: "created", fields: Object.keys(stored.suggestion.suggestions || generated.suggestions) };
    if (stored.kind === "already_pending") return { status: "already_pending" };
    if (stored.kind === "already_present") return { status: "already_present" };
    if (stored.kind === "empty") return { status: "no_suggestions" };
    throw new Error("Recipe disappeared while recording metadata suggestions.");
  } catch {
    if (savepointActive) {
      await client.query("ROLLBACK TO SAVEPOINT recipe_metadata_enrichment");
      await client.query("RELEASE SAVEPOINT recipe_metadata_enrichment");
    }
    // Keep this event detail deliberately generic; database errors may contain sensitive values.
    return { status: "failed", message: "Rule-based metadata enrichment failed; the recipe was imported without automatic suggestions." };
  }
};

export interface ImportOneOptions {
  /** Reviewed candidate metadata replaces provider-normalized values. */
  metadata?: ReviewedRecipeMetadata;
  /** Candidate/policy provenance is retained with the source record. */
  provenance?: Record<string, unknown>;
}

/**
 * Low-level official recipe insertion used only by the authorized candidate
 * promotion service. Import discovery must use stageFetchedMeal below.
 */
export const importOneDetailed = async (
  client: PoolClient, runId: string, rawMeal: Record<string, unknown>, options: ImportOneOptions = {},
): Promise<{ outcome: "imported" | "skipped" | "duplicate"; recipeId: string | null }> => {
  const normalized = normalizeTheMealDbMeal(rawMeal);
  const recipe = { ...normalized, ...options.metadata };
  const sourceMetadata = options.provenance
    ? { ...recipe.externalMetadata, candidate_review: options.provenance }
    : recipe.externalMetadata;
  const validationError = validateImportedRecipe(recipe);
  if (validationError) {
    await logEvent(client, runId, recipe.externalId || null, null, "skipped", validationError);
    return { outcome: "skipped", recipeId: null };
  }

  const alreadyImported = await client.query<{ recipe_id: string }>(
    `SELECT recipe_id FROM recipe_import_sources WHERE provider = $1 AND external_recipe_id = $2`,
    [PROVIDER, recipe.externalId],
  );
  if (alreadyImported.rows[0]) {
    await logEvent(client, runId, recipe.externalId, alreadyImported.rows[0].recipe_id, "duplicate", "External ID already imported.");
    return { outcome: "duplicate", recipeId: alreadyImported.rows[0].recipe_id };
  }

  const similar = await findSimilarRecipe(client, recipe.title, recipe.ingredients);
  if (similar) {
    await logEvent(client, runId, recipe.externalId, similar.recipe_id, "duplicate", "Title and ingredient similarity match.", {
      matched_title: similar.title,
    });
    return { outcome: "duplicate", recipeId: similar.recipe_id };
  }

  const inserted = await client.query<{ recipe_id: string }>(
    `INSERT INTO recipes (
       title, cuisine, region, ingredients, instructions, cooking_time, servings,
       allergens, allergen_status, dietary_tags, meal_type, course_type, food_category,
       source, food_image, recipe_no, ner, status, substitutions, created_at
     ) VALUES (
       $1, $2, $3, $4::jsonb, $5::text[], NULL, NULL,
       $6::jsonb, $7, $8::jsonb, $9::jsonb, $10::jsonb, $11::jsonb,
       'official', $12, NULL, NULL, 'approved', '[]'::jsonb, NOW()
     ) RETURNING recipe_id`,
    [
      recipe.title,
      recipe.cuisine,
      recipe.region,
      JSON.stringify(recipe.ingredients),
      recipe.instructions,
      JSON.stringify(recipe.allergens),
      recipe.allergenStatus,
      JSON.stringify(recipe.dietaryTags),
      JSON.stringify(recipe.mealType),
      JSON.stringify(recipe.courseType),
      JSON.stringify(recipe.foodCategory),
      recipe.foodImage,
    ],
  );
  const recipeId = inserted.rows[0].recipe_id;

  await client.query(
    `INSERT INTO recipe_import_sources
       (provider, external_recipe_id, recipe_id, source_url, external_metadata)
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [PROVIDER, recipe.externalId, recipeId, recipe.sourceUrl, JSON.stringify(sourceMetadata)],
  );

  const metadataEnrichment = await enrichImportedRecipe(client, recipeId, recipe);
  await enqueueRecipeVectorSync(client, recipeId);
  await logEvent(client, runId, recipe.externalId, recipeId, "imported", null, { title: recipe.title, metadata_enrichment: metadataEnrichment });
  return { outcome: "imported", recipeId };
};

class CandidateStagingError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : "Recipe candidate staging failed.");
    this.name = "CandidateStagingError";
  }
}

export type FetchedMealOutcome = "held" | "policy_rejected" | "duplicate";

/** Stages a provider result only. A policy MATCH still awaits human approval. */
export const processFetchedMeal = async (
  client: PoolClient, runId: string, target: string, rawMeal: Record<string, unknown>,
  policy: CandidatePolicySnapshot | null,
): Promise<FetchedMealOutcome> => {
  try {
    if (!policy) throw new Error("An active desired recipe policy is required before importing candidates.");
    const normalized = normalizeTheMealDbMeal(rawMeal);
    const prepared = prepareRecipeImportCandidate({
      provider: PROVIDER, sourceTarget: target, raw: rawMeal, normalized, policy,
    });
    const saved = await saveRecipeImportCandidate(client, prepared);
    const externalId = prepared.normalized.externalId || null;
    const details = {
      candidate_id: saved.candidate?.candidate_id ?? null,
      policy_id: policy.policyId,
      policy_version: policy.version,
      evaluation_result: prepared.result,
    };
    if (!saved.created) {
      await logEvent(client, runId, externalId, null, "duplicate", "Candidate already recorded under this desired policy.", details);
      return "duplicate" as const;
    }
    if (prepared.result === "REJECT") {
      await logEvent(client, runId, externalId, null, "skipped",
        `Desired policy v${policy.version} rejected this candidate: ${prepared.reason}`, details);
      return "policy_rejected";
    }
    const reason = `Desired policy v${policy.version} held this candidate for admin review: ${prepared.reason}`;
    await logEvent(client, runId, externalId, null, "skipped", reason, details);
    return "held";
  } catch (error) {
    throw new CandidateStagingError(error);
  }
};

export const runTheMealDbImport = async (
  triggerType: "scheduled" | "manual" = "scheduled",
  requestedTarget?: RecipeImportTarget,
): Promise<RecipeImportResult | RecipeImportExhaustedResult | RecipeImportSkippedResult | null> => {
  const client = await pool.connect();
  let runId: string | null = null;
  let locked = false;
  const counts = { fetched: 0, imported: 0, skipped: 0, duplicates: 0, failed: 0 };

  try {
    const lock = await client.query<{ locked: boolean }>(
      `SELECT pg_try_advisory_lock(hashtext($1)) AS locked`,
      ["hain:recipe-import:themealdb"],
    );
    locked = Boolean(lock.rows[0]?.locked);
    if (!locked) return null;

    const configuration = await getRecipeImportConfiguration(client);
    const rotationIndex = await getRotationIndex(client);
    const selection = selectConfiguredTarget(configuration.targets, rotationIndex, requestedTarget);
    if (!selection.target) {
      return {
        skipped: true,
        reason: requestedTarget ? "target_disabled" : "no_enabled_targets",
        ...(requestedTarget ? { target: requestedTarget } : {}),
      };
    }
    const target = selection.target;
    const batchSize = batchSizeForTarget(target, configuration.defaultBatchSize);
    // Fail closed before creating a run, contacting TheMealDB, or moving a cursor.
    const policy = await readActiveCandidatePolicy(client);
    if (!policy) return { skipped: true, reason: "no_active_policy", target: target.target };
    await client.query(`SELECT candidate_id, provider, external_recipe_id, source_target, policy_id,
      policy_version, policy_snapshot, raw_candidate, normalized_candidate, candidate_evidence,
      decision_details, evaluation_result, status, reason, updated_at
      FROM recipe_import_candidates LIMIT 0`);
    const run = await client.query<{ import_run_id: string }>(
      `INSERT INTO recipe_import_runs (provider, trigger_type, requested_batch_size, import_target)
       VALUES ($1, $2, $3, $4) RETURNING import_run_id`,
      [PROVIDER, triggerType, batchSize, target.target],
    );
    runId = run.rows[0].import_run_id;

    const state = await getTargetState(client, target.target);
    const batch = await fetchTargetedMealBatch(
      configuredBaseUrl(), target.target, state.cursor_offset, batchSize,
      await importedExternalIds(client),
    );
    counts.fetched = batch.meals.length;

    for (const rawMeal of batch.meals) {
      try {
        const outcome = await withRecipeImportTransaction(client, () => processFetchedMeal(client, runId!, target.target, rawMeal, policy));
        if (outcome === "held" || outcome === "policy_rejected") counts.skipped += 1;
        if (outcome === "duplicate") counts.duplicates += 1;
      } catch (error) {
        // Never advance an import cursor after candidate persistence fails. The
        // run is marked failed by the outer handler and may safely be retried.
        if (error instanceof CandidateStagingError) throw error;
        counts.failed += 1;
        const externalId = typeof rawMeal.idMeal === "string" ? rawMeal.idMeal : null;
        await logEvent(client, runId, externalId, null, "failed", error instanceof Error ? error.message : "Unknown import error.");
      }
    }

    await client.query(
      `UPDATE recipe_import_target_state
          SET cursor_offset = $3, updated_at = NOW()
        WHERE provider = $1 AND target = $2`,
      [PROVIDER, target.target, batch.nextOffset],
    );
    if (selection.index !== null) {
      await client.query(
        `UPDATE recipe_import_rotation_state
            SET next_target_index = $2, updated_at = NOW()
          WHERE provider = $1`,
        [PROVIDER, (selection.index + 1) % selection.enabled.length],
      );
    }
    if (hasNoNewRecipeCandidates(batch)) {
      return await recordExhaustedImport(client, runId, target.target);
    }
    await client.query(
      `UPDATE recipe_import_runs
       SET fetched_count = $2, imported_count = $3, skipped_count = $4,
           duplicate_count = $5, failed_count = $6, status = 'completed', completed_at = NOW()
       WHERE import_run_id = $1`,
      [runId, counts.fetched, counts.imported, counts.skipped, counts.duplicates, counts.failed],
    );
    return { runId, target: target.target, status: "completed", ...counts };
  } catch (error) {
    if (runId) {
      await client.query(
        `UPDATE recipe_import_runs
         SET fetched_count = $2, imported_count = $3, skipped_count = $4,
             duplicate_count = $5, failed_count = $6, status = 'failed',
             error_message = $7, completed_at = NOW()
         WHERE import_run_id = $1`,
        [runId, counts.fetched, counts.imported, counts.skipped, counts.duplicates, counts.failed + 1,
          error instanceof Error ? error.message : "Unknown import failure."],
      ).catch(() => {});
    }
    throw error;
  } finally {
    if (locked) await client.query(`SELECT pg_advisory_unlock(hashtext($1))`, ["hain:recipe-import:themealdb"]);
    client.release();
  }
};
