import assert from "node:assert/strict";
import {
  CANONICAL_ALLERGENS,
  normalizeDietaryTags,
  normalizeFoodCategory,
  normalizeKnownAllergens,
  normalizeMealTypes,
} from "./recipeMetadataTaxonomy";

assert.deepEqual(
  normalizeDietaryTags(["Vegan", "Greasy", "Warm", "HangoverFood", "Gluten-Free"], "Vegan"),
  ["Vegan", "Gluten-Free", "Vegetarian"],
);
assert.deepEqual(normalizeDietaryTags(["Pescatarian", "BBQ"], null), ["Pescatarian"]);
assert.deepEqual(normalizeDietaryTags(["Keto-Friendly", "Egg-Free"], null), []);

assert.deepEqual(normalizeMealTypes(["Brunch", "Dinner", "Warm"], "Breakfast"), ["Breakfast", "Brunch", "Dinner"]);
assert.deepEqual(normalizeFoodCategory("Chicken"), ["Protein"]);
assert.deepEqual(normalizeFoodCategory("Seafood"), ["Seafood"]);
assert.deepEqual(normalizeFoodCategory("Vegetarian"), []);
assert.deepEqual(normalizeFoodCategory("Dessert"), []);

assert.deepEqual(normalizeKnownAllergens(["Contains Soy", "Contains Nuts", "Gluten-Free"]), ["soybean", "tree nuts", "peanuts"]);
assert.deepEqual(CANONICAL_ALLERGENS, [
  "milk", "egg", "fish", "shellfish", "tree nuts", "peanuts",
  "wheat", "soybean", "sesame", "mustard", "celery",
]);

console.log("Recipe metadata taxonomy tests passed.");
