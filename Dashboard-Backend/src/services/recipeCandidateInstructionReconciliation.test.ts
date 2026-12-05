import assert from "node:assert/strict";
import type { PoolClient } from "pg";
import { CandidateReviewError } from "./recipeImportCandidateReview";
import { emptyDesiredRecipePolicy } from "./recipeDesiredPolicy";
import { normalizeTheMealDbMeal } from "./theMealDbNormalizer";
import { reconcileRecipeCandidateInstructionsById } from "./recipeCandidateInstructionReconciliation";
import { fingerprintCandidateRaw } from "./recipeCandidateInstructionReconciliationPreview";

const id = "00000000-0000-0000-0000-000000000001";
const revision = "1760000000000000";
const raw = { idMeal: "53394", strMeal: "Redacted fixture", strIngredient1: "redacted", strInstructions: "Add [redacted].\r\nHeat until ready." };
const normalized = normalizeTheMealDbMeal(raw);
const candidate = () => ({
  candidate_id: id, external_recipe_id: "53394", provider: "themealdb", status: "review_required",
  reason: "Recipe needs at least two instruction steps.", evaluation_result: "REVIEW_REQUIRED",
  reviewed_by: null, review_action: null, reviewed_at: null, promoted_recipe_id: null,
  revision, raw_candidate: raw,
  normalized_candidate: { ...normalized, instructions: ["Add [redacted]. Heat until ready."] },
  policy_snapshot: emptyDesiredRecipePolicy(), candidate_evidence: { allergens: { values: [], evidence: [], kind: "rule", complete: false, status: "unknown" } },
  decision_details: [],
});

class FakeClient {
  row: any = candidate();
  calls: string[] = [];
  audits: unknown[][] = [];
  snapshot: { row: any; audits: unknown[][] } | null = null;
  async query(sql: string, values: unknown[] = []): Promise<any> {
    const statement = sql.replace(/\s+/g, " ").trim();
    this.calls.push(statement);
    if (statement === "BEGIN") { this.snapshot = { row: structuredClone(this.row), audits: structuredClone(this.audits) }; return { rows: [] }; }
    if (statement.startsWith("SET LOCAL")) return { rows: [] };
    if (statement.includes("FOR UPDATE")) return { rows: [structuredClone(this.row)] };
    if (statement.startsWith("UPDATE public.recipe_import_candidates")) {
      if (values[6] !== this.row.revision || this.row.status !== "review_required" || this.row.reviewed_by !== null ||
          this.row.review_action !== null || this.row.reviewed_at !== null || this.row.promoted_recipe_id !== null) return { rowCount: 0, rows: [] };
      this.row.normalized_candidate = JSON.parse(String(values[1]));
      this.row.evaluation_result = values[2]; this.row.decision_details = JSON.parse(String(values[3]));
      this.row.status = values[4]; this.row.reason = values[5]; this.row.revision = "1760000000000001";
      return { rowCount: 1, rows: [] };
    }
    if (statement.startsWith("INSERT INTO audit_logs")) { this.audits.push(values); return { rowCount: 1, rows: [] }; }
    if (statement.startsWith("SELECT (EXTRACT(EPOCH")) return { rows: [{ revision: this.row.revision }] };
    if (statement === "COMMIT") { this.snapshot = null; return { rows: [] }; }
    if (statement === "ROLLBACK") {
      if (this.snapshot) { this.row = this.snapshot.row; this.audits = this.snapshot.audits; this.snapshot = null; }
      return { rows: [] };
    }
    throw new Error(`Unexpected test query: ${statement}`);
  }
  release() {}
}

const connect = (client: FakeClient) => async () => client as unknown as PoolClient;
const actor = { id: 7, role: "super_admin" };
const selection = [{ candidateId: id, revision, rawFingerprint: fingerprintCandidateRaw(raw) }];
const audit = async (_input: any, client: PoolClient) => { await client.query("INSERT INTO audit_logs (test) VALUES (true)"); };

