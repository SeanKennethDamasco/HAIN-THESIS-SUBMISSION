export const RECIPE_IMPORT_TARGETS = ["breakfast", "vegetarian", "vegan", "filipino"] as const;
export type RecipeImportTarget = (typeof RECIPE_IMPORT_TARGETS)[number];

const targetFilter = (target: RecipeImportTarget) =>
  target === "filipino" ? { key: "a", value: "Filipino" } : { key: "c", value: target[0].toUpperCase() + target.slice(1) };

type MealSummary = { idMeal?: unknown };
type FetchLike = (input: string) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

export interface TargetedMealBatch {
  meals: Record<string, unknown>[];
  nextOffset: number;
  exhausted: boolean;
}

/** True when the selected target has no remaining candidate recipes to fetch. */
export const hasNoNewRecipeCandidates = (batch: TargetedMealBatch) =>
  batch.exhausted && batch.meals.length === 0;

/** Fetch one target page, avoiding lookup calls for IDs already imported. */
export const fetchTargetedMealBatch = async (
  baseUrl: string,
  target: RecipeImportTarget,
  offset: number,
  batchSize: number,
  importedIds: Set<string>,
  fetchImpl: FetchLike = fetch,
): Promise<TargetedMealBatch> => {
  const filter = targetFilter(target);
  const filterResponse = await fetchImpl(`${baseUrl}/filter.php?${filter.key}=${encodeURIComponent(filter.value)}`);
  if (!filterResponse.ok) throw new Error(`TheMealDB ${target} filter returned HTTP ${filterResponse.status}.`);
  const filterBody = await filterResponse.json() as { meals?: MealSummary[] | null };
  const summaries = Array.isArray(filterBody.meals) ? filterBody.meals : [];
  let nextOffset = Math.max(0, offset);
  const meals: Record<string, unknown>[] = [];

  while (nextOffset < summaries.length && meals.length < batchSize) {
    const rawId = summaries[nextOffset]?.idMeal;
    const id = typeof rawId === "string" ? rawId : "";
    nextOffset += 1;
    if (!id || importedIds.has(id)) continue;

    const detailResponse = await fetchImpl(`${baseUrl}/lookup.php?i=${encodeURIComponent(id)}`);
    if (!detailResponse.ok) throw new Error(`TheMealDB lookup for ${id} returned HTTP ${detailResponse.status}.`);
    const detailBody = await detailResponse.json() as { meals?: Record<string, unknown>[] | null };
    const meal = Array.isArray(detailBody.meals) ? detailBody.meals[0] : null;
    if (!meal) throw new Error(`TheMealDB lookup for ${id} returned no recipe details.`);
    meals.push(meal);
  }

  return { meals, nextOffset, exhausted: nextOffset >= summaries.length };
};
