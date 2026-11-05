import assert from "node:assert/strict";
import type { PoolClient } from "pg";
import { emptyDesiredRecipePolicy } from "./recipeDesiredPolicy";
import { prepareRecipeImportCandidate, promoteMatchedCandidate, stageRecipeImportCandidate } from "./recipeImportCandidateGate";
import { saveRecipeImportCandidate } from "./recipeImportCandidateStore";
import { promoteRecipeImportCandidateById } from "./recipeImportCandidatePromotion";
import { normalizeTheMealDbMeal } from "./theMealDbNormalizer";
import { importOneDetailed } from "./recipeImport";

const raw = {
  idMeal: "fixture-1", strMeal: "Filipino Chicken Dish", strArea: "Filipino", strCategory: "Chicken",
  strInstructions: "1. Cook the chicken.\n2. Serve the dish.", strIngredient1: "Chicken", strMeasure1: "1 cup",
};
const policy = (changes: Partial<ReturnType<typeof emptyDesiredRecipePolicy>> = {}) => ({
  policyId: "11111111-1111-4111-8111-111111111111", version: 7, status: "active" as const,
  criteria: { ...emptyDesiredRecipePolicy(), ...changes },
});
const input = (changes: Record<string, unknown> = {}, criteria = policy()) => {
  const next = { ...raw, ...changes };
  return { provider: "themealdb", sourceTarget: "area:Filipino", raw: next, normalized: normalizeTheMealDbMeal(next), policy: criteria };
};

