import type { NormalizedImportedRecipe } from "./recipeProvider";
import {
  EVIDENCE_DIMENSIONS, SINGLE_VALUE_DIMENSIONS, desiredPolicyVocabulary, evaluateDesiredRecipe,
  type CandidateEvidence, type DesiredRecipePolicy, type DimensionDecision, type EvaluationResult, type EvidenceDimension, type Observation,
} from "./recipeDesiredPolicy";
import { suggestRecipeMetadataFromRules } from "./recipeRuleBasedMetadata";
import { validateImportedRecipe } from "./theMealDbNormalizer";

export interface CandidatePolicySnapshot { policyId: string; version: number; status: "active"; criteria: DesiredRecipePolicy }
export interface CandidateInput {
  provider: string; sourceTarget: string; raw: Record<string, unknown>;
  normalized: NormalizedImportedRecipe; policy: CandidatePolicySnapshot;
}
export type CandidateStatus = "matched" | "rejected" | "review_required";
export interface CandidateEvaluation {
  result: EvaluationResult; decisions: DimensionDecision[]; reason: string; status: CandidateStatus;
}
export interface PreparedCandidate extends CandidateInput, CandidateEvaluation {
  evidence: CandidateEvidence;
}

const observation = (values: string[], evidence: string[], complete = false): Observation => ({
  values, evidence, kind: "provider", complete,
});
const sourceText = (value: unknown) => typeof value === "string" && value.trim() ? value.trim() : null;
const sourceTags = (value: unknown) => Array.isArray(value) ? value.filter((tag): tag is string => typeof tag === "string") : [];

/** Structural validation plus the policy evaluator. Every candidate status change goes through here. */
export const evaluateCandidateEvidence = (normalized: NormalizedImportedRecipe, criteria: DesiredRecipePolicy, evidence: CandidateEvidence): CandidateEvaluation => {
  const structuralError = validateImportedRecipe(normalized);
  const evaluated = evaluateDesiredRecipe(criteria, evidence);
  // Incomplete provider content needs a human decision, but cannot pass promotion validation.
  const result = structuralError ? "REVIEW_REQUIRED" : evaluated.result;
  const reason = structuralError ?? (result === "MATCH" ? "Selected criteria have supporting evidence." :
    evaluated.dimensions.filter((decision) => decision.result === result).map((decision) => `${decision.dimension}: ${decision.reason}`).join(" ") || "Candidate requires review.");
  return { result, decisions: evaluated.dimensions, reason,
    status: result === "MATCH" ? "matched" : result === "REJECT" ? "rejected" : "review_required" };
};

/** Pure pre-insertion gate. Rules add review evidence only; they never mutate normalized fields. */
export const prepareRecipeImportCandidate = (input: CandidateInput): PreparedCandidate => {
  const { normalized, policy } = input;
  if (policy.status !== "active") throw new Error("A candidate requires an active policy snapshot.");
  const area = sourceText(normalized.externalMetadata.area);
  const category = sourceText(normalized.externalMetadata.category);
  const tags = sourceTags(normalized.externalMetadata.tags);
  const evidence: CandidateEvidence = {
    cuisine: normalized.cuisine ? observation([normalized.cuisine], area ? [`Provider area: ${area}`] : [], true) : undefined,
    region: normalized.region ? observation([normalized.region], ["Provider normalized region"], true) : undefined,
    dietaryTags: normalized.dietaryTags.length ? observation(normalized.dietaryTags, [category, ...tags].filter((v): v is string => Boolean(v)).map((v) => `Provider category/tag: ${v}`)) : undefined,
    foodCategory: normalized.foodCategory.length ? observation(normalized.foodCategory, category ? [`Provider category: ${category}`] : []) : undefined,
    mealType: normalized.mealType.length ? observation(normalized.mealType, [category, ...tags].filter((v): v is string => Boolean(v)).map((v) => `Provider category/tag: ${v}`)) : undefined,
    courseType: normalized.courseType.length ? observation(normalized.courseType, category ? [`Provider category: ${category}`] : []) : undefined,
    allergens: { ...observation(normalized.allergens, tags.map((tag) => `Provider tag: ${tag}`)), status: normalized.allergenStatus },
  };

  const rules = suggestRecipeMetadataFromRules({
    title: normalized.title, ingredients: normalized.ingredients, instructions: normalized.instructions,
    sourceArea: area, sourceCategory: category, sourceTags: tags,
    cuisine: normalized.cuisine, region: normalized.region, dietary_tags: normalized.dietaryTags,
    meal_type: normalized.mealType, course_type: normalized.courseType,
    food_category: normalized.foodCategory, allergens: normalized.allergens, allergen_status: normalized.allergenStatus,
  });
  const mappings = { cuisine: "cuisine", region: "region", dietaryTags: "dietary_tags", foodCategory: "food_category", mealType: "meal_type", courseType: "course_type", allergens: "allergens" } as const;
  for (const [dimension, field] of Object.entries(mappings) as Array<[keyof typeof mappings, typeof mappings[keyof typeof mappings]]>) {
    if (evidence[dimension] && (dimension !== "allergens" || evidence.allergens?.values.length)) continue;
    const suggested = rules.suggestions[field];
    if (!suggested) continue;
    const values = Array.isArray(suggested) ? suggested : [suggested];
    const quotes = rules.evidence[field]?.evidence ?? [];
    const tentative: Observation = { values, evidence: quotes, kind: "rule", complete: false };
    if (dimension === "allergens") evidence.allergens = { ...tentative, status: "unknown" };
    else (evidence as Record<string, unknown>)[dimension] = tentative;
  }

  return { ...input, evidence, ...evaluateCandidateEvidence(normalized, policy.criteria, evidence) };
};

