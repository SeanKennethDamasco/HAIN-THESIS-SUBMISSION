import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { loadRecipeTaxonomy, orderedTaxonomyDimensions, parseTaxonomyResponse } from "./recipeTaxonomyUiModel.ts";

const dimensionIds = ["cuisine", "region", "ingredients", "allergens", "dietaryTags", "foodCategory", "mealType", "courseType"];
const dimension = (id) => ({ id, label: id, column: id, cardinality: "multiple", vocabulary: "controlled", values: ["Example"], source: "Verified source evidence", safetyCritical: id === "allergens" });

test("complete taxonomy response retains all eight dimensions and quality warnings", () => {
  const parsed = parseTaxonomyResponse({ dimensions: [...dimensionIds].reverse().map(dimension), qualityIssues: [{ dimension: "region", severity: "warning", title: "Region warning", detail: "Island groups and administrative regions are mixed." }] });
  assert.deepEqual(parsed.missingDimensions, []);
  assert.deepEqual(orderedTaxonomyDimensions(parsed.dimensions).map((entry) => entry.id), dimensionIds);
  assert.equal(parsed.dimensions.find((entry) => entry.id === "allergens").safetyCritical, true);
  assert.equal(parsed.qualityIssues[0].dimension, "region");
});

test("partial taxonomy is reported without fabricating missing dimensions", () => {
  const parsed = parseTaxonomyResponse({ dimensions: [dimension("cuisine"), dimension("region")] });
  assert.deepEqual(parsed.missingDimensions, dimensionIds.slice(2));
  assert.deepEqual(parsed.qualityIssues, []);
});

test("missing or invalid taxonomy data fails clearly", () => {
  assert.throws(() => parseTaxonomyResponse(null), /incomplete taxonomy/);
  assert.throws(() => parseTaxonomyResponse({ dimensions: null }), /incomplete taxonomy/);
});

test("taxonomy loader uses authenticated GET and supports mocked API failure", async () => {
  let request;
  const data = { dimensions: [dimensionIds.map(dimension)[0]], qualityIssues: [] };
  const result = await loadRecipeTaxonomy("http://localhost:3001", "fake-test-token", async (url, options) => {
    request = { url, options };
    return { ok: true, status: 200, json: async () => data };
  });
  assert.equal(request.url, "http://localhost:3001/api/recipes/taxonomy");
  assert.equal(request.options.headers.Authorization, "Bearer fake-test-token");
  assert.deepEqual(result.missingDimensions, dimensionIds.slice(1));
  await assert.rejects(loadRecipeTaxonomy("http://localhost:3001", "fake-test-token", async () => ({
    ok: false, status: 503, json: async () => ({ message: "Taxonomy temporarily unavailable." }),
  })), /temporarily unavailable/);
});

test("taxonomy UI keeps region and allergen guidance read-only and shows coverage analytics", async () => {
  const source = await readFile(new URL("./RecipeTaxonomyPanel.tsx", import.meta.url), "utf8");
  assert.match(source, /qualityIssues\.map/);
  assert.match(source, /Safety-critical\. Unknown allergen status is not allergen-free/);
  assert.match(source, /Ingredient names are read from recipe ingredient data and normalization/);
  assert.match(source, /RecipeDatasetAnalytics token=\{token\}/);
  assert.doesNotMatch(source, /method:\s*["'](PATCH|POST|PUT|DELETE)["']/);
});
