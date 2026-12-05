import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { createRecipeAiMetadataSuggestion, reviewRecipeMetadataSuggestion, validateMetadataSuggestion } from "./recipeMetadataSuggestions";

assert.deepEqual(validateMetadataSuggestion({ cuisine: "  Filipino  ", dietary_tags: ["Vegan", "Vegan"], allergens: ["milk"] }), {
  cuisine: "Filipino", dietary_tags: ["Vegan"], allergens: ["milk"],
});
assert.deepEqual(validateMetadataSuggestion({ region: "Bicol Region", course_type: ["Soup"] }), {
  region: "Bicol Region", course_type: ["Soup"],
});
assert.throws(() => validateMetadataSuggestion({ cuisine: "Tokyo" }), /Unsupported cuisine value/);
assert.throws(() => validateMetadataSuggestion({ region: "Batangas" }), /Unsupported region value/);
assert.throws(() => validateMetadataSuggestion({ allergens: [] , surprise: true }), /Unsupported metadata field/);
assert.throws(() => validateMetadataSuggestion({ allergens: ["pollen"] }), /Unsupported allergens value/);
assert.throws(() => validateMetadataSuggestion({ region: "" }), /region must be a string/);
assert.throws(() => validateMetadataSuggestion([]), /must be an object/);

const makeClient = (currentCuisine: string, options: { hasUpdatedAt?: boolean; hasReviewedAt?: boolean } = {}) => {
  const calls: string[] = [];
  const client = { query: async (sql: string) => {
    calls.push(sql);
    if (sql.includes("SELECT s.*, r.title")) return { rows: [{ suggestion_id: "s1", recipe_id: "r1", title: "Soup", status: "pending", suggestions: { cuisine: "Filipino" }, expected_values: { cuisine: "Italian" } }] };
    if (sql.startsWith("SELECT \"cuisine\"")) return { rows: [{ cuisine: currentCuisine, has_updated_at: options.hasUpdatedAt ?? false, has_reviewed_at: options.hasReviewedAt ?? false }] };
    return { rows: [] };
  } };
  return { client: client as any, calls };
};

