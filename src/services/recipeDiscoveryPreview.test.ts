import assert from "node:assert/strict";
import { buildDiscoveryPreview, DiscoveryPreviewError } from "./recipeDiscoveryPreview";
import { createTheMealDbProvider, type FetchLike } from "./theMealDbProvider";

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });

const main = async () => {
  const urls: string[] = [];
  const fetchImpl: FetchLike = async (url) => {
    urls.push(url);
    if (url.includes("search.php?f=a")) return ok({ meals: [{ idMeal: "1", strMeal: "Adobo", strArea: "Filipino", strCategory: "Chicken" }] });
    if (url.includes("search.php")) return ok({ meals: null });
    if (url.includes("filter.php?a=Filipino")) {
      return ok({ meals: [{ idMeal: "1", strMeal: "Adobo", strMealThumb: "https://img.test/1.jpg" }, { idMeal: "2", strMeal: " Sinigang " }, { idMeal: 3, strMeal: "Bad id" }, { idMeal: "4" }] });
    }
    throw new Error(`Unexpected provider request ${url}`);
  };
  const provider = createTheMealDbProvider({ baseUrl: "https://x.test", fetchImpl });
  const sql: string[] = [];
  const query = async (text: string, values: unknown[]) => {
    sql.push(text);
    assert.deepEqual(values, ["themealdb", ["1", "2"]]);
    return { rows: [{ external_recipe_id: "1" }] };
  };

  const preview = await buildDiscoveryPreview(provider, query, "filipino", undefined);
  assert.equal(preview.target.key, "area:Filipino", "a legacy alias resolves to its catalog target");
  assert.equal(preview.total, 2, "malformed provider rows are dropped");
  assert.deepEqual(preview.results, [
    { externalId: "1", title: "Adobo", sourceUrl: "https://www.themealdb.com/meal/1", alreadyImported: true },
    { externalId: "2", title: "Sinigang", sourceUrl: "https://www.themealdb.com/meal/2", alreadyImported: false },
  ], "only titles and source links are returned; no image or recipe content");
  assert.equal(preview.rights.status, "not_established");
  assert.equal(urls.some((url) => url.includes("lookup.php")), false, "full recipe content is never fetched");
  assert.ok(sql.every((text) => /^SELECT\b/.test(text.trim())), "the preview only reads");

  const limited = await buildDiscoveryPreview(provider, async () => ({ rows: [] }), "area:Filipino", "1");
  assert.equal(limited.results.length, 1);
  assert.equal(limited.total, 2);

  for (const limit of ["0", "25", "x"]) {
    await assert.rejects(() => buildDiscoveryPreview(provider, query, "area:Filipino", limit), DiscoveryPreviewError);
  }
  for (const target of ["ingredient:egg", "area:Atlantis", "", undefined]) {
    await assert.rejects(() => buildDiscoveryPreview(provider, query, target, undefined), DiscoveryPreviewError);
  }
  console.log("Recipe discovery preview tests passed.");
};

main().catch((error) => { console.error(error); process.exitCode = 1; });
