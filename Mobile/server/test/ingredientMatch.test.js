// Pantry matching — decides which pantry items a recipe uses and what's missing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { hasWordOverlap, isSameIngredient, tokenize } from "../src/utils/ingredientMatch.js";

test("tokenize lowercases, drops translations in parentheses and singularizes", () => {
  // Singularizing only has to be consistent on both sides of a comparison.
  assert.deepEqual([...tokenize("Sibuyas (onion)")], [...tokenize("sibuyas")]);
  assert.deepEqual([...tokenize("Tomatoes")], ["tomato"]);
  assert.deepEqual([...tokenize("eggs")], ["egg"]);
  assert.deepEqual([...tokenize("gatas")], ["gatas"]); // not a plural
});

test("loose overlap matches whole words, not substrings", () => {
  assert.equal(hasWordOverlap("red onion", "onion"), true);
  assert.equal(hasWordOverlap("fish sauce", "fish"), true);
  assert.equal(hasWordOverlap("eggplant", "egg"), false);
  assert.equal(hasWordOverlap("coconut", "nut"), false);
  assert.equal(hasWordOverlap("", "onion"), false);
});

test("strict match rejects a different product", () => {
  assert.equal(isSameIngredient("chicken thighs", "chicken"), true);
  assert.equal(isSameIngredient("fish fillet", "fish"), true);
  assert.equal(isSameIngredient("fish sauce", "fish"), false);
  assert.equal(isSameIngredient("chicken broth", "chicken"), false);
  assert.equal(isSameIngredient("coconut milk", "milk"), false);
  assert.equal(isSameIngredient("rice vinegar", "rice"), false);
});

test("small spelling variants still match", () => {
  assert.equal(isSameIngredient("cabbages", "cabbage"), true);
  assert.equal(hasWordOverlap("chilli", "chili"), true);
});

test("unrelated words that look alike don't match", () => {
  assert.equal(isSameIngredient("tomato", "potato"), false);
  assert.equal(isSameIngredient("bihon", "hipon"), false);
});

test("egg doesn't count for eggplant, however the recipe spells it", () => {
  for (const name of ["Egg Plants", "egg plant", "egg-plant", "eggplant", "eggplants"]) {
    assert.equal(isSameIngredient(name, "egg"), false, name);
    assert.equal(isSameIngredient(name, "eggs"), false, name);
    assert.equal(hasWordOverlap(name, "egg"), false, name); // egg allergy ≠ eggplant
    assert.equal(isSameIngredient(name, "eggplant"), true, name);
  }
  assert.equal(isSameIngredient("Eggs", "egg"), true);
});

test("split compound names are one food", () => {
  assert.equal(isSameIngredient("pine apple chunks", "apple"), false);
  assert.equal(isSameIngredient("pine apple chunks", "pineapple"), true);
  assert.equal(isSameIngredient("water melon", "water"), false);
  assert.equal(isSameIngredient("lemon grass", "lemon"), false);
  assert.equal(isSameIngredient("pepper corns", "pepper"), false);
  assert.equal(isSameIngredient("water chestnuts", "water"), false);
  assert.equal(isSameIngredient("bay leaves", "bay leaf"), true);
});

test("a base ingredient doesn't count for a different food made from it", () => {
  assert.equal(isSameIngredient("salted egg", "egg"), false);
  assert.equal(isSameIngredient("quail eggs", "eggs"), false);
  assert.equal(isSameIngredient("sweet potato", "potato"), false);
  assert.equal(isSameIngredient("green onions", "onion"), false);
  assert.equal(isSameIngredient("banana leaves", "banana"), false);
  assert.equal(isSameIngredient("peanut butter", "peanuts"), false);
  assert.equal(isSameIngredient("peanut butter", "butter"), false);
  assert.equal(isSameIngredient("bean sprouts", "beans"), false);
  assert.equal(isSameIngredient("fish balls", "fish"), false);
  assert.equal(isSameIngredient("corned beef", "beef"), false);
  assert.equal(isSameIngredient("bread crumbs", "bread"), false);
  assert.equal(isSameIngredient("lumpia wrapper", "lumpia"), false);
  // …but plain variants of the same food still match
  assert.equal(isSameIngredient("salted butter", "butter"), true);
  assert.equal(isSameIngredient("unsalted butter", "butter"), true);
  assert.equal(isSameIngredient("roasted peanuts", "peanuts"), true);
  assert.equal(isSameIngredient("lettuce leaves", "lettuce"), true);
  assert.equal(isSameIngredient("hard boiled eggs", "egg"), true);
  assert.equal(isSameIngredient("sweet potatoes", "sweet potato"), true);
});
