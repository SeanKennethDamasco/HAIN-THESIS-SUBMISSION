import assert from "node:assert/strict";
import type { PoolClient } from "pg";
import { emptyDesiredRecipePolicy, evaluateDesiredRecipe, type DesiredRecipePolicy } from "./recipeDesiredPolicy";
import {
  applyCandidateEnrichment, enrichPreparedCandidate, prepareRecipeImportCandidate, reviewedMetadataFromEvidence,
  type PreparedCandidate,
} from "./recipeImportCandidateGate";
import { createMistralCandidateEnrichmentSource } from "./recipeImportCandidateEnrichment";
import { promoteRecipeImportCandidateById } from "./recipeImportCandidatePromotion";
import { CandidateReviewError, correctRecipeImportCandidate, rejectRecipeImportCandidate, withCandidateTransaction } from "./recipeImportCandidateReview";
import { processFetchedMeal, withRecipeImportTransaction } from "./recipeImport";
import { normalizeTheMealDbMeal } from "./theMealDbNormalizer";

const POLICY_ID = "11111111-1111-4111-8111-111111111111";
const CANDIDATE_ID = "22222222-2222-4222-8222-222222222222";
const superAdmin = { id: 1, role: "super_admin" };
const admin = { id: 2, role: "admin" };
const filipino = {
  idMeal: "fixture-ph", strMeal: "Chicken Adobo Fixture", strArea: "Filipino", strCategory: "Chicken",
  strInstructions: "1. Simmer the chicken in vinegar and soy sauce.\n2. Serve with rice.", strIngredient1: "Chicken", strMeasure1: "1 kg",
  strIngredient2: "Vinegar", strMeasure2: "1/2 cup",
};
const japanese = { ...filipino, idMeal: "fixture-jp", strMeal: "Teriyaki Fixture", strArea: "Japanese" };
const policy = (changes: Partial<DesiredRecipePolicy> = {}) => ({
  policyId: POLICY_ID, version: 3, status: "active" as const, criteria: { ...emptyDesiredRecipePolicy(), ...changes },
});
const prepare = (raw: Record<string, unknown>, criteria = policy()) =>
  prepareRecipeImportCandidate({ provider: "themealdb", sourceTarget: "area:Filipino", raw, normalized: normalizeTheMealDbMeal(raw), policy: criteria });

type Statement = { sql: string; params: unknown[] };
/** In-memory stand-in for one candidate, its policy, and the official-recipe tables, with real commit/rollback. */
const createFakeDb = (candidate: PreparedCandidate | null, options: { policyStatus?: string; failOn?: RegExp; existingSource?: boolean } = {}) => {
  const state = candidate ? {
    candidate_id: CANDIDATE_ID, provider: candidate.provider, external_recipe_id: candidate.normalized.externalId,
    source_target: candidate.sourceTarget, policy_id: candidate.policy.policyId, policy_version: String(candidate.policy.version),
    policy_snapshot: JSON.parse(JSON.stringify(candidate.policy.criteria)), raw_candidate: candidate.raw,
    normalized_candidate: JSON.parse(JSON.stringify(candidate.normalized)), candidate_evidence: JSON.parse(JSON.stringify(candidate.evidence)),
    evaluation_result: candidate.result, status: candidate.status, promoted_recipe_id: null as string | null, revision: "1",
  } : null;
  const all: Statement[] = [];
  let pending: Statement[] = [];
  const committed: Statement[] = [];
  let pendingCandidate: Record<string, unknown> | null = null;
  let recipeCounter = 0;
  const client = {
    release: () => {},
    query: async (sql: string, params: unknown[] = []) => {
      const statement = { sql, params };
      all.push(statement);
      if (options.failOn?.test(sql)) throw new Error("Injected failure.");
      if (sql === "BEGIN") { pending = []; pendingCandidate = null; return { rows: [] }; }
      if (sql === "COMMIT") {
        committed.push(...pending);
        if (state && pendingCandidate) Object.assign(state, pendingCandidate, { revision: String(Number(state.revision) + 1) });
        pending = []; pendingCandidate = null; return { rows: [] };
      }
      if (sql === "ROLLBACK") { pending = []; pendingCandidate = null; return { rows: [] }; }
      pending.push(statement);
      if (/FROM recipe_import_candidates c WHERE c\.candidate_id = \$1 FOR UPDATE/.test(sql)) return { rows: state ? [{ ...state }] : [] };
      if (/FROM recipe_desired_policies WHERE policy_id = \$1 FOR SHARE/.test(sql)) {
        return { rows: state ? [{ version: state.policy_version, status: options.policyStatus ?? "active", criteria: state.policy_snapshot }] : [] };
      }
      if (sql.startsWith("UPDATE recipe_import_candidates")) {
        if (/candidate_evidence = \$2/.test(sql)) {
          pendingCandidate = { candidate_evidence: JSON.parse(params[1] as string), evaluation_result: params[3], status: params[4] };
        } else if (/review_action = 'reject'/.test(sql)) pendingCandidate = { status: "rejected" };
        else pendingCandidate = { status: params[1], promoted_recipe_id: params[2] };
        return { rows: [] };
      }
      if (sql.includes("INSERT INTO recipe_import_candidates")) return { rows: [{ candidate_id: CANDIDATE_ID, status: params[11], evaluation_result: params[10] }] };
      if (sql.includes("INSERT INTO recipe_import_runs")) return { rows: [{ import_run_id: "run-1" }] };
      if (sql.includes("SELECT recipe_id FROM recipe_import_sources")) return { rows: options.existingSource ? [{ recipe_id: "existing-recipe" }] : [] };
      if (sql.includes("INSERT INTO recipes")) { recipeCounter += 1; return { rows: [{ recipe_id: `recipe-${recipeCounter}` }] }; }
      return { rows: [] };
    },
  } as unknown as PoolClient;
  const connect = async () => client;
  const writes = (list: Statement[], pattern: RegExp) => list.filter((item) => pattern.test(item.sql));
  return { client, connect, state, all, committed: () => committed, writes, pending: () => pending };
};
const index = (list: Statement[], pattern: RegExp) => list.findIndex((item) => pattern.test(item.sql));
const OFFICIAL = /INSERT INTO recipes\b/;
const VECTOR = /recipe_vector_sync_jobs/;

