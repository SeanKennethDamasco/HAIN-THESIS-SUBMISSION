// Ranking rules for AI meal suggestions — Filipino dishes first, every
// pantry item covered, dishes using more pantry items ranked higher.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildAiCandidates,
  composeFinalSuggestions,
  rankByRelevance,
  uniqueSuggestionsByName,
} from "../src/services/suggestionRanking.js";

let nextId = 0;
const dish = (name, cuisine, matched, extra = {}) => ({
  recipe_id: `r${++nextId}`,
  name,
  cuisine,
  matched_ingredients: matched,
  missing_ingredients: [],
  match_count: matched.length,
  match_weight: matched.length,
  match_percent: 0,
  similarity_score: 50,
  ...extra,
});

test("more pantry items used ranks higher, then weight, then similarity", () => {
  const a = dish("A", "Filipino", ["pork"], { similarity_score: 90 });
  const b = dish("B", "Filipino", ["pork", "rice"]);
  const c = dish("C", "Filipino", ["pork"], { match_weight: 3 });
  assert.deepEqual(rankByRelevance([a, b, c], true).map((d) => d.name), ["B", "C", "A"]);
  // Without a pantry, only vector similarity counts.
  assert.equal(rankByRelevance([b, a], false)[0].name, "A");
});

test("duplicate dish names keep the first", () => {
  const list = [dish("Adobo", "Filipino", ["pork"]), dish("adobo ", "Filipino", ["pork"])];
  assert.equal(uniqueSuggestionsByName(list).length, 1);
});

test("final list puts Filipino dishes first and covers every pantry item", () => {
  const pantry = ["pork", "rice", "pasta"];
  const ranked = [
    dish("Adobo", "Filipino", ["pork"]),
    dish("Sinangag", "Filipino", ["rice"]),
    dish("Carbonara", "Italian", ["pasta"]),
    dish("Pork Chop", "American", ["pork"]),
  ];
  const final = composeFinalSuggestions([], ranked, pantry);
  assert.deepEqual(final.slice(0, 2).map((d) => d.cuisine), ["Filipino", "Filipino"]);
  for (const item of pantry) {
    assert.ok(final.some((d) => d.matched_ingredients.includes(item)), `no dish uses ${item}`);
  }
});

test("final list holds at most 15 dishes, each once", () => {
  const ranked = Array.from({ length: 40 }, (_, i) => dish(`Dish ${i}`, i % 2 ? "Filipino" : "Thai", ["pork"]));
  const final = composeFinalSuggestions(ranked.slice(0, 5), ranked, ["pork"]);
  assert.equal(final.length, 15);
  assert.equal(new Set(final).size, 15);
});

test("the AI's picks come first among dishes using the same number of items", () => {
  const ranked = [dish("X", "Filipino", ["pork"]), dish("Y", "Filipino", ["pork"])];
  const final = composeFinalSuggestions([ranked[1]], ranked, ["pork"]);
  assert.equal(final[0].name, "Y");
});

test("the AI shortlist is capped at 60 and has no duplicates", () => {
  const ranked = Array.from({ length: 100 }, (_, i) => dish(`D${i}`, i % 3 ? "Filipino" : "Korean", ["pork"]));
  const shortlist = buildAiCandidates(ranked, ["pork"]);
  assert.ok(shortlist.length <= 60);
  assert.equal(new Set(shortlist).size, shortlist.length);
});
