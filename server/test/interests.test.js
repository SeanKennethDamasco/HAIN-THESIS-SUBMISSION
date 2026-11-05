// Interests (Settings → Interests) — which dishes fit them and which
// cuisines to search for them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { hasMatchableInterests, interestCuisineValues, interestMatches } from "../src/utils/interests.js";

const recipe = (extra) => ({ title: "Dish", cuisine: "Filipino", region: "", ingredients: [], ...extra });

test("cuisine interests match that cuisine only", () => {
  assert.deepEqual(interestMatches(recipe({ cuisine: "Japanese" }), ["Japanese"]), ["Japanese"]);
  assert.deepEqual(interestMatches(recipe({ cuisine: "Filipino" }), ["Japanese"]), []);
  assert.deepEqual(interestMatches(recipe({ cuisine: "United States" }), ["American"]), ["American"]);
});

test("Filipino region interests match by region", () => {
  assert.deepEqual(interestMatches(recipe({ region: "Ilocos Norte (Laoag)" }), ["Ilocano"]), ["Ilocano"]);
  assert.deepEqual(interestMatches(recipe({ region: "Cebu" }), ["Ilocano"]), []);
});

test("interests become the cuisines to search", () => {
  assert.deepEqual(interestCuisineValues(["Japanese", "Korean"]), ["Japanese", "Korean"]);
  assert.deepEqual(interestCuisineValues(["American"]), ["American", "United States"]);
  assert.deepEqual(interestCuisineValues(["Ilocano", "Visayan"]), ["Filipino"]);
  assert.deepEqual(interestCuisineValues(["Quick & Easy Meals"]), []); // removed "Other" interest
});

test("only known interests count as matchable", () => {
  assert.equal(hasMatchableInterests(["Japanese"]), true);
  // The removed "Other" interests, still saved on older accounts, are ignored.
  assert.equal(hasMatchableInterests(["Quick & Easy Meals", "Healthy Eating"]), false);
  assert.deepEqual(interestMatches({ title: "Pancit", cuisine: "Filipino", cooking_time: "15 min", ingredients: [] }, ["Quick & Easy Meals"]), []);
  assert.equal(hasMatchableInterests(["Something else"]), false);
  assert.equal(hasMatchableInterests([]), false);
});
