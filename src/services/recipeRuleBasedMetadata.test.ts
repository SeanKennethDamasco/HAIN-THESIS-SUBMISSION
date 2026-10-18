import assert from "node:assert/strict";
import { createRecipeMissingMetadataSuggestion } from "./recipeMetadataSuggestions";
import { extractRecipeIngredientNames, normalizeRecipeIngredientName, suggestRecipeMetadataFromRules } from "./recipeRuleBasedMetadata";

const run = async () => {
  assert.equal(normalizeRecipeIngredientName("Bawang"), "garlic");
  assert.equal(normalizeRecipeIngredientName("2 cups bawang"), "2 cups garlic");
  assert.equal(normalizeRecipeIngredientName("sibuyas pula"), "red onion");
  assert.equal(normalizeRecipeIngredientName("Kintsay"), "celery");
  assert.deepEqual(extractRecipeIngredientNames([{ name: "hipon", amount: "1 cup" }, { ingredient: "gatas" }]), ["hipon", "gatas"]);

  const filipino = suggestRecipeMetadataFromRules({
    title: "Ilocano Filipino pinakbet",
    ingredients: ["kalabasa", "talong", "sitaw", "patis", "hipon", "mani", "kintsay"],
    instructions: ["Serve for dinner."],
    cuisine: null, region: null, dietary_tags: [], meal_type: [], food_category: [], allergens: [],
  });
  assert.deepEqual(filipino.suggestions.allergens, ["fish", "shellfish", "peanuts", "celery"]);
  assert.deepEqual(filipino.suggestions.food_category, ["Seafood", "Nuts", "Legumes", "Vegetable", "Condiment"]);
  assert.deepEqual(filipino.suggestions.meal_type, ["Dinner"]);
  assert.equal(filipino.suggestions.cuisine, "Filipino");
  assert.equal(filipino.suggestions.region, "Ilocos Region");
  assert.ok(filipino.evidence.allergens.evidence.some((item) => item.includes("patis")));
  assert.ok(filipino.evidence.allergens.evidence.every((item) => item.includes("→ possible") || item.includes("possible")));

  const allEleven = suggestRecipeMetadataFromRules({ ingredients: [
    "gatas", "itlog", "bangus", "hipon", "kasuy", "mani", "harina", "tokwa", "linga", "mustasa", "kintsay",
  ], allergens: [] });
  assert.deepEqual(allEleven.suggestions.allergens, ["milk", "egg", "fish", "shellfish", "tree nuts", "peanuts", "wheat", "soybean", "sesame", "mustard", "celery"]);

  const explicitDietClaim = suggestRecipeMetadataFromRules({
    title: "Gluten-free merienda", ingredients: ["rice", "water", "salt"], dietary_tags: null, meal_type: null,
  });
  assert.deepEqual(explicitDietClaim.suggestions.dietary_tags, ["Gluten-Free"], "explicit text is evidence; ingredient absence is not");
  assert.deepEqual(explicitDietClaim.suggestions.meal_type, ["Snack"]);
  const unsafeAbsenceClaim = suggestRecipeMetadataFromRules({
    title: "Plain rice", ingredients: ["rice", "water"], instructions: ["Boil and serve"],
  });
  assert.equal("dietary_tags" in unsafeAbsenceClaim.suggestions, false);
  assert.equal("allergens" in unsafeAbsenceClaim.suggestions, false);
  const labeledFreeIngredients = suggestRecipeMetadataFromRules({
    ingredients: ["dairy-free cheese", "gluten-free bread", "soy-free dressing"], allergens: null,
  });
  assert.equal("allergens" in labeledFreeIngredients.suggestions, false, "explicit free-from ingredient labels do not become positive allergen warnings");

  const alreadyFilled = suggestRecipeMetadataFromRules({
    title: "Filipino Ilocano breakfast", ingredients: ["rice", "egg"],
    cuisine: "Japanese", region: "Tokyo", meal_type: ["Dinner"], food_category: ["Rice"],
    dietary_tags: ["Vegan"], allergens: ["milk"],
  });
  assert.deepEqual(alreadyFilled.suggestions, {}, "existing nonempty metadata is preserved");

  const ambiguous = suggestRecipeMetadataFromRules({
    title: "Home-cooked dish", ingredients: ["water", "neutral oil"], instructions: ["Cook until ready."],
  });
  assert.deepEqual(ambiguous.suggestions, {}, "ambiguous recipes produce no speculative metadata");

  const calls: Array<{ sql: string; values: unknown[] }> = [];
  const client = { query: async (sql: string, values: unknown[] = []) => {
    calls.push({ sql, values });
    if (sql.includes("FROM recipe_metadata_suggestions")) return { rows: [] };
    if (sql.startsWith("SELECT")) return { rows: [{ allergens: null }] };
    if (sql.includes("INSERT INTO recipe_metadata_suggestions")) return { rows: [{ suggestion_id: "s-rule" }] };
    return { rows: [] };
  } } as any;
  const stored = await createRecipeMissingMetadataSuggestion(client, "r1", null, "rule_based", { allergens: ["fish"] }, {
    allergens: { reasoning: "Possible warning from ingredient match.", evidence: ["patis → possible fish allergen"] },
  });
  assert.equal(stored.kind, "created");
  assert.equal(calls.some(({ sql }) => sql.startsWith("UPDATE recipes")), false, "rule suggestions never update recipe or allergen status");
  assert.equal(calls.find(({ sql }) => sql.includes("INSERT INTO recipe_metadata_suggestions"))?.values[5], "rule_based");
  assert.equal(calls.find(({ sql }) => sql.includes("INSERT INTO recipe_metadata_suggestions"))?.values[1], null, "system suggestions do not fabricate an admin identity");

  const duplicateCalls: string[] = [];
  const duplicateClient = { query: async (sql: string) => {
    duplicateCalls.push(sql);
    if (sql.includes("FROM recipe_metadata_suggestions")) return { rows: [{ suggestion_id: "existing", status: "pending" }] };
    return { rows: [{ allergens: [] }] };
  } } as any;
  const duplicate = await createRecipeMissingMetadataSuggestion(duplicateClient, "r1", 12, "rule_based", { allergens: ["fish"] }, {
    allergens: { reasoning: "test", evidence: ["patis"] },
  });
  assert.equal(duplicate.kind, "already_pending");
  assert.match(duplicateCalls[0], /FOR UPDATE/, "recipe row is locked before the pending-suggestion check");
  assert.ok(duplicateCalls.findIndex((sql) => sql.includes("FROM recipe_metadata_suggestions")) > 0);
  assert.equal(duplicateCalls.some((sql) => sql.includes("INSERT INTO recipe_metadata_suggestions")), false);

  let recipeLockOwner: number | null = null;
  const lockWaiters: Array<() => void> = [];
  let pendingRuleSuggestion: Record<string, unknown> | null = null;
  let insertCount = 0;
  let signalFirstLock: (() => void) | null = null;
  const firstLock = new Promise<void>((resolve) => { signalFirstLock = resolve; });
  const concurrentClient = (id: number) => ({ query: async (sql: string, values: unknown[] = []) => {
    if (sql === "BEGIN") return { rows: [] };
    if (sql === "COMMIT" || sql === "ROLLBACK") {
      if (recipeLockOwner === id) {
        recipeLockOwner = null;
        lockWaiters.shift()?.();
      }
      return { rows: [] };
    }
    if (sql.startsWith("SELECT") && sql.includes("FROM recipes") && sql.includes("FOR UPDATE")) {
      while (recipeLockOwner !== null && recipeLockOwner !== id) await new Promise<void>((resolve) => lockWaiters.push(resolve));
      recipeLockOwner = id;
      if (id === 1) signalFirstLock?.();
      return { rows: [{ allergens: [] }] };
    }
    if (sql.includes("FROM recipe_metadata_suggestions")) return { rows: pendingRuleSuggestion ? [pendingRuleSuggestion] : [] };
    if (sql.includes("INSERT INTO recipe_metadata_suggestions")) {
      insertCount += 1;
      pendingRuleSuggestion = { suggestion_id: "concurrent-pending", status: "pending", suggestions: JSON.parse(String(values[2])) };
      return { rows: [pendingRuleSuggestion] };
    }
    return { rows: [] };
  } });
  const concurrentGeneration = async (id: number, actorId: number | null) => {
    const executor = concurrentClient(id);
    await executor.query("BEGIN");
    const result = await createRecipeMissingMetadataSuggestion(executor as any, "r-concurrent", actorId, "rule_based", { allergens: ["fish"] }, {
      allergens: { reasoning: "Explicit ingredient match.", evidence: ["patis"] },
    });
    await executor.query("COMMIT");
    return result;
  };
  const firstGeneration = concurrentGeneration(1, null);
  await firstLock;
  const secondGeneration = concurrentGeneration(2, 23);
  const concurrentResults = await Promise.all([firstGeneration, secondGeneration]);
  assert.deepEqual(concurrentResults.map((result) => result.kind), ["created", "already_pending"]);
  assert.equal(insertCount, 1, "concurrent manual and automatic rule generation creates only one pending suggestion");

  console.log("Rule-based recipe metadata tests passed.");
};
run().catch((error) => { console.error(error); process.exitCode = 1; });
