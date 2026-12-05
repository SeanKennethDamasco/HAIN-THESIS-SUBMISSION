import type { PoolClient } from "pg";
import type { RecipeProvider } from "./recipeProvider";
import { validateDesiredRecipePolicy } from "./recipeDesiredPolicy";
import { stageRecipeImportCandidate, type CandidatePolicySnapshot } from "./recipeImportCandidateGate";
import { saveRecipeImportCandidate } from "./recipeImportCandidateStore";

/** The active policy as a validated immutable snapshot. No policy is a hard failure. */
export const readActiveCandidatePolicy = async (client: Pick<PoolClient, "query">): Promise<CandidatePolicySnapshot | null> => {
  const row = (await client.query(
    `SELECT policy_id, version, status, criteria FROM recipe_desired_policies WHERE status = 'active'`,
  )).rows[0];
  if (!row) return null;
  return {
    policyId: row.policy_id as string,
    version: Number(row.version),
    status: "active",
    criteria: validateDesiredRecipePolicy(row.criteria),
  };
};

/**
 * Stages one fetched external recipe in its own transaction. The injectable
 * connector exists for isolated tests; production defaults to the shared pool.
 * This service never writes to the official recipe or vector tables.
 */
export const stageFetchedRecipeCandidate = async (
  provider: RecipeProvider,
  sourceTarget: string,
  raw: Record<string, unknown>,
  connect?: () => Promise<PoolClient>,
) => {
  // Load the production pool only for real calls. Offline tests inject a client
  // and therefore cannot initialize or connect to the configured database.
  const client = await (connect ?? (async () => (await import("../db/neon")).default.connect()))();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const policy = await readActiveCandidatePolicy(client);
    if (!policy) throw new Error("No active desired recipe policy; candidate staging is unavailable.");
    const result = await stageRecipeImportCandidate(
      { provider: provider.id, sourceTarget, raw, normalized: provider.normalize(raw), policy },
      (candidate) => saveRecipeImportCandidate(client, candidate),
    );
    await client.query("COMMIT");
    transactionStarted = false;
    return result;
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
};