/** Port keeps the gate testable and makes its only side effect explicit: a candidate record. */
export const stageRecipeImportCandidate = async <T>(input: CandidateInput, save: (candidate: PreparedCandidate) => Promise<T>) => save(prepareRecipeImportCandidate(input));

export class CandidateCorrectionError extends Error {}
export type ReviewerCorrections = Partial<Record<EvidenceDimension, { values: string[] }>>;
const vocabularyFor = (dimension: EvidenceDimension) => desiredPolicyVocabulary()[EVIDENCE_DIMENSIONS[dimension]];

/**
 * Human-reviewed values replace the observation for a dimension and keep the
 * replaced observation as provenance. Callers must run the evaluator afterwards.
 */
export const applyReviewerCorrections = (
  evidence: CandidateEvidence, corrections: ReviewerCorrections,
  reviewer: { id: number; at: string; note: string | null },
): CandidateEvidence => {
  if (!corrections || typeof corrections !== "object" || Array.isArray(corrections)) throw new CandidateCorrectionError("Corrections must be an object.");
  const entries = Object.entries(corrections) as Array<[EvidenceDimension, { values: string[] }]>;
  if (!entries.length) throw new CandidateCorrectionError("At least one reviewed dimension is required.");
  const next: CandidateEvidence = { ...evidence };
  for (const [dimension, correction] of entries) {
    if (!Object.prototype.hasOwnProperty.call(EVIDENCE_DIMENSIONS, dimension)) throw new CandidateCorrectionError(`Unknown dimension: ${dimension}.`);
    const values = correction?.values;
    if (!Array.isArray(values) || values.some((value) => typeof value !== "string")) throw new CandidateCorrectionError(`${dimension} values must be an array of canonical values.`);
    const allowed = new Set(vocabularyFor(dimension));
    if (values.some((value) => !allowed.has(value))) throw new CandidateCorrectionError(`${dimension} contains a noncanonical value.`);
    if (new Set(values).size !== values.length) throw new CandidateCorrectionError(`${dimension} contains duplicate values.`);
    if (SINGLE_VALUE_DIMENSIONS.has(dimension) && values.length > 1) throw new CandidateCorrectionError(`${dimension} accepts one value.`);
    // An empty reviewed allergen list is an explicit "none declared" determination, so it needs a stated basis.
    if (dimension === "allergens" && !reviewer.note) throw new CandidateCorrectionError("An allergen determination requires a review note describing its evidence.");
    if (dimension !== "allergens" && !values.length) throw new CandidateCorrectionError(`${dimension} needs at least one reviewed value.`);
    const reviewed: Observation = {
      values: [...values], kind: "reviewed", complete: true,
      evidence: [`Reviewed by admin #${reviewer.id}${reviewer.note ? `: ${reviewer.note}` : "."}`],
      provenance: { reviewedBy: reviewer.id, reviewedAt: reviewer.at, note: reviewer.note, supersedes: evidence[dimension] ?? null },
    };
    if (dimension === "allergens") next.allergens = { ...reviewed, status: "reviewed" };
    else next[dimension] = reviewed;
  }
  return next;
};

type EnrichableDimension = Exclude<EvidenceDimension, "allergens">;
export type CandidateEnrichmentSuggestion = Partial<Record<EnrichableDimension, { values: string[]; evidence: string[] }>>;
/** A source of AI suggestions for missing selected dimensions. It is never asked about allergens. */
export type CandidateEnrichmentSource = (input: {
  normalized: NormalizedImportedRecipe; missing: EnrichableDimension[];
}) => Promise<CandidateEnrichmentSuggestion>;

