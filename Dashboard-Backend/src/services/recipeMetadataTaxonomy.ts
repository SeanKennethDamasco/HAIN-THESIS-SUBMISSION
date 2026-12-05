/**
 * Canonical metadata for new external imports. These values intentionally
 * match the Mobile Backend's current recommendation filters and recipe form
 * options. Existing recipes are not rewritten by this module.
 */
export const RECOMMENDATION_DIETARY_TAGS = [
  "Vegetarian",
  "Vegan",
  "Low-Carb",
  "Dairy-Free",
  "Soy-Free",
  "Gluten-Free",
  "Pescatarian",
  "Halal",
] as const;

export const RECIPE_MEAL_TYPES = [
  "All Day",
  "Breakfast",
  "Brunch",
  "Lunch",
  "Dinner",
  "Snack",
  "Midnight Snack",
] as const;

/** Controlled values used by local enrichment when a source supports cuisine. */
export const RECIPE_CUISINES = [
  "American",
  "British",
  "Canadian",
  "Chinese",
  "Croatian",
  "Dutch",
  "Egyptian",
  "Filipino",
  "French",
  "Greek",
  "Indian",
  "Irish",
  "Italian",
  "Jamaican",
  "Japanese",
  "Korean",
  "Kenyan",
  "Malaysian",
  "Mexican",
  "Moroccan",
  "Polish",
  "Portuguese",
  "Russian",
  "Spanish",
  "Thai",
  "Tunisian",
  "Turkish",
  "Ukrainian",
  "Vietnamese",
] as const;

/** Controlled values used by local enrichment for explicitly named regions. */
export const RECIPE_REGIONS = [
  "Bicol Region",
  "Calabarzon",
  "Central Luzon",
  "Central Visayas",
  "Davao Region",
  "Ilocos Region",
  "Luzon",
  "Mindanao",
  "Visayas",
  "Western Visayas",
] as const;

export const RECIPE_COURSE_TYPES = [
  "Appetizer",
  "Starch",
  "Main Course",
  "Side Course",
  "Palate Cleanser",
  "Dessert",
  "Soup",
  "Salad",
] as const;

const normalizedTaxonomyLabel = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");

const courseTypeByExplicitSourceCategory: Record<string, (typeof RECIPE_COURSE_TYPES)[number]> = {
  appetizer: "Appetizer",
  starter: "Appetizer",
  starch: "Starch",
  "main course": "Main Course",
  entree: "Main Course",
  "side course": "Side Course",
  "side dish": "Side Course",
  side: "Side Course",
  "palate cleanser": "Palate Cleanser",
  dessert: "Dessert",
  soup: "Soup",
  salad: "Salad",
};

/** Map only source labels whose course meaning is explicit; unknown categories stay unmapped. */
export const normalizeCourseTypeFromSourceCategory = (category: string | null | undefined) => {
  if (!category) return null;
  return courseTypeByExplicitSourceCategory[normalizedTaxonomyLabel(category)] ?? null;
};

const cuisineByExplicitAreaAlias: Record<string, (typeof RECIPE_CUISINES)[number]> = {
  "united states": "American",
  "united states of america": "American",
  england: "British",
  scotland: "British",
  "united kingdom": "British",
  japan: "Japanese",
  korea: "Korean",
  philippines: "Filipino",
  vietnam: "Vietnamese",
  turkey: "Turkish",
  "the netherlands": "Dutch",
};
const cuisineByCanonicalArea = new Map<string, (typeof RECIPE_CUISINES)[number]>(
  RECIPE_CUISINES.map((cuisine) => [normalizedTaxonomyLabel(cuisine), cuisine]),
);

/** TheMealDB area is retained as evidence; only known exact area labels become cuisine values. */
export const normalizeCuisineFromSourceArea = (area: string | null | undefined) => {
  if (!area) return null;
  const normalized = normalizedTaxonomyLabel(area);
  return cuisineByCanonicalArea.get(normalized) ?? cuisineByExplicitAreaAlias[normalized] ?? null;
};

export const RECIPE_FOOD_CATEGORIES = [
  "Legumes",
  "Bread",
  "Rice",
  "Fruit",
  "Protein",
  "Grain",
  "Egg",
  "Vegetable",
  "Nuts",
  "Seafood",
  "Beverage",
  "Dairy",
  "Condiment",
  "Noodles",
  "Pasta",
  "Rice Cake",
] as const;

