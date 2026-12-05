import assert from "node:assert/strict";
import { ingredientSimilarity, normalizeInstructions, normalizeTheMealDbMeal, validateImportedRecipe } from "./theMealDbNormalizer";

const normalized = normalizeTheMealDbMeal({
  idMeal: "52772", strMeal: "Teriyaki Chicken Casserole", strArea: "Japanese", strCategory: "Chicken",
  strInstructions: "1. Heat the oven.\n2. Bake until cooked.", strIngredient1: "Chicken",
  strMeasure1: "3/4 cup", strIngredient2: "Broccoli", strMeasure2: "to taste", strTags: "Meat,Casserole",
});

assert.equal(validateImportedRecipe(normalized), null);
assert.deepEqual(normalized.dietaryTags, []);
assert.deepEqual(normalized.allergens, []);
assert.equal(normalized.allergenStatus, "unknown");
assert.equal(normalized.cuisine, "Japanese", "TheMealDB area is retained as cuisine");
assert.equal(normalized.region, null, "TheMealDB area is not copied into region");
assert.equal(normalized.externalMetadata.area, "Japanese", "raw area metadata remains preserved");
const unsupportedArea = normalizeTheMealDbMeal({
  idMeal: "unsupported-area", strMeal: "Test Dish", strArea: "East Asia", strCategory: "Chicken",
  strInstructions: "1. Cook.\n2. Serve.", strIngredient1: "Chicken",
});
assert.equal(unsupportedArea.cuisine, null, "unmapped source areas do not enter the cuisine taxonomy");
assert.equal(unsupportedArea.externalMetadata.area, "East Asia", "unmapped source area remains available as evidence");
assert.deepEqual(unsupportedArea.courseType, [], "protein category is not enough to infer Main Course");
assert.deepEqual(normalizeTheMealDbMeal({
  idMeal: "mapped-area", strMeal: "Test Dish", strArea: "Philippines", strCategory: "Dessert",
  strInstructions: "1. Cook.\n2. Serve.", strIngredient1: "Rice",
}).cuisine, "Filipino", "explicitly supported source area aliases map to canonical cuisine");
assert.deepEqual(normalizeTheMealDbMeal({
  idMeal: "unsupported-course", strMeal: "Test Dish", strCategory: "Vegan",
  strInstructions: "1. Cook.\n2. Serve.", strIngredient1: "Rice",
}).courseType, [], "dietary categories are not mapped to a course");
assert.deepEqual(normalizeTheMealDbMeal({
  idMeal: "explicit-courses", strMeal: "Test Dish", strCategory: "Starter",
  strInstructions: "1. Cook.\n2. Serve.", strIngredient1: "Rice",
}).courseType, ["Appetizer"]);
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
assert.deepEqual(normalizeInstructions(`STEP 1
Heat oven to 180C/fan 160C/gas 4. Remove the tough central stalk from the cabbage leaves. Bring a large pan of salted water to the boil, add the cabbage, then cook for just 1-2 mins until the leaves are starting to wilt.
STEP 2
Heat the oil in a pan, add the onion, then fry for 5 mins until slightly browned. Add the rosemary and celery, then cook for 8 mins more.
STEP 3
Spoon a little stuffing onto a cabbage leaf, roll up and fold in the sides to enclose the filling.`), [
  "Heat oven to 180C/fan 160C/gas 4. Remove the tough central stalk from the cabbage leaves. Bring a large pan of salted water to the boil, add the cabbage, then cook for just 1-2 mins until the leaves are starting to wilt.",
  "Heat the oil in a pan, add the onion, then fry for 5 mins until slightly browned. Add the rosemary and celery, then cook for 8 mins more.",
  "Spoon a little stuffing onto a cabbage leaf, roll up and fold in the sides to enclose the filling.",
]);
assert.deepEqual(normalizeInstructions("1. Toss cabbage, onion, and salt. 2. Cook until tender, then serve."), [
  "Toss cabbage, onion, and salt.",
  "Cook until tender, then serve.",
]);
assert.deepEqual(normalizeInstructions("Add the redacted ingredients to a bowl.\r\nMix until combined.\r\nBake until set."), [
  "Add the redacted ingredients to a bowl.",
  "Mix until combined.",
  "Bake until set.",
], "CRLF-separated standalone cooking actions remain separate steps");

