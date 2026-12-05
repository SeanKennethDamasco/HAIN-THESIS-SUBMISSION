/**
 * Allergen normalization, shared by AI meal suggestions (meals.js), meal plan
 * generation (mealPlan.js), the Pinecone embed script and the evaluation.
 *
 * The app lets users pick from a fixed list of allergens (AllergensScreen:
 * Milk, Egg, Fish, Shellfish, Tree Nuts, Peanuts, Wheat, Soybean, Sesame,
 * Mustard, Celery), but recipes describe them in free text — "dairy",
 * "soy", "gluten (from soy sauce)", "Contains Dairy", "toyo (soy sauce)",
 * "shellfish (bagoong)", typos like "gggs". Exact or word matching can't
 * know that "dairy" means milk or "toyo" means soybean, so a user allergic
 * to milk or soy was shown dishes containing them.
 *
 * detectAllergens() reads any recipe text (allergen tags AND ingredient
 * names) and returns the canonical allergen keys it contains. It errs on the
 * side of safety: "soy sauce" counts as soybean AND wheat, "seafood" as fish
 * AND shellfish, "nuts" as tree nuts AND peanuts.
 */

export const CANONICAL_ALLERGENS = [
  "milk", "egg", "fish", "shellfish", "tree nuts", "peanuts",
  "wheat", "soybean", "sesame", "mustard", "celery",
];

// What a user's saved allergen means as a canonical key. Only category names
// map here — a user who lists a specific food ("Crab", "Squid") keeps the
// existing word match on that food instead of excluding the whole category.
const USER_ALLERGEN_ALIASES = {
  milk: "milk", dairy: "milk", lactose: "milk",
  egg: "egg", eggs: "egg",
  fish: "fish",
  shellfish: "shellfish", crustacean: "shellfish", crustaceans: "shellfish",
  "tree nut": "tree nuts", "tree nuts": "tree nuts", nuts: "tree nuts",
  peanut: "peanuts", peanuts: "peanuts",
  wheat: "wheat", gluten: "wheat",
  soy: "soybean", soya: "soybean", soybean: "soybean", soybeans: "soybean",
  sesame: "sesame",
  mustard: "mustard",
  celery: "celery",
};

// "dairy-free", "gluten free", "nut-free"… are labels saying the allergen is
// ABSENT — removed before matching so they don't count as containing it.
const FREE_LABEL = /\b(non[\s-]?dairy|(dairy|gluten|wheat|soy|nut|peanut|egg|fish|shellfish|sesame|lactose|milk)[\s-]*free)\b/g;

// Per allergen: phrases that look like it but aren't (stripped first), then
// the words that mean the recipe contains it. Text is lowercased first.
const RULES = {
  milk: {
    notThis: [
      /\b(coconut|almond|oat|soy|rice|cashew)\s+(milk|cream)\b/g,
      /\bgatas\s+ng\s+niyog\b/g,
      /\b(peanut|cocoa|shea)\s+butter\b/g,
      /\bcream\s+of\s+tartar\b/g,
      /\bdairy\s+(substitute|alternative)\b/g,
    ],
    contains: /\b(dairy|milk|gatas|cheeses?|keso|kesong|queso|butter|mantikilya|cream|yogh?urt|whey|ghee|casein|condensed|evaporated|buttermilk|leche|mozzarella|parmesan|cheddar)\b/,
  },
  egg: {
    contains: /\b(eggs?|itlog|mayonnaise|mayo|gggs|balut|meringue)\b/,
  },
  fish: {
    contains: /\b(fish|seafood|patis|tuna|sardines?|tinapa|tuyo|daing|danggit|dilis|anchov(y|ies)|bangus|tilapia|galunggong|salmon|mackerel|tanigue|lapu-lapu|maya-maya|cod|hito|dalag|bonito|katsuobushi|dashi|eomuk|myeolchi|roe|bagoong)\b/,
  },
  shellfish: {
    contains: /\b(shellfish|seafood|shrimps?|prawns?|crabs?|lobsters?|oysters?|clams?|mussels?|scallops?|squids?|octopus|pusit|hipon|sugpo|alamang|bagoong|alimango|alimasag|talangka|tahong|halaan|tulya|talaba|saewujeot)\b/,
  },
  "tree nuts": {
    contains: /\b(tree\s+nuts?|walnuts?|almonds?|cashews?|kasoy|pili|pistachios?|macadamias?|hazelnuts?|pecans?|pine\s+nuts?|brazil\s+nuts?|(?<!(pea|dough|cocoa?|ground)\s?)nuts?)\b/,
  },
  peanuts: {
    contains: /\b(peanuts?|mani|groundnuts?|(?<!(tree|pine|brazil|pili|cashew|kasoy|macadamia|dough|cocoa?)\s)nuts?)\b/,
  },
  wheat: {
    notThis: [
      /\b(rice|glutinous\s+rice|corn|cassava|tapioca|potato|almond|coconut|chickpea|mung\s+bean)\s+(flour|noodles?)\b/g,
    ],
    contains: /\b(wheat|gluten|flour|harina|all-purpose|breadcrumbs?|bread\s+crumbs?|panko|bread|pandesal|pasta|spaghetti|macaroni|lasagna|tortellini|ravioli|couscous|semolina|ramen|somen|udon|odong|miki|misua|miswa|lomi|canton|jajangmyeon|egg\s+noodles?|wheat\s+noodles?|yellow\s+noodles?|lusay|mami|chow\s+mein|lo\s+mein|wonton|lumpia\s+wrappers?|spring\s+roll\s+wrappers?|dough|pancake\s+mix|buchimgaru|soy\s+sauce|toyo|shoyu|seitan|crackers?)\b/,
  },
  soybean: {
    contains: /\b(soy|soya|soybeans?|toyo|shoyu|tamari|tofu|tokwa|taho|tausi|miso|natto|edamame|tempeh|bean\s+curd|doenjang|denjang|chunjang|gochujang|ssamjang|ganjang|kongnamul|teriyaki|hoisin|black\s+bean\s+(sauce|paste))\b/,
  },
  sesame: {
    contains: /\b(sesame|linga|tahini|furikake)\b/,
  },
  mustard: {
    contains: /\bmustard\b/,
  },
  celery: {
    contains: /\b(celery|celeriac|kintsay)\b/,
  },
};

