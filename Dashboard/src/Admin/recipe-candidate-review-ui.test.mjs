import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  allergenWarnings,
  buildCorrectionPayload,
  canReviewCandidate,
  correctionErrors,
  evidenceSourceLabel,
  loadCandidateDetail,
  parseCandidateDetailResponse,
  postCandidateDecision,
  promoteBlockReason,
  promotionMessage,
  reviewableDimensions,
} from "./recipeCandidateReviewUiModel.ts";
import { withSingleFlight } from "./recipeImportUiModel.ts";

const snapshot = { cuisine: ["Filipino"], region: ["Calabarzon"], dietaryTags: [], foodCategory: [], mealType: [], courseType: [], excludedAllergens: [] };

test("candidate detail inspection rejects malformed or mismatched successful responses visibly", () => {
  const response = { candidate: { candidate_id: "candidate-1" }, history: [], promotable: false, vocabulary: {} };
  assert.deepEqual(parseCandidateDetailResponse(response, "candidate-1"), response);
  assert.equal(parseCandidateDetailResponse(null, "candidate-1"), null);
  assert.equal(parseCandidateDetailResponse({ candidate: null, history: [], promotable: false, vocabulary: {} }, "candidate-1"), null);
  assert.equal(parseCandidateDetailResponse({ ...response, candidate: { candidate_id: "another-candidate" } }, "candidate-1"), null);
  assert.equal(parseCandidateDetailResponse({ ...response, history: null }, "candidate-1"), null);
});

test("Inspect detail loading handles valid, malformed, missing, and failed API responses", async () => {
  const candidateId = "11111111-1111-4111-8111-111111111111";
  const detail = { candidate: { candidate_id: candidateId }, history: [], promotable: false, vocabulary: {} };
  const calls = [];
  const response = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
  const fetcher = async (url, init) => { calls.push({ url, init }); return response(200, detail); };

  assert.deepEqual(await loadCandidateDetail("https://api.example", "synthetic-token", candidateId, fetcher), detail);
  assert.equal(calls[0].url, `https://api.example/api/recipe-import-candidates/${candidateId}`);
  assert.equal(calls[0].init.headers.Authorization, "Bearer synthetic-token");

  await assert.rejects(loadCandidateDetail("https://api.example", "synthetic-token", candidateId, async () => response(200, null)), /invalid details/);
  await assert.rejects(loadCandidateDetail("https://api.example", "synthetic-token", candidateId, async () => response(404, { message: "Candidate not found." })), /Candidate not found/);
  await assert.rejects(loadCandidateDetail("https://api.example", "synthetic-token", candidateId, async () => response(503, { message: "Import candidate review is unavailable." })), /review is unavailable/);
});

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
  assert.match(component, /loadCandidateDetail\(API_URL, token, id\)/, "Inspect uses the validated detail request and rejects invalid success payloads");
  assert.match(component, /scrollIntoView\(\{ behavior: "smooth", block: "nearest" \}\)/, "Inspect brings loading, detail, and error feedback into view");
  assert.ok(component.includes('{detailError ? <p ref={(node) => { detailPanelRef.current = node; }} role="alert"'), "Inspect failures are announced visibly");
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
