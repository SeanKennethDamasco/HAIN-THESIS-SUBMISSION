// Allergen safety — the checks that decide whether a user with an allergy
// is shown a dish. A failure here means a real allergen could slip through.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canonicalUserAllergen,
  detectAllergens,
  recipeAllergenConflicts,
  recipeAllergenTags,
  userAllergenFilterValues,
  wordMatchedAllergens,
} from "../src/utils/allergens.js";

const detect = (text) => [...detectAllergens([text])].sort();

test("recipe allergen tags map to the app's allergen list", () => {
  assert.deepEqual(detect("dairy"), ["milk"]);
  assert.deepEqual(detect("Contains Dairy"), ["milk"]);
  assert.deepEqual(detect("soy"), ["soybean"]);
  assert.deepEqual(detect("gluten"), ["wheat"]);
  assert.deepEqual(detect("itlog (eggs)"), ["egg"]);
  assert.deepEqual(detect("gggs"), ["egg"]); // typo in the dataset
  assert.deepEqual(detect("Fish"), ["fish"]);
  assert.deepEqual(detect("sesame oil"), ["sesame"]);
});

test("Filipino ingredient names are recognized", () => {
  assert.deepEqual(detect("toyo (soy sauce)"), ["soybean", "wheat"]);
  assert.deepEqual(detect("patis (fish sauce)"), ["fish"]);
  assert.deepEqual(detect("tuyo (dried fish)"), ["fish"]);
  assert.ok(detectAllergens(["hipon"]).has("shellfish"));
  assert.ok(detectAllergens(["bagoong alamang"]).has("shellfish"));
  assert.ok(detectAllergens(["tahong"]).has("shellfish"));
  assert.ok(detectAllergens(["gatas"]).has("milk"));
  assert.ok(detectAllergens(["tokwa"]).has("soybean"));
});

test("look-alikes are not treated as allergens", () => {
  assert.deepEqual(detect("coconut milk"), []);
  assert.deepEqual(detect("gatas ng niyog"), []);
  assert.deepEqual(detect("coconut cream"), []);
  assert.deepEqual(detect("eggplant"), []);
  assert.deepEqual(detect("talong"), []);
  assert.deepEqual(detect("nutmeg"), []);
  assert.deepEqual(detect("coconut"), []);
  assert.deepEqual(detect("rice flour"), []);
  assert.deepEqual(detect("glutinous rice flour"), []);
  assert.deepEqual(detect("pili nuts").includes("peanuts"), false);
});

test("'-free' labels mean the allergen is absent", () => {
  assert.deepEqual(detect("dairy-free"), []);
  assert.deepEqual(detect("gluten-free"), []);
  assert.deepEqual(detect("nut-free"), []);
  assert.deepEqual(detect("Gluten Free"), []);
});

test("ambiguous terms err on the safe side", () => {
  assert.deepEqual(detect("seafood"), ["fish", "shellfish"]);
  assert.deepEqual(detect("Contains Nuts"), ["peanuts", "tree nuts"]);
  assert.deepEqual(detect("peanut butter"), ["peanuts"]);
});

test("user allergen names map to categories; specific foods don't", () => {
  assert.equal(canonicalUserAllergen("Milk"), "milk");
  assert.equal(canonicalUserAllergen("Soybean"), "soybean");
  assert.equal(canonicalUserAllergen("Tree Nuts"), "tree nuts");
  assert.equal(canonicalUserAllergen("Crab"), null);
  assert.equal(canonicalUserAllergen("Other"), null);
  assert.deepEqual(wordMatchedAllergens(["Milk", "Crab", "Squid"]), ["Crab", "Squid"]);
});

test("Pinecone filter values include the category and the original name", () => {
  assert.deepEqual(userAllergenFilterValues(["Milk", "Crab"]), ["milk", "crab"]);
  assert.deepEqual(userAllergenFilterValues(["Soybean"]), ["soybean"]);
  assert.deepEqual(userAllergenFilterValues(["", null]), []);
});

test("conflicts list the user's allergens a recipe contains", () => {
  const adobo = ["soy", "toyo (soy sauce)", "suka (vinegar)", "bawang (garlic)", "baboy"];
  assert.deepEqual(recipeAllergenConflicts(["Soybean", "Milk"], adobo), ["soybean"]);
  assert.deepEqual(recipeAllergenConflicts(["Milk"], ["coconut milk", "kalabasa"]), []);
  assert.deepEqual(recipeAllergenConflicts([], adobo), []);
  assert.deepEqual(recipeAllergenConflicts(["Crab"], ["alimango"]), []); // specific foods use word matching
});

test("stored recipe tags keep canonical keys and the originals", () => {
  const tags = recipeAllergenTags(["Dairy", "gluten (from soy sauce)"], ["keso (cheese)"]);
  assert.ok(tags.includes("milk"));
  assert.ok(tags.includes("wheat"));
  assert.ok(tags.includes("soybean"));
  assert.ok(tags.includes("dairy"));
});
