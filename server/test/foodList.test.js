// Allergens / Disliked Foods entries must be real, clean food names.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import pool from "../db.js";
import { validateFoodList } from "../src/utils/foodNames.js";

after(() => pool.end());

// A small vocabulary is enough to test the rules (the app loads the full one).
const words = new Set(["egg", "milk", "ampalaya", "squid", "clove", "cloves", "shellfish"]);

test("offensive words and gibberish are rejected", () => {
  for (const bad of ["Tae", "Tae ng tao", "Tangina", "Penis", "Hehsbshhe", "Aasdfkglglcienwjs", "Titir", "😀", "Egg123"]) {
    assert.ok(validateFoodList([bad], words).error, bad);
  }
});

test("real foods pass, duplicates and None are dropped", () => {
  assert.deepEqual(validateFoodList(["Egg", "egg", "None", "Ampalaya", "Shellfish", "Cloves"], words).values, [
    "Egg",
    "Ampalaya",
    "Shellfish",
    "Cloves",
  ]);
});

test("recipe titles must be clean, real dish names", async () => {
  const { validateDishTitle } = await import("../src/utils/foodNames.js");
  const dishes = new Set(["adobo", "baboy", "sinigang", "leche", "flan", "chicken"]);
  assert.equal(validateDishTitle("Adobong Baboy", dishes), null); // "-ng" linker
  assert.equal(validateDishTitle("3-Ingredient Leche Flan", dishes), null);
  assert.match(validateDishTitle("Adbo", dishes), /Did you mean "Adobo"/);
  assert.match(validateDishTitle("Sinigan", dishes), /Did you mean "Sinigang"/);
  assert.match(validateDishTitle("Asdfgh", dishes), /doesn't look like a dish name/);
  assert.match(validateDishTitle("Tangina", dishes), /appropriate/);
  assert.match(validateDishTitle("Adobo 😀", dishes), /No emoji/);
  assert.match(validateDishTitle("  ", dishes), /add a dish title/);
});
