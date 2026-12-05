import type { Pool, PoolClient } from "pg";
import pool from "../db/neon";
import type { CandidateEvaluation, PreparedCandidate } from "./recipeImportCandidateGate";
import type { CandidateEvidence } from "./recipeDesiredPolicy";

type Queryable = Pool | PoolClient;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isCandidateId = (value: unknown): value is string => typeof value === "string" && uuidPattern.test(value);
/** Optimistic-concurrency token: microsecond updated_at, compared as text so no precision is lost in JSON. */
const REVISION = `(EXTRACT(EPOCH FROM c.updated_at) * 1000000)::bigint::text AS revision`;

/** Candidate-only write. No recipes, import runs, metadata suggestions, or vector jobs. */
export const saveRecipeImportCandidate = async (client: PoolClient, candidate: PreparedCandidate) => {
  if (!candidate.provider.trim() || candidate.provider.length > 50 || !candidate.normalized.externalId || candidate.normalized.externalId.length > 100 ||
      !candidate.sourceTarget.trim() || candidate.sourceTarget.length > 50) throw new Error("Invalid candidate identity.");
  if (candidate.provider === "themealdb" && candidate.normalized.externalId !== candidate.raw.idMeal) throw new Error("Provider ID differs between raw and normalized candidate.");
  const raw = JSON.stringify(candidate.raw);
  if (raw.length > 128_000) throw new Error("Provider candidate exceeds the review snapshot limit.");
  const inserted = await client.query(
    `INSERT INTO recipe_import_candidates
       (provider, external_recipe_id, source_target, policy_id, policy_version, policy_snapshot,
        raw_candidate, normalized_candidate, candidate_evidence, decision_details, evaluation_result, status, reason)
     VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8::jsonb,$9::jsonb,$10::jsonb,$11,$12,$13)
     ON CONFLICT (provider, external_recipe_id, policy_id) DO NOTHING
     RETURNING candidate_id, status, evaluation_result`,
    [candidate.provider, candidate.normalized.externalId, candidate.sourceTarget, candidate.policy.policyId,
      candidate.policy.version, JSON.stringify(candidate.policy.criteria), raw, JSON.stringify(candidate.normalized),
      JSON.stringify(candidate.evidence), JSON.stringify(candidate.decisions), candidate.result, candidate.status, candidate.reason],
  );
  if (inserted.rows[0]) return { created: true, candidate: inserted.rows[0] };
  const existing = await client.query(
    `SELECT candidate_id, status, evaluation_result FROM recipe_import_candidates
      WHERE provider = $1 AND external_recipe_id = $2 AND policy_id = $3`,
    [candidate.provider, candidate.normalized.externalId, candidate.policy.policyId],
  );
  return { created: false, candidate: existing.rows[0] };
};

export const listRecipeImportCandidates = async (status: string | null, limit: number, offset: number) => {
  const filter = status ? `WHERE c.status = $1` : "";
  const params = status ? [status, limit, offset] : [limit, offset];
  const limitParam = status ? "$2" : "$1";
  const offsetParam = status ? "$3" : "$2";
  const [rows, count, statusCounts] = await Promise.all([
    pool.query(`SELECT c.candidate_id, c.provider, c.external_recipe_id, c.source_target, c.policy_id, c.policy_version,
                       c.evaluation_result, c.status, c.reason, c.created_at, c.updated_at,
                       c.normalized_candidate->>'title' AS title, c.normalized_candidate->>'foodImage' AS image
                  FROM recipe_import_candidates c ${filter}
                 ORDER BY c.created_at DESC, c.candidate_id DESC LIMIT ${limitParam} OFFSET ${offsetParam}`, params),
    pool.query(`SELECT COUNT(*)::int AS total FROM recipe_import_candidates c ${filter}`, status ? [status] : []),
    pool.query(`SELECT status, COUNT(*)::int AS total FROM recipe_import_candidates GROUP BY status`),
  ]);
  return {
    candidates: rows.rows,
    pagination: { limit, offset, total: count.rows[0]?.total ?? 0 },
    statusCounts: Object.fromEntries(statusCounts.rows.map((row) => [row.status, row.total])),
  };
};

