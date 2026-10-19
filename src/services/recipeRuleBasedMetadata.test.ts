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
  const sourceBackedFilipino = suggestRecipeMetadataFromRules({
    title: "Sinigang na baboy",
    ingredients: ["pork", "tamarind", "water"],
    instructions: ["Simmer until tender."],
    sourceCategory: "Dinner",
    sourceTags: ["Filipino", "Bicolano"],
    cuisine: null,
    region: null,
    meal_type: [],
  });
  assert.equal(sourceBackedFilipino.suggestions.cuisine, "Filipino", "a named Filipino dish is supported by title evidence");
  assert.equal(sourceBackedFilipino.suggestions.region, "Bicol Region", "a regional source tag supports a controlled region value");
  assert.deepEqual(sourceBackedFilipino.suggestions.meal_type, ["Dinner"], "source categories can support a meal type");
  assert.ok(sourceBackedFilipino.evidence.cuisine.evidence.includes("Sinigang na baboy"));
  assert.ok(sourceBackedFilipino.evidence.region.evidence.includes("Bicolano"));

  const FilipinoSoup = suggestRecipeMetadataFromRules({
    title: "Sinigang na baboy", ingredients: ["pork", "tamarind", "water"], cuisine: null, course_type: [],
  });
  assert.deepEqual(FilipinoSoup.suggestions.course_type, ["Soup"]);
  assert.ok(FilipinoSoup.evidence.course_type.evidence.includes("Sinigang na baboy"));
  const FilipinoMain = suggestRecipeMetadataFromRules({ title: "Chicken adobo", ingredients: ["chicken", "soy sauce"], course_type: null });
  assert.deepEqual(FilipinoMain.suggestions.course_type, ["Main Course"]);
  const unsupportedCategory = suggestRecipeMetadataFromRules({ title: "Chicken stew", sourceCategory: "Chicken", course_type: [] });
  assert.equal("course_type" in unsupportedCategory.suggestions, false, "protein categories do not imply Main Course");
  const conflictingCourseEvidence = suggestRecipeMetadataFromRules({ title: "Dessert soup", course_type: [] });
  assert.equal("course_type" in conflictingCourseEvidence.suggestions, false, "conflicting course evidence is left for review");
  const explicitSourceCourse = suggestRecipeMetadataFromRules({ title: "Rice dish", sourceCategory: "Dessert", course_type: null });
  assert.deepEqual(explicitSourceCourse.suggestions.course_type, ["Dessert"]);

  const explicitAllDay = suggestRecipeMetadataFromRules({
    title: "Lugaw", ingredients: ["rice", "ginger"], sourceTags: ["All Day"], meal_type: null,
  });
  assert.deepEqual(explicitAllDay.suggestions.meal_type, ["All Day"]);
  assert.deepEqual(explicitAllDay.evidence.meal_type.evidence, ["All Day"]);

  const ingredientMealType = suggestRecipeMetadataFromRules({
    title: "Sausage skillet", ingredients: ["breakfast sausage", "potato"], meal_type: [],
  });
  assert.deepEqual(ingredientMealType.suggestions.meal_type, ["Breakfast"]);

  const ambiguousMealType = suggestRecipeMetadataFromRules({
    title: "Breakfast for dinner", ingredients: ["egg", "rice"], meal_type: [],
  });
  assert.equal("meal_type" in ambiguousMealType.suggestions, false, "conflicting meal occasions are not guessed");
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
  const sourceDietaryClaim = suggestRecipeMetadataFromRules({
    title: "Vegetable rice bowl",
    ingredients: ["rice", "vegetables"],
    sourceTags: ["Vegan"],
    dietary_tags: [],
  });
  assert.deepEqual(sourceDietaryClaim.suggestions.dietary_tags, ["Vegan"], "an explicit source tag supports a pending suggestion");
  assert.deepEqual(sourceDietaryClaim.evidence.dietary_tags.evidence, ["Vegan"]);
  const unsafeAbsenceClaim = suggestRecipeMetadataFromRules({
    title: "Plain rice", ingredients: ["rice", "water"], instructions: ["Boil and serve"],
  });
  assert.equal("dietary_tags" in unsafeAbsenceClaim.suggestions, false);
  assert.equal("allergens" in unsafeAbsenceClaim.suggestions, false);
  const negatedDietClaim = suggestRecipeMetadataFromRules({
    title: "This recipe is not gluten-free",
    ingredients: ["rice", "water"],
    dietary_tags: [],
  });
  assert.equal("dietary_tags" in negatedDietClaim.suggestions, false, "negated safety claims are not suggested");
  const negatedVeganClaim = suggestRecipeMetadataFromRules({ title: "Not vegan rice bowl", ingredients: ["rice"], dietary_tags: [] });
  assert.equal("dietary_tags" in negatedVeganClaim.suggestions, false, "negative vegan claims are not converted to positive tags");
  const reviewedEmptyAllergens = suggestRecipeMetadataFromRules({
    title: "Shrimp rice", ingredients: ["shrimp", "rice"], allergens: [], allergen_status: "reviewed",
  });
  assert.equal("allergens" in reviewedEmptyAllergens.suggestions, false, "reviewed allergen information is not reopened by empty declarations");
  const productClaimIsNotRecipeClaim = suggestRecipeMetadataFromRules({
    title: "Cheese sandwich", ingredients: ["vegan cheese", "bread"], dietary_tags: [],
  });
  assert.equal("dietary_tags" in productClaimIsNotRecipeClaim.suggestions, false, "a single ingredient label does not classify the whole recipe");

  const separatedAreaAndRegion = suggestRecipeMetadataFromRules({
    title: "Simple rice bowl",
    ingredients: ["rice", "water"],
    sourceArea: "Japanese",
    cuisine: null,
    region: null,
  });
  assert.equal(separatedAreaAndRegion.suggestions.cuisine, "Japanese", "source area may support cuisine from its controlled vocabulary");
  assert.equal("region" in separatedAreaAndRegion.suggestions, false, "country or cuisine area is not copied into region");
  const unsupportedArea = suggestRecipeMetadataFromRules({
    title: "Plain rice", ingredients: ["rice"], sourceArea: "East Asia", cuisine: null, region: null,
  });
  assert.equal("cuisine" in unsupportedArea.suggestions, false, "unmapped source areas do not produce a cuisine suggestion");
  const ambiguousAreaAndText = suggestRecipeMetadataFromRules({
    title: "Filipino Japanese noodle bowl", sourceArea: "Japanese", cuisine: null,
  });
  assert.equal("cuisine" in ambiguousAreaAndText.suggestions, false, "conflicting source and recipe-text cuisine evidence is not guessed");
  const ambiguousCuisine = suggestRecipeMetadataFromRules({
    title: "French toast", ingredients: ["bread", "egg", "milk"], cuisine: null,
  });
  assert.equal("cuisine" in ambiguousCuisine.suggestions, false, "a dish name containing a cuisine adjective is not enough by itself");
  const labeledFreeIngredients = suggestRecipeMetadataFromRules({
    ingredients: ["dairy-free cheese", "gluten-free bread", "soy-free dressing"], allergens: null,
  });
  assert.equal("allergens" in labeledFreeIngredients.suggestions, false, "explicit free-from ingredient labels do not become positive allergen warnings");

  const alreadyFilled = suggestRecipeMetadataFromRules({
    title: "Filipino Ilocano breakfast", ingredients: ["rice", "egg"],
    cuisine: "Japanese", region: "Tokyo", meal_type: ["Dinner"], food_category: ["Rice"],
    dietary_tags: ["Vegan"], allergens: ["milk"], course_type: ["Main Course"],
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

  const pendingFieldInsert: Array<{ sql: string; values: unknown[] }> = [];
  const partialPendingClient = { query: async (sql: string, values: unknown[] = []) => {
    pendingFieldInsert.push({ sql, values });
    if (sql.startsWith('SELECT "allergens", "dietary_tags"')) return { rows: [{ allergens: [], dietary_tags: [] }] };
    if (sql.startsWith('SELECT "dietary_tags"')) return { rows: [{ dietary_tags: [] }] };
    if (sql.includes("FROM recipe_metadata_suggestions")) return { rows: [{ suggestion_id: "pending-allergen", suggestions: { allergens: ["fish"] } }] };
    if (sql.includes("INSERT INTO recipe_metadata_suggestions")) return { rows: [{ suggestion_id: "partial" }] };
    return { rows: [] };
  } } as any;
  const partial = await createRecipeMissingMetadataSuggestion(partialPendingClient, "r-partial", null, "rule_based", {
    allergens: ["fish"], dietary_tags: ["Vegan"],
  }, {
    allergens: { reasoning: "ingredient match", evidence: ["fish"] },
    dietary_tags: { reasoning: "explicit label", evidence: ["Vegan"] },
  });
  assert.equal(partial.kind, "created", "a pending suggestion for one field does not block other missing fields");
  const partialInsert = pendingFieldInsert.find(({ sql }) => sql.includes("INSERT INTO recipe_metadata_suggestions"));
  assert.deepEqual(JSON.parse(String(partialInsert?.values[2])), { dietary_tags: ["Vegan"] });

  const duplicateCalls: string[] = [];
  const duplicateClient = { query: async (sql: string) => {
    duplicateCalls.push(sql);
    if (sql.includes("FROM recipe_metadata_suggestions")) return { rows: [{ suggestion_id: "existing", status: "pending", suggestions: { allergens: ["fish"] } }] };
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
