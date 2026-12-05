import assert from "node:assert/strict";
import {
  getRecipeDatasetAnalytics,
  normalizeDeclaredAllergenValues,
  recipeDatasetAnalyticsSqlForTests,
} from "./recipeDatasetAnalytics";
import type { Pool } from "pg";

const queryCalls: Array<{ sql: string; values?: unknown[] }> = [];
const executor = {
  query: async (sql: string, values?: unknown[]) => {
    queryCalls.push({ sql, values });
    if (sql.includes("'source'::text AS dimension")) {
      return { rows: [
        { dimension: "source", value: "official", count: "4" },
        { dimension: "source", value: "user", count: 1 },
        { dimension: "status", value: "approved", count: 5 },
      ] };
    }
    if (sql.includes("WITH field_values AS")) {
      return { rows: [
        { result_type: "distribution", field: "meal_type", value: "Breakfast", count: "2" },
        { result_type: "distribution", field: "meal_type", value: "Dinner", count: 3 },
        { result_type: "distribution", field: "food_category", value: "Rice", count: 2 },
        { result_type: "taxonomy", field: "meal_type", canonical_values: 3, legacy_values: 1, records_with_legacy_values: 1 },
        { result_type: "distribution", field: "declared_allergens", value: "milk", count: 2 },
        { result_type: "distribution", field: "declared_allergens", value: "wheat", count: 1 },
        { result_type: "distribution", field: "declared_allergens", value: "shellfish", count: 1 },
      ] };
    }
    if (sql.includes("AS missing_cuisine")) {
      return { rows: [{
        total: 5,
        missing_cuisine: 1,
        missing_region: 2,
        missing_ingredients: 0,
        missing_instructions: 1,
        missing_food_category: 0,
        missing_dietary_tags: 2,
        missing_meal_type: 1,
        missing_course_type: 0,
        allergen_unknown: 4,
        allergen_reviewed: 1,
        allergen_invalid_status: 0,
        allergen_records_with_values: 3,
        allergen_records_without_values: 2,
        reviewed_without_declared_allergens: 1,
        unknown_with_stored_values: 3,
        ingredients_array: 3,
        ingredients_string: 1,
        ingredients_object: 1,
        ingredients_sql_null: 0,
        ingredients_other: 0,
        allergens_array: 3,
        allergens_string: 1,
        allergens_object: 0,
        allergens_sql_null: 1,
        allergens_other: 0,
        substitution_object: 3,
        substitution_array: 1,
        substitution_string: 0,
        substitution_sql_null: 1,
        substitution_other: 0,
        substitutions_string: 0,
        substitutions_array: 5,
        substitutions_object: 0,
        substitutions_sql_null: 0,
        substitutions_other: 0,
        substitution_either: 4,
      }] };
    }
    if (sql.includes("FROM recipe_import_sources")) {
      return { rows: [{ value: "themealdb", count: "2" }] };
    }
    if (sql.includes("FROM recipe_vector_sync_jobs")) {
      return { rows: [{ tracked: 3, synced: 2, pending: 1, retrying: 0, processing: 0, with_errors: 0, ready: 1 }] };
    }
    throw new Error("Unexpected analytics query in test.");
  },
} as unknown as Pool;

