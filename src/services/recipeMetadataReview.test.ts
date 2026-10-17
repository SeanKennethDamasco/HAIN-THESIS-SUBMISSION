import assert from "node:assert/strict";
import type { Pool } from "pg";
import { verifyToken } from "../middleware/verifyToken";
import { requireRole } from "../middleware/requireRole";
import {
  buildRecipeMetadataReviewWhere,
  getRecipeMetadataReview,
  normalizeReviewMetadataValues,
  parseRecipeMetadataReviewFilters,
} from "./recipeMetadataReview";

const filters = parseRecipeMetadataReviewFilters({
  missing: "cuisine,meal_type,allergens",
  noncanonical: "dietary_tags,allergens,food_category,meal_type,course_type",
  allergen_status: "unknown",
  legacy_ingredients: "true",
  imported: "true",
  provider: "themealdb",
  search: "Cabbage",
  page: "2",
  limit: "250",
});
assert.deepEqual(filters.missing, ["cuisine", "meal_type", "allergens"]);
assert.deepEqual(filters.noncanonical, ["dietary_tags", "allergens", "food_category", "meal_type", "course_type"]);
assert.equal(filters.limit, 100, "result limit is capped");
assert.equal(filters.page, 2);
assert.throws(() => parseRecipeMetadataReviewFilters({ missing: "password" }), /Unsupported missing field/);
assert.throws(() => parseRecipeMetadataReviewFilters({ allergen_status: "allergen-free" }), /allergen_status/);
assert.throws(() => parseRecipeMetadataReviewFilters({ imported: "yes" }), /must be true or false/);

assert.deepEqual(normalizeReviewMetadataValues(["Breakfast", null, "Lunch"]), ["Breakfast", "Lunch"]);
assert.deepEqual(normalizeReviewMetadataValues("[\"Vegan\",\"Vegetarian\"]"), ["Vegan", "Vegetarian"]);
assert.deepEqual(normalizeReviewMetadataValues("Vegan, Vegetarian"), ["Vegan", "Vegetarian"]);
assert.deepEqual(normalizeReviewMetadataValues({ "Gluten-Free": true, Vegan: true }), ["Gluten-Free", "Vegan"]);

const where = buildRecipeMetadataReviewWhere(filters);
assert.match(where.whereSql, /jsonb_array_elements_text/);
assert.match(where.whereSql, /jsonb_typeof\(r\.ingredients\)/);
assert.match(where.whereSql, /recipe_import_sources/);
assert.match(where.whereSql, /r\.allergen_status = \$\d+/);
assert.equal(where.values.includes("Cabbage"), false, "search is parameterized as a pattern");
assert.ok(where.values.includes("%Cabbage%"));

const queryCalls: Array<{ sql: string; values: unknown[] }> = [];
const executor = {
  query: async (sql: string, values: unknown[] = []) => {
    queryCalls.push({ sql, values });
    if (sql.includes("COUNT(*)::int AS total")) return { rows: [{ total: 125 }] };
    return { rows: [{
      recipe_id: "imported-1",
      title: "Cabbage curry",
      source: "official",
      status: "approved",
      cuisine: null,
      region: null,
      dietary_tags: "Vegan, plant-based",
      meal_type: ["Dinner"],
      food_category: { Vegetable: true },
      course_type: [],
      allergens: [],
      allergen_status: "unknown",
      ingredients: { cabbage: { amount: null, unit: null } },
      instructions: ["Cook until tender, then serve."],
      import_providers: "themealdb",
      external_recipe_ids: "52999",
    }] };
  },
} as unknown as Pool;

const run = async () => {
  const result = await getRecipeMetadataReview({ page: 2, limit: 10, allergenStatus: "unknown" }, executor);
  assert.equal(result.pagination.total, 125);
  assert.equal(result.pagination.totalPages, 13);
  assert.equal(result.recipes[0].recipe_id, "imported-1");
  assert.deepEqual(result.recipes[0].qualityFlags.missingFields, ["cuisine", "region", "course_type"]);
  assert.deepEqual(result.recipes[0].qualityFlags.noncanonicalValues.dietary_tags, ["plant-based"]);
  assert.equal(result.recipes[0].qualityFlags.allergenReviewStatusUnknown, true);
  assert.equal(result.recipes[0].qualityFlags.allergenDeclarationsMissing, true);
  assert.equal(result.recipes[0].qualityFlags.legacyIngredientFormat, true);
  assert.equal("allergenFree" in result.recipes[0].qualityFlags, false);
  assert.deepEqual(queryCalls[1].values.slice(-2), [10, 10], "page two has a stable offset");
  assert.match(queryCalls[1].sql, /LIMIT \$\d+ OFFSET \$\d+/);

const invokeMiddleware = async (middleware: Function, req: any) => {
  let statusCode = 200;
  let body: unknown;
  let nextCalled = false;
  const res = { status(code: number) { statusCode = code; return this; }, json(value: unknown) { body = value; return this; } };
  await middleware(req, res, () => { nextCalled = true; });
  return { statusCode, body, nextCalled };
};
const missingToken = await invokeMiddleware(verifyToken, { headers: {} });
assert.equal(missingToken.statusCode, 401);
assert.equal(missingToken.nextCalled, false);
const moderator = await invokeMiddleware(requireRole(["super_admin", "admin"]), { user: { role: "moderator" } });
assert.equal(moderator.statusCode, 403);
assert.equal(moderator.nextCalled, false);
const admin = await invokeMiddleware(requireRole(["super_admin", "admin"]), { user: { role: "admin" } });
assert.equal(admin.nextCalled, true);

console.log("Recipe metadata review tests passed.");
};

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