const run = async () => {
const successClient = new FakeClient();
const preservedEvidence = structuredClone(successClient.row.candidate_evidence);
const preservedPolicySnapshot = structuredClone(successClient.row.policy_snapshot);
const success = await reconcileRecipeCandidateInstructionsById(selection, actor, {}, connect(successClient), audit);
assert.equal(success.reconciled, 1);
assert.equal(success.promoted, 0);
assert.deepEqual(successClient.row.normalized_candidate, normalizeTheMealDbMeal(raw), "reconciled stored normalization matches current promotion normalization");
assert.deepEqual(successClient.row.candidate_evidence, preservedEvidence);
assert.deepEqual(successClient.row.policy_snapshot, preservedPolicySnapshot);
assert.equal(successClient.row.reviewed_by, null);
assert.equal(successClient.row.review_action, null);
assert.equal(successClient.row.promoted_recipe_id, null);
assert.equal(successClient.audits.length, 1);
assert.equal(successClient.calls.some((query) => query.includes("FOR UPDATE")), true);
assert.equal(successClient.calls.includes("COMMIT"), true);
assert.equal(successClient.calls.some((query) => /INSERT INTO recipes|recipe_import_runs|vector/i.test(query)), false);

const staleClient = new FakeClient();
await assert.rejects(() => reconcileRecipeCandidateInstructionsById([{ candidateId: id, revision: "1", rawFingerprint: fingerprintCandidateRaw(raw) }], actor, {}, connect(staleClient), audit),
  (error) => error instanceof CandidateReviewError && error.status === 409);
assert.equal(staleClient.calls.some((query) => query.startsWith("UPDATE ")), false);

const changedRawClient = new FakeClient();
changedRawClient.row.raw_candidate = { ...raw, strInstructions: "Changed after preview." };
await assert.rejects(() => reconcileRecipeCandidateInstructionsById(selection, actor, {}, connect(changedRawClient), audit),
  (error) => error instanceof CandidateReviewError && error.status === 409);
assert.equal(changedRawClient.calls.some((query) => query.startsWith("UPDATE ")), false);

const malformedClient = new FakeClient();
malformedClient.row.raw_candidate = { idMeal: "wrong", strInstructions: { bad: true } };
await assert.rejects(() => reconcileRecipeCandidateInstructionsById([
  { ...selection[0], rawFingerprint: fingerprintCandidateRaw(malformedClient.row.raw_candidate) },
], actor, {}, connect(malformedClient), audit),
  (error) => error instanceof CandidateReviewError && error.status === 409);
assert.equal(malformedClient.calls.some((query) => query.startsWith("UPDATE ")), false);

let unauthorizedConnections = 0;
await assert.rejects(() => reconcileRecipeCandidateInstructionsById(selection, { id: 4, role: "admin" }, {}, async () => {
  unauthorizedConnections += 1; return new FakeClient() as unknown as PoolClient;
}, audit), (error) => error instanceof CandidateReviewError && error.status === 403);
assert.equal(unauthorizedConnections, 0, "unauthorized callers are rejected before acquiring a database connection");

const rollbackClient = new FakeClient();
await assert.rejects(() => reconcileRecipeCandidateInstructionsById(selection, actor, {}, connect(rollbackClient), async (_input, client) => {
  await client.query("INSERT INTO audit_logs (test) VALUES (true)");
  throw new Error("synthetic audit failure");
}));
assert.deepEqual(rollbackClient.row.normalized_candidate.instructions, ["Add [redacted]. Heat until ready."]);
assert.equal(rollbackClient.audits.length, 0, "candidate changes and audit writes roll back together");

const idempotentClient = new FakeClient();
await reconcileRecipeCandidateInstructionsById(selection, actor, {}, connect(idempotentClient), audit);
const auditCountAfterFirst = idempotentClient.audits.length;
await assert.rejects(() => reconcileRecipeCandidateInstructionsById(selection, actor, {}, connect(idempotentClient), audit),
  (error) => error instanceof CandidateReviewError && error.status === 409);
assert.equal(idempotentClient.audits.length, auditCountAfterFirst, "a retried stale request creates no duplicate audit");

for (const excluded of [
  { status: "rejected" }, { status: "dismissed" }, { status: "promoted", promoted_recipe_id: "recipe" },
  { status: "review_required", review_action: "correct", reviewed_by: 7 },
]) {
  const excludedClient = new FakeClient();
  Object.assign(excludedClient.row, excluded);
  await assert.rejects(() => reconcileRecipeCandidateInstructionsById(selection, actor, {}, connect(excludedClient), audit),
    (error) => error instanceof CandidateReviewError && error.status === 409);
  assert.equal(excludedClient.calls.some((query) => query.startsWith("UPDATE ")), false);
}

console.log("Candidate instruction reconciliation transaction tests passed.");
};

void run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
