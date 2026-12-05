import assert from "node:assert/strict";
import { emptyDesiredRecipePolicy } from "./recipeDesiredPolicy";
import { stageFetchedRecipeCandidate } from "./recipeImportCandidateStaging";
import { normalizeTheMealDbMeal } from "./theMealDbNormalizer";
import type { RecipeProvider } from "./recipeProvider";

const goodRaw = {
  idMeal: "fixture-1", strMeal: "Fixture soup", strArea: "Filipino", strCategory: "Seafood",
  strInstructions: "1. Prepare ingredients. 2. Cook until ready.", strIngredient1: "Fish", strMeasure1: "1 cup",
};
const provider: RecipeProvider = {
  id: "themealdb", label: "TheMealDB", attribution: { name: "TheMealDB", url: "https://www.themealdb.com/" },
  listTargets: async () => [], listCandidateIds: async () => [], fetchRecipe: async () => goodRaw,
  normalize: normalizeTheMealDbMeal,
};
const policyRow = { policy_id: "policy-1", version: 1, status: "active", criteria: emptyDesiredRecipePolicy() };

const fakeClient = (options: { policy?: unknown; failCandidateInsert?: boolean } = {}) => {
  const calls: string[] = [];
  let released = false;
  const client = {
    query: async (sql: string, values: unknown[] = []) => {
      calls.push(sql);
      if (sql.startsWith("SELECT policy_id")) return { rows: options.policy ? [options.policy] : [] };
      if (sql.startsWith("INSERT INTO recipe_import_candidates")) {
        if (options.failCandidateInsert) throw Object.assign(new Error("candidate table missing"), { code: "42P01" });
        return { rows: [{ candidate_id: "candidate-1", status: values[11], evaluation_result: values[10] }] };
      }
      if (sql.startsWith("SELECT candidate_id, status")) return { rows: [] };
      return { rows: [] };
    },
    release: () => { released = true; },
  };
  return { client, calls, wasReleased: () => released };
};

const rejection = async (run: () => Promise<unknown>, includes: string) => {
  await assert.rejects(run, (error: Error) => error.message.includes(includes));
};

const run = async () => {
// Missing active policy fails closed and rolls back without attempting candidate writes.
{
  const fake = fakeClient();
  await rejection(() => stageFetchedRecipeCandidate(provider, "category:Seafood", goodRaw, async () => fake.client as never), "No active desired recipe policy");
  assert(fake.calls.includes("ROLLBACK"));
  assert(!fake.calls.some((sql) => sql.startsWith("INSERT INTO recipe_import_candidates")));
  assert(fake.wasReleased());
}

// Missing candidate schema fails closed and rolls the transaction back.
{
  const fake = fakeClient({ policy: policyRow, failCandidateInsert: true });
  await rejection(() => stageFetchedRecipeCandidate(provider, "category:Seafood", goodRaw, async () => fake.client as never), "candidate table missing");
  assert(fake.calls.includes("ROLLBACK"));
  assert(!fake.calls.includes("COMMIT"));
  assert(fake.wasReleased());
}

// Invalid provider data remains a review candidate and is never silently discarded or published.
{
  const fake = fakeClient({ policy: policyRow });
  const result = await stageFetchedRecipeCandidate(provider, "category:Seafood", { ...goodRaw, strInstructions: "" }, async () => fake.client as never);
  assert.equal(result.candidate.status, "review_required");
  assert.equal(result.candidate.evaluation_result, "REVIEW_REQUIRED");
  assert(fake.calls.some((sql) => sql.startsWith("INSERT INTO recipe_import_candidates")));
  assert(fake.calls.includes("COMMIT"));
  assert(!fake.calls.some((sql) => /INSERT INTO recipes|INSERT INTO recipe_vector/i.test(sql)));
  assert(fake.wasReleased());
}

console.log("recipe candidate staging fail-closed tests passed");
};

void run();