/** Detail read, including whether the candidate's policy is still the active version. */
export const getRecipeImportCandidate = async (id: string, executor: Queryable = pool) => {
  const result = await executor.query(
    `SELECT c.candidate_id, c.provider, c.external_recipe_id, c.source_target, c.policy_id, c.policy_version, c.policy_snapshot,
            c.normalized_candidate, c.candidate_evidence, c.decision_details, c.evaluation_result, c.status, c.reason,
            c.reviewed_by, c.review_action, c.reviewed_at, c.promoted_recipe_id, c.created_at, c.updated_at, ${REVISION},
            (p.status = 'active' AND p.version = c.policy_version) AS policy_current
       FROM recipe_import_candidates c
       LEFT JOIN recipe_desired_policies p ON p.policy_id = c.policy_id
      WHERE c.candidate_id = $1`, [id],
  );
  return result.rows[0] ?? null;
};

/** Reviewer decisions are audit-log events; this is the candidate's decision history. */
export const getRecipeImportCandidateHistory = async (id: string, executor: Queryable = pool) => (await executor.query(
  `SELECT l.action, l.description, l.metadata, l.created_at,
          CASE WHEN a.id IS NULL THEN NULL ELSE json_build_object('id', a.id, 'first_name', a.first_name, 'last_name', a.last_name, 'role', a.role) END AS admin
     FROM audit_logs l LEFT JOIN admins a ON a.id = l.admin_id
    WHERE l.entity_type = 'recipe_import_candidate' AND l.entity_id = $1
    ORDER BY l.created_at ASC LIMIT 100`, [id],
)).rows;

export interface LockedCandidate {
  candidate_id: string; provider: string; external_recipe_id: string; source_target: string;
  policy_id: string; policy_version: string | number; policy_snapshot: unknown; raw_candidate: Record<string, unknown>;
  normalized_candidate: any; candidate_evidence: CandidateEvidence; evaluation_result: string; status: string;
  promoted_recipe_id: string | null; revision: string;
}
export const lockRecipeImportCandidate = async (client: PoolClient, id: string): Promise<LockedCandidate | null> => (await client.query(
  `SELECT c.candidate_id, c.provider, c.external_recipe_id, c.source_target, c.policy_id, c.policy_version,
          c.policy_snapshot, c.raw_candidate, c.normalized_candidate, c.candidate_evidence,
          c.evaluation_result, c.status, c.promoted_recipe_id, ${REVISION}
     FROM recipe_import_candidates c WHERE c.candidate_id = $1 FOR UPDATE`, [id],
)).rows[0] ?? null;

/** Stores re-evaluated evidence. The evaluation must come from evaluateCandidateEvidence. */
export const saveCandidateEvaluation = async (
  client: PoolClient, id: string, evidence: CandidateEvidence, evaluation: CandidateEvaluation,
  review: { actorId: number; action: "correct" | "reject"; reason?: string },
) => {
  await client.query(
    `UPDATE recipe_import_candidates
        SET candidate_evidence = $2::jsonb, decision_details = $3::jsonb, evaluation_result = $4, status = $5, reason = $6,
            reviewed_by = $7, review_action = $8, reviewed_at = NOW(), updated_at = clock_timestamp()
      WHERE candidate_id = $1`,
    [id, JSON.stringify(evidence), JSON.stringify(evaluation.decisions), evaluation.result, evaluation.status,
      review.reason ?? evaluation.reason, review.actorId, review.action],
  );
};

export const markCandidateRejectedByReviewer = async (client: PoolClient, id: string, actorId: number, reason: string) => {
  await client.query(
    `UPDATE recipe_import_candidates
        SET status = 'rejected', reason = $3, reviewed_by = $2, review_action = 'reject', reviewed_at = NOW(), updated_at = clock_timestamp()
      WHERE candidate_id = $1`, [id, actorId, reason],
  );
};

export type CandidateProcessingOutcome = "imported" | "duplicate" | "skipped";
/** Records the result of the shared official insertion path for a matched candidate. */
export const markCandidateProcessed = async (
  client: PoolClient, id: string, outcome: CandidateProcessingOutcome, recipeId: string | null,
  actorId: number | null, action: "promote" | "auto_match",
) => {
  if (outcome === "imported" && !recipeId) throw new Error("A promoted candidate requires its official recipe ID.");
  await client.query(
    `UPDATE recipe_import_candidates SET status = $2, promoted_recipe_id = $3, reason = $4,
            reviewed_by = $5, review_action = $6, reviewed_at = NOW(), updated_at = clock_timestamp()
      WHERE candidate_id = $1`,
    [id, outcome === "imported" ? "promoted" : outcome === "duplicate" ? "duplicate" : "rejected", outcome === "imported" ? recipeId : null,
      outcome === "imported" ? "Promoted through the official import path." : outcome === "duplicate" ? "An existing recipe matched during promotion deduplication." : "Recipe validation failed at promotion.",
      actorId, action],
  );
};
