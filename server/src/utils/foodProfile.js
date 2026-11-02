import { query } from "../../db.js";
import { meetsDiets, verifiedDietaryTags } from "./dietTags.js";
import { TAGALOG_TO_ENGLISH } from "./tagalogIngredients.js";
import { recipeAllergenConflicts, wordMatchedAllergens } from "./allergens.js";
import { hasWordOverlap } from "./ingredientMatch.js";
import { normalizeIngredients } from "./recipeIngredients.js";

/**
 * A user's food profile and the checks every recipe list shares:
 *   recipeFitsProfile  — diet, allergens and "Not to my liking" foods
 *                        (meal suggestions, meal plan browse, AI meal plans)
 *   interestMatches    — which of the user's Interests a recipe fits
 *   normalizedCuisine  — the data files South/Latin American dishes under
 *                        "American"; this names them by country instead
 */

// Settings keys → the recipe diet tag that satisfies them.
const DIET_TAG = {
  vegetarian: "Vegetarian",
  vegan: "Vegan",
  "low-carb": "Low-Carb",
  "dairy-free": "Dairy-Free",
  "soy-free": "Soy-Free",
  "gluten-free": "Gluten-Free",
  pescatarian: "Pescatarian",
  halal: "Halal",
};

const asList = (raw) => {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

/** Diet, allergens, dislikes and interests for one user. */
export async function loadFoodProfile(userId) {
  const row =
    (
      await query(
        `SELECT dietary_restrictions, disliked_foods, food_preferences, allergen_profile, interests
         FROM users WHERE user_id = $1`,
        [userId],
      )
    ).rows[0] || {};
  // disliked_foods = "Not to my liking"; food_preferences is the older field for it.
  const disliked = asList(row.disliked_foods).length ? asList(row.disliked_foods) : asList(row.food_preferences);
  return {
    requiredDietTags: [...new Set(asList(row.dietary_restrictions).map((r) => DIET_TAG[String(r).toLowerCase()]).filter(Boolean))],
    allergens: asList(row.allergen_profile).map((a) => String(a).trim().toLowerCase()).filter(Boolean),
    dislikes: disliked.map((f) => String(f).trim().toLowerCase()).filter(Boolean),
    interests: asList(row.interests).map((i) => String(i).trim()).filter(Boolean),
  };
}

const recipeTexts = (recipe) => {
  const ingredients = normalizeIngredients(recipe.ingredients).map((i) => i.name);
  const allergens = Array.isArray(recipe.allergens) ? recipe.allergens : [];
  return { ingredients, all: [recipe.title, ...allergens, ...ingredients].filter(Boolean) };
};

/** The recipe's diet tags that its ingredients agree with. */
export function recipeDietTags(recipe) {
  return verifiedDietaryTags(recipe.dietary_tags, recipeTexts(recipe).all);
}

// "giniling na baboy (ground pork), or beef" → the whole text, the part
// outside the brackets, the bracketed part and each "or" option, so a
// dislike of "pork" finds "ground pork" in the brackets.
const textParts = (text) => {
  const s = String(text ?? "").toLowerCase();
  const inner = [...s.matchAll(/\(([^)]*)\)/g)].map((m) => m[1]);
  const outer = s.replace(/\([^)]*\)/g, " ");
  return [s, outer, ...inner, ...[outer, ...inner].flatMap((p) => p.split(/,|;|\/|\bor\b|\bo\b/))]
    .map((p) => p.trim())
    .filter(Boolean);
};

// A disliked food and its Tagalog/English names ("pork" ↔ "baboy").
const foodNames = (food) => {
  const f = String(food).toLowerCase().trim();
  const names = new Set([f]);
  if (TAGALOG_TO_ENGLISH[f]) names.add(TAGALOG_TO_ENGLISH[f]);
  for (const [tl, en] of Object.entries(TAGALOG_TO_ENGLISH)) if (en === f) names.add(tl);
  return [...names];
};

/**
 * Safe and allowed for this user: no allergen, no disliked food, and every
 * diet they follow (checked against the ingredients, see meetsDiets).
 */