const run = async () => {
  const analytics = await getRecipeDatasetAnalytics(executor);

  assert.equal(queryCalls.length, 5);
  assert.equal(analytics.totals.recipes, 5);
  assert.deepEqual(analytics.totals.bySource, [
    { value: "official", count: 4 },
    { value: "user", count: 1 },
  ]);
  assert.deepEqual(analytics.totals.byStatus, [{ value: "approved", count: 5 }]);
  assert.equal(analytics.totals.imported, 2);
  assert.deepEqual(analytics.distributions.mealType, [
    { value: "Breakfast", count: 2 },
    { value: "Dinner", count: 3 },
  ]);
  assert.deepEqual(analytics.distributions.declaredAllergens, [
    { value: "milk", count: 2 },
    { value: "wheat", count: 1 },
    { value: "shellfish", count: 1 },
  ]);
  assert.deepEqual(analytics.metadata.completeness.fields.cuisine, { present: 4, missing: 1 });
  assert.deepEqual(analytics.metadata.canonicalTaxonomy.meal_type, {
    canonicalValues: 3,
    legacyValues: 1,
    recordsWithLegacyValues: 1,
  });
  assert.deepEqual(analytics.metadata.allergens.reviewStatus, { unknown: 4, reviewed: 1, invalid: 0 });
  assert.deepEqual(analytics.metadata.allergens.declarations, {
    recordsWithStoredValues: 3,
    recordsWithoutStoredValues: 2,
    reviewedWithoutDeclaredAllergens: 1,
    unknownWithStoredValues: 3,
  });
  assert.deepEqual(analytics.metadata.formats.ingredients, {
    array: 3, string: 1, object: 1, sqlNull: 0, other: 0,
  });
  assert.equal(analytics.metadata.substitutions.recordsWithEitherFormat, 4);
  assert.deepEqual(analytics.metadata.formats.substitution, {
    object: 3, array: 1, string: 0, sqlNull: 1, other: 0,
  });
  assert.deepEqual(analytics.metadata.formats.substitutions, {
    object: 0, array: 5, string: 0, sqlNull: 0, other: 0,
  });
  assert.deepEqual(analytics.pineconeQueueHealth, {
    label: "Recipe vector sync queue health; this does not represent total Pinecone index coverage.",
    tracked: 3,
    synced: 2,
    pending: 1,
    retrying: 0,
    processing: 0,
    withErrors: 0,
    ready: 1,
  });
  assert.doesNotMatch(JSON.stringify(analytics), /allergen.free|allergenFree/i);

  assert.deepEqual(normalizeDeclaredAllergenValues(["Milk", "Dairy", "Gluten", "unmapped allergen"]), ["milk", "wheat"]);
  assert.deepEqual(normalizeDeclaredAllergenValues("Contains Dairy, soy sauce"), ["milk", "wheat", "soybean"]);
  assert.deepEqual(normalizeDeclaredAllergenValues({ dairy: true, milk: true, "mystery warning": true }), ["milk"]);
  assert.deepEqual(normalizeDeclaredAllergenValues('["Eggs", "egg", "unknown label"]'), ["egg"]);

  const distributionSql = recipeDatasetAnalyticsSqlForTests.distributionSql;
  assert.match(distributionSql, /COUNT\(DISTINCT recipe_id\)/);
  assert.match(distributionSql, /jsonb_array_elements_text/);
  assert.match(distributionSql, /jsonb_object_keys/);
  assert.match(distributionSql, /regexp_split_to_table/);
  assert.match(distributionSql, /declared_allergens/);
  assert.match(distributionSql, /COUNT\(DISTINCT recipe_id\)/);
  assert.match(distributionSql, /soy sauce/);
  assert.match(distributionSql, /ELSE ARRAY\[\]::text\[\]/);
  assert.deepEqual(queryCalls.find((call) => call.sql === distributionSql)?.values, [
    ["All Day", "Breakfast", "Brunch", "Lunch", "Dinner", "Snack", "Midnight Snack"],
    ["Legumes", "Bread", "Rice", "Fruit", "Protein", "Grain", "Egg", "Vegetable", "Nuts", "Seafood", "Beverage", "Dairy", "Condiment", "Noodles", "Pasta", "Rice Cake"],
    ["Vegetarian", "Vegan", "Low-Carb", "Dairy-Free", "Soy-Free", "Gluten-Free", "Pescatarian", "Halal"],
    ["Appetizer", "Starch", "Main Course", "Side Course", "Palate Cleanser", "Dessert", "Soup", "Salad"],
    ["milk", "egg", "fish", "shellfish", "tree nuts", "peanuts", "wheat", "soybean", "sesame", "mustard", "celery"],
  ]);

  console.log("Recipe dataset analytics tests passed.");
};

void run();
