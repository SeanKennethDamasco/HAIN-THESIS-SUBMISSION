export type EvidenceDimension = "cuisine" | "region" | "dietaryTags" | "foodCategory" | "mealType" | "courseType" | "allergens";
export type PolicyDimension = "cuisine" | "region" | "dietaryTags" | "foodCategory" | "mealType" | "courseType" | "excludedAllergens";

export type Observation = {
  values: string[]; evidence: string[]; kind: "reviewed" | "provider" | "rule" | "ai"; complete: boolean; conflicting?: boolean;
  status?: "unknown" | "reviewed";
  provenance?: { reviewedBy: number; reviewedAt: string; note: string | null; supersedes: Observation | null };
};
export type Decision = { dimension: PolicyDimension; required: string[]; observed: string[]; result: string; reason: string; evidence: string[] };
export type CandidateDetail = {
  candidate_id: string; provider: string; external_recipe_id: string; source_target: string;
  policy_id: string; policy_version: number; policy_current: boolean | null; policy_snapshot: Record<PolicyDimension, string[]>;
  normalized_candidate: { title?: string; sourceUrl?: string | null; foodImage?: string | null;
    ingredients?: Array<{ name?: string; amount?: string | null; unit?: string | null }>; instructions?: string[] };
  candidate_evidence: Partial<Record<EvidenceDimension, Observation>>;
  decision_details: Decision[]; evaluation_result: string; status: string; reason: string;
  reviewed_by: number | null; review_action: string | null; reviewed_at: string | null; promoted_recipe_id: string | null;
  created_at: string; revision: string;
};
export type HistoryEvent = { action: string; description: string; metadata: Record<string, unknown> | null; created_at: string; admin: { first_name?: string; last_name?: string; role?: string } | null };
export type CandidateDetailResponse = { candidate: CandidateDetail; history: HistoryEvent[]; promotable: boolean; vocabulary: Record<PolicyDimension, string[]> };

/** Reject successful HTTP responses that do not match the candidate detail contract. */
export const parseCandidateDetailResponse = (value: unknown, expectedCandidateId?: string): CandidateDetailResponse | null => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const response = value as Record<string, unknown>;
  if (!response.candidate || typeof response.candidate !== "object" || Array.isArray(response.candidate)) return null;
  const candidate = response.candidate as Record<string, unknown>;
  if (typeof candidate.candidate_id !== "string" || (expectedCandidateId && candidate.candidate_id !== expectedCandidateId)) return null;
  if (!Array.isArray(response.history) || typeof response.promotable !== "boolean" || !response.vocabulary || typeof response.vocabulary !== "object" || Array.isArray(response.vocabulary)) return null;
  return value as CandidateDetailResponse;
};

