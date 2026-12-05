import { normalizeTheMealDbMeal } from "./theMealDbNormalizer";
import { isDeepStrictEqual } from "node:util";
import { createHash } from "node:crypto";

export interface CandidatePreviewRow {
  candidate_id: string;
  external_recipe_id: string;
  provider: string;
  status: string;
  reason: string | null;
  evaluation_result: string;
  reviewed_by: number | null;
  review_action: string | null;
  reviewed_at: string | Date | null;
  promoted_recipe_id: string | null;
  revision: string;
  raw_candidate: unknown;
  normalized_candidate: unknown;
}

export interface CandidateInstructionPreview {
  candidateId: string;
  revision: string;
  rawFingerprint: string;
  status: string;
  evaluationResult: string;
  currentStepCount: number;
  proposedStepCount: number;
  instructionsChanged: boolean;
  stillIncomplete: boolean;
  before: string[];
  after: string[];
}

const finalizedStatuses = new Set(["rejected", "dismissed", "promoted", "duplicate"]);
const warningText = "Recipe needs at least two instruction steps.";
const asObject = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
const asStringArray = (value: unknown): string[] | null =>
  Array.isArray(value) && value.every((item) => typeof item === "string") ? value as string[] : null;
const withoutInstructions = (value: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(value).filter(([key]) => key !== "instructions"));
export const fingerprintCandidateRaw = (raw: unknown) => createHash("sha256").update(JSON.stringify(raw)).digest("hex");

const redactStep = (step: string) => step
  .replace(/https?:\/\/\S+/gi, "[url]")
  .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, "[email]")
  .replace(/\s+/g, " ")
  .trim()
  .slice(0, 180);

const exclusionReason = (row: CandidatePreviewRow, currentSteps: string[] | null): string | null => {
  if (row.provider !== "themealdb") return "other_provider";
  if (finalizedStatuses.has(row.status)) return "finalized_status";
  if (row.review_action !== null || row.reviewed_by !== null || row.reviewed_at !== null) return "already_reviewed";
  if (row.promoted_recipe_id !== null) return "already_promoted";
  if (row.status !== "review_required") return "ineligible_status";
  if (!/^[1-9]\d*$/.test(row.revision)) return "missing_or_invalid_revision";
  if (currentSteps === null) return "malformed_normalized_instructions";
  return null;
};

/** True only when a future apply operation still sees the exact previewed revision. */
export const previewRevisionMatches = (previewed: unknown, current: unknown) =>
  typeof previewed === "string" && /^[1-9]\d*$/.test(previewed) && previewed === current;

/** Pure preview builder. It does not access a database or perform writes. */
export const buildCandidateInstructionPreview = (rows: CandidatePreviewRow[]) => {
  const candidates: CandidateInstructionPreview[] = [];
  const excludedByReason: Record<string, number> = {};
  let changed = 0;
  let unchanged = 0;
  let stillIncomplete = 0;

  for (const row of rows) {
    const normalized = asObject(row.normalized_candidate);
    const currentSteps = asStringArray(normalized?.instructions);
    const excluded = exclusionReason(row, currentSteps);
    if (excluded) {
      excludedByReason[excluded] = (excludedByReason[excluded] ?? 0) + 1;
      continue;
    }
    if (!normalized) {
      excludedByReason.malformed_normalized_instructions = (excludedByReason.malformed_normalized_instructions ?? 0) + 1;
      continue;
    }
    // Keep the type guard local; the exclusion helper intentionally returns a
    // string reason rather than narrowing this row's JSON-derived value.
    if (currentSteps === null) {
      excludedByReason.malformed_normalized_instructions = (excludedByReason.malformed_normalized_instructions ?? 0) + 1;
      continue;
    }

    const raw = asObject(row.raw_candidate);
    if (!raw || typeof raw.idMeal !== "string" || raw.idMeal !== row.external_recipe_id || typeof raw.strInstructions !== "string") {
      excludedByReason.malformed_raw_candidate = (excludedByReason.malformed_raw_candidate ?? 0) + 1;
      continue;
    }

    let normalizedFromRaw: ReturnType<typeof normalizeTheMealDbMeal>;
    try {
      normalizedFromRaw = normalizeTheMealDbMeal(raw);
    } catch {
      excludedByReason.normalization_failed = (excludedByReason.normalization_failed ?? 0) + 1;
      continue;
    }
    if (normalizedFromRaw.externalId !== row.external_recipe_id) {
      excludedByReason.provider_id_mismatch = (excludedByReason.provider_id_mismatch ?? 0) + 1;
      continue;
    }
    const currentWithoutInstructions = withoutInstructions(normalized);
    const proposedWithoutInstructions = withoutInstructions(normalizedFromRaw as unknown as Record<string, unknown>);
    if (!isDeepStrictEqual(currentWithoutInstructions, proposedWithoutInstructions)) {
      excludedByReason.other_normalized_fields_differ = (excludedByReason.other_normalized_fields_differ ?? 0) + 1;
      continue;
    }
    const proposedSteps = normalizedFromRaw.instructions;
    if (!proposedSteps.every((step) => typeof step === "string" && step.trim().length > 0)) {
      excludedByReason.malformed_proposed_steps = (excludedByReason.malformed_proposed_steps ?? 0) + 1;
      continue;
    }

    const instructionsChanged = JSON.stringify(currentSteps) !== JSON.stringify(proposedSteps);
    if (!instructionsChanged && row.reason !== warningText && currentSteps.length >= 2) {
      excludedByReason.not_instruction_warning = (excludedByReason.not_instruction_warning ?? 0) + 1;
      continue;
    }
    if (instructionsChanged) changed += 1;
    else unchanged += 1;
    const incomplete = proposedSteps.length < 2;
    if (incomplete) stillIncomplete += 1;
    candidates.push({
      candidateId: row.candidate_id,
      revision: row.revision,
      rawFingerprint: fingerprintCandidateRaw(raw),
      status: row.status,
      evaluationResult: row.evaluation_result,
      currentStepCount: currentSteps.length,
      proposedStepCount: proposedSteps.length,
      instructionsChanged,
      stillIncomplete: incomplete,
      before: currentSteps.map(redactStep),
      after: proposedSteps.map(redactStep),
    });
  }

  const eligible = candidates.length;
  return {
    counts: {
      examined: rows.length,
      eligible,
      changed,
      unchanged,
      stillIncomplete,
      excluded: rows.length - eligible,
    },
    excludedByReason,
    candidates,
  };
};