/** Canonical allergen keys found anywhere in the given texts. */
export function detectAllergens(texts) {
  const found = new Set();
  for (const raw of texts) {
    if (raw == null) continue;
    const base = String(raw).toLowerCase().replace(FREE_LABEL, " ");
    for (const [key, rule] of Object.entries(RULES)) {
      if (found.has(key)) continue;
      let text = base;
      for (const pattern of rule.notThis || []) text = text.replace(pattern, " ");
      if (rule.contains.test(text)) found.add(key);
    }
  }
  return found;
}

/**
 * The user's avoid-list entries that should still be matched word by word:
 * specific foods ("Crab", "Ampalaya"). Allergen categories are left out —
 * recipeAllergenConflicts covers them by meaning, and a word match would
 * wrongly treat "coconut milk" as milk.
 */
export function wordMatchedAllergens(userAllergens) {
  return (userAllergens || []).filter((a) => !canonicalUserAllergen(a));
}

/** The canonical key for a user's saved allergen, or null for a specific food. */
export function canonicalUserAllergen(name) {
  return USER_ALLERGEN_ALIASES[String(name || "").trim().toLowerCase()] || null;
}

/**
 * Allergen values to store on a Pinecone record: the canonical keys found in
 * the recipe's allergen tags and ingredient names, plus the original tags
 * (lowercased) so an exact-name filter still works for anything else.
 */
export function recipeAllergenTags(allergens, ingredientNames = []) {
  const original = (Array.isArray(allergens) ? allergens : [])
    .map((a) => String(a).trim().toLowerCase())
    .filter(Boolean);
  return [...new Set([...detectAllergens([...original, ...ingredientNames]), ...original])];
}

/**
 * Values to exclude in the Pinecone `allergens` filter for a user: the
 * canonical key of each allergen plus the name itself, lowercased.
 */
export function userAllergenFilterValues(userAllergens) {
  const values = new Set();
  for (const a of userAllergens || []) {
    const name = String(a || "").trim().toLowerCase();
    if (!name) continue;
    values.add(name);
    const key = canonicalUserAllergen(name);
    if (key) values.add(key);
  }
  return [...values];
}

/**
 * The user's allergens (category names only) that a recipe contains, judged
 * from its allergen tags and ingredient names.
 */
export function recipeAllergenConflicts(userAllergens, recipeTexts) {
  const userKeys = new Map();
  for (const a of userAllergens || []) {
    const key = canonicalUserAllergen(a);
    if (key && !userKeys.has(key)) userKeys.set(key, String(a).trim().toLowerCase());
  }
  if (userKeys.size === 0) return [];
  const present = detectAllergens(recipeTexts);
  return [...userKeys].filter(([key]) => present.has(key)).map(([, name]) => name);
}
