import { generateRecipeMetadataSuggestions } from "./mistralMetadataGenerator";
import type { CandidateEnrichmentSource, CandidateEnrichmentSuggestion } from "./recipeImportCandidateGate";

/**
 * Candidate dimensions the existing Mistral metadata generator can suggest.
 * courseType is absent: that generator does not cover course type, so a
 * course-type requirement stays REVIEW_REQUIRED until a reviewer confirms it.
 * Allergens are absent on purpose: AI output can never certify allergen absence.
 */
export const MISTRAL_CANDIDATE_FIELDS = {
  cuisine: "cuisine", region: "region", dietaryTags: "dietary_tags", foodCategory: "food_category", mealType: "meal_type",
} as const;
type Supported = keyof typeof MISTRAL_CANDIDATE_FIELDS;

/**
 * Adapter only. The importer does not call it by default, so no Mistral request
 * is made during imports until a caller passes this source explicitly.
 */
export const createMistralCandidateEnrichmentSource = (
  generate: typeof generateRecipeMetadataSuggestions = generateRecipeMetadataSuggestions,
): CandidateEnrichmentSource => async ({ normalized, missing }) => {
  const requested = missing.filter((dimension): dimension is Supported => dimension in MISTRAL_CANDIDATE_FIELDS);
  if (!requested.length) return {};
  const generated = await generate({
    title: normalized.title, ingredients: normalized.ingredients, instructions: normalized.instructions,
    cuisine: normalized.cuisine, region: normalized.region, dietary_tags: normalized.dietaryTags,
    meal_type: normalized.mealType, food_category: normalized.foodCategory, allergens: normalized.allergens,
  });
  const suggestion: CandidateEnrichmentSuggestion = {};
  for (const dimension of requested) {
    const field = MISTRAL_CANDIDATE_FIELDS[dimension];
    const value = (generated.suggestions as Record<string, unknown>)[field];
    const values = typeof value === "string" ? [value] : Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
    if (!values.length) continue;
    suggestion[dimension] = { values, evidence: generated.evidence[field]?.evidence ?? [] };
  }
  return suggestion;
};