/** Dimensions the policy selects that have no evidence at all. Existing evidence is never replaced. */
export const missingSelectedDimensions = (criteria: DesiredRecipePolicy, evidence: CandidateEvidence) =>
  (Object.keys(EVIDENCE_DIMENSIONS) as EvidenceDimension[])
    .filter((dimension): dimension is EnrichableDimension => dimension !== "allergens")
    .filter((dimension) => criteria[EVIDENCE_DIMENSIONS[dimension]].length > 0 && !evidence[dimension]);

/** AI suggestions become tentative "ai" evidence: visible to reviewers, never sufficient for MATCH. */
export const applyCandidateEnrichment = (criteria: DesiredRecipePolicy, evidence: CandidateEvidence, suggestion: CandidateEnrichmentSuggestion): CandidateEvidence => {
  const next: CandidateEvidence = { ...evidence };
  for (const dimension of missingSelectedDimensions(criteria, evidence)) {
    const suggested = suggestion[dimension];
    if (!suggested || !Array.isArray(suggested.values)) continue;
    const allowed = new Set(vocabularyFor(dimension));
    const values = [...new Set(suggested.values.filter((value) => allowed.has(value)))];
    if (!values.length || (SINGLE_VALUE_DIMENSIONS.has(dimension) && values.length > 1)) continue;
    next[dimension] = { values, kind: "ai", complete: false,
      evidence: (Array.isArray(suggested.evidence) ? suggested.evidence : []).slice(0, 5).map((quote) => `AI suggestion: ${quote}`) };
  }
  return next;
};

export const enrichPreparedCandidate = async (candidate: PreparedCandidate, source: CandidateEnrichmentSource | null): Promise<PreparedCandidate> => {
  const missing = missingSelectedDimensions(candidate.policy.criteria, candidate.evidence);
  if (!source || !missing.length || candidate.result === "REJECT") return candidate;
  const evidence = applyCandidateEnrichment(candidate.policy.criteria, candidate.evidence, await source({ normalized: candidate.normalized, missing }));
  return { ...candidate, evidence, ...evaluateCandidateEvidence(candidate.normalized, candidate.policy.criteria, evidence) };
};

export interface ReviewedRecipeMetadata {
  cuisine?: string | null; region?: string | null; dietaryTags?: string[]; foodCategory?: string[];
  mealType?: string[]; courseType?: string[]; allergens?: string[]; allergenStatus?: "reviewed";
}
/** Only human-reviewed values transfer to the official recipe; rule and AI evidence stay as suggestions. */
export const reviewedMetadataFromEvidence = (evidence: CandidateEvidence): ReviewedRecipeMetadata => {
  const metadata: ReviewedRecipeMetadata = {};
  const reviewed = (item?: Observation) => item?.kind === "reviewed" && item.complete ? item.values : null;
  const cuisine = reviewed(evidence.cuisine); if (cuisine) metadata.cuisine = cuisine[0] ?? null;
  const region = reviewed(evidence.region); if (region) metadata.region = region[0] ?? null;
  for (const dimension of ["dietaryTags", "foodCategory", "mealType", "courseType"] as const) {
    const values = reviewed(evidence[dimension]); if (values) metadata[dimension] = [...values];
  }
  if (evidence.allergens?.status === "reviewed") {
    const values = reviewed(evidence.allergens);
    if (values) { metadata.allergens = [...values]; metadata.allergenStatus = "reviewed"; }
  }
  return metadata;
};

export interface PromotionCandidate {
  candidateId: string; status: string; result: EvaluationResult; policy: CandidatePolicySnapshot;
  normalized: NormalizedImportedRecipe; evidence: CandidateEvidence; promotedRecipeId: string | null;
}
export class CandidatePromotionBlocked extends Error {}
/** No import/vector call is possible until every gate condition passes. */
export const promoteMatchedCandidate = async <T>(candidate: PromotionCandidate, promote: () => Promise<T>): Promise<T> => {
  if (candidate.status !== "matched" || candidate.result !== "MATCH") throw new CandidatePromotionBlocked("Only a matched candidate can be promoted.");
  if (candidate.promotedRecipeId) throw new CandidatePromotionBlocked("Candidate was already promoted.");
  if (evaluateCandidateEvidence(candidate.normalized, candidate.policy.criteria, candidate.evidence).result !== "MATCH") {
    throw new CandidatePromotionBlocked("Candidate evidence no longer matches its policy snapshot.");
  }
  // The evaluator matches an allergen exclusion only on a reviewed declaration; promotion must transfer it.
  if (candidate.policy.criteria.excludedAllergens.length && reviewedMetadataFromEvidence(candidate.evidence).allergenStatus !== "reviewed") {
    throw new CandidatePromotionBlocked("Allergen-exclusion promotion requires a reviewed allergen declaration.");
  }
  return promote();
};