export function recipeFitsProfile(recipe, profile) {
  const { ingredients, all } = recipeTexts(recipe);
  if (profile.allergens.length && recipeAllergenConflicts(profile.allergens, all).length) return false;

  const avoid = [...wordMatchedAllergens(profile.allergens), ...profile.dislikes].flatMap(foodNames);
  const parts = [recipe.title, ...ingredients].flatMap(textParts);
  if (avoid.some((a) => parts.some((p) => hasWordOverlap(p, a)))) return false;

  return meetsDiets(profile.requiredDietTags, recipe.dietary_tags, all);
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

const minutesOf = (recipe) => {
  const m = String(recipe.cooking_time ?? "").match(/(\d+)/);
  return m ? Number(m[1]) : null;
};
const listOf = (value) => (Array.isArray(value) ? value : []).map((v) => String(v).toLowerCase());

const BAKED = /\b(cakes?|pies?|cookies?|brownies?|muffins?|tarts?|bibingka|puto|ensaymada|pandesal|pan de sal|monay|banana bread|spanish bread|leche flan|flan|biko|kakanin|turon|halo[- ]halo|suman|polvoron|cupcakes?|donuts?|doughnuts?|crinkles?|pastry|pastries|scones?|maja|sapin[- ]sapin|kutsinta|palitaw|pastillas|yema|ice cream|pudding|custard|brazo)\b/;
const MAKE_AHEAD = /\b(adobo|stew|curry|kaldereta|caldereta|menudo|afritada|mechado|braised?|nilaga|sinigang|tinola|bulalo|pochero|paksiw|humba|estofado|chili|soup|bistek|tapa|tocino|longganisa)\b/;
const FRIED = /\b(fried|deep[- ]fried|prito|chicharon|chicharr[oó]n|lechon|crispy|tempura|katsu|bagnet)\b/;
// Fatty or red meat: not "healthy eating" even with vegetables in it.
const HEAVY_MEAT = /\b(pork|baboy|beef|baka|humba|liempo|belly|pata|sisig|bacon|ham|sausages?|longganisa|chorizo|tocino|hotdogs?|spam|corned|lechon|kare[- ]kare|dinuguan|bulalo|oxtail|lamb|mutton|goat|kambing)\b/;

/** One interest → does this recipe fit it? Unknown interests never match. */
function fitsInterest(recipe, interest) {
  const key = interest.toLowerCase();
  const cuisine = normalizedCuisine(recipe.cuisine, recipe.region).toLowerCase();
  const region = String(recipe.region ?? "").toLowerCase();
  const title = String(recipe.title ?? "").toLowerCase();
  const course = listOf(recipe.course_type);
  const category = listOf(recipe.food_category);
  const ingredientCount = normalizeIngredients(recipe.ingredients).length;
  const minutes = minutesOf(recipe);

  if (CUISINES.has(key)) return cuisine === key;
  if (key === "filipino cuisine" || key === "filipino") return cuisine === "filipino";
  if (REGION[key]) return REGION[key].test(region);

  switch (key) {
    case "healthy eating": {
      // Light dishes: plant-based, fish/seafood or salads — not desserts,
      // fried food or fatty/red meat.
      if (course.includes("dessert") || FRIED.test(title)) return false;
      const ingredientText = normalizeIngredients(recipe.ingredients).map((i) => i.name).join(" ").toLowerCase();
      if (HEAVY_MEAT.test(`${title} ${ingredientText}`)) return false;
      const diet = recipeDietTags(recipe).map((t) => t.toLowerCase());
      return (
        diet.some((t) => ["vegetarian", "vegan", "pescatarian", "low-carb"].includes(t)) ||
        course.includes("salad") ||
        category.some((c) => ["vegetable", "seafood", "legumes", "fruit"].includes(c))
      );
    }
    case "baking & desserts":
      return course.includes("dessert") || category.some((c) => ["rice cake", "dessert"].includes(c)) || BAKED.test(title);
    case "quick & easy meals":
      return minutes != null && minutes <= 30 && ingredientCount <= 10;
    case "advanced cooking":
      // Long cooks with many ingredients, or very long ingredient lists.
      return (minutes != null && minutes >= 90 && ingredientCount >= 10) || ingredientCount >= 18;
    case "meal preparation":
    case "meal prep":
      // Dishes that keep and reheat well, or feed a crowd.
      return (parseInt(recipe.servings, 10) || 0) >= 8 || course.includes("soup") || MAKE_AHEAD.test(title);
    default:
      return false;
  }
}

/** The user's interests this recipe fits (empty = none). */
export function interestMatches(recipe, interests) {
  return (interests || []).filter((interest) => fitsInterest(recipe, interest));
}

/** Interests the app knows how to match (so "For you" isn't offered for nothing). */
export function hasMatchableInterests(interests) {
  return (interests || []).some((i) => {
    const key = String(i).toLowerCase();
    return (
      CUISINES.has(key) ||
      REGION[key] ||
      ["filipino cuisine", "filipino", "healthy eating", "baking & desserts", "quick & easy meals", "advanced cooking", "meal preparation", "meal prep"].includes(key)
    );
  });
}