export const loadCandidateDetail = async (
  apiUrl: string, token: string, candidateId: string, fetcher: typeof fetch = fetch,
): Promise<CandidateDetailResponse> => {
  const response = await fetcher(`${apiUrl}/api/recipe-import-candidates/${encodeURIComponent(candidateId)}`, {
    headers: { Authorization: `Bearer ${token}` }, cache: "no-store",
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.message || "Candidate details are unavailable.");
  const parsed = parseCandidateDetailResponse(body, candidateId);
  if (!parsed) throw new Error("The server returned invalid details for this candidate. Refresh the list and try again.");
  return parsed;
};

export const EVIDENCE_TO_POLICY: Record<EvidenceDimension, PolicyDimension> = {
  cuisine: "cuisine", region: "region", dietaryTags: "dietaryTags", foodCategory: "foodCategory",
  mealType: "mealType", courseType: "courseType", allergens: "excludedAllergens",
};
export const POLICY_TO_EVIDENCE = Object.fromEntries(Object.entries(EVIDENCE_TO_POLICY).map(([evidence, policy]) => [policy, evidence])) as Record<PolicyDimension, EvidenceDimension>;
export const DIMENSION_LABELS: Record<EvidenceDimension, string> = {
  cuisine: "Cuisine", region: "Region", dietaryTags: "Dietary tags", foodCategory: "Food category",
  mealType: "Meal type", courseType: "Course type", allergens: "Allergens",
};
export const SINGLE_VALUE = new Set<EvidenceDimension>(["cuisine", "region"]);
const REVIEWABLE = new Set(["review_required", "matched"]);

export const canReviewCandidate = (status: string) => REVIEWABLE.has(status);

/** Only dimensions the policy selects can change the evaluation, so only those are offered for correction. */
export const reviewableDimensions = (snapshot: Partial<Record<PolicyDimension, string[]>> | null | undefined): EvidenceDimension[] =>
  (Object.keys(EVIDENCE_TO_POLICY) as EvidenceDimension[]).filter((dimension) => (snapshot?.[EVIDENCE_TO_POLICY[dimension]] ?? []).length > 0);

export const evidenceSourceLabel = (observation?: Observation | null) => {
  if (!observation) return "No evidence";
  if (observation.kind === "reviewed") return `Reviewed by admin #${observation.provenance?.reviewedBy ?? "?"}${observation.provenance?.reviewedAt ? ` · ${new Date(observation.provenance.reviewedAt).toLocaleString()}` : ""}`;
  if (observation.kind === "provider") return "Provider data";
  if (observation.kind === "rule") return "Rule inference (unconfirmed)";
  return "AI suggestion (unconfirmed)";
};

/** Why Promote is disabled, or null when promotion may be requested. */
export const promoteBlockReason = (candidate: Pick<CandidateDetail, "status" | "evaluation_result">, promotable: boolean, isSuperAdmin: boolean) => {
  if (!isSuperAdmin) return "Only a System Administrator can approve and promote.";
  if (candidate.status === "promoted") return "Already promoted.";
  if (candidate.status !== "matched" || candidate.evaluation_result !== "MATCH") return "Promotion requires a current re-evaluation of MATCH.";
  if (!promotable) return "The candidate's policy version is no longer active.";
  return null;
};

/** Content gaps the server's promotion validation will refuse; shown before an admin tries to promote. */
export const candidateContentProblems = (normalized: CandidateDetail["normalized_candidate"] | null | undefined) => {
  const problems: string[] = [];
  if (!normalized?.title?.trim()) problems.push("A title is required before promotion.");
  if (!normalized?.ingredients?.length) problems.push("Ingredients are required before promotion.");
  if ((normalized?.instructions?.length ?? 0) < 2) problems.push("At least two instruction steps are required before promotion.");
  return problems;
};

export const CANDIDATE_STATUS_HELP: Record<string, string> = {
  review_required: "Waiting for a reviewer: evidence is missing or unconfirmed.",
  matched: "Meets the policy, but still needs System Administrator approval.",
  rejected: "Closed. These can never become official recipes.",
  promoted: "Approved and created as official recipes.",
  duplicate: "Closed. An existing recipe already covers these.",
  dismissed: "Closed without a decision on the recipe.",
};

/** Only http(s) provider links may become anchors; anything else renders as plain text. */
export const safeExternalUrl = (value: unknown) => {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
};

export const allergenWarnings =(candidate: Pick<CandidateDetail, "candidate_evidence" | "policy_snapshot">) => {
  const allergens = candidate.candidate_evidence.allergens;
  const excluded = candidate.policy_snapshot?.excludedAllergens ?? [];
  const warnings: string[] = [];
  if (!allergens || allergens.status !== "reviewed" || allergens.kind !== "reviewed") {
    warnings.push("Allergen status is unknown. Unknown never means allergen-free.");
  }
  if (allergens?.values.length) {
    const prefix = allergens.kind === "reviewed" ? "Reviewed declaration" : allergens.kind === "provider" ? "Provider declares" : "Possible (unconfirmed)";
    warnings.push(`${prefix}: ${allergens.values.join(", ")}.`);
  }
  if (excluded.length) warnings.push(`Policy excludes: ${excluded.join(", ")}. A System Administrator determination is required before this can match.`);
  return warnings;
};

/** Only changed dimensions are sent; unchanged selections never create a reviewed observation. */
export const buildCorrectionPayload = (
  edits: Partial<Record<EvidenceDimension, string[]>>, evidence: CandidateDetail["candidate_evidence"], note: string,
) => {
  const corrections: Partial<Record<EvidenceDimension, { values: string[] }>> = {};
  for (const [dimension, values] of Object.entries(edits) as Array<[EvidenceDimension, string[] | undefined]>) {
    if (!values) continue;
    const current = evidence[dimension];
    const same = current?.kind === "reviewed" && current.values.length === values.length && values.every((value) => current.values.includes(value));
    if (!same) corrections[dimension] = { values: [...values] };
  }
  return { corrections, note: note.trim() };
};

export const correctionErrors = (payload: ReturnType<typeof buildCorrectionPayload>, isSuperAdmin: boolean) => {
  const errors: string[] = [];
  const dimensions = Object.keys(payload.corrections) as EvidenceDimension[];
  if (!dimensions.length) errors.push("Change at least one value before saving.");
  for (const dimension of dimensions) {
    if (dimension !== "allergens" && !payload.corrections[dimension]?.values.length) errors.push(`${DIMENSION_LABELS[dimension]} needs a value.`);
  }
  if (dimensions.includes("allergens")) {
    if (!isSuperAdmin) errors.push("Only a System Administrator can make an allergen determination.");
    if (!payload.note) errors.push("Describe the evidence for the allergen determination.");
  }
  return errors;
};

export const postCandidateDecision = async (
  apiUrl: string, token: string, candidateId: string, action: "corrections" | "reject" | "promote", body: Record<string, unknown>, fetcher: typeof fetch = fetch,
) => {
  const response = await fetcher(`${apiUrl}/api/recipe-import-candidates/${encodeURIComponent(candidateId)}/${action}`, {
    method: "POST", cache: "no-store", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new Error(result?.message || `Request failed (${response.status}).`);
  return result as Record<string, unknown>;
};

export const promotionMessage = (result: Record<string, unknown>) => {
  if (result.outcome === "imported") return "Promoted. The official recipe was created and queued for vector sync.";
  if (result.outcome === "already_promoted") return "This candidate was already promoted. Nothing changed.";
  if (result.outcome === "duplicate" || result.status === "duplicate") return "An existing recipe matched during deduplication. No new recipe was created.";
  if (result.outcome === "skipped") return "The recipe failed validation at promotion. No recipe was created.";  return "Promotion finished.";
};
