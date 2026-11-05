import { detectAllergens } from "./allergens.js";

/**
 * Dietary tags you can trust. The recipe data's diet tags are often wrong
 * (136 recipes tagged "Vegetarian" contain meat or fish, e.g. Adobong Carne,
 * Chili con Carne) and include non-diet words ("UnHealthy", "Bun",
 * "Breakfast"). verifiedDietaryTags() keeps only real diet tags, and only
 * when the recipe's own ingredients agree: "Vegetarian" is dropped if any
 * meat or fish appears, "Dairy-Free" if milk does, and so on. It never adds
 * a tag — it only removes wrong ones — so a diet filter that uses it can
 * only become stricter (safer), never looser.
 */

// Diet tags HAIN shows and filters by (canonical spelling).
const DIET_TAGS = [
  "Vegetarian", "Vegan", "Pescatarian", "Halal",
  "Gluten-Free", "Dairy-Free", "Nut-Free", "Soy-Free", "Egg-Free", "Shellfish-Free",
  "Low-Carb", "Keto-Friendly", "High-Protein",
];
const CANONICAL = new Map(DIET_TAGS.map((t) => [t.toLowerCase(), t]));

// Meat and poultry (not fish) — in English and Filipino. Text is lowercased.
const MEAT =
  /\b(pork|baboy|chicken|manok|beef|baka|carne|veal|bacon|ham|hams|sausages?|longganisa|chorizo|tocino|tapa|lamb|mutton|goat(?!['’]?s?\s+(cheese|milk))|kambing|turkey|duck|pato|liver|atay|gizzards?|tripe|oxtail|chicharon|chicharr[oó]n|lechon|hotdogs?|spam|corned|venison|lard|gelatin|bone\s+marrow|(?<!coconut\s)meat|karne|liempo|kasim|pigue|giniling|sirloin|tenderloin|brisket|(?<!(tuna|salmon|cauliflower)\s)steak|bistek|pugo|quails?|palaka|frogs?|rabbit|kalabaw|carabao|dugo|blood|isaw|bulaklak|pata|sisig|batchoy|dinuguan|hens?|capon|goose|poultry|siomai|siopao|shumai|humba|carbonara|guanciale|pancetta|prosciutto|salami|pepperoni|pastrami|jam[oó]n|kamaru|crickets?|insects?|balut)\b/;
// Seafood the allergen list doesn't name (not fish or shellfish allergens).
const SEAFOOD_EXTRA = /\b(saltfish|bacalao|bacalhau|stockfish|sea\s+cucumbers?|balatan|sea\s+urchins?|uni|tuyo|tinapa)\b/;
// Not halal (checked from the ingredients): pork and pork products, blood,
// gelatin (usually pork), and alcohol. The ingredients can't say how meat
// was slaughtered, so dishes that pass are shown as "Halal-friendly", not
// certified Halal.
const NOT_HALAL =
  /\b(pork|baboy|bacon|ham|hams|longganisa|chorizo|tocino|lard|lechon|chicharon|chicharr[oó]n|hotdogs?|spam|liempo|kasim|pigue|pata|sisig|dinuguan|bagnet|humba|pancetta|prosciutto|guanciale|salami|pepperoni|jam[oó]n|char\s+siu|cha\s+siu|blood|dugo|gelatin|gelatine|wine|beer|rum|sake|mirin|brandy|vodka|whisk(e)?y|liquor|liqueur|soju|makgeolli|shaoxing|tequila|gin|cognac|champagne|lambanog|tuba|tapuy|basi)\b/;
const HONEY = /\b(honey|pulot)\b/;

/**
 * @param {string[]} tags        the recipe's dietary_tags
 * @param {string[]} recipeTexts the recipe's title, allergen tags and ingredient
 *   names (the title catches dishes whose list leaves out the meat, e.g.
 *   "Beef Steak")
 * @returns {string[]} the tags that are real diet tags and fit the ingredients
 */
export function verifiedDietaryTags(tags, recipeTexts) {
  const fits = dietFits(recipeTexts);
  const out = [];
  for (const raw of Array.isArray(tags) ? tags : []) {
    const tag = CANONICAL.get(String(raw ?? "").trim().toLowerCase());
    if (!tag || out.includes(tag)) continue;
    if (tag in fits && !fits[tag]) continue;
    out.push(tag);
  }
  return out;
}

/**
 * Does the recipe's ingredients fit this diet ("Halal", "Vegan"…)? Only
 * for diets the ingredients can answer; others return false.
 */
export function ingredientsFitDiet(tag, recipeTexts) {
  return dietFits(recipeTexts)[tag] === true;
}

/** Which ingredient-checkable diets the recipe fits ({ Vegetarian: true, Halal: false, … }). */
function dietFits(recipeTexts) {
  const text = (recipeTexts || []).map((t) => String(t ?? "").toLowerCase()).join(" | ");
  const allergens = detectAllergens(recipeTexts || []);
  const has = (key) => allergens.has(key);
  const meat = MEAT.test(text);
  const seafood = has("fish") || has("shellfish") || SEAFOOD_EXTRA.test(text);

  return {
    Vegetarian: !meat && !seafood,
    Vegan: !meat && !seafood && !has("milk") && !has("egg") && !HONEY.test(text),
    Pescatarian: !meat,
    Halal: !NOT_HALAL.test(text),
    "Gluten-Free": !has("wheat"),
    "Dairy-Free": !has("milk"),
    "Nut-Free": !has("tree nuts") && !has("peanuts"),
    "Soy-Free": !has("soybean"),
    "Egg-Free": !has("egg"),
    "Shellfish-Free": !has("shellfish"),
  };
}

// Diets the ingredients can answer (no meat, no pork, no dairy…). The others
// (Low-Carb, Keto-Friendly, High-Protein) need the recipe's own tag.
const INGREDIENT_CHECKED = new Set(Object.keys(dietFits([])));

/**
 * Does the recipe suit every diet the user follows? Diets the ingredients
 * can answer are checked from the ingredients, NOT from the tags: the data
 * has no "Halal" tags at all and few "Pescatarian" ones, so requiring tags
 * left Halal users with no dishes. Low-Carb/Keto/High-Protein still need the
 * (verified) tag.
 */
export function meetsDiets(requiredTags, tags, recipeTexts) {
  if (!requiredTags?.length) return true;
  const fits = dietFits(recipeTexts);
  const verified = verifiedDietaryTags(tags, recipeTexts).map((t) => t.toLowerCase());
  return requiredTags.every((raw) => {
    const tag = CANONICAL.get(String(raw ?? "").trim().toLowerCase()) ?? String(raw);
    return INGREDIENT_CHECKED.has(tag) ? fits[tag] : verified.includes(tag.toLowerCase());
  });
}

/** The diets that can only be filtered by tag (for the vector search filter). */
export function tagOnlyDiets(requiredTags) {
  return (requiredTags || []).filter((raw) => {
    const tag = CANONICAL.get(String(raw ?? "").trim().toLowerCase()) ?? String(raw);
    return !INGREDIENT_CHECKED.has(tag);
  });
}

/**
 * For user posts: drops only the diet claims the ingredients contradict
 * ("Egg-Free" on a dish with eggs, "Dairy-Free" with cheese) and keeps every
 * other tag as written (cuisine, "High-Carb", "Lunch"…).
 */
export function removeContradictedTags(tags, recipeTexts) {
  const list = Array.isArray(tags) ? tags : [];
  const kept = new Set(verifiedDietaryTags(list, recipeTexts).map((t) => t.toLowerCase()));
  return list.filter((raw) => {
    const tag = CANONICAL.get(String(raw ?? "").trim().toLowerCase());
    return !tag || kept.has(tag.toLowerCase());
  });
}
