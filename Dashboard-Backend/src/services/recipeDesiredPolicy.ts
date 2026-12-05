import {
  CANONICAL_ALLERGENS, RECIPE_COURSE_TYPES, RECIPE_CUISINES, RECIPE_FOOD_CATEGORIES,
  RECIPE_MEAL_TYPES, RECIPE_REGIONS, RECOMMENDATION_DIETARY_TAGS,
} from "./recipeMetadataTaxonomy";
import {
  normalizeCourseTypeFromSourceCategory, normalizeCuisineFromSourceArea,
  normalizeDietaryTags, normalizeFoodCategory, normalizeMealTypes,
} from "./recipeMetadataTaxonomy";
import type { ProviderTarget } from "./recipeProvider";

export const POLICY_DIMENSIONS = ["cuisine", "region", "dietaryTags", "foodCategory", "mealType", "courseType", "excludedAllergens"] as const;
export type PolicyDimension = typeof POLICY_DIMENSIONS[number];
export type DesiredRecipePolicy = Record<PolicyDimension, string[]>;
export type EvaluationResult = "MATCH" | "REJECT" | "REVIEW_REQUIRED";
export type EvidenceKind = "reviewed" | "provider" | "rule" | "ai";
export interface Observation {
  values: string[];
  evidence: string[];
  kind: EvidenceKind;
  /** True only when this dimension has been fully classified, not merely suggested. */
  complete: boolean;
  conflicting?: boolean;
  /** Who supplied a reviewed value, and the observation it replaced. */
  provenance?: { reviewedBy: number; reviewedAt: string; note: string | null; supersedes: Observation | null };
}
export interface CandidateEvidence {
  cuisine?: Observation; region?: Observation; dietaryTags?: Observation;
  foodCategory?: Observation; mealType?: Observation; courseType?: Observation;
  allergens?: Observation & { status: "unknown" | "reviewed" };
}

const vocabulary: Record<PolicyDimension, readonly string[]> = {
  cuisine: RECIPE_CUISINES, region: RECIPE_REGIONS,
  dietaryTags: RECOMMENDATION_DIETARY_TAGS, foodCategory: RECIPE_FOOD_CATEGORIES,
  mealType: RECIPE_MEAL_TYPES, courseType: RECIPE_COURSE_TYPES,
  excludedAllergens: CANONICAL_ALLERGENS,
};
export const emptyDesiredRecipePolicy = (): DesiredRecipePolicy => ({
  cuisine: [], region: [], dietaryTags: [], foodCategory: [], mealType: [], courseType: [], excludedAllergens: [],
});
export class PolicyValidationError extends Error {}
const SAFETY_DIETARY_TAGS = new Set(["Halal", "Gluten-Free", "Dairy-Free", "Soy-Free"]);
export const validateDesiredRecipePolicy = (input: unknown): DesiredRecipePolicy => {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new PolicyValidationError("Policy must be an object.");
  const source = input as Record<string, unknown>;
  const extra = Object.keys(source).filter((key) => !POLICY_DIMENSIONS.includes(key as PolicyDimension));
  if (extra.length) throw new PolicyValidationError(`Unknown policy dimension: ${extra.join(", ")}.`);
  const result = emptyDesiredRecipePolicy();
  for (const dimension of POLICY_DIMENSIONS) {
    const values = source[dimension];
    if (!Array.isArray(values) || values.some((value) => typeof value !== "string")) {
      throw new PolicyValidationError(`${dimension} must be an array of canonical values.`);
    }
    const allowed = new Set(vocabulary[dimension]);
    if (values.some((value) => !allowed.has(value))) throw new PolicyValidationError(`${dimension} contains a noncanonical value.`);
    if (new Set(values).size !== values.length) throw new PolicyValidationError(`${dimension} contains duplicate values.`);
    result[dimension] = [...values];
  }
  return result;
};

