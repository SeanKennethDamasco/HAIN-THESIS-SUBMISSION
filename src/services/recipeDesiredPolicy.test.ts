import assert from "node:assert/strict";
import { emptyDesiredRecipePolicy, evaluateDesiredRecipe, PolicyValidationError, previewProviderDiscovery, validateDesiredRecipePolicy } from "./recipeDesiredPolicy";
import type { CandidateEvidence } from "./recipeDesiredPolicy";
import type { ProviderTarget } from "./recipeProvider";

const source = (values: string[], complete = true) => ({ values, evidence: ["TheMealDB area/category"], kind: "provider" as const, complete });
const reviewed = (values: string[]) => ({ values, evidence: ["Human review"], kind: "reviewed" as const, complete: true });
const policy = emptyDesiredRecipePolicy();
assert.equal(evaluateDesiredRecipe(policy, {}).result, "MATCH");
policy.cuisine = ["Filipino"];
assert.equal(evaluateDesiredRecipe(policy, { cuisine: source(["Filipino"]) }).result, "MATCH");
policy.cuisine = ["Filipino", "Japanese"];
assert.equal(evaluateDesiredRecipe(policy, { cuisine: source(["Japanese"]) }).result, "MATCH");
assert.equal(evaluateDesiredRecipe(policy, { cuisine: source(["Thai"]) }).result, "REJECT");
assert.equal(evaluateDesiredRecipe(policy, {}).result, "REVIEW_REQUIRED");
assert.equal(evaluateDesiredRecipe(policy, { cuisine: { ...source(["Japanese"]), conflicting: true } }).result, "REVIEW_REQUIRED");
assert.equal(evaluateDesiredRecipe(policy, { cuisine: { ...source(["Japanese"]), evidence: [] } }).result, "REVIEW_REQUIRED");
policy.mealType = ["Dinner"];
assert.equal(evaluateDesiredRecipe(policy, { cuisine: source(["Japanese"]), mealType: reviewed(["Dinner"]) }).result, "MATCH");
assert.equal(evaluateDesiredRecipe(policy, { cuisine: source(["Japanese"]) }).result, "REVIEW_REQUIRED");
assert.equal(evaluateDesiredRecipe(policy, { cuisine: source(["Thai"]) }).result, "REJECT", "A reliable contradiction takes precedence over other missing evidence.");
policy.dietaryTags = ["Vegetarian", "Vegan"];
assert.equal(evaluateDesiredRecipe(policy, { cuisine: source(["Japanese"]), mealType: reviewed(["Dinner"]), dietaryTags: reviewed(["Vegan", "Vegetarian"]) }).result, "MATCH");
assert.equal(evaluateDesiredRecipe(policy, { cuisine: source(["Japanese"]), mealType: reviewed(["Dinner"]), dietaryTags: reviewed(["Halal"]) }).result, "REJECT");
const sensitive = emptyDesiredRecipePolicy(); sensitive.dietaryTags = ["Halal"];
assert.equal(evaluateDesiredRecipe(sensitive, { dietaryTags: source(["Halal"]) }).result, "REVIEW_REQUIRED");
assert.equal(evaluateDesiredRecipe(sensitive, { dietaryTags: reviewed(["Halal"]) }).result, "MATCH");
policy.excludedAllergens = ["peanuts"];
const base: CandidateEvidence = { cuisine: source(["Japanese"]), mealType: reviewed(["Dinner"]), dietaryTags: reviewed(["Vegan"]) };
assert.equal(evaluateDesiredRecipe(policy, { ...base, allergens: { ...reviewed(["peanuts"]), status: "reviewed" } }).result, "REJECT");
assert.equal(evaluateDesiredRecipe(policy, { ...base, allergens: { ...source([]), status: "unknown" } }).result, "REVIEW_REQUIRED");
assert.equal(evaluateDesiredRecipe(policy, { ...base, allergens: { ...source(["peanuts"]), status: "unknown" } }).result, "REJECT", "An explicit allergen warning excludes the candidate even before full review.");
assert.equal(evaluateDesiredRecipe(policy, { ...base, allergens: { ...reviewed([]), status: "reviewed" } }).result, "MATCH");
assert.equal(evaluateDesiredRecipe(policy, { ...base, allergens: { values: ["peanuts"], evidence: ["AI guess"], kind: "ai", complete: false, status: "unknown" } }).result, "REVIEW_REQUIRED");
assert.deepEqual(evaluateDesiredRecipe(policy, { ...base, allergens: { ...source([]), status: "unknown" } }).dimensions.map((item) => item.dimension), ["cuisine", "dietaryTags", "mealType", "excludedAllergens"]);
assert.throws(() => validateDesiredRecipePolicy({ ...emptyDesiredRecipePolicy(), foodCategory: ["Poultry"] }), PolicyValidationError);
assert.throws(() => validateDesiredRecipePolicy({ ...emptyDesiredRecipePolicy(), ingredients: ["chicken"] }), PolicyValidationError);
assert.throws(() => validateDesiredRecipePolicy({ ...emptyDesiredRecipePolicy(), cuisine: ["Filipino", "Filipino"] }), PolicyValidationError);
const catalog: ProviderTarget[] = [
  { key: "area:Filipino", kind: "area", value: "Filipino", label: "Filipino", candidateCount: 20 },
  { key: "category:Vegetarian", kind: "category", value: "Vegetarian", label: "Vegetarian", candidateCount: 80 },
  { key: "category:Dessert", kind: "category", value: "Dessert", label: "Dessert", candidateCount: 50 },
];
const previewPolicy = emptyDesiredRecipePolicy();
previewPolicy.cuisine = ["Filipino", "Japanese"];
previewPolicy.dietaryTags = ["Vegetarian"];
previewPolicy.region = ["Luzon"];
previewPolicy.courseType = ["Dessert", "Main Course"];
previewPolicy.excludedAllergens = ["peanuts"];
const hints = previewProviderDiscovery(previewPolicy, catalog).hints;
assert.deepEqual(hints.find((hint) => hint.value === "Filipino")?.targetKeys, ["area:Filipino"]);
assert.deepEqual(hints.find((hint) => hint.value === "Vegetarian")?.targetKeys, ["category:Vegetarian"]);
assert.deepEqual(hints.find((hint) => hint.value === "Dessert")?.targetKeys, ["category:Dessert"]);
for (const value of ["Japanese", "Luzon", "Main Course", "peanuts"]) assert.deepEqual(hints.find((hint) => hint.value === value)?.targetKeys, []);
assert.ok(hints.every((hint) => hint.postFetchEvaluation));
console.log("Desired recipe policy evaluator and provider discovery tests passed.");
