import { normalizeTheMealDbMeal } from "./theMealDbNormalizer";
import { parseTargetKey, type ProviderTarget, type RecipeProvider } from "./recipeProvider";

export type FetchLike = (input: string) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

export const THEMEALDB_PROVIDER_ID = "themealdb";
export const CATALOG_TTL_MS = 24 * 60 * 60 * 1000;
// Keep TheMealDB load gentle during a catalog scan.
const CATALOG_CONCURRENCY = 4;
/** First characters scanned with search.php?f= to enumerate every meal. */
export const CATALOG_SCAN_KEYS = "abcdefghijklmnopqrstuvwxyz0123456789".split("");

export const configuredTheMealDbBaseUrl = () =>
  (process.env.THEMEALDB_BASE_URL || "https://www.themealdb.com/api/json/v1/1").replace(/\/+$/, "");

const FILTER_PARAM = { category: "c", area: "a", ingredient: "i" } as const;

const mapLimit = async <T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> => {
  const results: R[] = new Array(items.length);
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
};

export interface TheMealDbProviderOptions {
  baseUrl?: string;
  fetchImpl?: FetchLike;
  now?: () => number;
}

export const createTheMealDbProvider = (options: TheMealDbProviderOptions = {}): RecipeProvider => {
  const baseUrl = (options.baseUrl ?? configuredTheMealDbBaseUrl()).replace(/\/+$/, "");
  const fetchImpl: FetchLike = options.fetchImpl ?? fetch;
  const now = options.now ?? Date.now;
  let catalog: { targets: ProviderTarget[]; expiresAt: number; generatedAt: number } | null = null;
  let inflightCatalog: Promise<ProviderTarget[]> | null = null;

  const getJson = async (path: string, label: string) => {
    const response = await fetchImpl(`${baseUrl}${path}`);
    if (!response.ok) throw new Error(`TheMealDB ${label} returned HTTP ${response.status}.`);
    return response.json() as Promise<{ meals?: Record<string, unknown>[] | null }>;
  };

  // `label` keeps the legacy error wording ("TheMealDB breakfast filter ...") for old keys.
  const listCandidateIds = async (targetKey: string) => {
    const parsed = parseTargetKey(targetKey);
    if (!parsed) throw new Error(`Unknown import target: ${targetKey}.`);
    const body = await getJson(
      `/filter.php?${FILTER_PARAM[parsed.kind]}=${encodeURIComponent(parsed.value)}`,
      `${targetKey} filter`,
    );
    return (Array.isArray(body.meals) ? body.meals : [])
      .map((meal) => (typeof meal?.idMeal === "string" ? meal.idMeal : ""));
  };

  // One scan of search.php?f=<letter> returns full meal records, so a single
  // pass yields every category and area actually used by recipes, with counts:
  // 36 requests instead of one filter.php call per listed category/area (~211).
  // It also finds areas that list.php?a=list omits (it lists "French" while
  // recipes use "France"). Counts are for display; imports still read exact IDs
  // from filter.php for the chosen target.
  const loadCatalog = async (): Promise<ProviderTarget[]> => {
    const pages = await mapLimit([...CATALOG_SCAN_KEYS], CATALOG_CONCURRENCY, (key) =>
      getJson(`/search.php?f=${key}`, `search for "${key}"`),
    );
    const meals = new Map<string, Record<string, unknown>>();
    for (const page of pages) {
      for (const meal of page.meals ?? []) {
        if (typeof meal?.idMeal === "string" && meal.idMeal) meals.set(meal.idMeal, meal);
      }
    }
    const counts = new Map<string, { kind: "category" | "area"; value: string; count: number }>();
    for (const meal of meals.values()) {
      for (const [kind, raw] of [["category", meal.strCategory], ["area", meal.strArea]] as const) {
        const value = typeof raw === "string" ? raw.trim() : "";
        if (!value || value.toLowerCase() === "null" || value.toLowerCase() === "unknown") continue;
        const key = `${kind}:${value}`;
        if (!parseTargetKey(key)) continue; // too long or contains ":"; cannot be stored as a target
        const entry = counts.get(key) ?? { kind, value, count: 0 };
        entry.count += 1;
        counts.set(key, entry);
      }
    }
    return [...counts.entries()]
      .map(([key, entry]) => ({ key, kind: entry.kind, value: entry.value, label: entry.value, candidateCount: entry.count }))
      .sort((a, b) => a.kind.localeCompare(b.kind) || a.label.localeCompare(b.label));
  };

  // Concurrent callers share one refresh instead of each hitting TheMealDB.
  const refreshCatalog = () => {
    inflightCatalog ??= loadCatalog()
      .then((targets) => {
        catalog = { targets, expiresAt: now() + CATALOG_TTL_MS, generatedAt: now() };
        return targets;
      })
      .finally(() => {
        inflightCatalog = null;
      });
    return inflightCatalog;
  };

  return {
    id: THEMEALDB_PROVIDER_ID,
    label: "TheMealDB",
    attribution: { name: "TheMealDB", url: "https://www.themealdb.com" },
    listCandidateIds,
    async listCandidateSummaries(targetKey: string) {
      const parsed = parseTargetKey(targetKey);
      if (!parsed) throw new Error(`Unknown import target: ${targetKey}.`);
      const body = await getJson(`/filter.php?${FILTER_PARAM[parsed.kind]}=${encodeURIComponent(parsed.value)}`, `${targetKey} filter`);
      return (Array.isArray(body.meals) ? body.meals : []).flatMap((meal) => {
        const title = typeof meal?.strMeal === "string" ? meal.strMeal.trim() : "";
        if (typeof meal?.idMeal !== "string" || !meal.idMeal || !title) return [];
        return [{ externalId: meal.idMeal, title, sourceUrl: `https://www.themealdb.com/meal/${encodeURIComponent(meal.idMeal)}` }];
      });
    },
    async listTargets() {
      if (!catalog) return refreshCatalog();
      if (catalog.expiresAt <= now()) {
        // Stale-while-revalidate: answer with the last catalog and refresh in the
        // background, so the target picker never waits on a full rescan.
        refreshCatalog().catch((error) => console.error("TheMealDB catalog refresh failed:", error instanceof Error ? error.message : error));
      }
      return catalog.targets;
    },
    catalogGeneratedAt: () => (catalog ? new Date(catalog.generatedAt).toISOString() : null),
    async fetchRecipe(externalId: string) {
      const body = await getJson(`/lookup.php?i=${encodeURIComponent(externalId)}`, `lookup for ${externalId}`);
      const meal = Array.isArray(body.meals) ? body.meals[0] : null;
      if (!meal) throw new Error(`TheMealDB lookup for ${externalId} returned no recipe details.`);
      return meal;
    },
    normalize: (raw) => normalizeTheMealDbMeal(raw),
  };
};

let defaultProvider: RecipeProvider | null = null;
/** Process-wide provider so the catalog cache is shared across requests. */
export const getTheMealDbProvider = () => (defaultProvider ??= createTheMealDbProvider());
