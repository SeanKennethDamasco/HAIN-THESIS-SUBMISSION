export interface NormalizedIngredient {
  name: string;
  amount: string | null;
  unit: string | null;
  preparation: null;
}

export interface NormalizedExternalRecipe {
  externalId: string;
  title: string;
  normalizedTitle: string;
  ingredients: NormalizedIngredient[];
  instructions: string[];
  cuisine: string | null;
  region: string | null;
  foodCategory: string[];
  courseType: string[];
  dietaryTags: string[];
  mealType: string[];
  foodImage: string | null;
  sourceUrl: string;
  externalMetadata: Record<string, unknown>;
}

type TheMealDbMeal = Record<string, unknown>;

const cleanText = (value: unknown) => {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  return text || null;
};

export const normalizeRecipeTitle = (value: unknown) =>
  String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Preserves an imported measure without manufacturing a quantity. */
export const normalizeMeasure = (value: unknown) => {
  const measure = cleanText(value);
  if (!measure) return { amount: null, unit: null };

  const match = /^(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?)\s*(.*)$/u.exec(measure);
  if (!match) return { amount: null, unit: measure };

  return { amount: match[1], unit: cleanText(match[2]) };
};

export const normalizeInstructions = (value: unknown) =>
  String(value ?? "")
    .replace(/\r\n?/g, "\n")
    .split(/\n+/)
    .map((line) => line.replace(/^\s*(?:step\s*)?\d+[.)]\s*/i, "").trim())
    .filter(Boolean);

const categoryToCourse = (category: string | null) => {
  if (!category) return [];
  const lower = category.toLowerCase();
  if (lower === "dessert") return ["Dessert"];
  if (lower === "starter") return ["Appetizer"];
  if (lower === "side") return ["Side Course"];
  if (lower === "breakfast") return ["Breakfast"];
  if (lower === "miscellaneous") return [];
  return ["Main Course"];
};

const sourceMealTypes = (category: string | null, tags: string[]) => {
  const types = new Set<string>();
  if (category?.toLowerCase() === "breakfast") types.add("Breakfast");
  for (const tag of tags) {
    const normalized = tag.trim().toLowerCase();
    if (normalized === "breakfast") types.add("Breakfast");
    if (normalized === "brunch") types.add("Brunch");
    if (normalized === "lunch") types.add("Lunch");
    if (normalized === "dinner") types.add("Dinner");
    if (normalized === "snack") types.add("Snack");
  }
  return [...types];
};

export const normalizeTheMealDbMeal = (meal: TheMealDbMeal): NormalizedExternalRecipe => {
  const externalId = cleanText(meal.idMeal) || "";
  const title = cleanText(meal.strMeal) || "";
  const area = cleanText(meal.strArea);
  const category = cleanText(meal.strCategory);
  const ingredients: NormalizedIngredient[] = [];

  for (let index = 1; index <= 20; index += 1) {
    const name = cleanText(meal[`strIngredient${index}`]);
    if (!name) continue;
    ingredients.push({ name, ...normalizeMeasure(meal[`strMeasure${index}`]), preparation: null });
  }

  const tags = (cleanText(meal.strTags) || "")
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);

  return {
    externalId,
    title,
    normalizedTitle: normalizeRecipeTitle(title),
    ingredients,
    instructions: normalizeInstructions(meal.strInstructions),
    // TheMealDB's area is preserved verbatim instead of guessing a HAIN region.
    cuisine: area,
    region: area,
    foodCategory: category ? [category] : [],
    courseType: categoryToCourse(category),
    dietaryTags: tags,
    mealType: sourceMealTypes(category, tags),
    foodImage: cleanText(meal.strMealThumb),
    sourceUrl: `https://www.themealdb.com/meal/${encodeURIComponent(externalId)}`,
    externalMetadata: {
      area,
      category,
      tags,
      youtube_url: cleanText(meal.strYoutube),
      source_url: cleanText(meal.strSource),
    },
  };
};

export const validateImportedRecipe = (recipe: NormalizedExternalRecipe): string | null => {
  if (!recipe.externalId) return "TheMealDB recipe has no external ID.";
  if (!recipe.title || !recipe.normalizedTitle) return "Recipe title is required.";
  if (recipe.ingredients.length === 0) return "Recipe needs at least one ingredient.";
  if (recipe.instructions.length < 2) return "Recipe needs at least two instruction steps.";
  return null;
};

export const ingredientSimilarity = (
  left: Array<{ name?: unknown }> | null | undefined,
  right: Array<{ name?: unknown }> | null | undefined,
) => {
  const toNames = (ingredients: Array<{ name?: unknown }> | null | undefined) =>
    new Set((ingredients || []).map((ingredient) => normalizeRecipeTitle(ingredient?.name)).filter(Boolean));
  const leftNames = toNames(left);
  const rightNames = toNames(right);
  if (leftNames.size === 0 || rightNames.size === 0) return 0;

  let intersection = 0;
  for (const name of leftNames) if (rightNames.has(name)) intersection += 1;
  return intersection / new Set([...leftNames, ...rightNames]).size;
};
