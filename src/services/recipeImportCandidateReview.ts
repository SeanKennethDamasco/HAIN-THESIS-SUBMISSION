import type { PoolClient } from "pg";
import pool from "../db/neon";
import { logAdminAction, type AuditRequestDetails } from "../audit/logAdminAction";
import { validateDesiredRecipePolicy, type EvidenceDimension } from "./recipeDesiredPolicy";
import { applyReviewerCorrections, evaluateCandidateEvidence, type ReviewerCorrections } from "./recipeImportCandidateGate";
import { lockRecipeImportCandidate, markCandidateRejectedByReviewer, saveCandidateEvaluation } from "./recipeImportCandidateStore";

/** A review request that cannot proceed; `status` is the HTTP status the route returns. */
export class CandidateReviewError extends Error {
  constructor(public readonly status: 403 | 404 | 409 | 422, message: string) { super(message); }
}
export interface CandidateActor { id: number; role: string }
const REVIEWABLE = new Set(["review_required", "matched"]);
const note = (value: unknown, max = 1000) => typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;

const lockReviewable = async (client: PoolClient, id: string, revision: unknown) => {
  const row = await lockRecipeImportCandidate(client, id);
  if (!row) throw new CandidateReviewError(404, "Candidate not found.");
  if (!REVIEWABLE.has(row.status)) throw new CandidateReviewError(409, `Candidate is ${row.status.replace(/_/g, " ")} and can no longer be reviewed.`);
  if (typeof revision !== "string" || revision !== row.revision) throw new CandidateReviewError(409, "Candidate changed since it was loaded. Refresh before saving.");
  return row;
};

/**
 * Reviewer correction → evaluator again. The stored status always comes from the
 * evaluator; a correction can make a candidate MATCH, stay held, or REJECT it.
 */
export const correctRecipeImportCandidate = async (
  client: PoolClient, id: string, input: { revision: unknown; corrections: unknown; note?: unknown },
  actor: CandidateActor, request: AuditRequestDetails = {},
) => {
  if (actor.role !== "super_admin" && actor.role !== "admin") throw new CandidateReviewError(403, "Recipe management access is required.");
  const corrections = (input.corrections ?? {}) as ReviewerCorrections;
  const dimensions = Object.keys(corrections) as EvidenceDimension[];
  if (dimensions.includes("allergens") && actor.role !== "super_admin") {
    throw new CandidateReviewError(403, "Only a System Administrator can make an allergen determination.");
  }
  const row = await lockReviewable(client, id, input.revision);
  const criteria = validateDesiredRecipePolicy(row.policy_snapshot);
  const reviewNote = note(input.note);
  let evidence;
  try { evidence = applyReviewerCorrections(row.candidate_evidence ?? {}, corrections, { id: actor.id, at: new Date().toISOString(), note: reviewNote }); }
  catch (error) { throw new CandidateReviewError(422, error instanceof Error ? error.message : "Invalid correction."); }
  const evaluation = evaluateCandidateEvidence(row.normalized_candidate, criteria, evidence);
  await saveCandidateEvaluation(client, id, evidence, evaluation, { actorId: actor.id, action: "correct" });
  await logAdminAction({ adminId: actor.id, module: "recipes", action: "correct_recipe_import_candidate", entityType: "recipe_import_candidate", entityId: id,
    description: `Reviewed candidate metadata (${dimensions.join(", ")}); re-evaluation ${evaluation.result}.`,
    metadata: { policyId: row.policy_id, policyVersion: Number(row.policy_version), corrections, note: reviewNote,
      before: { status: row.status, result: row.evaluation_result }, after: { status: evaluation.status, result: evaluation.result } },
    ...request }, client);
  return { status: evaluation.status, result: evaluation.result, reason: evaluation.reason };
};

export const rejectRecipeImportCandidate = async (
  client: PoolClient, id: string, input: { revision: unknown; reason: unknown },
  actor: CandidateActor, request: AuditRequestDetails = {},
) => {
  if (actor.role !== "super_admin" && actor.role !== "admin") throw new CandidateReviewError(403, "Recipe management access is required.");
  const reason = note(input.reason, 500);
  if (!reason || reason.length < 5) throw new CandidateReviewError(422, "A rejection reason of at least 5 characters is required.");
  const row = await lockReviewable(client, id, input.revision);
  await markCandidateRejectedByReviewer(client, id, actor.id, `Rejected by reviewer: ${reason}`);
  await logAdminAction({ adminId: actor.id, module: "recipes", action: "reject_recipe_import_candidate", entityType: "recipe_import_candidate", entityId: id,
    description: "Rejected a held recipe import candidate. It cannot be promoted.",
    metadata: { policyId: row.policy_id, policyVersion: Number(row.policy_version), reason, before: { status: row.status, result: row.evaluation_result } },
    ...request }, client);
  return { status: "rejected" as const };
};

/** Runs one review operation in its own transaction. */
export const withCandidateTransaction = async <T>(operation: (client: PoolClient) => Promise<T>, connect: () => Promise<PoolClient> = () => pool.connect()) => {
  const client = await connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout = '5s'");
    const result = await operation(client);
    await client.query("COMMIT");
    return result;
  } catch (error) { await client.query("ROLLBACK").catch(() => {}); throw error; }
  finally { client.release(); }
};
