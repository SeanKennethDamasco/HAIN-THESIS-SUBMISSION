import { isDeepStrictEqual } from "node:util";
import type { PoolClient } from "pg";
import { logAdminAction, type AuditRequestDetails } from "../audit/logAdminAction";
import { CandidatePromotionBlocked, promoteMatchedCandidate, reviewedMetadataFromEvidence, type CandidatePolicySnapshot } from "./recipeImportCandidateGate";
import { validateDesiredRecipePolicy } from "./recipeDesiredPolicy";
import { importOneDetailed } from "./recipeImport";
import { lockRecipeImportCandidate, markCandidateProcessed } from "./recipeImportCandidateStore";
import { CandidateReviewError, withCandidateTransaction, type CandidateActor } from "./recipeImportCandidateReview";
import { getTheMealDbProvider } from "./theMealDbProvider";

export type PromotionResult =
  | { outcome: "imported" | "duplicate" | "skipped"; recipeId: string | null; runId: string }
  | { outcome: "already_promoted"; recipeId: string }
  | { outcome: "already_processed"; status: string };

/**
 * Candidate → official recipe, inside the caller's transaction. Any failure after
 * the insert rolls back the recipe, its source row, its vector job, and the
 * candidate status together, so the candidate never reads as falsely promoted.
 */
export const promoteRecipeImportCandidate = async (
  client: PoolClient, candidateId: string, actor: CandidateActor, expectedRevision: unknown, request: AuditRequestDetails = {},
): Promise<PromotionResult> => {
  if (actor.role !== "super_admin" || !Number.isInteger(actor.id) || actor.id < 1) throw new CandidatePromotionBlocked("System Administrator authorization is required for candidate promotion.");
  const row = await lockRecipeImportCandidate(client, candidateId);
  if (!row) throw new CandidateReviewError(404, "Candidate not found.");
  // Repeated requests are answered from the locked row before any other check.
  if (row.status === "promoted" && row.promoted_recipe_id) return { outcome: "already_promoted", recipeId: row.promoted_recipe_id };
  if (row.status === "duplicate") return { outcome: "already_processed", status: row.status };
  if (typeof expectedRevision !== "string" || expectedRevision !== row.revision) throw new CandidateReviewError(409, "Candidate changed since it was loaded. Refresh before promoting.");
  if (row.provider !== "themealdb") throw new CandidatePromotionBlocked("No approved promotion adapter exists for this provider.");

  const criteria = validateDesiredRecipePolicy(row.policy_snapshot);
  const current = (await client.query(
    `SELECT version, status, criteria FROM recipe_desired_policies WHERE policy_id = $1 FOR SHARE`, [row.policy_id],
  )).rows[0];
  if (!current || Number(current.version) !== Number(row.policy_version) || !isDeepStrictEqual(current.criteria, row.policy_snapshot)) {
    throw new CandidatePromotionBlocked("The candidate's policy snapshot no longer matches its stored policy version.");
  }
  if (current.status !== "active") throw new CandidatePromotionBlocked("The candidate's policy is no longer active. Re-stage it under the active policy.");
  const policy: CandidatePolicySnapshot = { policyId: row.policy_id, version: Number(row.policy_version), status: "active", criteria };
  const normalizedNow = getTheMealDbProvider().normalize(row.raw_candidate);
  if (!isDeepStrictEqual(normalizedNow, row.normalized_candidate) || normalizedNow.externalId !== row.external_recipe_id) {
    throw new CandidatePromotionBlocked("Candidate normalization changed; reevaluate before promotion.");
  }

  return promoteMatchedCandidate({
    candidateId, status: row.status, result: row.evaluation_result as never, policy,
    normalized: row.normalized_candidate, evidence: row.candidate_evidence, promotedRecipeId: row.promoted_recipe_id,
  }, async () => {
    // Serialize with the manual/scheduled importer, which holds the same advisory key.
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, ["hain:recipe-import:themealdb"]);
    const run = await client.query(
      `INSERT INTO recipe_import_runs (provider, trigger_type, requested_batch_size, import_target)
       VALUES ($1, 'candidate_promotion', 1, $2) RETURNING import_run_id`, [row.provider, row.source_target],
    );
    const runId = run.rows[0].import_run_id as string;
    const metadata = reviewedMetadataFromEvidence(row.candidate_evidence);
    const { outcome, recipeId } = await importOneDetailed(client, runId, row.raw_candidate, {
      metadata,
      provenance: { candidate_id: candidateId, policy_id: row.policy_id, policy_version: Number(row.policy_version),
        decision: "promote", promoted_by: actor.id, reviewed_fields: Object.keys(metadata) },
    });
    await client.query(
      `UPDATE recipe_import_runs SET fetched_count = 1,
        imported_count = $2, duplicate_count = $3, skipped_count = $4,
        status = 'completed', completed_at = NOW() WHERE import_run_id = $1`,
      [runId, Number(outcome === "imported"), Number(outcome === "duplicate"), Number(outcome === "skipped")],
    );
    await markCandidateProcessed(client, candidateId, outcome, recipeId, actor.id, "promote");
    await logAdminAction({ adminId: actor.id, module: "recipes", action: "promote_recipe_import_candidate", entityType: "recipe_import_candidate", entityId: candidateId,
      description: outcome === "imported" ? "Promoted a matched import candidate to an official recipe." : `Promotion finished as ${outcome}; no new official recipe was created.`,
      metadata: { policyId: row.policy_id, policyVersion: Number(row.policy_version), outcome, recipeId, runId, reviewedFields: Object.keys(metadata) },
      ...request }, client);
    return { outcome, recipeId, runId };
  });
};

export const promoteRecipeImportCandidateById = (
  candidateId: string, actor: CandidateActor, expectedRevision: unknown = null,
  request: AuditRequestDetails = {}, connect?: () => Promise<PoolClient>,
) => {
  // Checked before a connection is taken, so an unauthorized request touches nothing.
  if (actor.role !== "super_admin" || !Number.isInteger(actor.id) || actor.id < 1) {
    return Promise.reject(new CandidatePromotionBlocked("System Administrator authorization is required for candidate promotion."));
  }
  return withCandidateTransaction((client) => promoteRecipeImportCandidate(client, candidateId, actor, expectedRevision, request), connect);
};
