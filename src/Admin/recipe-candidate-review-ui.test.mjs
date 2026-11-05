import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  allergenWarnings,
  buildCorrectionPayload,
  canReviewCandidate,
  correctionErrors,
  evidenceSourceLabel,
  postCandidateDecision,
  promoteBlockReason,
  promotionMessage,
  reviewableDimensions,
} from "./recipeCandidateReviewUiModel.ts";
import { withSingleFlight } from "./recipeImportUiModel.ts";

const snapshot = { cuisine: ["Filipino"], region: ["Calabarzon"], dietaryTags: [], foodCategory: [], mealType: [], courseType: [], excludedAllergens: [] };

test("promote stays disabled unless the re-evaluation is MATCH, the policy is current, and the actor is a System Administrator", () => {
  assert.equal(promoteBlockReason({ status: "matched", evaluation_result: "MATCH" }, true, true), null);
  assert.match(promoteBlockReason({ status: "review_required", evaluation_result: "REVIEW_REQUIRED" }, false, true), /MATCH/);
  assert.match(promoteBlockReason({ status: "rejected", evaluation_result: "REJECT" }, false, true), /MATCH/);
  assert.match(promoteBlockReason({ status: "matched", evaluation_result: "MATCH" }, false, true), /no longer active/);
  assert.match(promoteBlockReason({ status: "matched", evaluation_result: "MATCH" }, true, false), /System Administrator/);
  assert.match(promoteBlockReason({ status: "promoted", evaluation_result: "MATCH" }, false, true), /Already promoted/);
});

test("only open candidates can be reviewed, and only policy-selected dimensions are offered", () => {
  assert.equal(canReviewCandidate("review_required"), true);
  assert.equal(canReviewCandidate("matched"), true);
  for (const status of ["rejected", "promoted", "duplicate", "dismissed"]) assert.equal(canReviewCandidate(status), false);
  assert.deepEqual(reviewableDimensions(snapshot), ["cuisine", "region"]);
  assert.deepEqual(reviewableDimensions({ ...snapshot, excludedAllergens: ["peanuts"] }), ["cuisine", "region", "allergens"]);
});

test("corrections send only changed dimensions and allergen determinations need a System Administrator and a note", () => {
  const evidence = { cuisine: { values: ["Filipino"], evidence: ["Provider area"], kind: "provider", complete: true } };
  const unchanged = buildCorrectionPayload({}, evidence, "");
  assert.deepEqual(unchanged.corrections, {});
  assert.deepEqual(correctionErrors(unchanged, true), ["Change at least one value before saving."]);
  const region = buildCorrectionPayload({ region: ["Calabarzon"] }, evidence, "  Batangas recipe ");
  assert.deepEqual(region, { corrections: { region: { values: ["Calabarzon"] } }, note: "Batangas recipe" });
  assert.deepEqual(correctionErrors(region, false), []);
  const confirmedProvider = buildCorrectionPayload({ cuisine: ["Filipino"] }, evidence, "");
  assert.deepEqual(confirmedProvider.corrections, { cuisine: { values: ["Filipino"] } }, "confirming a provider value records a reviewed observation");
  const allergens = buildCorrectionPayload({ allergens: [] }, evidence, "");
  assert.ok(correctionErrors(allergens, false).some((error) => /System Administrator/.test(error)));
  assert.ok(correctionErrors(allergens, true).some((error) => /evidence/.test(error)));
  assert.deepEqual(correctionErrors(buildCorrectionPayload({ allergens: [] }, evidence, "Label checked."), true), []);
});

test("allergen warnings never present unknown as safe", () => {
  const unknown = allergenWarnings({ candidate_evidence: { allergens: { values: ["peanuts"], evidence: [], kind: "rule", complete: false, status: "unknown" } }, policy_snapshot: { ...snapshot, excludedAllergens: ["peanuts"] } });
  assert.ok(unknown.some((warning) => /unknown/i.test(warning) && /never means allergen-free/.test(warning)));
  assert.ok(unknown.some((warning) => /Possible \(unconfirmed\): peanuts/.test(warning)));
  assert.ok(unknown.some((warning) => /Policy excludes: peanuts/.test(warning)));
  const reviewed = allergenWarnings({ candidate_evidence: { allergens: { values: [], evidence: ["Reviewed"], kind: "reviewed", complete: true, status: "reviewed" } }, policy_snapshot: snapshot });
  assert.deepEqual(reviewed, []);
  const aiClaim = allergenWarnings({ candidate_evidence: { allergens: { values: [], evidence: [], kind: "ai", complete: true, status: "reviewed" } }, policy_snapshot: snapshot });
  assert.ok(aiClaim.some((warning) => /unknown/i.test(warning)), "an AI claim is still shown as unknown");
  assert.equal(evidenceSourceLabel({ kind: "ai", values: [], evidence: [], complete: false }), "AI suggestion (unconfirmed)");
  assert.equal(evidenceSourceLabel(undefined), "No evidence");
});

test("decisions post the revision and surface server messages; duplicate submits are ignored", async () => {
  const calls = [];
  const fetcher = async (url, init) => { calls.push({ url, init }); return { ok: false, status: 409, json: async () => ({ message: "Candidate changed since it was loaded. Refresh before saving." }) }; };
  await assert.rejects(postCandidateDecision("https://api.test", "token", "id-1", "promote", { revision: "5" }, fetcher), /Refresh before saving/);
  assert.equal(calls[0].url, "https://api.test/api/recipe-import-candidates/id-1/promote");
  assert.deepEqual(JSON.parse(calls[0].init.body), { revision: "5" });
  const lock = { current: false };
  let runs = 0;
  let release;
  const first = withSingleFlight(lock, () => new Promise((resolve) => { runs += 1; release = resolve; }));
  assert.equal(await withSingleFlight(lock, async () => { runs += 1; }), undefined);
  release(); await first;
  assert.equal(runs, 1);
  assert.match(promotionMessage({ outcome: "already_promoted" }), /already promoted/);
  assert.match(promotionMessage({ outcome: "imported" }), /vector sync/);
});

test("the review component confirms final actions and is mounted separately from Metadata Review", async () => {
  const component = await readFile(new URL("./RecipeImportCandidateReview.tsx", import.meta.url), "utf8");
  assert.match(component, /act\("reject", \{ reason: rejectReason\.trim\(\) \}, "Reject this candidate\?/);
  assert.match(component, /act\("promote", \{\}, `Promote/);
  assert.match(component, /disabled=\{Boolean\(busy\) \|\| Boolean\(blockReason\)\}/);
  const recipes = await readFile(new URL("./Recipes.tsx", import.meta.url), "utf8");
  assert.match(recipes, /<RecipeImportCandidateReview token=\{token\} \/>/);
  assert.match(recipes, /<RecipeMetadataReview token=\{token\}/);
  const panels = await readFile(new URL("./RecipeDatasetPanels.tsx", import.meta.url), "utf8");
  assert.match(panels, /<RecipeMetadataEnrichmentBatch token=\{token\}/);
  assert.match(panels, /<MetadataSuggestionReview token=\{token\}/);
});
