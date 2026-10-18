import assert from "node:assert/strict";
import test from "node:test";
import { foodSearchKey, foodSearchPattern, foodSearchVariants } from "../src/utils/foodSearch.js";

test("common Filipino spelling variants share one food key", () => {
  const same = [
    ["lechon", "Letson", "LECHON", "litson"],
    ["pancit", "pansit"],
    ["caldereta", "kaldereta", "Kaldereta"],
    ["chicharon", "tsitsaron", "chicharron"],
    ["kare-kare", "karekare", "Kare Kare"],
    ["queso", "keso"],
    ["piña", "pinya"],
  ];
  for (const [first, ...rest] of same) {
    for (const other of rest) {
      assert.equal(foodSearchKey(other), foodSearchKey(first), `${other} vs ${first}`);
    }
  }
});

test("distinct foods keep distinct keys", () => {
  assert.notEqual(foodSearchKey("fish"), foodSearchKey("fish sauce"));
  assert.notEqual(foodSearchKey("adobo"), foodSearchKey("sinigang"));
});

test("Tagalog and English names are both searched", () => {
  const variants = foodSearchVariants("sinigang na baboy");
  assert.ok(variants.includes(foodSearchKey("sinigang na baboy")));
  assert.ok(variants.includes(foodSearchKey("sinigang na pork")));
  assert.ok(foodSearchVariants("pork").includes(foodSearchKey("baboy")));
});

test("pattern is null for very short queries", () => {
  assert.equal(foodSearchPattern("ab"), null);
  assert.equal(foodSearchPattern("Letson"), `(${foodSearchKey("lechon")})`);
});