// These redacted fixtures model the confirmed single-newline format for the
// five affected provider IDs; they do not reproduce production recipe text.
const affectedCrLfSamples = [
  ["53394", "Add [redacted ingredient] to a pan.\r\nHeat until [redacted]."],
  ["53391", "Mix [redacted ingredients].\r\nBake until [redacted]."],
  ["53395", "Bring [redacted liquid] to a boil.\r\nAdd [redacted ingredient] and cook."],
  ["53388", "Chop [redacted ingredient].\r\nStir into [redacted mixture]."],
  ["52769", "Pour [redacted mixture] into a dish.\r\nBake until [redacted]."],
] as const;
for (const [externalId, rawInstructions] of affectedCrLfSamples) {
  const recipe = normalizeTheMealDbMeal({ idMeal: externalId, strMeal: "Redacted fixture", strInstructions: rawInstructions });
  assert.equal(recipe.instructions.length, 2, `${externalId}: each standalone action line is retained`);
  assert.equal(validateImportedRecipe({ ...normalized, externalId, instructions: recipe.instructions }), null);
}

assert.deepEqual(normalizeInstructions("The sauce should become glossy\r\nwhile the mixture thickens slowly."), [
  "The sauce should become glossy while the mixture thickens slowly.",
], "ambiguous descriptive prose and wrapped lines are not split");
assert.deepEqual(normalizeInstructions("Stir the flour and\r\ncook for two minutes."), [
  "Stir the flour and cook for two minutes.",
], "a line ending in an open conjunction is treated as a wrapped continuation");
assert.deepEqual(normalizeInstructions("Add flour to the bowl. Stir until combined."), [
  "Add flour to the bowl. Stir until combined.",
], "sentence periods alone do not create steps");
assert.deepEqual(normalizeInstructions("Heat the pan.\r\n\r\nAdd the mixture."), [
  "Heat the pan.",
  "Add the mixture.",
], "blank paragraphs remain separate steps");
assert.deepEqual(normalizeInstructions("STEP 1\r\nHeat the pan.\r\nSTEP 2\r\nAdd the mixture."), [
  "Heat the pan.",
  "Add the mixture.",
], "explicit step labels remain supported");
assert.deepEqual(normalizeInstructions("Sauté the onions.\r\nAdd the redacted ingredients."), [
  "Sauté the onions.",
  "Add the redacted ingredients.",
], "accented cooking verbs are recognized safely");
assert.deepEqual(normalizeInstructions("Serve immediately."), ["Serve immediately."], "a genuine single step is not duplicated");
assert.deepEqual(normalizeInstructions("   \r\n  "), [], "empty malformed instruction text stays empty");
assert.equal(ingredientSimilarity(normalized.ingredients, [{ name: "chicken" }, { name: "broccoli" }]), 1);
assert.equal(validateImportedRecipe({ ...normalized, instructions: ["Only one step"] }), "Recipe needs at least two instruction steps.");
assert.equal(validateImportedRecipe({ ...normalized, ingredients: [] }), "Recipe needs at least one ingredient.");
const normalizedMetadata = normalizeTheMealDbMeal({
  idMeal: "metadata", strMeal: "Vegan breakfast", strCategory: "Vegan",
  strInstructions: "1. Mix.\n2. Serve.", strIngredient1: "Tofu", strMeasure1: "1 cup",
  strTags: "Vegan,Greasy,Gluten-Free,HangoverFood,Brunch",
});
assert.deepEqual(normalizedMetadata.dietaryTags, ["Vegan", "Gluten-Free", "Vegetarian"]);
assert.deepEqual(normalizedMetadata.mealType, ["Brunch"]);
assert.deepEqual(normalizedMetadata.foodCategory, []);
assert.deepEqual(normalizedMetadata.allergens, []);
assert.equal(normalizedMetadata.allergenStatus, "unknown");
console.log("TheMealDB normalization tests passed.");
