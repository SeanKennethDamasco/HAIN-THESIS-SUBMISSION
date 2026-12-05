import assert from "node:assert/strict";
import test from "node:test";
import { enqueueRecipeVectorSync } from "../src/services/recipeVectorQueue.js";
import { recipeVectorRetryDelay } from "../src/services/recipeVectorRetry.js";

test("recipe vector enqueue coalesces repeat changes by incrementing generation", async () => {
  const calls = [];
  const executor = { query: async (sql, values) => calls.push({ sql, values }) };
  await enqueueRecipeVectorSync("00000000-0000-4000-8000-000000000001", executor);
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /ON CONFLICT \(recipe_id\) DO UPDATE/);
  assert.match(calls[0].sql, /generation = recipe_vector_sync_jobs\.generation \+ 1/);
  assert.deepEqual(calls[0].values, ["00000000-0000-4000-8000-000000000001"]);
});

test("recipe vector retries use capped exponential backoff", () => {
  assert.equal(recipeVectorRetryDelay(0, 1000, 60000), 1000);
  assert.equal(recipeVectorRetryDelay(3, 1000, 60000), 8000);
  assert.equal(recipeVectorRetryDelay(20, 1000, 60000), 60000);
});
