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
