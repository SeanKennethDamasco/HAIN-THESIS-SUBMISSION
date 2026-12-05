import {
  type AllergenStatus,
  normalizeDietaryTags,
  normalizeCuisineFromSourceArea,
  normalizeCourseTypeFromSourceCategory,
  normalizeFoodCategory,
  normalizeKnownAllergens,
  normalizeMealTypes,
} from "./recipeMetadataTaxonomy";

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
  allergens: string[];
  allergenStatus: AllergenStatus;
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

const standaloneStepLabel = /^\s*(?:step\s*)?\d+\s*[:.)-]?\s*$/i;
const numberedStepPrefix = /^\s*(?:step\s*)?\d+\s*[.)]\s*/i;
// TheMealDB often puts one imperative cooking step on each CRLF line without
// numbering or blank lines. Use a deliberately small verb list instead of
// splitting sentence punctuation, which would manufacture steps from prose.
const cookingActionLine = /^(?:add|bake|beat|blanch|boil|bring|broil|brush|chill|chop|combine|cook|cover|crush|cut|dice|drain|fold|fry|grill|heat|knead|layer|marinate|mash|melt|mix|peel|place|pour|preheat|reduce|remove|roast|sauté|saute|season|serve|sift|simmer|slice|spread|sprinkle|stir|toast|toss|transfer|turn|whisk)(?=\s)\s+\S+/i;
const openContinuation = /\b(?:and|or|to|with|of|for|from|into|onto|over|under|at|by|in|on|a|an|the|until|while|as|then)\s*$/i;

/**
 * TheMealDB uses both paragraph-separated prose and STEP 1 / STEP 2 labels.
 * Keep commas within a sentence intact; only paragraph boundaries and explicit
 * numbered markers define separate HAIN TEXT[] steps.
 */
export const normalizeInstructions = (value: unknown) =>
  String(value ?? "")
    .replace(/\r\n?/g, "\n")
    // Blank lines are paragraph boundaries. Ordinary single newlines may be
    // visual wraps, so split them only for explicit markers or a recognized
    // standalone cooking-action line.
    .split(/\n\s*\n+/)
    .flatMap((paragraph) => {
      const steps: string[] = [];
      let current = "";
      const flush = () => {
        if (current) steps.push(current);
        current = "";
      };

      for (const rawLine of paragraph.split("\n")) {
        const line = rawLine.trim();
        if (!line) continue;
        if (standaloneStepLabel.test(line)) {
          flush();
          continue;
        }

        const withoutPrefix = line.replace(numberedStepPrefix, "").trim();
        if (withoutPrefix !== line) flush();
        else if (current && cookingActionLine.test(line) && !openContinuation.test(current)) flush();
        current = current ? `${current} ${withoutPrefix}` : withoutPrefix;
      }
      flush();
      return steps;
    })
    .flatMap((step) => step.split(/(?<=[.!?])\s+(?=(?:step\s*)?\d+[.)]\s+)/i))
    .map((step) => step.replace(numberedStepPrefix, "").trim())
    .filter(Boolean);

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
  const courseType = normalizeCourseTypeFromSourceCategory(category);

  return {
    externalId,
    title,
    normalizedTitle: normalizeRecipeTitle(title),
    ingredients,
    instructions: normalizeInstructions(meal.strInstructions),
    // Keep TheMealDB's country/cuisine area separate from the Philippine region field.
    cuisine: normalizeCuisineFromSourceArea(area),
    region: null,
    foodCategory: normalizeFoodCategory(category),
    courseType: courseType ? [courseType] : [],
    dietaryTags: normalizeDietaryTags(tags, category),
    mealType: normalizeMealTypes(tags, category),
    allergens: normalizeKnownAllergens(tags),
    allergenStatus: "unknown",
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