// Matches the Mobile Backend's CANONICAL_ALLERGENS values exactly.
export const CANONICAL_ALLERGENS = [
  "milk",
  "egg",
  "fish",
  "shellfish",
  "tree nuts",
  "peanuts",
  "wheat",
  "soybean",
  "sesame",
  "mustard",
  "celery",
] as const;

export type AllergenStatus = "unknown" | "reviewed";

const dietaryBySourceTag: Record<string, (typeof RECOMMENDATION_DIETARY_TAGS)[number]> = {
  vegetarian: "Vegetarian",
  vegan: "Vegan",
  "low-carb": "Low-Carb",
  lowcarb: "Low-Carb",
  "dairy-free": "Dairy-Free",
  dairyfree: "Dairy-Free",
  "soy-free": "Soy-Free",
  soyfree: "Soy-Free",
  "gluten-free": "Gluten-Free",
  glutenfree: "Gluten-Free",
  pescatarian: "Pescatarian",
  halal: "Halal",
};

const mealTypeBySourceTag: Record<string, (typeof RECIPE_MEAL_TYPES)[number]> = {
  "all day": "All Day",
  breakfast: "Breakfast",
  brunch: "Brunch",
  lunch: "Lunch",
  dinner: "Dinner",
  snack: "Snack",
  "midnight snack": "Midnight Snack",
};

const foodCategoryByTheMealDbCategory: Record<string, (typeof RECIPE_FOOD_CATEGORIES)[number]> = {
  beef: "Protein",
  chicken: "Protein",
  goat: "Protein",
  lamb: "Protein",
  pork: "Protein",
  seafood: "Seafood",
  pasta: "Pasta",
  noodles: "Noodles",
  rice: "Rice",
  "rice cake": "Rice Cake",
};

const allergensByExplicitSourceTag: Record<string, (typeof CANONICAL_ALLERGENS)[number][]> = {
  "contains dairy": ["milk"],
  "contains eggs": ["egg"],
  "contains fish": ["fish"],
  "contains shellfish": ["shellfish"],
  // The existing Mobile Backend intentionally treats a generic nut warning as
  // both nut classes for safer recommendation exclusion.
  "contains nuts": ["tree nuts", "peanuts"],
  "contains tree nuts": ["tree nuts"],
  "contains peanuts": ["peanuts"],
  "contains gluten": ["wheat"],
  "contains wheat": ["wheat"],
  "contains soy": ["soybean"],
  "contains sesame": ["sesame"],
  "contains mustard": ["mustard"],
  "contains celery": ["celery"],
};

const normalizedSourceTag = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");

const distinct = <T>(values: T[]) => [...new Set(values)];

export const normalizeDietaryTags = (sourceTags: string[], category: string | null) => {
  const normalized = sourceTags
    .map((tag) => dietaryBySourceTag[normalizedSourceTag(tag)])
    .filter((tag): tag is (typeof RECOMMENDATION_DIETARY_TAGS)[number] => Boolean(tag));

  const categoryTag = category ? dietaryBySourceTag[normalizedSourceTag(category)] : undefined;
  if (categoryTag) normalized.push(categoryTag);
  // Vegan dishes are also suitable for vegetarian restrictions.
  if (normalized.includes("Vegan")) normalized.push("Vegetarian");
  return distinct(normalized);
};

export const normalizeMealTypes = (sourceTags: string[], category: string | null) => {
  const normalized: (typeof RECIPE_MEAL_TYPES)[number][] = [];
  if (category && normalizedSourceTag(category) === "breakfast") normalized.push("Breakfast");
  normalized.push(...sourceTags
    .map((tag) => mealTypeBySourceTag[normalizedSourceTag(tag)])
    .filter((tag): tag is (typeof RECIPE_MEAL_TYPES)[number] => Boolean(tag)));
  return distinct(normalized);
};

/**
 * TheMealDB category is often a dish course or diet, not an ingredient
 * category. Only map categories with an unambiguous HAIN equivalent.
 */
export const normalizeFoodCategory = (category: string | null) => {
  if (!category) return [];
  const normalized = foodCategoryByTheMealDbCategory[normalizedSourceTag(category)];
  return normalized ? [normalized] : [];
};

/**
 * TheMealDB does not provide reviewed allergen declarations. Future imports
 * therefore retain unknown status and make no allergen-free claim.
 */
export const normalizeKnownAllergens = (sourceTags: string[]) => distinct(
  sourceTags.flatMap((tag) => allergensByExplicitSourceTag[normalizedSourceTag(tag)] || []),
);
