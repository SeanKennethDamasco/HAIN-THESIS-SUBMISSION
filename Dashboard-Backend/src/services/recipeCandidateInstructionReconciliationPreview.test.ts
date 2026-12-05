import assert from "node:assert/strict";
import { buildCandidateInstructionPreview, previewRevisionMatches, type CandidatePreviewRow } from "./recipeCandidateInstructionReconciliationPreview";
import { resolvePreviewConnectionUrl, verifyReadOnlyRole } from "../scripts/previewRecipeCandidateInstructionReconciliation";
import { normalizeTheMealDbMeal } from "./theMealDbNormalizer";

const rawFixture = { idMeal: "53394", strInstructions: "Add [redacted].\r\nHeat until done." };
const normalizedFixture = normalizeTheMealDbMeal(rawFixture);

const row = (overrides: Partial<CandidatePreviewRow> = {}): CandidatePreviewRow => ({
  candidate_id: "00000000-0000-0000-0000-000000000001",
  external_recipe_id: "53394",
  provider: "themealdb",
  status: "review_required",
  reason: "Recipe needs at least two instruction steps.",
  evaluation_result: "REVIEW_REQUIRED",
  reviewed_by: null,
  review_action: null,
  reviewed_at: null,
  promoted_recipe_id: null,
  revision: "1760000000000000",
  raw_candidate: rawFixture,
  normalized_candidate: { ...normalizedFixture, instructions: ["Add [redacted]. Heat until done."] },
  ...overrides,
});

const report = buildCandidateInstructionPreview([row()]);
assert.deepEqual(report.counts, { examined: 1, eligible: 1, changed: 1, unchanged: 0, stillIncomplete: 0, excluded: 0 });
assert.deepEqual(report.candidates[0].before, ["Add [redacted]. Heat until done."]);
assert.deepEqual(report.candidates[0].after, ["Add [redacted].", "Heat until done."]);

const excluded = buildCandidateInstructionPreview([
  row({ status: "rejected" }),
  row({ status: "dismissed" }),
  row({ status: "promoted", promoted_recipe_id: "recipe-id" }),
  row({ review_action: "correct", reviewed_by: 4 }),
  row({ review_action: "reject" }),
]);
assert.equal(excluded.counts.eligible, 0);
assert.equal(excluded.counts.excluded, 5);

const unchanged = buildCandidateInstructionPreview([row({
  normalized_candidate: { ...normalizedFixture, instructions: ["Add [redacted].", "Heat until done."] },
})]);
assert.equal(unchanged.counts.unchanged, 1);

const multipleRawLines = { idMeal: "53394", strMeal: "Redacted fixture", strIngredient1: "redacted",
  strInstructions: "Add [redacted].\r\nHeat until ready.\r\nServe warm." };
const multiStepLegacy = buildCandidateInstructionPreview([row({
  reason: "Candidate requires review.", raw_candidate: multipleRawLines,
  normalized_candidate: { ...normalizeTheMealDbMeal(multipleRawLines), instructions: ["Add [redacted]. Heat until ready.", "Serve warm."] },
})]);
assert.equal(multiStepLegacy.counts.changed, 1, "newline mismatches are eligible even if the old candidate already had two steps");

const empty = buildCandidateInstructionPreview([row({
  raw_candidate: { idMeal: "53394", strInstructions: "  " },
  normalized_candidate: normalizeTheMealDbMeal({ idMeal: "53394", strInstructions: "  " }),
})]);
assert.equal(empty.counts.stillIncomplete, 1);
assert.equal(empty.candidates[0].proposedStepCount, 0);

const malformed = buildCandidateInstructionPreview([
  row({ raw_candidate: null }),
  row({ raw_candidate: { idMeal: "wrong-id", strInstructions: "Add salt." } }),
  row({ raw_candidate: { idMeal: "53394", strInstructions: { malformed: true } } }),
  row({ normalized_candidate: { ...normalizedFixture, title: "Different stored title" } }),
]);
assert.equal(malformed.counts.eligible, 0);
assert.equal(malformed.excludedByReason.malformed_raw_candidate, 3);
assert.equal(malformed.excludedByReason.other_normalized_fields_differ, 1);

const invalidRevision = buildCandidateInstructionPreview([row({ revision: "" })]);
assert.equal(invalidRevision.excludedByReason.missing_or_invalid_revision, 1);
assert.equal(previewRevisionMatches("1760000000000000", "1760000000000000"), true);
assert.equal(previewRevisionMatches("1760000000000000", "1760000000000001"), false, "a changed row is stale relative to the preview");
assert.equal(previewRevisionMatches("1760000000000000", null), false);

assert.throws(() => resolvePreviewConnectionUrl({ DATABASE_URL: "postgres://writer:secret@db.example/recipes" }), /no DATABASE_URL fallback/);
assert.equal(resolvePreviewConnectionUrl({
  DATABASE_URL: "postgres://writer:secret@db.example/recipes",
  RECIPE_CANDIDATE_PREVIEW_DATABASE_URL: "postgres://reader:separate@db.example/recipes?sslmode=require",
}), "postgres://reader:separate@db.example/recipes?sslmode=require");
assert.throws(() => resolvePreviewConnectionUrl({
  DATABASE_URL: "postgres://reader:secret@db.example/recipes",
  RECIPE_CANDIDATE_PREVIEW_DATABASE_URL: "postgres://reader:other@db.example/recipes",
}), /separate read-only database role/);
assert.throws(() => resolvePreviewConnectionUrl({ RECIPE_CANDIDATE_PREVIEW_DATABASE_URL: "mysql://reader:secret@db.example/recipes" }), /must identify a PostgreSQL account/);

void (async () => {
  const safeRoleQuery: string[] = [];
  await verifyReadOnlyRole({ query: async (sql: string) => {
    safeRoleQuery.push(sql);
    return { rows: [{ transaction_read_only: "on", rolsuper: false, rolcreatedb: false, rolcreaterole: false,
      can_select_candidates: true, ...Object.fromEntries(["recipe_import_candidates", "recipes", "recipe_import_runs", "recipe_import_sources", "audit_logs"].flatMap((table) => [
        [`can_insert_${table}`, false], [`can_update_${table}`, false], [`can_delete_${table}`, false], [`can_truncate_${table}`, false],
      ])) }] } as never;
  } } as never);
  assert.match(safeRoleQuery[0], /^SELECT /i);
  await assert.rejects(() => verifyReadOnlyRole({ query: async () => ({ rows: [{ transaction_read_only: "off" }] }) } as never));
  await assert.rejects(() => verifyReadOnlyRole({ query: async () => ({ rows: [{ transaction_read_only: "on", rolsuper: false, rolcreatedb: false,
    rolcreaterole: false, can_select_candidates: true, can_insert_recipe_import_candidates: true }] }) } as never));
  console.log("Candidate instruction reconciliation preview tests passed.");
})();