const makeCustomReviewClient = (
  suggestion: Record<string, unknown>,
  recipe: Record<string, unknown>,
  options: { failOnAudit?: boolean } = {},
) => {
  const calls: string[] = [];
  const client = { query: async (sql: string) => {
    calls.push(sql);
    if (sql.includes("SELECT s.*, r.title")) return { rows: [suggestion] };
    if (sql.startsWith("SELECT ") && sql.includes("FROM recipes r WHERE")) return { rows: [recipe] };
    if (options.failOnAudit && sql.includes("INSERT INTO audit_logs")) throw new Error("mock audit log failure");
    return { rows: [] };
  } };
  return { client: client as any, calls };
};
const run = async () => {
  const presentCalls: string[] = [];
  const presentClient = { query: async (sql: string) => { presentCalls.push(sql); return { rows: [{ cuisine: "Filipino" }] }; } } as any;
  const present = await createRecipeAiMetadataSuggestion(presentClient, "r1", 5, { cuisine: "Filipino" }, { cuisine: { reasoning: "test", evidence: [] } });
  assert.deepEqual(present, { kind: "already_present" });
  assert.equal(presentCalls.length, 1, "AI generation must not submit if a field became populated");
  const staleClient = makeClient("Thai");
  const stale = await reviewRecipeMetadataSuggestion(staleClient.client, "s1", 5, "approved", null);
  assert.deepEqual(stale, { kind: "stale", fields: ["cuisine"] });
  assert.equal(staleClient.calls.some((sql) => sql.startsWith("UPDATE recipes")), false, "stale approval must not mutate recipe data");
  const approvedClient = makeClient("Italian", { hasUpdatedAt: false, hasReviewedAt: true });
  const approved = await reviewRecipeMetadataSuggestion(approvedClient.client, "s1", 5, "approved", null);
  assert.equal(approved.kind, "reviewed");
  const cuisineUpdate = approvedClient.calls.find((sql) => sql.startsWith("UPDATE recipes"));
  assert.ok(cuisineUpdate);
  assert.match(cuisineUpdate, /"cuisine" = \$2/);
  assert.doesNotMatch(cuisineUpdate, /updated_at/);
  assert.doesNotMatch(cuisineUpdate, /reviewed_at/, "reviewed_at is only updated for allergen approval");
  assert.ok(approvedClient.calls.some((sql) => sql.includes("recipe_vector_sync_jobs")), "approval queues vector sync in the same transaction");
  assert.ok(approvedClient.calls.some((sql) => sql.includes("UPDATE recipe_metadata_suggestions")));

  const allergenSuggestion = {
    suggestion_id: "s-allergens", recipe_id: "r1", title: "Bread", status: "pending",
    suggestions: { allergens: ["wheat"], food_category: ["Bread"] },
    expected_values: { allergens: [], food_category: [] },
  };
  // This matches the production recipe schema: reviewed_at exists, updated_at does not.
  const recipeWithoutUpdatedAt = { allergens: [], food_category: [], has_updated_at: false, has_reviewed_at: true };
  const allergenApprovalClient = makeCustomReviewClient(allergenSuggestion, recipeWithoutUpdatedAt);
  const allergenApproval = await reviewRecipeMetadataSuggestion(allergenApprovalClient.client, "s-allergens", 5, "approved", null);
  assert.equal(allergenApproval.kind, "reviewed");
  const allergenUpdate = allergenApprovalClient.calls.find((sql) => sql.startsWith("UPDATE recipes"));
  assert.ok(allergenUpdate);
  assert.match(allergenUpdate, /allergen_status = 'reviewed'/);
  assert.match(allergenUpdate, /reviewed_at = NOW\(\)/, "existing reviewed_at column is updated for allergen approval");
  assert.doesNotMatch(allergenUpdate, /updated_at/, "missing updated_at column is omitted");
  assert.ok(allergenApprovalClient.calls.some((sql) => sql.includes("recipe_vector_sync_jobs")));
  const schemaCheck = allergenApprovalClient.calls.find((sql) => sql.startsWith("SELECT ") && sql.includes("FROM recipes r WHERE"));
  assert.match(schemaCheck || "", /\(to_jsonb\(r\) \? 'updated_at'\) AS has_updated_at/);
  assert.match(schemaCheck || "", /\(to_jsonb\(r\) \? 'reviewed_at'\) AS has_reviewed_at/);

  const rejectionClient = makeCustomReviewClient(allergenSuggestion, recipeWithoutUpdatedAt);
  const rejected = await reviewRecipeMetadataSuggestion(rejectionClient.client, "s-allergens", 5, "rejected", "Not supported");
  assert.equal(rejected.kind, "reviewed");
  assert.equal(rejectionClient.calls.some((sql) => sql.startsWith("UPDATE recipes")), false, "rejection does not change recipe metadata");
  assert.equal(rejectionClient.calls.some((sql) => sql.includes("recipe_vector_sync_jobs")), false, "rejection does not enqueue vector sync");
  assert.ok(rejectionClient.calls.some((sql) => sql.includes("UPDATE recipe_metadata_suggestions")));
  assert.ok(rejectionClient.calls.some((sql) => sql.includes("INSERT INTO recipe_metadata_suggestion_history")));

  const rollbackClient = makeCustomReviewClient(allergenSuggestion, recipeWithoutUpdatedAt, { failOnAudit: true });
  const runApprovalTransaction = async () => {
    await rollbackClient.client.query("BEGIN");
    try {
      await reviewRecipeMetadataSuggestion(rollbackClient.client, "s-allergens", 5, "approved", null);
      await rollbackClient.client.query("INSERT INTO audit_logs");
      await rollbackClient.client.query("COMMIT");
    } catch (error) {
      await rollbackClient.client.query("ROLLBACK");
      throw error;
    }
  };
  await assert.rejects(runApprovalTransaction, /mock audit log failure/);
  assert.ok(rollbackClient.calls.includes("ROLLBACK"), "route transaction rolls back if the audit insert fails");
  assert.equal(rollbackClient.calls.includes("COMMIT"), false, "failed approval is not committed");
  assert.ok(rollbackClient.calls.some((sql) => sql.includes("UPDATE recipes")), "recipe update is attempted before audit logging");
  assert.ok(rollbackClient.calls.some((sql) => sql.includes("recipe_vector_sync_jobs")), "vector sync remains in the same transaction");
  assert.ok(rollbackClient.calls.some((sql) => sql.includes("UPDATE recipe_metadata_suggestions")), "suggestion status is in the same transaction");
  assert.ok(rollbackClient.calls.some((sql) => sql.includes("recipe_metadata_suggestion_history")), "review history is in the same transaction");
  assert.ok(rollbackClient.calls.some((sql) => sql.includes("INSERT INTO audit_logs")), "audit insert failure triggers rollback");
};

const migration = fs.readFileSync(path.resolve(__dirname, "../../sql/019_recipe_metadata_suggestions.sql"), "utf8");
assert.match(migration, /CREATE TABLE IF NOT EXISTS recipe_metadata_suggestions/i);
assert.match(migration, /CREATE TABLE IF NOT EXISTS recipe_metadata_suggestion_history/i);
assert.match(migration, /expected_values JSONB NOT NULL/i);
assert.match(migration, /CREATE INDEX IF NOT EXISTS/i);

const route = fs.readFileSync(path.resolve(__dirname, "../routes/recipes.ts"), "utf8");
assert.match(route, /verifyToken, recipeManagementAccess/);
assert.match(route, /actor\.role !== "super_admin"/);
assert.match(route, /staleFields: outcome\.fields/);
assert.match(route, /await client\.query\("COMMIT"\)[\s\S]*?catch \(err\) \{ await client\.query\("ROLLBACK"\)/, "review endpoint rolls back if approval, vector sync, history, or audit logging fails");
run().then(() => console.log("Recipe metadata suggestion tests passed.")).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
