import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { PoolClient } from "pg";
import { logAdminAction, type AuditLogInput, type AuditRequestDetails } from "../audit/logAdminAction";
import { CandidateReviewError, withCandidateTransaction, type CandidateActor } from "./recipeImportCandidateReview";
import { evaluateCandidateEvidence } from "./recipeImportCandidateGate";
import { validateDesiredRecipePolicy, type CandidateEvidence } from "./recipeDesiredPolicy";
import { isCandidateId } from "./recipeImportCandidateStore";
import { buildCandidateInstructionPreview, fingerprintCandidateRaw, previewRevisionMatches, type CandidatePreviewRow } from "./recipeCandidateInstructionReconciliationPreview";
import { normalizeTheMealDbMeal } from "./theMealDbNormalizer";

export interface CandidateReconciliationSelection { candidateId: string; revision: string; rawFingerprint: string }
interface ReconciliationCandidate extends CandidatePreviewRow {
  policy_snapshot: unknown;
  candidate_evidence: CandidateEvidence;
  decision_details: unknown;
}

const MAX_BATCH = 5;
const fingerprint = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

const validateSelections = (selections: unknown): CandidateReconciliationSelection[] => {
  if (!Array.isArray(selections) || selections.length < 1 || selections.length > MAX_BATCH) {
    throw new CandidateReviewError(422, `Select between 1 and ${MAX_BATCH} candidates from a current preview.`);
  }
  const seen = new Set<string>();
  return selections.map((item) => {
    if (!item || typeof item !== "object" || !isCandidateId((item as any).candidateId) ||
        typeof (item as any).revision !== "string" || !/^[1-9]\d*$/.test((item as any).revision) ||
        typeof (item as any).rawFingerprint !== "string" || !/^[a-f0-9]{64}$/i.test((item as any).rawFingerprint)) {
      throw new CandidateReviewError(422, "Each candidate requires a valid ID, previewed revision, and raw-data fingerprint.");
    }
    const selection = item as CandidateReconciliationSelection;
    if (seen.has(selection.candidateId)) throw new CandidateReviewError(422, "Duplicate candidate IDs are not allowed.");
    seen.add(selection.candidateId);
    return selection;
  }).sort((a, b) => a.candidateId.localeCompare(b.candidateId));
};

