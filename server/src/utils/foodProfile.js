import { query } from "../../db.js";
import { meetsDiets } from "./dietTags.js";
import { TAGALOG_TO_ENGLISH } from "./tagalogIngredients.js";
import { recipeAllergenConflicts, wordMatchedAllergens } from "./allergens.js";
import { hasWordOverlap } from "./ingredientMatch.js";
import { normalizeIngredients } from "./recipeIngredients.js";

/**
 * A user's food profile and the checks every recipe list shares:
 *   recipeFitsProfile  — diet, allergens and "Not to my liking" foods
 *                        (meal suggestions, meal plan browse, AI meal plans)
 *   interestMatches    — which of the user’s Interests a recipe fits (interests.js)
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
 * What in this recipe goes against the user's profile:
 *   allergens — the user's allergens it contains ("egg", "milk")
 *   dislikes  — the user's "Not to my liking" foods it contains
 *   dietOk    — fits every diet they follow (checked on the ingredients)
 */
export function recipeProfileConflicts(recipe, profile) {
  const { ingredients, all } = recipeTexts(recipe);
  const parts = [recipe.title, ...ingredients].flatMap(textParts);
  const found = (food) => foodNames(food).some((a) => parts.some((p) => hasWordOverlap(p, a)));

  const allergens = new Set(profile.allergens.length ? recipeAllergenConflicts(profile.allergens, all) : []);
  for (const allergen of wordMatchedAllergens(profile.allergens)) if (found(allergen)) allergens.add(allergen);

  return {
    allergens: [...allergens],
    dislikes: profile.dislikes.filter(found),
    dietOk: meetsDiets(profile.requiredDietTags, recipe.dietary_tags, all),
  };
}

/**
 * Safe and allowed for this user: no allergen, no disliked food, and every
 * diet they follow (checked against the ingredients, see meetsDiets).
 * `show` keeps dishes with allergens / disliked foods (the user turned off
 * "Hide dishes with my allergens / that I dislike"); diet always applies.
 */
export function recipeFitsProfile(recipe, profile, show = {}) {
  const c = recipeProfileConflicts(recipe, profile);
  if (!c.dietOk) return false;
  if (!show.allergens && c.allergens.length) return false;
  if (!show.dislikes && c.dislikes.length) return false;
  return true;
}

// Interests and cuisine names live in interests.js (no database access).
export {
  hasMatchableInterests,
  interestCuisineValues,
  interestMatches,
  normalizedCuisine,
  recipeDietTags,
} from "./interests.js";
