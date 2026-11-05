import assert from "node:assert/strict";
import {
  LEGACY_TARGET_ALIASES,
  isSelectableTargetKey,
  parseTargetKey,
  toCanonicalTargetKey,
  validateTargetAgainstCatalog,
  type ProviderTarget,
} from "./recipeProvider";
import { CATALOG_TTL_MS, createTheMealDbProvider, type FetchLike } from "./theMealDbProvider";
import { fetchProviderTargetBatch, fetchTargetedMealBatch, RECIPE_IMPORT_TARGETS, type RecipeImportTarget } from "./recipeImportTargets";
import { buildTargetCatalogResponse } from "./recipeTargetCatalog";
import { importOneDetailed } from "./recipeImport";

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
const fail = (status: number) => ({ ok: false, status, json: async () => ({}) });

// --- Reference: the pre-refactor fetchTargetedMealBatch, copied verbatim from
// recipeImportTargets.ts before the provider abstraction. The refactor must match it.
const legacyTargetFilter = (target: RecipeImportTarget) =>
  target === "filipino" ? { key: "a", value: "Filipino" } : { key: "c", value: target[0].toUpperCase() + target.slice(1) };
const legacyFetchTargetedMealBatch = async (
  baseUrl: string, target: RecipeImportTarget, offset: number, batchSize: number, importedIds: Set<string>, fetchImpl: FetchLike,
) => {
  const filter = legacyTargetFilter(target);
  const filterResponse = await fetchImpl(`${baseUrl}/filter.php?${filter.key}=${encodeURIComponent(filter.value)}`);
  if (!filterResponse.ok) throw new Error(`TheMealDB ${target} filter returned HTTP ${filterResponse.status}.`);
  const filterBody = await filterResponse.json() as { meals?: { idMeal?: unknown }[] | null };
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

// A recorded TheMealDB double: summaries per filter, details per ID, optional failures.
const fakeTheMealDb = (opts: {
  summaries: Record<string, unknown>;
  detailMissing?: string[];
  failFilter?: number;
  failLookupFor?: string;
}) => {
  const calls: string[] = [];
  const fetchImpl: FetchLike = async (url) => {
    calls.push(url);
    const filter = /filter\.php\?([cai])=([^&]+)/.exec(url);
    if (filter) {
      if (opts.failFilter) return fail(opts.failFilter);
      return ok({ meals: opts.summaries[`${filter[1]}=${decodeURIComponent(filter[2])}`] ?? null });
    }
    const lookup = /lookup\.php\?i=(.+)$/.exec(url);
    if (lookup) {
      const id = decodeURIComponent(lookup[1]);
      if (opts.failLookupFor === id) return fail(500);
      if (opts.detailMissing?.includes(id)) return ok({ meals: null });
      return ok({ meals: [{ idMeal: id, strMeal: `Meal ${id}` }] });
    }
    throw new Error(`Unexpected request ${url}`);
  };
  return { calls, fetchImpl };
};

const run = async <T>(fn: () => Promise<T>) => {
  try { return { value: await fn() }; } catch (error) { return { error: (error as Error).message }; }
};

const main = async () => {
  // 1) Behavioral equivalence for the four legacy targets across many scenarios.
  const filterKey: Record<RecipeImportTarget, string> = { breakfast: "c=Breakfast", vegetarian: "c=Vegetarian", vegan: "c=Vegan", filipino: "a=Filipino" };
  const idList = (n: number) => Array.from({ length: n }, (_, i) => ({ idMeal: String(5000 + i) }));
  const scenarios = [
    { name: "first page", summaries: idList(7), offset: 0, batch: 3, imported: [] as string[] },
    { name: "skips imported ids without lookups", summaries: idList(6), offset: 0, batch: 2, imported: ["5000", "5001", "5003"] },
    { name: "cursor mid-list", summaries: idList(10), offset: 4, batch: 25, imported: ["5006"] },
    { name: "cursor at end (exhausted)", summaries: idList(8), offset: 8, batch: 25, imported: [] },
    { name: "cursor past end", summaries: idList(3), offset: 9, batch: 5, imported: [] },
    { name: "negative cursor clamps to 0", summaries: idList(2), offset: -4, batch: 5, imported: [] },
    { name: "null meals list", summaries: null, offset: 0, batch: 5, imported: [] },
    { name: "non-string and missing ids are skipped", summaries: [{ idMeal: 1 }, {}, null, { idMeal: "x1" }], offset: 0, batch: 5, imported: [] },
    { name: "batch cap 25 respected", summaries: idList(40), offset: 0, batch: 25, imported: [] },
  ];
  for (const target of RECIPE_IMPORT_TARGETS) {
    for (const scenario of scenarios) {
      const before = fakeTheMealDb({ summaries: { [filterKey[target]]: scenario.summaries } });
      const after = fakeTheMealDb({ summaries: { [filterKey[target]]: scenario.summaries } });
      const expected = await run(() => legacyFetchTargetedMealBatch("https://x.test", target, scenario.offset, scenario.batch, new Set(scenario.imported), before.fetchImpl));
      const actual = await run(() => fetchTargetedMealBatch("https://x.test", target, scenario.offset, scenario.batch, new Set(scenario.imported), after.fetchImpl));
      assert.deepEqual(actual, expected, `${target}: ${scenario.name} result`);
      assert.deepEqual(after.calls, before.calls, `${target}: ${scenario.name} must issue the same TheMealDB requests`);
    }
    // Failure wording is unchanged (it is stored in import events and shown to admins).
    for (const failure of [{ failFilter: 503 }, { failLookupFor: "5001" }, { detailMissing: ["5000"] }]) {
      const before = fakeTheMealDb({ summaries: { [filterKey[target]]: idList(3) }, ...failure });
      const after = fakeTheMealDb({ summaries: { [filterKey[target]]: idList(3) }, ...failure });
      const expected = await run(() => legacyFetchTargetedMealBatch("https://x.test", target, 0, 5, new Set(), before.fetchImpl));
      const actual = await run(() => fetchTargetedMealBatch("https://x.test", target, 0, 5, new Set(), after.fetchImpl));
      assert.deepEqual(actual, expected, `${target}: failure ${JSON.stringify(failure)}`);
      assert.ok("error" in expected, "failure scenario should throw");
    }
  }

  // Legacy key and its namespaced alias read the same TheMealDB list.
  for (const [legacy, canonical] of Object.entries(LEGACY_TARGET_ALIASES)) {
    const fake = fakeTheMealDb({ summaries: { [filterKey[legacy as RecipeImportTarget]]: idList(4) } });
    const provider = createTheMealDbProvider({ baseUrl: "https://x.test", fetchImpl: fake.fetchImpl });
    assert.deepEqual(await provider.listCandidateIds(legacy), await provider.listCandidateIds(canonical), `${legacy} alias`);
  }

  // 2) Target keys: aliases, namespaced keys, malformed keys, ingredient support.
  assert.equal(toCanonicalTargetKey("breakfast"), "category:Breakfast");
  assert.equal(toCanonicalTargetKey("filipino"), "area:Filipino");
  assert.deepEqual(parseTargetKey("category:Seafood"), { kind: "category", value: "Seafood", canonical: "category:Seafood" });
  assert.deepEqual(parseTargetKey("area:Bosnian, Herzegovinian")?.value, "Bosnian, Herzegovinian");
  assert.equal(parseTargetKey("ingredient:chicken_breast")?.kind, "ingredient");
  for (const bad of ["Seafood", "category:", "category: Seafood", "category:Sea:food", "dish:Adobo", "CATEGORY:Beef", "", " breakfast", `category:${"x".repeat(41)}`, null, 42]) {
    assert.equal(parseTargetKey(bad), null, `malformed key ${JSON.stringify(bad)} must be rejected`);
  }
  assert.equal(isSelectableTargetKey("category:Beef"), true);
  assert.equal(isSelectableTargetKey("vegan"), true);
  assert.equal(isSelectableTargetKey("ingredient:chicken"), false, "ingredient targets parse but are not selectable yet");

  // 3) Catalog discovery: one search.php?f=<char> scan yields categories and areas
  // actually used by recipes, with counts; unusable values hidden; cached with SWR.
  let now = 1_000;
  const catalogCalls: string[] = [];
  const meal = (id: string, strCategory: unknown, strArea: unknown) => ({ idMeal: id, strMeal: `Meal ${id}`, strCategory, strArea });
  let scanPages: Record<string, unknown[] | null> = {
    a: [meal("1", "Seafood", "Filipino"), meal("2", "Chicken", "Filipino")],
    b: [meal("3", "Seafood", "France"), meal("1", "Seafood", "Filipino")], // id 1 repeated: counted once
    c: [meal("4", "Chicken", null), meal("5", "Goat", "Bad:Area"), meal("6", "", "Unknown"), { idMeal: 7, strCategory: "Ghost" }],
  };
  const catalogFetch: FetchLike = async (url) => {
    catalogCalls.push(url);
    const scan = /search\.php\?f=(.)$/.exec(url);
    if (scan) return ok({ meals: scanPages[scan[1]] ?? null });
    throw new Error(`Unexpected catalog request ${url}`);
  };
  const provider = createTheMealDbProvider({ baseUrl: "https://x.test", fetchImpl: catalogFetch, now: () => now });
  assert.equal(provider.catalogGeneratedAt?.(), null);
  const [first, concurrent] = await Promise.all([provider.listTargets(), provider.listTargets()]);
  assert.deepEqual(first.map((t) => `${t.key}=${t.candidateCount}`), [
    "area:Filipino=2", "area:France=1", "category:Chicken=2", "category:Goat=1", "category:Seafood=2",
  ], "areas come from recipe data (France), ':' / null / Unknown / empty values and non-string ids are skipped");
  assert.equal(concurrent, first, "concurrent callers share one catalog refresh");
  assert.equal(catalogCalls.length, 36, "one scan: a-z and 0-9, nothing per target");
  assert.ok(catalogCalls.every((url) => url.includes("/search.php?f=")), "no filter.php calls just to count candidates");
  assert.equal(typeof provider.catalogGeneratedAt?.(), "string");
  await provider.listTargets();
  assert.equal(catalogCalls.length, 36, "cached catalog does not call TheMealDB again");

  // After the TTL the stale catalog is returned immediately while one refresh runs.
  now += CATALOG_TTL_MS + 1;
  scanPages = { ...scanPages, d: [meal("8", "Dessert", "Japanese")] };
  const stale = await provider.listTargets();
  assert.equal(stale, first, "stale catalog served without waiting");
  await provider.listTargets(); // still refreshing: shares the in-flight scan
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(catalogCalls.length, 72, "exactly one background rescan");
  const refreshed = await provider.listTargets();
  assert.ok(refreshed.some((t) => t.key === "category:Dessert"), "refreshed catalog is used once ready");

  // With no catalog yet, a failed build is reported to the caller (the route answers 502).
  now += CATALOG_TTL_MS + 1;
  const failing = createTheMealDbProvider({ baseUrl: "https://x.test", fetchImpl: async () => fail(503), now: () => now });
  await assert.rejects(() => failing.listTargets(), /HTTP 503/, "first build failure surfaces to the caller");

  // 4) Validation against the catalog.
  const catalog: ProviderTarget[] = [
    ...first,
    { key: "category:Empty", kind: "category", value: "Empty", label: "Empty", candidateCount: 0 },
  ];
  assert.equal(validateTargetAgainstCatalog("category:Seafood", catalog).ok, true);
  assert.equal(validateTargetAgainstCatalog("filipino", catalog).ok, true, "legacy alias validates through its canonical key");
  assert.deepEqual(validateTargetAgainstCatalog("category:Pizza", catalog), { ok: false, reason: "unknown_target" });
  assert.deepEqual(validateTargetAgainstCatalog("category:Empty", catalog), { ok: false, reason: "empty_target" });
  assert.deepEqual(validateTargetAgainstCatalog("category Seafood", catalog), { ok: false, reason: "malformed" });
  assert.deepEqual(validateTargetAgainstCatalog("ingredient:chicken", catalog), { ok: false, reason: "kind_not_selectable" });

  // 5) Catalog response marks configured legacy targets and hides non-selectable kinds.
  const response = buildTargetCatalogResponse(
    provider,
    [...first, { key: "ingredient:egg", kind: "ingredient", value: "egg", label: "egg", candidateCount: 9 }],
    [{ target: "filipino", enabled: true }, { target: "breakfast", enabled: false }],
  );
  assert.equal(response.provider.id, "themealdb");
  assert.deepEqual(response.kinds, [{ kind: "category", selectable: true }, { kind: "area", selectable: true }, { kind: "ingredient", selectable: false }]);
  assert.equal(response.targets.some((t) => t.kind === "ingredient"), false);
  const filipino = response.targets.find((t) => t.key === "area:Filipino");
  assert.deepEqual([filipino?.legacyKey, filipino?.configured, filipino?.enabled], ["filipino", true, true]);
  const chicken = response.targets.find((t) => t.key === "category:Chicken");
  assert.deepEqual([chicken?.legacyKey, chicken?.configured, chicken?.enabled], [null, false, false]);

  // 6) Provider batches never look up IDs that are already imported.
  const dupFake = fakeTheMealDb({ summaries: { "c=Seafood": idList(5) } });
  const dupProvider = createTheMealDbProvider({ baseUrl: "https://x.test", fetchImpl: dupFake.fetchImpl });
  const batch = await fetchProviderTargetBatch(dupProvider, "category:Seafood", 0, 25, new Set(["5000", "5002", "5004"]));
  assert.deepEqual(batch.meals.map((m) => m.idMeal), ["5001", "5003"]);
  assert.equal(dupFake.calls.filter((u) => u.includes("lookup.php")).length, 2);

  // 7) The promotion-only insertion helper treats provider + external_recipe_id as the duplicate key.
  const queries: { sql: string; values: unknown[] }[] = [];
  const client = { query: async (sql: string, values: unknown[] = []) => {
    queries.push({ sql, values });
    if (/SELECT recipe_id FROM recipe_import_sources WHERE provider = \$1 AND external_recipe_id = \$2/.test(sql)) return { rows: [{ recipe_id: "existing-recipe" }] };
    return { rows: [] };
  } } as any;
  const outcome = await importOneDetailed(client, "run-1", {
    idMeal: "52772", strMeal: "Teriyaki Chicken Casserole", strInstructions: "1. Preheat.\n2. Bake.",
    strIngredient1: "soy sauce", strMeasure1: "3/4 cup", strIngredient2: "chicken breasts", strMeasure2: "2",
  });
  assert.equal(outcome.outcome, "duplicate");
  const lookup = queries.find((q) => q.sql.includes("FROM recipe_import_sources"));
  assert.deepEqual(lookup?.values, ["themealdb", "52772"], "dedupe key is (provider, external_recipe_id)");
  assert.equal(queries.some((q) => /INSERT INTO recipes/.test(q.sql)), false, "a duplicate is never inserted");

  console.log("Recipe provider tests passed.");
};

main().then(() => process.exit(0)).catch((error) => {
  console.error(error);
  process.exit(1);
});