const main = async () => {
  // A. A policy MATCH is staged for explicit review and does not publish.
  {
    const db = createFakeDb(null);
    const outcome = await withRecipeImportTransaction(db.client, () => processFetchedMeal(db.client, "run-a", "area:Filipino", filipino, policy({ cuisine: ["Filipino"] })));
    assert.equal(outcome, "held");
    const statements = db.committed();
    const candidateAt = index(statements, /INSERT INTO recipe_import_candidates/);
    assert.ok(candidateAt >= 0, "the matched candidate is recorded");
    assert.equal(statements[candidateAt].params[10], "MATCH");
    assert.equal(statements[candidateAt].params[11], "matched");
    assert.equal(db.writes(statements, OFFICIAL).length + db.writes(statements, VECTOR).length, 0);
    assert.equal(db.writes(statements, /INSERT INTO recipe_import_sources/).length, 0);
    assert.equal(db.writes(statements, /UPDATE recipe_import_candidates/).length, 0);
    assert.match(String(db.writes(statements, /INSERT INTO recipe_import_events/)[0].params[5]), /admin review/);
  }

  // B. Japanese candidate against a Filipino-only policy → REJECT, recorded, no insertion, no vector job.
  {
    const db = createFakeDb(null);
    const outcome = await withRecipeImportTransaction(db.client, () => processFetchedMeal(db.client, "run-b", "area:Japanese", japanese, policy({ cuisine: ["Filipino"] })));
    assert.equal(outcome, "policy_rejected");
    assert.equal(db.writes(db.committed(), /INSERT INTO recipe_import_candidates/)[0].params[10], "REJECT");
    assert.equal(db.writes(db.committed(), OFFICIAL).length, 0);
    assert.equal(db.writes(db.committed(), VECTOR).length, 0);
    assert.match(String(db.writes(db.committed(), /INSERT INTO recipe_import_events/)[0].params[5]), /rejected this candidate/);
  }

  // C. Required region unknown → REVIEW_REQUIRED, persisted, no insertion, no vector job.
  {
    const db = createFakeDb(null);
    const outcome = await withRecipeImportTransaction(db.client, () => processFetchedMeal(db.client, "run-c", "area:Filipino", filipino, policy({ region: ["Calabarzon"] })));
    assert.equal(outcome, "held");
    const saved = db.writes(db.committed(), /INSERT INTO recipe_import_candidates/);
    assert.deepEqual([saved[0].params[10], saved[0].params[11]], ["REVIEW_REQUIRED", "review_required"]);
    assert.equal(db.writes(db.committed(), OFFICIAL).length + db.writes(db.committed(), VECTOR).length, 0);
  }

  // D. Exclude peanuts + unknown status → REVIEW_REQUIRED, also when rules infer peanuts from ingredients.
  const incomplete = prepare({ ...filipino, strInstructions: "Only one step." });
  assert.deepEqual([incomplete.result, incomplete.status], ["REVIEW_REQUIRED", "review_required"]);
  assert.match(incomplete.reason, /two instruction steps/);
  {
    const db = createFakeDb(null);
    const outcome = await withRecipeImportTransaction(db.client, () => processFetchedMeal(db.client, "run-incomplete", "area:Filipino", { ...filipino, strInstructions: "Only one step." }, policy()));
    assert.equal(outcome, "held");
    assert.equal(db.writes(db.committed(), OFFICIAL).length + db.writes(db.committed(), VECTOR).length, 0);
  }
  assert.equal(prepare(filipino, policy({ excludedAllergens: ["peanuts"] })).result, "REVIEW_REQUIRED");
  const inferred = prepare({ ...filipino, strIngredient3: "Peanut butter", strMeasure3: "2 tbsp" }, policy({ excludedAllergens: ["peanuts"] }));
  assert.equal(inferred.result, "REVIEW_REQUIRED");
  assert.equal(inferred.evidence.allergens?.kind, "rule");

  // E. Exclude peanuts + confirmed peanuts → REJECT, from a provider declaration or a reviewed determination.
  assert.equal(prepare({ ...filipino, strTags: "Contains Peanuts" }, policy({ excludedAllergens: ["peanuts"] })).result, "REJECT");
  {
    const held = prepare(filipino, policy({ excludedAllergens: ["peanuts"] }));
    const db = createFakeDb(held);
    const outcome = await withCandidateTransaction((client) => correctRecipeImportCandidate(client, CANDIDATE_ID,
      { revision: "1", corrections: { allergens: { values: ["peanuts"] } }, note: "Recipe label lists peanut sauce." }, superAdmin), db.connect);
    assert.deepEqual([outcome.result, outcome.status], ["REJECT", "rejected"]);
    await assert.rejects(promoteRecipeImportCandidateById(CANDIDATE_ID, superAdmin, db.state!.revision, {}, db.connect), /Only a matched/);
    await assert.rejects(withCandidateTransaction((client) => correctRecipeImportCandidate(client, CANDIDATE_ID,
      { revision: db.state!.revision, corrections: { allergens: { values: [] } }, note: "Second look." }, superAdmin), db.connect),
      (error: unknown) => error instanceof CandidateReviewError && error.status === 409, "a rejected candidate cannot be corrected back to promotable");
  }

  // Allergen invariant: AI or rule evidence can never satisfy an exclusion; only a reviewed determination can.
  const peanutPolicy = policy({ excludedAllergens: ["peanuts"] }).criteria;
  for (const kind of ["ai", "rule", "provider"] as const) {
    const result = evaluateDesiredRecipe(peanutPolicy, { allergens: { values: [], evidence: ["claims none"], kind, complete: true, status: "reviewed" } }).result;
    assert.equal(result, "REVIEW_REQUIRED", `${kind} evidence cannot certify allergen absence`);
  }
  const aiEnriched = applyCandidateEnrichment(peanutPolicy, {}, { region: { values: ["Calabarzon"], evidence: ["x"] } } as never);
  assert.equal(aiEnriched.allergens, undefined, "the enrichment hook never writes allergen evidence");
  {
    const held = prepare(filipino, policy({ excludedAllergens: ["peanuts"] }));
    const db = createFakeDb(held);
    await assert.rejects(withCandidateTransaction((client) => correctRecipeImportCandidate(client, CANDIDATE_ID,
      { revision: "1", corrections: { allergens: { values: [] } }, note: "Checked label." }, admin), db.connect),
      (error: unknown) => error instanceof CandidateReviewError && error.status === 403, "only a System Administrator makes allergen determinations");
    await assert.rejects(withCandidateTransaction((client) => correctRecipeImportCandidate(client, CANDIDATE_ID,
      { revision: "1", corrections: { allergens: { values: [] } } }, superAdmin), db.connect),
      (error: unknown) => error instanceof CandidateReviewError && error.status === 422, "an allergen determination needs a stated basis");
    const reviewed = await withCandidateTransaction((client) => correctRecipeImportCandidate(client, CANDIDATE_ID,
      { revision: "1", corrections: { allergens: { values: [] } }, note: "Ingredients checked; no peanut products." }, superAdmin), db.connect);
    assert.equal(reviewed.result, "MATCH");
    const promoted = await promoteRecipeImportCandidateById(CANDIDATE_ID, superAdmin, db.state!.revision, {}, db.connect);
    assert.equal(promoted.outcome, "imported");
    const recipe = db.writes(db.committed(), OFFICIAL)[0];
    assert.deepEqual([recipe.params[5], recipe.params[6]], ["[]", "reviewed"], "the reviewed allergen declaration transfers to the official recipe");
  }

  // F. Held candidate → reviewer confirms region → evaluator again → MATCH → promotion succeeds.
  {
    const held = prepare(filipino, policy({ cuisine: ["Filipino"], region: ["Calabarzon"] }));
    assert.equal(held.result, "REVIEW_REQUIRED");
    const db = createFakeDb(held);
    await assert.rejects(promoteRecipeImportCandidateById(CANDIDATE_ID, superAdmin, "1", {}, db.connect), /Only a matched/, "held candidates cannot be promoted");
    await assert.rejects(withCandidateTransaction((client) => correctRecipeImportCandidate(client, CANDIDATE_ID,
      { revision: "0", corrections: { region: { values: ["Calabarzon"] } } }, admin), db.connect),
      (error: unknown) => error instanceof CandidateReviewError && error.status === 409, "stale revisions are refused");
    await assert.rejects(withCandidateTransaction((client) => correctRecipeImportCandidate(client, CANDIDATE_ID,
      { revision: "1", corrections: { region: { values: ["Atlantis"] } } }, admin), db.connect),
      (error: unknown) => error instanceof CandidateReviewError && error.status === 422, "noncanonical values are refused");
    const corrected = await withCandidateTransaction((client) => correctRecipeImportCandidate(client, CANDIDATE_ID,
      { revision: "1", corrections: { region: { values: ["Calabarzon"] } }, note: "Adobo variant from Batangas." }, admin), db.connect);
    assert.deepEqual([corrected.result, corrected.status], ["MATCH", "matched"]);
    const region = db.state!.candidate_evidence.region;
    assert.equal(region.kind, "reviewed");
    assert.equal(region.provenance.reviewedBy, admin.id);
    assert.equal(region.provenance.supersedes, null, "the replaced (missing) observation is kept as provenance");
    assert.ok(db.writes(db.committed(), /INSERT INTO audit_logs/).some((item) => item.params.includes("correct_recipe_import_candidate")));
    await assert.rejects(promoteRecipeImportCandidateById(CANDIDATE_ID, admin, db.state!.revision, {}, db.connect), /System Administrator/);
    const promoted = await promoteRecipeImportCandidateById(CANDIDATE_ID, superAdmin, db.state!.revision, {}, db.connect);
    assert.equal(promoted.outcome, "imported");
    const statements = db.committed();
    const recipe = db.writes(statements, OFFICIAL)[0];
    assert.equal(recipe.params[2], "Calabarzon", "the reviewed region transfers to the official recipe");
    assert.ok(index(statements, OFFICIAL) < index(statements, VECTOR));
    assert.deepEqual([db.state!.status, db.state!.promoted_recipe_id], ["promoted", "recipe-1"]);
    assert.ok(db.writes(statements, /INSERT INTO audit_logs/).some((item) => item.params.includes("promote_recipe_import_candidate")));

    // H. A repeated promotion request is answered from the locked row and inserts nothing.
    const again = await promoteRecipeImportCandidateById(CANDIDATE_ID, superAdmin, "1", {}, db.connect);
    assert.deepEqual(again, { outcome: "already_promoted", recipeId: "recipe-1" });
    assert.equal(db.writes(db.committed(), OFFICIAL).length, 1);
    assert.equal(db.writes(db.committed(), VECTOR).length, 1);
  }

  // G. Failure after insertion → rollback: no official recipe, no vector job, candidate not promoted.
  {
    const matched = prepare(filipino, policy({ cuisine: ["Filipino"] }));
    const db = createFakeDb(matched, { failOn: /^\s*UPDATE recipe_import_candidates SET status = \$2/ });
    await assert.rejects(promoteRecipeImportCandidateById(CANDIDATE_ID, superAdmin, "1", {}, db.connect), /Injected failure/);
    assert.ok(db.all.some((item) => OFFICIAL.test(item.sql)) && db.all.some((item) => VECTOR.test(item.sql)), "the failure happens after insertion and enqueue");
    assert.ok(db.all.some((item) => item.sql === "ROLLBACK"));
    assert.ok(!db.all.some((item) => item.sql === "COMMIT"));
    assert.equal(db.writes(db.committed(), OFFICIAL).length, 0, "no partial official recipe");
    assert.equal(db.writes(db.committed(), VECTOR).length, 0, "no orphan vector job");
    assert.deepEqual([db.state!.status, db.state!.promoted_recipe_id], ["matched", null], "candidate is not falsely promoted");
  }

  // Promotion is blocked when the candidate's policy is no longer active, and for duplicates of existing recipes.
  {
    const matched = prepare(filipino, policy({ cuisine: ["Filipino"] }));
    const retired = createFakeDb(matched, { policyStatus: "retired" });
    await assert.rejects(promoteRecipeImportCandidateById(CANDIDATE_ID, superAdmin, "1", {}, retired.connect), /no longer active/);
    const duplicate = createFakeDb(matched, { existingSource: true });
    assert.equal((await promoteRecipeImportCandidateById(CANDIDATE_ID, superAdmin, "1", {}, duplicate.connect)).outcome, "duplicate");
    assert.equal(duplicate.state!.status, "duplicate");
    assert.equal(duplicate.writes(duplicate.committed(), OFFICIAL).length + duplicate.writes(duplicate.committed(), VECTOR).length, 0);
    assert.deepEqual(await promoteRecipeImportCandidateById(CANDIDATE_ID, superAdmin, "2", {}, duplicate.connect), { outcome: "already_processed", status: "duplicate" });
  }

  // Reviewer rejection is terminal.
  {
    const held = prepare(filipino, policy({ region: ["Calabarzon"] }));
    const db = createFakeDb(held);
    await assert.rejects(withCandidateTransaction((client) => rejectRecipeImportCandidate(client, CANDIDATE_ID, { revision: "1", reason: "no" }, admin), db.connect),
      (error: unknown) => error instanceof CandidateReviewError && error.status === 422);
    assert.deepEqual(await withCandidateTransaction((client) => rejectRecipeImportCandidate(client, CANDIDATE_ID, { revision: "1", reason: "Not a Filipino dish." }, admin), db.connect), { status: "rejected" });
    await assert.rejects(withCandidateTransaction((client) => correctRecipeImportCandidate(client, CANDIDATE_ID,
      { revision: db.state!.revision, corrections: { region: { values: ["Calabarzon"] } } }, admin), db.connect),
      (error: unknown) => error instanceof CandidateReviewError && error.status === 409);
    await assert.rejects(promoteRecipeImportCandidateById(CANDIDATE_ID, superAdmin, db.state!.revision, {}, db.connect), /Only a matched/);
  }

  // I. No active policy fails closed before candidate staging or publication.
  {
    const db = createFakeDb(null);
    await assert.rejects(withRecipeImportTransaction(db.client, () => processFetchedMeal(db.client, "run-i", "area:Filipino", filipino, null)), /active desired recipe policy/);
    assert.equal(db.writes(db.committed(), /recipe_import_candidates|INSERT INTO recipes|recipe_vector_sync_jobs|recipe_import_sources/).length, 0);
    assert.ok(db.all.some((statement) => statement.sql === "ROLLBACK"));
  }

  // AI enrichment boundary: AI suggestions fill only missing selected dimensions, never MATCH, never promote.
  {
    const held = prepare(filipino, policy({ cuisine: ["Filipino"], region: ["Calabarzon"], courseType: ["Main Course"] }));
    const calls: unknown[] = [];
    const source = createMistralCandidateEnrichmentSource(async (input) => {
      calls.push(input);
      return { suggestions: { region: "Calabarzon", allergens: [], cuisine: "Japanese" } as never, evidence: { region: { reasoning: "r", evidence: ["Batangas style"] } } };
    });
    const enriched = await enrichPreparedCandidate(held, source);
    assert.equal(calls.length, 1);
    assert.equal(enriched.evidence.region?.kind, "ai");
    assert.deepEqual(enriched.evidence.region?.evidence, ["AI suggestion: Batangas style"]);
    assert.equal(enriched.evidence.cuisine?.kind, "provider", "reliable provider evidence is not overwritten by AI");
    assert.equal(enriched.evidence.allergens?.kind, held.evidence.allergens?.kind, "AI output never reaches allergens");
    assert.equal(enriched.result, "REVIEW_REQUIRED", "AI evidence alone cannot produce MATCH");
    assert.deepEqual(reviewedMetadataFromEvidence(enriched.evidence), {}, "AI evidence never transfers to the official recipe");
    assert.equal(enriched.evidence.courseType?.kind, "rule", "existing rule evidence is kept, not replaced by AI");
    assert.deepEqual(await source({ normalized: held.normalized, missing: ["courseType"] }), {}, "course type is not covered by the Mistral generator");
    assert.equal(calls.length, 1, "an unsupported-only request makes no AI call");
    assert.equal(await enrichPreparedCandidate(held, null), held, "no enrichment source means no AI call");
  }

  console.log("Batch 7D candidate workflow tests (A–I, review, allergen, AI boundary) passed.");
};
main().catch((error) => { console.error(error); process.exitCode = 1; });
