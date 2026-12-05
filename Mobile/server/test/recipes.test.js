// Recipe data helpers — meal types, ingredient parsing, time formatting.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isStandardMealType, normalizeMealType, recipeSupportsMealType } from "../src/utils/mealTypes.js";
import {
  areCanonicalIngredientsSame,
  canonicalIngredientAliases,
  canonicalIngredientName,
  findCanonicalIngredientMatch,
  normalizeIngredients,
} from "../src/utils/recipeIngredients.js";
import { formatCookingTimeDisplay, formatInstructions, parseMinutes } from "../src/utils/recipeFormat.js";
import { TAGALOG_TO_ENGLISH } from "../src/utils/tagalogIngredients.js";

test("meal type labels normalize to the four standard slots", () => {
  assert.equal(normalizeMealType("Morning Breakfast"), "breakfast");
  assert.equal(normalizeMealType("Merienda"), "snack");
  assert.equal(normalizeMealType("Supper"), "dinner");
  assert.equal(isStandardMealType("Lunch"), true);
  assert.equal(isStandardMealType("Pre-workout"), false);
});

test("recipes match the meal types they're tagged for", () => {
  assert.equal(recipeSupportsMealType({ meal_type: ["Dinner", "Lunch"] }, "Lunch"), true);
  assert.equal(recipeSupportsMealType({ meal_type: ["Dinner"] }, "Breakfast"), false);
  assert.equal(recipeSupportsMealType({ meal_type: ["All Day"] }, "Snack"), true);
  assert.equal(recipeSupportsMealType({ meal_type: ["Brunch"] }, "Breakfast"), true);
});

test("ingredients parse from the shapes stored in the database", () => {
  assert.deepEqual(normalizeIngredients(["bawang"]), [{ name: "bawang", amount: null, unit: null }]);
  const [pork] = normalizeIngredients([{ name: "liempo", quantity: 500, unit: "g" }]);
  assert.equal(pork.name, "liempo");
  assert.equal(pork.amount, 500);
  assert.equal(pork.unit, "g");
  assert.deepEqual(normalizeIngredients(null), []);
  assert.deepEqual(normalizeIngredients([{ name: "" }, null, 5]), []);
});

test("ingredient aliases use a canonical matching identity without inventing quantities", () => {
  assert.equal(canonicalIngredientName("Bawang (Garlic)"), "garlic");
  assert.ok(canonicalIngredientAliases("garlic").includes("bawang"));
  assert.equal(areCanonicalIngredientsSame("toyo", "soy sauce"), true);
  assert.equal(areCanonicalIngredientsSame("patis", "fish"), false);
  assert.deepEqual(normalizeIngredients([{ name: "Salt" }]), [{ name: "Salt", amount: null, unit: null, preparation: undefined }]);
  assert.equal(
    findCanonicalIngredientMatch([{ id: "1", name: "bawang (garlic)" }, { id: "2", name: "fish sauce" }], "garlic")?.id,
    "1",
  );
  assert.equal(findCanonicalIngredientMatch([{ id: "2", name: "fish sauce" }], "fish"), null);
});

test("cooking time is parsed and shown in hours and minutes", () => {
  assert.equal(parseMinutes("310 minutes"), 310);
  assert.equal(parseMinutes("5 hr 10 min"), 310);
  assert.equal(parseMinutes(45), 45);
  assert.equal(parseMinutes(""), null);
  assert.equal(formatCookingTimeDisplay("310 minutes"), "5 hr 10 min");
  assert.equal(formatCookingTimeDisplay("60"), "1 hr");
  assert.equal(formatCookingTimeDisplay("45 minutes"), "45 min");
  assert.equal(formatCookingTimeDisplay("varies"), "varies");
});

test("instructions are numbered, with a fallback", () => {
  assert.equal(formatInstructions(["Boil", "Serve"]), "1. Boil\n2. Serve");
  assert.equal(formatInstructions([], "See app"), "See app");
});

test("Tagalog pantry names translate to English", () => {
  assert.equal(TAGALOG_TO_ENGLISH.baboy, "pork");
  assert.equal(TAGALOG_TO_ENGLISH.itlog, "egg");
  assert.equal(TAGALOG_TO_ENGLISH.toyo, "soy sauce");
});
