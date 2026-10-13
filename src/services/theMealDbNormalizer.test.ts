import assert from "node:assert/strict";
import { ingredientSimilarity, normalizeTheMealDbMeal, validateImportedRecipe } from "./theMealDbNormalizer";

const normalized = normalizeTheMealDbMeal({
  idMeal: "52772", strMeal: "Teriyaki Chicken Casserole", strArea: "Japanese", strCategory: "Chicken",
  strInstructions: "1. Heat the oven.\n2. Bake until cooked.", strIngredient1: "Chicken",
  strMeasure1: "3/4 cup", strIngredient2: "Broccoli", strMeasure2: "to taste", strTags: "Meat,Casserole",
});

assert.equal(validateImportedRecipe(normalized), null);
assert.deepEqual(normalized.ingredients[0], { name: "Chicken", amount: "3/4", unit: "cup", preparation: null });
assert.deepEqual(normalized.ingredients[1], { name: "Broccoli", amount: null, unit: "to taste", preparation: null });
assert.deepEqual(normalizeTheMealDbMeal({
  idMeal: "qa-measure", strMeal: "Measure", strInstructions: "1. Mix.\n2. Serve.",
  strIngredient1: "Oil", strMeasure1: "1 1/2 tbsp", strIngredient2: "Salt", strMeasure2: "",
}).ingredients, [
  { name: "Oil", amount: "1 1/2", unit: "tbsp", preparation: null },
  { name: "Salt", amount: null, unit: null, preparation: null },
]);
assert.equal(normalized.instructions.length, 2);
assert.equal(ingredientSimilarity(normalized.ingredients, [{ name: "chicken" }, { name: "broccoli" }]), 1);
assert.equal(validateImportedRecipe({ ...normalized, instructions: ["Only one step"] }), "Recipe needs at least two instruction steps.");
assert.equal(validateImportedRecipe({ ...normalized, ingredients: [] }), "Recipe needs at least one ingredient.");
console.log("TheMealDB normalization tests passed.");
