import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { createRecipeAiMetadataSuggestion, reviewRecipeMetadataSuggestion, validateMetadataSuggestion } from "./recipeMetadataSuggestions";

assert.deepEqual(validateMetadataSuggestion({ cuisine: "  Filipino  ", dietary_tags: ["Vegan", "Vegan"], allergens: ["milk"] }), {
  cuisine: "Filipino", dietary_tags: ["Vegan"], allergens: ["milk"],
});
assert.throws(() => validateMetadataSuggestion({ allergens: [] , surprise: true }), /Unsupported metadata field/);
assert.throws(() => validateMetadataSuggestion({ allergens: ["pollen"] }), /Unsupported allergens value/);
assert.throws(() => validateMetadataSuggestion({ region: "" }), /region must be a string/);
assert.throws(() => validateMetadataSuggestion([]), /must be an object/);

const makeClient = (currentCuisine: string) => {
  const calls: string[] = [];
  const client = { query: async (sql: string) => {
    calls.push(sql);
    if (sql.includes("SELECT s.*, r.title")) return { rows: [{ suggestion_id: "s1", recipe_id: "r1", title: "Soup", status: "pending", suggestions: { cuisine: "Filipino" }, expected_values: { cuisine: "Italian" } }] };
    if (sql.startsWith("SELECT \"cuisine\"")) return { rows: [{ cuisine: currentCuisine }] };
    return { rows: [] };
  } };
  return { client: client as any, calls };
};
const run = async () => {
  const presentCalls: string[] = [];
  const presentClient = { query: async (sql: string) => { presentCalls.push(sql); return { rows: [{ cuisine: "Filipino" }] }; } } as any;
  const present = await createRecipeAiMetadataSuggestion(presentClient, "r1", 5, { cuisine: "Bicolano" }, { cuisine: { reasoning: "test", evidence: [] } });
  assert.deepEqual(present, { kind: "already_present" });
  assert.equal(presentCalls.length, 1, "AI generation must not submit if a field became populated");
  const staleClient = makeClient("Thai");
  const stale = await reviewRecipeMetadataSuggestion(staleClient.client, "s1", 5, "approved", null);
  assert.deepEqual(stale, { kind: "stale", fields: ["cuisine"] });
  assert.equal(staleClient.calls.some((sql) => sql.startsWith("UPDATE recipes")), false, "stale approval must not mutate recipe data");
  const approvedClient = makeClient("Italian");
  const approved = await reviewRecipeMetadataSuggestion(approvedClient.client, "s1", 5, "approved", null);
  assert.equal(approved.kind, "reviewed");
  assert.ok(approvedClient.calls.some((sql) => sql.startsWith("UPDATE recipes")));
  assert.ok(approvedClient.calls.some((sql) => sql.includes("recipe_vector_sync_jobs")), "approval queues vector sync in the same transaction");
  assert.ok(approvedClient.calls.some((sql) => sql.includes("UPDATE recipe_metadata_suggestions")));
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
run().then(() => console.log("Recipe metadata suggestion tests passed.")).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
