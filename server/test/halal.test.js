// Halal is checked from the ingredients (the dataset has no Halal tags).
import { test } from "node:test";
import assert from "node:assert/strict";
import { ingredientsFitDiet } from "../src/utils/dietTags.js";

const halal = (name, ingredients) => ingredientsFitDiet("Halal", [name, ...ingredients]);

test("pork, blood, gelatin and alcohol are not halal", () => {
  assert.equal(halal("Adobong Baboy", ["pork", "vinegar"]), false);
  assert.equal(halal("Dinuguan", ["pork blood"]), false);
  assert.equal(halal("Fruit Gelatin", ["gelatin", "fruit"]), false);
  assert.equal(halal("Beef Stew", ["beef", "red wine"]), false);
  assert.equal(halal("Carbonara", ["pancetta", "egg"]), false);
});

test("halal dishes pass, and look-alike words don't trip the check", () => {
  assert.equal(halal("Chicken Adobo", ["chicken", "soy sauce", "vinegar"]), true);
  assert.equal(halal("Basil Chicken", ["basil", "chicken"]), true); // not "basi" (wine)
  assert.equal(halal("Ginger Fish", ["ginger", "tilapia"]), true); // not "gin"
  assert.equal(halal("Mango Graham", ["graham crackers", "mango"]), true); // not "ham"
});
