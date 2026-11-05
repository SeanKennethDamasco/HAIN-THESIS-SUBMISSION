import type { Pool, PoolClient } from "pg";
import pool from "../db/neon";
import { getAuditRequestDetails, logAdminAction, type AuditRequestDetails } from "../audit/logAdminAction";
import type { Request } from "express";
import { DesiredRecipePolicy } from "./recipeDesiredPolicy";

export class PolicyConflictError extends Error {}
export interface StoredDesiredPolicy {
  policyId: string; version: number; status: "draft" | "active" | "retired";
  criteria: DesiredRecipePolicy; createdAt: string; updatedAt: string; activatedAt: string | null;
}
const shape = (row: any): StoredDesiredPolicy => ({
  policyId: row.policy_id, version: Number(row.version), status: row.status,
  criteria: row.criteria, createdAt: row.created_at, updatedAt: row.updated_at, activatedAt: row.activated_at,
});
const select = `SELECT policy_id, version, status, criteria, created_at, updated_at, activated_at FROM recipe_desired_policies`;

export const readDesiredPolicies = async (executor: Pool | PoolClient = pool) => {
  const rows = (await executor.query(`${select} WHERE status IN ('draft','active') ORDER BY version DESC`)).rows;
  const draft = rows.find((row) => row.status === "draft");
  const active = rows.find((row) => row.status === "active");
  return { draft: draft ? shape(draft) : null, active: active ? shape(active) : null };
};

const inTransaction = async <T>(operation: (client: PoolClient) => Promise<T>) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await operation(client);
    await client.query("COMMIT");
    return result;
  } catch (error) { await client.query("ROLLBACK").catch(() => {}); throw error; }
  finally { client.release(); }
};

// Every draft save creates an immutable version. Activation never edits criteria.
// The *With variants run inside the caller's transaction.
export const saveDesiredPolicyDraftWith = async (client: PoolClient, criteria: DesiredRecipePolicy, adminId: number, request: AuditRequestDetails, expectedDraftVersion: number | null) => {
  await client.query("SELECT pg_advisory_xact_lock(72025)");
  const current = (await client.query(`${select} WHERE status = 'draft' FOR UPDATE`)).rows[0];
  if ((current ? Number(current.version) : null) !== expectedDraftVersion) throw new PolicyConflictError("Draft changed. Refresh before saving.");
  if (current) await client.query("UPDATE recipe_desired_policies SET status = 'retired', updated_by = $1, updated_at = NOW() WHERE policy_id = $2", [adminId, current.policy_id]);
  const row = (await client.query(`INSERT INTO recipe_desired_policies (criteria, created_by, updated_by) VALUES ($1::jsonb,$2,$2) RETURNING policy_id, version, status, criteria, created_at, updated_at, activated_at`, [JSON.stringify(criteria), adminId])).rows[0];
  await logAdminAction({ adminId, module: "recipes", action: "save_desired_recipe_policy_draft", entityType: "recipe_desired_policy", entityId: row.policy_id, description: "Saved desired recipe policy draft.", metadata: { version: Number(row.version), criteria }, ...request }, client);
  return shape(row);
};

export const activateDesiredPolicyWith = async (client: PoolClient, policyId: string, version: number, adminId: number, request: AuditRequestDetails) => {
  await client.query("SELECT pg_advisory_xact_lock(72025)");
  const draft = (await client.query(`${select} WHERE status = 'draft' FOR UPDATE`)).rows[0];
  if (!draft || draft.policy_id !== policyId || Number(draft.version) !== version) throw new PolicyConflictError("Draft changed. Refresh before activation.");
  await client.query("UPDATE recipe_desired_policies SET status = 'retired', updated_by = $1, updated_at = NOW() WHERE status = 'active'", [adminId]);
  const row = (await client.query(`UPDATE recipe_desired_policies SET status = 'active', updated_by = $1, activated_by = $1, activated_at = NOW(), updated_at = NOW() WHERE policy_id = $2 RETURNING policy_id, version, status, criteria, created_at, updated_at, activated_at`, [adminId, policyId])).rows[0];
  await logAdminAction({ adminId, module: "recipes", action: "activate_desired_recipe_policy", entityType: "recipe_desired_policy", entityId: policyId, description: "Activated desired recipe policy. Imports now stage candidates against it.", metadata: { version }, ...request }, client);
  return shape(row);
};

export const saveDesiredPolicyDraft = (criteria: DesiredRecipePolicy, adminId: number, req: Request, expectedDraftVersion: number | null) =>
  inTransaction((client) => saveDesiredPolicyDraftWith(client, criteria, adminId, getAuditRequestDetails(req), expectedDraftVersion));

export const activateDesiredPolicy = (policyId: string, version: number, adminId: number, req: Request) =>
  inTransaction((client) => activateDesiredPolicyWith(client, policyId, version, adminId, getAuditRequestDetails(req)));
