/**
 * Meal-type matching shared by AI meal suggestions (/meals/suggest) and AI
 * meal plan generation (/meal-plan/generate), so "is this a breakfast dish?"
 * is answered the same way everywhere.
 *
 * Recipes carry tags in `meal_type` (and sometimes `course_type`) such as
 * ["Breakfast", "Brunch"], ["Dinner", "Lunch"], ["Midnight Snack", "Snack"]
 * or ["All Day", "Snack"].
 */

const STANDARD_MEAL_TYPES = new Set(["breakfast", "lunch", "dinner", "snack"]);

/** "Morning Breakfast" → "breakfast", "Merienda" → "snack"; unknown labels pass through lowercased. */
export function normalizeMealType(type) {
  const lower = String(type || "").toLowerCase().trim();
  if (lower.includes("breakfast") || lower.includes("morning")) return "breakfast";
  if (lower.includes("lunch") || lower.includes("noon")) return "lunch";
  if (lower.includes("dinner") || lower.includes("evening") || lower.includes("supper")) return "dinner";
  if (
    lower.includes("snack") ||
    lower.includes("dessert") ||
    lower.includes("drink") ||
    lower.includes("merienda")
  ) {
    return "snack";
  }
  return lower;
}

/**
 * True for Breakfast / Lunch / Dinner / Snack (and their variants). A custom
 * slot the user named themselves (e.g. "Pre-workout") returns false — no
 * recipe is tagged with it, so callers don't filter on it.
 */
export function isStandardMealType(type) {
  return STANDARD_MEAL_TYPES.has(normalizeMealType(type));
}

function recipeMealTags(recipe) {
  const tags = [
    ...(Array.isArray(recipe.meal_type) ? recipe.meal_type : []),
    ...(Array.isArray(recipe.course_type) ? recipe.course_type : []),
  ];
  const normalized = new Set();
  for (const tag of tags) {
    const lower = String(tag || "").toLowerCase().trim();
    if (lower === "all day" || lower === "anytime") {
      STANDARD_MEAL_TYPES.forEach((t) => normalized.add(t));
    } else if (lower === "brunch") {
      normalized.add("breakfast");
      normalized.add("lunch");
    } else {
      normalized.add(normalizeMealType(lower));
    }
  }
  return normalized;
}

/** Whether the recipe is tagged for the requested meal type ("Breakfast", "Snack", ...). */
export function recipeSupportsMealType(recipe, requestedMealType) {
  return recipeMealTags(recipe).has(normalizeMealType(requestedMealType));
}
