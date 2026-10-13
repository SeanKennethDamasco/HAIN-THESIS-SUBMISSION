import assert from "node:assert/strict";
import { fetchTargetedMealBatch } from "./recipeImportTargets";
import { normalizeTheMealDbMeal } from "./theMealDbNormalizer";

const response = (body: unknown) => ({ ok: true, status: 200, json: async () => body });

const main = async () => {
  const calls: string[] = [];
  const fetchMock = async (url: string) => {
    calls.push(url);
    if (url.includes("filter.php?c=Breakfast")) {
      return response({ meals: [{ idMeal: "known" }, { idMeal: "new" }, { idMeal: "later" }] });
    }
    if (url.includes("lookup.php?i=new")) {
      return response({ meals: [{ idMeal: "new", strMeal: "New breakfast", strInstructions: "1. Cook.\n2. Serve.", strIngredient1: "Egg", strMeasure1: "2" }] });
    }
    throw new Error(`Unexpected request: ${url}`);
  };

  const batch = await fetchTargetedMealBatch("https://example.test", "breakfast", 0, 1, new Set(["known"]), fetchMock);
  assert.equal(batch.meals.length, 1);
  assert.equal(batch.nextOffset, 2);
  assert.equal(batch.exhausted, false);
  assert.equal(calls.length, 2, "known IDs must not be looked up");

  const empty = await fetchTargetedMealBatch("https://example.test", "vegan", 0, 5, new Set(), async (url) => {
    assert.match(url, /filter\.php\?c=Vegan/);
    return response({ meals: null });
  });
  assert.deepEqual(empty, { meals: [], nextOffset: 0, exhausted: true });

  const breakfast = normalizeTheMealDbMeal({
    idMeal: "breakfast", strMeal: "Breakfast Eggs", strCategory: "Breakfast",
    strTags: "Brunch,Quick", strInstructions: "1. Cook.\n2. Serve.", strIngredient1: "Egg", strMeasure1: "2",
  });
  assert.deepEqual(breakfast.mealType, ["Breakfast", "Brunch"]);
  const vegetarian = normalizeTheMealDbMeal({
    idMeal: "vegetarian", strMeal: "Vegetable Stew", strCategory: "Vegetarian",
    strInstructions: "1. Cook.\n2. Serve.", strIngredient1: "Beans", strMeasure1: "1 cup",
  });
  assert.deepEqual(vegetarian.mealType, []);
  console.log("Targeted TheMealDB import tests passed.");
};

main().catch((error) => { console.error(error); process.exit(1); });