const main = async () => {
const match = prepareRecipeImportCandidate(input({}, policy({ cuisine: ["Filipino"] })));
assert.equal(match.result, "MATCH");
assert.deepEqual(match.decisions[0].evidence, ["Provider area: Filipino"]);
const saved = await stageRecipeImportCandidate(input({}, policy({ cuisine: ["Filipino"] })), async (candidate) => candidate);
assert.equal(saved.status, "matched");
assert.equal(saved.policy.version, 7);
let promotions = 0;
assert.equal(await promoteMatchedCandidate({ candidateId: "fixture", normalized: match.normalized, status: match.status, result: match.result, policy: match.policy, evidence: match.evidence, promotedRecipeId: null }, async () => { promotions += 1; return "imported"; }), "imported");
assert.equal(promotions, 1);
await assert.rejects(promoteRecipeImportCandidateById("fixture", { id: 1, role: "admin" }), /System Administrator authorization/);

const rejected = prepareRecipeImportCandidate(input({}, policy({ cuisine: ["Japanese"] })));
assert.equal(rejected.result, "REJECT");
assert.match(rejected.reason, /cuisine/);
await assert.rejects(promoteMatchedCandidate({ candidateId: "fixture", normalized: match.normalized, status: rejected.status, result: rejected.result, policy: rejected.policy, evidence: rejected.evidence, promotedRecipeId: null }, async () => { promotions += 1; }), /Only a matched/);
assert.equal(promotions, 1, "rejected candidates never call the insertion port");

const held = prepareRecipeImportCandidate(input({}, policy({ region: ["Luzon"] })));
assert.equal(held.result, "REVIEW_REQUIRED");
assert.match(held.reason, /region/);
await assert.rejects(promoteMatchedCandidate({ candidateId: "fixture", normalized: match.normalized, status: held.status, result: held.result, policy: held.policy, evidence: held.evidence, promotedRecipeId: null }, async () => { promotions += 1; }), /Only a matched/);
assert.equal(promotions, 1, "held candidates never call the insertion port");

const unknownAllergen = prepareRecipeImportCandidate(input({}, policy({ excludedAllergens: ["peanuts"] })));
assert.equal(unknownAllergen.result, "REVIEW_REQUIRED");
await assert.rejects(promoteMatchedCandidate({ candidateId: "fixture", normalized: match.normalized, status: unknownAllergen.status, result: unknownAllergen.result, policy: unknownAllergen.policy, evidence: unknownAllergen.evidence, promotedRecipeId: null }, async () => { promotions += 1; }), /Only a matched/);
const inferredAllergen = prepareRecipeImportCandidate(input({ strIngredient1: "Peanut butter" }, policy({ excludedAllergens: ["peanuts"] })));
assert.equal(inferredAllergen.result, "REVIEW_REQUIRED");
assert.ok(inferredAllergen.evidence.allergens?.values.includes("peanuts"));
assert.equal(inferredAllergen.evidence.allergens?.kind, "rule");
const declaredAllergen = prepareRecipeImportCandidate(input({ strTags: "Contains Peanuts" }, policy({ excludedAllergens: ["peanuts"] })));
assert.equal(declaredAllergen.result, "REJECT");
// A reviewed allergen declaration now transfers with promotion; a rule-inferred one still blocks it.
await promoteMatchedCandidate({ candidateId: "fixture", normalized: match.normalized, status: "matched", result: "MATCH", policy: policy({ excludedAllergens: ["peanuts"] }), evidence: { allergens: { values: [], evidence: ["Reviewed"], kind: "reviewed", complete: true, status: "reviewed" } }, promotedRecipeId: null }, async () => { promotions += 1; });
await assert.rejects(promoteMatchedCandidate({ candidateId: "fixture", normalized: match.normalized, status: "matched", result: "MATCH", policy: policy({ excludedAllergens: ["peanuts"] }), evidence: { allergens: { values: [], evidence: ["Rule"], kind: "rule", complete: true, status: "reviewed" } }, promotedRecipeId: null }, async () => { promotions += 1; }), /no longer matches/);
await assert.rejects(promoteMatchedCandidate({ candidateId: "fixture", normalized: match.normalized, status: "matched", result: "MATCH", policy: match.policy, evidence: match.evidence, promotedRecipeId: "existing-id" }, async () => { promotions += 1; }), /already promoted/);
assert.equal(promotions, 2);

const invalid = prepareRecipeImportCandidate(input({ strInstructions: "Only one step." }, policy()));
assert.deepEqual([invalid.result, invalid.status], ["REVIEW_REQUIRED", "review_required"]);
assert.match(invalid.reason, /two instruction steps/);

const statements: string[] = [];
const savedParameters: unknown[][] = [];
let collision = false;
const fakeClient = { query: async (sql: string, parameters?: unknown[]) => {
  statements.push(sql);
  if (sql.startsWith("INSERT INTO recipe_import_candidates")) {
    savedParameters.push(parameters ?? []);
    assert.equal(parameters?.[4], 7);
    assert.ok(Array.isArray(JSON.parse(parameters?.[5] as string).cuisine));
    return { rows: collision ? [] : [{ candidate_id: "candidate-1", status: "matched", evaluation_result: "MATCH" }] };
  }
  return { rows: [{ candidate_id: "candidate-1", status: "matched", evaluation_result: "MATCH" }] };
} } as unknown as PoolClient;
assert.equal((await saveRecipeImportCandidate(fakeClient, match)).created, true);
assert.equal((await saveRecipeImportCandidate(fakeClient, rejected)).created, true);
assert.equal((await saveRecipeImportCandidate(fakeClient, held)).created, true);
assert.equal(savedParameters[0][10], "MATCH");
assert.equal(savedParameters[1][10], "REJECT");
assert.match(String(savedParameters[1][12]), /cuisine/);
assert.equal(savedParameters[2][10], "REVIEW_REQUIRED");
assert.match(String(savedParameters[2][12]), /region/);
collision = true;
assert.equal((await saveRecipeImportCandidate(fakeClient, match)).created, false);
assert.ok(statements.every((sql) => !/INSERT INTO recipes|recipe_vector_sync_jobs|recipe_import_runs/i.test(sql)), "staging only writes the candidate holding table");
assert.match(statements[0], /ON CONFLICT \(provider, external_recipe_id, policy_id\) DO NOTHING/);
const duplicateQueries: string[] = [];
const duplicateClient = { query: async (sql: string) => {
  duplicateQueries.push(sql);
  if (sql.includes("SELECT recipe_id FROM recipe_import_sources")) return { rows: [{ recipe_id: "already-existing" }] };
  return { rows: [] };
} } as unknown as PoolClient;
assert.equal((await importOneDetailed(duplicateClient, "fixture-run", raw)).outcome, "duplicate", "the promotion insertion path keeps its external-ID deduplication");
assert.ok(duplicateQueries.every((sql) => !/INSERT INTO recipes|recipe_vector_sync_jobs/i.test(sql)), "duplicate import enqueues no vector job");
console.log("Candidate gate, review staging, and promotion boundary tests passed.");
};
main().catch((error) => { console.error(error); process.exitCode = 1; });
