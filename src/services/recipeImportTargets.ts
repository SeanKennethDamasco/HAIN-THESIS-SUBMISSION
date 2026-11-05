import type { RecipeProvider } from "./recipeProvider";
import { createTheMealDbProvider, type FetchLike } from "./theMealDbProvider";

// Targets the import configuration accepts until migration 024 relaxes the
// database CHECK. Each is an alias of a namespaced key (see LEGACY_TARGET_ALIASES).
export const RECIPE_IMPORT_TARGETS = ["breakfast", "vegetarian", "vegan", "filipino"] as const;
export type RecipeImportTarget = (typeof RECIPE_IMPORT_TARGETS)[number];

export interface TargetedMealBatch {
  meals: Record<string, unknown>[];
  nextOffset: number;
  exhausted: boolean;
}

/** True when the selected target has no remaining candidate recipes to fetch. */
export const hasNoNewRecipeCandidates = (batch: TargetedMealBatch) =>
  batch.exhausted && batch.meals.length === 0;

/** Fetch one target page from a provider, avoiding lookups for IDs already imported. */
export const fetchProviderTargetBatch = async (
  provider: RecipeProvider,
  targetKey: string,
  offset: number,
  batchSize: number,
  importedIds: Set<string>,
): Promise<TargetedMealBatch> => {
  const candidateIds = await provider.listCandidateIds(targetKey);
  let nextOffset = Math.max(0, offset);
  const meals: Record<string, unknown>[] = [];

  while (nextOffset < candidateIds.length && meals.length < batchSize) {
    const id = candidateIds[nextOffset];
    nextOffset += 1;
    if (!id || importedIds.has(id)) continue;
    meals.push(await provider.fetchRecipe(id));
  }

  return { meals, nextOffset, exhausted: nextOffset >= candidateIds.length };
};

/** TheMealDB-specific entry point kept for existing callers and tests. */
export const fetchTargetedMealBatch = (
  baseUrl: string,
  target: RecipeImportTarget,
  offset: number,
  batchSize: number,
  importedIds: Set<string>,
  fetchImpl: FetchLike = fetch,
): Promise<TargetedMealBatch> =>
  fetchProviderTargetBatch(createTheMealDbProvider({ baseUrl, fetchImpl }), target, offset, batchSize, importedIds);