export interface DimensionDecision {
  dimension: PolicyDimension; required: string[]; observed: string[];
  result: EvaluationResult; reason: string; evidence: string[];
}
export const evaluateDesiredRecipe = (policy: DesiredRecipePolicy, candidate: CandidateEvidence) => {
  const decisions: DimensionDecision[] = [];
  for (const dimension of POLICY_DIMENSIONS) {
    const required = policy[dimension];
    if (!required.length) continue;
    const observation = dimension === "excludedAllergens" ? candidate.allergens : candidate[dimension];
    const observed = observation?.values ?? [];
    const evidence = observation?.evidence ?? [];
    let result: EvaluationResult = "REVIEW_REQUIRED";
    let reason = "Evidence is missing or insufficient.";
    if (observation?.conflicting) reason = "Evidence conflicts and requires review.";
    else if (!evidence.length) reason = "No supporting evidence was supplied.";
    else if (dimension === "excludedAllergens") {
      const present = required.filter((value) => observed.includes(value));
      if (present.length && observation?.kind !== "ai" && observation?.kind !== "rule") {
        result = "REJECT"; reason = `Excluded allergen declared: ${present.join(", ")}.`;
      } else if (candidate.allergens?.status === "reviewed" && observation?.complete && observation.kind === "reviewed" && !present.length) {
        result = "MATCH"; reason = "Reviewed allergen information has no selected exclusion.";
      } else reason = "Allergen safety is not confirmed by unknown or suggested information.";
    } else {
      const matched = required.filter((value) => observed.includes(value));
      if (matched.length && observation?.kind !== "ai" && observation?.kind !== "rule" &&
          !(dimension === "dietaryTags" && observation?.kind !== "reviewed" && matched.every((value) => SAFETY_DIETARY_TAGS.has(value)))) {
        result = "MATCH"; reason = `Supported value: ${matched.join(", ")}.`;
      } else if (observation?.complete && (observation.kind === "reviewed" || (observation.kind === "provider" && dimension !== "dietaryTags")) && !matched.length) {
        result = "REJECT"; reason = "Reliable complete classification does not include a required value.";
      } else reason = "Required value has no sufficient supporting evidence.";
    }
    decisions.push({ dimension, required: [...required], observed: [...observed], result, reason, evidence: [...evidence] });
  }
  return {
    result: decisions.some((item) => item.result === "REJECT") ? "REJECT" as const
      : decisions.some((item) => item.result === "REVIEW_REQUIRED") ? "REVIEW_REQUIRED" as const : "MATCH" as const,
    dimensions: decisions,
  };
};

export interface DiscoveryHint {
  dimension: PolicyDimension; value: string; targetKeys: string[]; postFetchEvaluation: boolean;
}
/** Catalog hints are discovery only; provider categories are not HAIN classifications. */
export const previewProviderDiscovery = (policy: DesiredRecipePolicy, catalog: ProviderTarget[]) => {
  const hints: DiscoveryHint[] = [];
  for (const dimension of POLICY_DIMENSIONS) for (const value of policy[dimension]) {
    const targetKeys = catalog.filter((target) => {
      if (target.candidateCount === 0) return false;
      if (dimension === "cuisine") return target.kind === "area" && normalizeCuisineFromSourceArea(target.value) === value;
      if (target.kind !== "category") return false;
      if (dimension === "dietaryTags") return normalizeDietaryTags([], target.value).includes(value as never);
      if (dimension === "foodCategory") return normalizeFoodCategory(target.value).includes(value as never);
      if (dimension === "mealType") return normalizeMealTypes([], target.value).includes(value as never);
      if (dimension === "courseType") return normalizeCourseTypeFromSourceCategory(target.value) === value;
      return false;
    }).map((target) => target.key);
    hints.push({ dimension, value, targetKeys, postFetchEvaluation: true });
  }
  return { provider: "themealdb", hints, advisory: "Provider targets only discover candidates. Every selected criterion still requires post-fetch evaluation; unknown allergens require human review." };
};

export const desiredPolicyVocabulary = () => vocabulary;

/** Candidate evidence keys and the policy dimension each one answers. */
export const EVIDENCE_DIMENSIONS = {
  cuisine: "cuisine", region: "region", dietaryTags: "dietaryTags", foodCategory: "foodCategory",
  mealType: "mealType", courseType: "courseType", allergens: "excludedAllergens",
} as const satisfies Record<keyof CandidateEvidence, PolicyDimension>;
export type EvidenceDimension = keyof typeof EVIDENCE_DIMENSIONS;
export const SINGLE_VALUE_DIMENSIONS = new Set<EvidenceDimension>(["cuisine", "region"]);
