/**
 * Interests and cuisine names — no database access, so tests and any code
 * can use them directly. Re-exported by foodProfile.js.
 *   interestMatches        — which of the user's Interests a recipe fits
 *   interestCuisineValues  — stored cuisine names to search for Interests
 *   normalizedCuisine      — names South/Latin American dishes by country
 */
import { verifiedDietaryTags } from "./dietTags.js";
import { normalizeIngredients } from "./recipeIngredients.js";

const recipeTexts = (recipe) => {
  const ingredients = normalizeIngredients(recipe.ingredients).map((i) => i.name);
  const allergens = Array.isArray(recipe.allergens) ? recipe.allergens : [];
  return { ingredients, all: [recipe.title, ...allergens, ...ingredients].filter(Boolean) };
};

/** The recipe's diet tags that its ingredients agree with. */
export function recipeDietTags(recipe) {
  return verifiedDietaryTags(recipe.dietary_tags, recipeTexts(recipe).all);
}

// ─── Cuisine ─────────────────────────────────────────────────────────────────

const AMERICAS = [
  [/argentin/, "Argentinian"],
  [/brazil/, "Brazilian"],
  [/peru/, "Peruvian"],
  [/mexic/, "Mexican"],
  [/jamaica/, "Jamaican"],
  [/chile/, "Chilean"],
  [/venezuel/, "Venezuelan"],
  [/uruguay/, "Uruguayan"],
  [/colombia/, "Colombian"],
  [/canada|quebec|ontario|montreal/, "Canadian"],
  [/australia/, "Australian"],
];
const COUNTRY_TO_CUISINE = {
  "united states": "American",
  usa: "American",
  india: "Indian",
  norway: "Norwegian",
  netherlands: "Dutch",
  france: "French",
  argentina: "Argentinian",
};

/** "American" + region "Argentina" → "Argentinian"; "United States" → "American". */
export function normalizedCuisine(cuisine, region) {
  let name = String(cuisine ?? "").trim();
  const mapped = COUNTRY_TO_CUISINE[name.toLowerCase()];
  if (mapped) name = mapped;
  if (name === "American") {
    const r = String(region ?? "").toLowerCase();
    for (const [re, label] of AMERICAS) if (re.test(r)) return label;
  }
  return name;
}

// ─── Interests ───────────────────────────────────────────────────────────────

const REGION = {
  tagalog: /tagalog|batangas|bulacan|laguna|quezon|manila|cavite|rizal|bataan|nueva ecija/,
  ilocano: /iloc|ilokano|vigan|laoag/,
  kapampangan: /pampanga|kapampangan/,
  bicolano: /bicol|bikol|albay|naga|sorsogon|camarines/,
  visayan: /visaya|cebu|iloilo|bacolod|negros|leyte|samar|bohol|ilonggo|waray|capiz|aklan|antique/,
  mindanaoan: /mindanao|davao|tausug|zamboanga|maranao|cotabato|sulu|maguindanao|cagayan de oro|lanao|bukidnon/,
};
const CUISINES = new Set(["american", "italian", "japanese", "korean", "chinese"]);

/**
 * One interest → does this recipe fit it? Interests are cuisines and
 * Filipino regions only. The old "Other" interests (Healthy Eating, Quick
 * & Easy Meals…) were removed from the app; values still saved on older
 * accounts are ignored, so they never change what anyone is shown.
 */
function fitsInterest(recipe, interest) {
  const key = String(interest).trim().toLowerCase();
  const cuisine = normalizedCuisine(recipe.cuisine, recipe.region).toLowerCase();
  const region = String(recipe.region ?? "").toLowerCase();

  if (CUISINES.has(key)) return cuisine === key;
  if (key === "filipino cuisine" || key === "filipino") return cuisine === "filipino";
  if (REGION[key]) return REGION[key].test(region);
  return false;
}

/** The user's interests this recipe fits (empty = none). */
export function interestMatches(recipe, interests) {
  return (interests || []).filter((interest) => fitsInterest(recipe, interest));
}

// Interest → the `cuisine` values recipes are stored under (DB and Pinecone).
// Filipino regions are all stored as "Filipino" (the region tells them apart).
const CUISINE_STORED_AS = {
  american: ["American", "United States"],
  italian: ["Italian"],
  japanese: ["Japanese"],
  korean: ["Korean"],
  chinese: ["Chinese"],
};

/**
 * Stored cuisine names to search for the user's cuisine/region interests:
 * ["Japanese"] → ["Japanese"], ["Ilocano"] → ["Filipino"]. Empty when the
 * user picked none.
 */
export function interestCuisineValues(interests) {
  const out = new Set();
  for (const interest of interests || []) {
    const key = String(interest).trim().toLowerCase();
    (CUISINE_STORED_AS[key] || []).forEach((c) => out.add(c));
    if (REGION[key] || key === "filipino cuisine" || key === "filipino") out.add("Filipino");
  }
  return [...out];
}

/** Interests the app knows how to match (so "For you" isn't offered for nothing). */
export function hasMatchableInterests(interests) {
  return (interests || []).some((i) => {
    const key = String(i).toLowerCase();
    return (
      CUISINES.has(key) || Boolean(REGION[key]) || key === "filipino cuisine" || key === "filipino"
    );
  });
}
