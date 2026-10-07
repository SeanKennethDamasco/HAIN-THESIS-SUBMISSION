/**
 * Ranking rules for AI meal suggestions: relevance order, the shortlist sent
 * to the meal agent, and the final list (Filipino dishes first, every pantry
 * item covered). Moved out of routes/meals.js unchanged.
 */

export function uniqueSuggestionsByName(suggestions) {
  const seen = new Set();
  return suggestions.filter((suggestion) => {
    const key = String(suggestion.name || "").trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Rank suggestions by how many pantry ingredients they use FIRST — a recipe
// using 3 of your ingredients should always outrank one using 1, regardless
// of category. Ties (same match_count) break by ingredient-importance weight
// (a matched protein outranks a same-count match of low-value staples like
// onion/salt), then match percent, then vector similarity as a final tiebreaker.
export function rankByRelevance(suggestions, hasPantryItems) {
  return [...suggestions].sort((a, b) => {
    if (hasPantryItems) {
      if (b.match_count !== a.match_count) return b.match_count - a.match_count;
      if (b.match_weight !== a.match_weight) return b.match_weight - a.match_weight;
      if (b.match_percent !== a.match_percent) return b.match_percent - a.match_percent;
    }
    return (b.similarity_score || 0) - (a.similarity_score || 0);
  });
}

// Ingredient-importance weights for ranking — a matched protein counts for
// more than a matched condiment/staple.
export const CATEGORY_WEIGHT = {
  meat: 3,
  poultry: 3,
  seafood: 3,
  dairy: 2,
  vegetable: 2,
  fruit: 2,
  grain: 2,
  pasta: 2,
  condiments: 1,
  other: 1,
};

// Final list rules (the meal agent's picks decide ties and add descriptions;
// see step 7). MAX_SUGGESTIONS dishes:
//   1. the first FILIPINO_FIRST are Filipino dishes using the most pantry items;
//   2. every pantry item is used by at least one dish (so with pork + rice,
//      rice dishes appear too, not only pork dishes);
//   3. the rest are the dishes using the most pantry items, any cuisine.
const FILIPINO_FIRST = 5;
const MAX_SUGGESTIONS = 15;

// After code has matched and ranked every retrieved recipe against the
// pantry, a shortlist goes to the AI to choose from: the best Filipino
// dishes, the best other matches, and the best few dishes for EACH pantry
// item. Sending all ~565 recipes would be a very long prompt — slow, costly,
// and small models choose worse from long lists.
const AI_CANDIDATES_PER_GROUP = 15;
const AI_CANDIDATES_PER_PANTRY_ITEM = 3;
const AI_CANDIDATE_MAX = 60;

export const isFilipinoDish = (s) => String(s?.cuisine || "").trim().toLowerCase() === "filipino";

const uniqueList = (list) => [...new Set(list.filter(Boolean))];

/** Dishes using more pantry items first; ties keep their current order. */
const byPantryUse = (list) => [...list].sort((a, b) => b.match_count - a.match_count);

/** Whether a dish uses this pantry item (matched_ingredients holds pantry names). */
const usesPantryItem = (s, item) =>
  s.matched_ingredients.some((m) => m.toLowerCase() === item.toLowerCase());

/**
 * The shortlist sent to the AI: the best Filipino dishes, the best few
 * dishes for each pantry item, then the best other matches.
 */
export function buildAiCandidates(ranked, pantryNames) {
  const filipino = ranked.filter(isFilipinoDish).slice(0, AI_CANDIDATES_PER_GROUP);
  const perPantryItem = pantryNames.flatMap((item) =>
    ranked.filter((s) => usesPantryItem(s, item)).slice(0, AI_CANDIDATES_PER_PANTRY_ITEM),
  );
  const others = ranked.filter((s) => !isFilipinoDish(s)).slice(0, AI_CANDIDATES_PER_GROUP);
  return uniqueList([...filipino, ...perPantryItem, ...others]).slice(0, AI_CANDIDATE_MAX);
}

/**
 * Orders dishes so every pantry item gets its share: dishes using 2+ pantry
 * items first (most items first), then the single-item dishes taken in
 * turns — best pork dish, best rice dish, next pork dish, next rice dish, …
 * — so one ingredient can't crowd out the others. `list` must already be
 * in preference order.
 */
function balancedOrder(list, pantryNames) {
  const out = list.filter((s) => s.match_count >= 2);
  const taken = new Set(out);
  const queues = pantryNames.map((item) =>
    list.filter((s) => s.match_count < 2 && usesPantryItem(s, item)),
  );
  let added = true;
  while (added) {
    added = false;
    for (const queue of queues) {
      while (queue.length > 0 && taken.has(queue[0])) queue.shift();
      if (queue.length > 0) {
        const next = queue.shift();
        out.push(next);
        taken.add(next);
        added = true;
      }
    }
  }
  for (const s of list) if (!taken.has(s)) out.push(s);
  return out;
}

/**
 * Builds the final list (see "Result shape" above). Among dishes using the
 * same number of pantry items, the AI's picks come first (in the AI's
 * order), then the code ranking. The rules hold even if the AI doesn't
 * follow them.
 */
export function composeFinalSuggestions(aiOrder, ranked, pantryNames) {
  const preference = byPantryUse(uniqueList([...aiOrder, ...ranked]));

  // 1. Filipino dishes using the most pantry items, shared across items.
  const filipinoFirst = balancedOrder(preference.filter(isFilipinoDish), pantryNames)
    .slice(0, FILIPINO_FIRST);
  const remaining = preference.filter((s) => !filipinoFirst.includes(s));

  // 2. For each pantry item no chosen dish uses yet, add the dish that
  //    uses it best.
  const rest = [];
  const chosen = () => [...filipinoFirst, ...rest];
  for (const item of pantryNames) {
    if (chosen().length >= MAX_SUGGESTIONS) break;
    if (chosen().some((s) => usesPantryItem(s, item))) continue;
    const best = remaining.find((s) => !rest.includes(s) && usesPantryItem(s, item));
    if (best) rest.push(best);
  }

  // 3. Fill up: dishes using the most pantry items, then turns per item.
  for (const s of balancedOrder(remaining, pantryNames)) {
    if (chosen().length >= MAX_SUGGESTIONS) break;
    if (!rest.includes(s)) rest.push(s);
  }

  // After the Filipino dishes: most pantry items first (ties keep the turns).
  return [...filipinoFirst, ...byPantryUse(rest)];
}
