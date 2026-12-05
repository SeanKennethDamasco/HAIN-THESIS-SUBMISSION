import assert from "node:assert/strict";
import { describeRecipeTaxonomy, regionQualityIssues } from "./recipeTaxonomyDescriptor";

const { dimensions, qualityIssues } = describeRecipeTaxonomy();
assert.deepEqual(
  dimensions.map((dimension) => dimension.id),
  ["cuisine", "region", "ingredients", "allergens", "dietaryTags", "foodCategory", "mealType", "courseType"],
);
const byId = Object.fromEntries(dimensions.map((dimension) => [dimension.id, dimension]));
assert.equal(byId.ingredients.vocabulary, "free_text");
assert.equal(byId.ingredients.values, null, "ingredients are not rendered as a controlled vocabulary");
assert.equal(byId.allergens.safetyCritical, true);
assert.equal(byId.allergens.values?.length, 11);
assert.equal(byId.cuisine.cardinality, "single");
assert.equal(byId.region.cardinality, "single");
assert.ok(byId.dietaryTags.values?.includes("Vegan"));
for (const dimension of dimensions) {
  if (dimension.vocabulary === "controlled") assert.ok(dimension.values && dimension.values.length > 0, `${dimension.id} has values`);
}

// The current region list mixes island groups and administrative regions.
assert.equal(qualityIssues.length, 1);
assert.equal(qualityIssues[0].dimension, "region");
assert.match(qualityIssues[0].detail, /Luzon/);
assert.match(qualityIssues[0].detail, /Calabarzon/);
assert.deepEqual(regionQualityIssues(["Calabarzon", "Central Luzon"]), [], "only administrative regions is consistent");
assert.deepEqual(regionQualityIssues(["Luzon", "Visayas"]), [], "only island groups is consistent");

console.log("Recipe taxonomy descriptor tests passed.");
