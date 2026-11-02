import { DIET_OPTIONS } from "../constants/dietaryOptions";

/**
 * Does a food name go against one of the user's diets? Used when adding to
 * the pantry ("Pork" for a Vegetarian), like the allergen warning. Whole
 * words only, English and Filipino, so "eggplant" isn't an egg and "peanut
 * butter" isn't dairy.
 */

const MEAT =
  /\b(pork|baboy|beef|baka|chicken|manok|ham|bacon|sausages?|longganisa|chorizo|tocino|tapa|liempo|kasim|pigue|lamb|mutton|goat|kambing|turkey|duck|pato|hotdogs?|corned|spam|giniling|karne|meat|steak|ribs|chicharon|lechon|lard|veal|quail|pugo)\b/;
const SEAFOOD =
  /\b(fish|isda|bangus|tilapia|galunggong|tuna|salmon|sardines?|shrimps?|hipon|prawns?|crabs?|alimango|alimasag|squid|pusit|clams?|halaan|tahong|mussels?|oysters?|talaba|dilis|tuyo|daing|bagoong|patis|anchov(y|ies)|scallops?|lobster)\b/;
const DAIRY =
  /\b(milk|gatas|cheese|keso|(?<!peanut\s)butter|mantikilya|cream|yogh?urt|evaporated|condensed|ghee|kesong puti)\b/;
const EGG = /\b(eggs?|itlog|mayonnaise|mayo)\b/;
const HONEY = /\b(honey|pulot)\b/;
const NOT_HALAL =
  /\b(pork|baboy|ham|bacon|lard|longganisa|chorizo|tocino|chicharon|lechon|hotdogs?|spam|liempo|wine|beer|rum|vodka|whisk(e)?y|brandy|sake|mirin)\b/;
const GLUTEN =
  /\b(wheat|flour|harina|bread|tinapay|pandesal|pasta|spaghetti|macaroni|noodles?|canton|miki|misua|barley|couscous|breadcrumbs?|crackers?)\b/;
const SOY = /\b(soy|soya|toyo|tofu|tokwa|soybeans?|edamame|miso|tempeh|taho)\b/;

// Each diet → what it leaves out, and how to say it.
const RULES: Record<string, { test: (name: string) => boolean; what: string }> = {
  vegetarian: { test: (n) => MEAT.test(n) || SEAFOOD.test(n), what: "meat or fish" },
  vegan: {
    test: (n) => MEAT.test(n) || SEAFOOD.test(n) || DAIRY.test(n) || EGG.test(n) || HONEY.test(n),
    what: "animal products",
  },
  pescatarian: { test: (n) => MEAT.test(n), what: "meat" },
  halal: { test: (n) => NOT_HALAL.test(n), what: "pork or alcohol" },
  "dairy-free": { test: (n) => DAIRY.test(n), what: "dairy" },
  "gluten-free": { test: (n) => GLUTEN.test(n), what: "gluten" },
  "soy-free": { test: (n) => SOY.test(n), what: "soy" },
};

/** The first diet the food goes against, e.g. { diet: "Vegetarian", what: "meat or fish" }, or null. */
export function dietConflict(
  foodName: string,
  dietaryRestrictions: string[] | null | undefined,
): { diet: string; what: string } | null {
  const name = String(foodName ?? "").toLowerCase();
  if (!name.trim()) return null;
  for (const key of dietaryRestrictions ?? []) {
    const rule = RULES[String(key).toLowerCase()];
    if (rule?.test(name)) {
      const label = DIET_OPTIONS.find((o) => o.key === key)?.label ?? key;
      return { diet: label, what: rule.what };
    }
  }
  return null;
}
