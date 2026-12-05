import { DIET_OPTIONS } from "../constants/dietaryOptions";
import { hainConfirm } from "../components/hainAlert";

/**
 * Does a food name go against one of the user's diets? Used when adding to
 * the pantry ("Pork" for a Vegetarian), like the allergen warning. Whole
 * words only, English and Filipino, so "eggplant" isn't an egg and "peanut
 * butter" isn't dairy.
 */

const MEAT =
  /\b(pork|baboy|beef|baka|chicken|manok|ham|bacon|sausages?|longganisa|chorizo|tocino|tapa|liempo|kasim|pigue|lamb|mutton|goat|kambing|turkey|duck|pato|hotdogs?|corned|spam|giniling|karne|meat|steak|ribs|chicharon|lechon|lard|veal|quail|pugo|pata|embutido|dinuguan|isaw|atay|liver|gizzards?|balunbalunan|oxtail|tripe|tuwalya|salami|pepperoni|prosciutto|pancetta|meatballs?|bulalo|carabeef|gelatin)\b/;
const SEAFOOD =
  /\b(fish|isda|bangus|tilapia|galunggong|tuna|salmon|sardines?|shrimps?|hipon|prawns?|crabs?|alimango|alimasag|squid|pusit|clams?|halaan|tahong|mussels?|oysters?|talaba|dilis|tuyo|daing|bagoong|patis|anchov(y|ies)|scallops?|lobster|fishballs?|squidballs?|kikiam|tinapa|danggit|lapu-lapu|maya-maya|tamban|sapsap|tulingan|dulong|alamang|kalamares|crabsticks?|bonito|cod|mackerel|tawilis)\b/;
const DAIRY =
  /\b(milk|gatas|cheese|keso|(?<!peanut\s)butter|mantikilya|cream|yogh?urt|evaporated|condensed|ghee|kesong puti|whey|casein)\b/;
const EGG = /\b(eggs?|itlog|mayonnaise|mayo)\b/;
const HONEY = /\b(honey|pulot)\b/;
const NOT_HALAL =
  /\b(pork|baboy|ham|bacon|lard|longganisa|chorizo|tocino|chicharon|lechon|hotdogs?|spam|liempo|pata|embutido|dinuguan|salami|pepperoni|prosciutto|pancetta|gelatin|wine|beer|rum|vodka|whisk(e)?y|brandy|sake|mirin|gin|soju|tequila|tuba|lambanog|liquor|alcohol)\b/;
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

/** "Pork" for a Vegetarian, … — one entry per food that goes against a diet. */
export function dietConflicts(
  foodNames: string[],
  dietaryRestrictions: string[] | null | undefined,
): { name: string; diet: string; what: string }[] {
  return foodNames.flatMap((name) => {
    const conflict = dietConflict(name, dietaryRestrictions);
    return conflict ? [{ name, ...conflict }] : [];
  });
}

/** Short line for the add form, shown as soon as the name is typed. */
export function dietConflictNote(
  foodName: string,
  dietaryRestrictions: string[] | null | undefined,
): string | null {
  const conflict = dietConflict(foodName, dietaryRestrictions);
  return conflict ? `Has ${conflict.what}, which your ${conflict.diet} diet leaves out.` : null;
}

/**
 * Before adding foods to the pantry / grocery list: if any go against the
 * user's diet, ask "Add anyway?". Resolves true to go ahead (also when
 * nothing conflicts).
 */
export async function confirmDietFit(
  foodNames: string[],
  dietaryRestrictions: string[] | null | undefined,
): Promise<boolean> {
  const conflicts = dietConflicts(foodNames, dietaryRestrictions);
  if (conflicts.length === 0) return true;
  if (conflicts.length === 1) {
    const [c] = conflicts;
    return hainConfirm(
      "Doesn't Fit Your Diet",
      `You follow a ${c.diet} diet, and "${c.name}" has ${c.what}. Add it anyway?`,
      { confirmText: "Add Anyway", cancelText: "Cancel" },
    );
  }
  const lines = conflicts.map((c) => `${c.name}: ${c.what} (${c.diet})`).join("\n");
  return hainConfirm(
    "Doesn't Fit Your Diet",
    `These don't fit your diet:\n\n${lines}\n\nAdd them anyway?`,
    { confirmText: "Add Anyway", cancelText: "Cancel" },
  );
}
