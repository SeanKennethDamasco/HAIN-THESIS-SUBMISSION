import assert from "node:assert/strict";
import { PoolClient } from "pg";
import { reviewRecipeContentNormalization } from "./recipeContentNormalizations";

const original = { ingredients: [{ name: "Flour" }], instructions: ["Mix flour."] };
const proposed = { ingredients: [{ name: "Wheat flour", quantity: 1, unit: "cup", preparation: null }], instructions: ["Sift the flour.", "Mix with water."] };

const clientFor = (overrides: { status?: string; current?: Record<string, unknown> } = {}) => {
  const statements: string[] = [];
  const row = {
    normalization_id: "11111111-1111-4111-8111-111111111111", recipe_id: "22222222-2222-4222-8222-222222222222",
    status: overrides.status ?? "pending", original_values: original, proposed_values: proposed,
    metadata_suggestion_id: null, allergen_suggestion_id: null, title: "Test recipe",
  };
  const current = overrides.current ?? { ...original, has_updated_at: false };
  const client = {
    async query(sql: string) {
      statements.push(sql);
      if (sql.includes("SELECT n.*, r.title")) return { rows: [row] };
      if (sql.includes("to_jsonb(r)")) return { rows: [current] };
      if (sql.includes("UPDATE recipes SET") || sql.includes("recipe_vector_sync_jobs") || sql.includes("UPDATE recipe_content_normalizations")) return { rows: [] };
      throw new Error(`Unexpected normalization test query: ${sql}`);
    },
  };
  return { client: client as unknown as PoolClient, statements };
};

const main = async () => {
  const approved = clientFor();
  const approval = await reviewRecipeContentNormalization(approved.client, "11111111-1111-4111-8111-111111111111", { id: 5, role: "admin" }, "approved", null);
  assert.equal(approval.kind, "reviewed");
  if (approval.kind === "reviewed") assert.deepEqual(approval.fields, ["ingredients", "instructions"]);
  assert.ok(approved.statements.some((sql) => sql.includes("UPDATE recipes SET")), "approval applies reviewed changes to the existing official recipe");
  assert.ok(approved.statements.some((sql) => sql.includes("recipe_vector_sync_jobs")), "approval queues vector synchronization");
  assert.ok(approved.statements.some((sql) => sql.includes("UPDATE recipe_content_normalizations")));

  const rejected = clientFor();
  const rejection = await reviewRecipeContentNormalization(rejected.client, "11111111-1111-4111-8111-111111111111", { id: 5, role: "admin" }, "rejected", "Needs source review");
  assert.equal(rejection.kind, "reviewed");
  assert.equal(rejected.statements.some((sql) => sql.includes("UPDATE recipes SET")), false, "rejection never changes the official recipe");
  assert.equal(rejected.statements.some((sql) => sql.includes("recipe_vector_sync_jobs")), false);

  const stale = clientFor({ current: { ingredients: [{ name: "Different flour" }], instructions: original.instructions, has_updated_at: false } });
  const conflict = await reviewRecipeContentNormalization(stale.client, "11111111-1111-4111-8111-111111111111", { id: 5, role: "admin" }, "approved", null);
  assert.deepEqual(conflict, { kind: "stale", fields: ["ingredients"] });
  assert.equal(stale.statements.some((sql) => sql.includes("UPDATE recipes SET")), false);

  const repeated = clientFor({ status: "approved" });
  assert.deepEqual(await reviewRecipeContentNormalization(repeated.client, "11111111-1111-4111-8111-111111111111", { id: 5, role: "admin" }, "approved", null), { kind: "conflict", status: "approved" });
  console.log("Recipe content normalization workflow tests passed.");
};

main().catch((error) => { console.error(error); process.exitCode = 1; });
