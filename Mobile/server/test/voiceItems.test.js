import { test } from "node:test";
import assert from "node:assert/strict";
import { keepAnimalWord } from "../src/utils/voiceItems.js";

test("puts back the animal the model dropped", () => {
  assert.equal(keepAnimalWord("Atay", "atay ng baboy isang kilo"), "Atay ng baboy");
  assert.equal(keepAnimalWord("Giniling", "dalawang kilo ng giniling na baka"), "Giniling na baka");
  assert.equal(keepAnimalWord("Liver", "one kilo pork liver"), "Pork liver");
});

test("leaves names that already say the animal, or never had one", () => {
  assert.equal(keepAnimalWord("Atay ng baboy", "atay ng baboy isang kilo"), "Atay ng baboy");
  assert.equal(keepAnimalWord("Chicken breast", "two chicken breast"), "Chicken breast");
  assert.equal(keepAnimalWord("Atay", "isang kilong atay"), "Atay");
  assert.equal(keepAnimalWord("Itlog", "tatlong itlog at manok"), "Itlog");
});