export const reconcileRecipeCandidateInstructions = async (
  client: PoolClient,
  selections: unknown,
  actor: CandidateActor,
  request: AuditRequestDetails = {},
  audit: (input: AuditLogInput, client: PoolClient) => Promise<void> = (input, client) => logAdminAction(input, client),
) => {
  if (actor.role !== "super_admin" || !Number.isInteger(actor.id) || actor.id < 1) {
    throw new CandidateReviewError(403, "System Administrator authorization is required.");
  }
  const explicitSelections = validateSelections(selections);
  const results = [];

  for (const selection of explicitSelections) {
    const selected = await client.query<ReconciliationCandidate>(
      `SELECT c.candidate_id::text AS candidate_id, c.external_recipe_id, c.provider, c.status, c.reason,
              c.evaluation_result, c.reviewed_by, c.review_action, c.reviewed_at,
              c.promoted_recipe_id::text AS promoted_recipe_id, c.raw_candidate, c.normalized_candidate,
              c.policy_snapshot, c.candidate_evidence, c.decision_details,
              (EXTRACT(EPOCH FROM c.updated_at) * 1000000)::bigint::text AS revision
         FROM public.recipe_import_candidates c
        WHERE c.candidate_id = $1
        FOR UPDATE`,
      [selection.candidateId],
    );
    const row = selected.rows[0];
    if (!row) throw new CandidateReviewError(404, "Candidate not found.");
    if (!previewRevisionMatches(selection.revision, row.revision)) {
      throw new CandidateReviewError(409, "Candidate changed after preview. Refresh the preview before retrying.");
    }
    if (fingerprintCandidateRaw(row.raw_candidate) !== selection.rawFingerprint) {
      throw new CandidateReviewError(409, "Stored raw candidate changed after preview. Refresh the preview before retrying.");
    }

    const eligibility = buildCandidateInstructionPreview([row]);
    if (eligibility.candidates.length !== 1) {
      throw new CandidateReviewError(409, "Candidate is no longer eligible for instruction reconciliation.");
    }

    const normalized = normalizeTheMealDbMeal(row.raw_candidate as Record<string, unknown>);
    if (!isDeepStrictEqual(normalized, row.normalized_candidate)) {
      const stored = row.normalized_candidate as Record<string, unknown>;
      const proposed = normalized as unknown as Record<string, unknown>;
      const storedRest = Object.fromEntries(Object.entries(stored).filter(([key]) => key !== "instructions"));
      const proposedRest = Object.fromEntries(Object.entries(proposed).filter(([key]) => key !== "instructions"));
      if (!isDeepStrictEqual(storedRest, proposedRest)) {
        throw new CandidateReviewError(409, "Non-instruction normalization differs; manual review is required.");
      }
    }
    if (normalized.instructions.length < 2 || isDeepStrictEqual(normalized.instructions, (row.normalized_candidate as any).instructions)) {
      throw new CandidateReviewError(409, "Preview contains no safe instruction correction for this candidate.");
    }

    let criteria;
    try { criteria = validateDesiredRecipePolicy(row.policy_snapshot); }
    catch { throw new CandidateReviewError(409, "Stored policy snapshot is invalid; candidate was not changed."); }
    const evidence = row.candidate_evidence ?? {};
    const evaluation = evaluateCandidateEvidence(normalized, criteria, evidence);
    const updatedCandidate = { ...(row.normalized_candidate as Record<string, unknown>), instructions: normalized.instructions };
    const updated = await client.query<{ revision: string }>(
      `UPDATE public.recipe_import_candidates
          SET normalized_candidate = $2::jsonb, evaluation_result = $3, decision_details = $4::jsonb,
              status = $5, reason = $6, updated_at = clock_timestamp()
        WHERE candidate_id = $1
          AND (EXTRACT(EPOCH FROM updated_at) * 1000000)::bigint::text = $7
          AND provider = 'themealdb' AND status = 'review_required'
          AND reviewed_by IS NULL AND review_action IS NULL AND reviewed_at IS NULL
          AND promoted_recipe_id IS NULL`,
      [selection.candidateId, JSON.stringify(updatedCandidate), evaluation.result,
        JSON.stringify(evaluation.decisions), evaluation.status, evaluation.reason, selection.revision],
    );
    if (updated.rowCount !== 1) throw new CandidateReviewError(409, "Candidate changed during reconciliation; no changes were applied.");

    await audit({
      adminId: actor.id, module: "recipes", action: "reconcile_recipe_candidate_instructions",
      entityType: "recipe_import_candidate", entityId: selection.candidateId,
      description: "Re-normalized stored TheMealDB instruction lines; candidate remains subject to explicit review and promotion.",
      metadata: {
        parser: "themealdb-instruction-line-v1", revisionBefore: row.revision,
        oldInstructionHash: fingerprint((row.normalized_candidate as any).instructions),
        newInstructionHash: fingerprint(normalized.instructions),
        oldStepCount: (row.normalized_candidate as any).instructions.length,
        newStepCount: normalized.instructions.length,
        priorEvaluation: row.evaluation_result, evaluation: evaluation.result,
        priorStatus: row.status, status: evaluation.status,
      },
      ...request,
    }, client);

    const revision = (await client.query<{ revision: string }>(
      `SELECT (EXTRACT(EPOCH FROM updated_at) * 1000000)::bigint::text AS revision
         FROM public.recipe_import_candidates WHERE candidate_id = $1`, [selection.candidateId],
    )).rows[0]?.revision;
    results.push({ candidateId: selection.candidateId, status: evaluation.status, evaluation: evaluation.result, revision });
  }
  return { reconciled: results.length, candidates: results, promoted: 0 };
};

export const reconcileRecipeCandidateInstructionsById = (
  selections: unknown, actor: CandidateActor, request: AuditRequestDetails = {},
  connect?: () => Promise<PoolClient>,
  audit: (input: AuditLogInput, client: PoolClient) => Promise<void> = (input, client) => logAdminAction(input, client),
) => {
  if (actor.role !== "super_admin" || !Number.isInteger(actor.id) || actor.id < 1) {
    return Promise.reject(new CandidateReviewError(403, "System Administrator authorization is required."));
  }
  return withCandidateTransaction((client) => reconcileRecipeCandidateInstructions(client, selections, actor, request, audit), connect);
};
