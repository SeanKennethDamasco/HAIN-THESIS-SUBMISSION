import assert from "node:assert/strict";
import { MistralGenerationError } from "./mistralMetadataGenerator";
import { MISTRAL_AGENTS_URL, normalizeRecipeWithMistralAgent, RecipeNormalizationInput } from "./mistralRecipeNormalizer";

// Mirrors the TheMealDB import that rendered as "Rice Flour Pancakes / g / 100".
const recipe: RecipeNormalizationInput = {
  title: "Vietnamese veg parcels",
  ingredients: [
    { name: "Rice Flour Pancakes", amount: "100", unit: "g", preparation: null },
    { name: "Chicken Breast", amount: "1", unit: null, preparation: null },
    { name: "Carrots", amount: "1", unit: "sliced", preparation: null },
    { name: "Lettuce", amount: null, unit: "To serve", preparation: null },
    { name: "Fish Sauce", amount: "4", unit: "tablespoons", preparation: null },
  ],
  instructions: ["Soak the rice fl our pancakes according to pack instructions.", "Lay a rice pancake on a board and roll."],
  cooking_time: null, servings: null, substitutions: [],
  cuisine: "Vietnamese", region: null, dietary_tags: ["Vegetarian"], meal_type: [], course_type: [], food_category: [], allergens: [],
};
const completion = (content: string, status = 200) => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status, headers: { "Content-Type": "application/json" } });
const agentOutput = {
  ingredients: [
    { name: "rice flour pancakes", quantity: 100, unit: "g", preparation: null },
    { name: "chicken breast", quantity: 1, unit: null, preparation: null },
    { name: "carrot", quantity: 1, unit: null, preparation: "sliced" },
    { name: "lettuce", quantity: null, unit: null, preparation: "to serve" },
    { name: "fish sauce", quantity: 4, unit: "tbsp", preparation: null },
  ],
  instructions: ["Soak the rice flour pancakes according to the pack instructions.", "Lay a pancake on a board and roll it up tightly."],
  cooking_time_minutes: 30,
  servings: 4,
  substitutions: [{ name: "fish sauce", substitutions: ["soy sauce"] }],
  metadata: { dietary_tags: ["Vegetarian"], meal_type: ["Lunch", "Brunchy"], course_type: ["Appetizer"], food_category: ["Protein"], allergens: ["fish"], region: "Ilocos Region" },
  metadata_evidence: {
    meal_type: { reasoning: "Light rolls suit lunch.", evidence: [] },
    course_type: { reasoning: "Served as a starter.", evidence: ["To serve"] },
    allergens: { reasoning: "Fish sauce contains fish.", evidence: ["Fish Sauce"] },
  },
  changes: ["Moved preparation words out of unit."],
  warnings: [],
};

const run = async () => {
  const previousFlag = process.env.METADATA_AI_ENABLED;
  process.env.METADATA_AI_ENABLED = "false";
  await assert.rejects(() => normalizeRecipeWithMistralAgent(recipe, { apiKey: "k", agentId: "ag_test", fetchImpl: (async () => { throw new Error("no fetch"); }) as unknown as typeof fetch }),
    (error: unknown) => error instanceof MistralGenerationError && error.kind === "disabled");
  process.env.METADATA_AI_ENABLED = "true";
  await assert.rejects(() => normalizeRecipeWithMistralAgent(recipe, { apiKey: "k", agentId: " " }),
    (error: unknown) => error instanceof MistralGenerationError && error.kind === "not_configured");

  let request: { url: string; init: RequestInit } | undefined;
  const fetchMock = (async (input: RequestInfo | URL, init?: RequestInit) => {
    request = { url: String(input), init: init! };
    return completion("```json\n" + JSON.stringify(agentOutput) + "\n```");
  }) as typeof fetch;
  const result = await normalizeRecipeWithMistralAgent(recipe, { apiKey: "mock-key", agentId: "ag_test", fetchImpl: fetchMock });
  assert.equal(request?.url, MISTRAL_AGENTS_URL);
  const sent = JSON.parse(String(request?.init.body));
  assert.equal(sent.agent_id, "ag_test");
  assert.deepEqual(sent.response_format, { type: "json_object" });
  const userPrompt = JSON.parse(sent.messages[0].content);
  assert.equal(userPrompt.task, "normalize_recipe");
  assert.deepEqual(userPrompt.missing_metadata_fields, ["meal_type", "course_type", "food_category", "region", "allergens"]);
  assert.equal(userPrompt.fill_cooking_time, true);

  assert.deepEqual(result.proposed.ingredients[2], { name: "carrot", quantity: 1, unit: null, preparation: "sliced" });
  assert.equal(result.proposed.instructions[0], "Soak the rice flour pancakes according to the pack instructions.");
  assert.equal(result.proposed.cooking_time, "30", "text column stores minutes as a string");
  assert.equal(result.proposed.servings, "4");
  assert.deepEqual(result.metadata.dietary_tags, [], "a contradicted existing Vegetarian tag is corrected");
  assert.match(result.metadataEvidence.dietary_tags.reasoning, /chicken breast/);
  assert.deepEqual(result.metadata.meal_type, ["Lunch"], "values outside the taxonomy are dropped");
  assert.deepEqual(result.metadata.allergens, ["fish"]);
  assert.equal(result.metadata.region, "Ilocos Region");
  assert.ok(result.warnings.some((warning) => warning.includes("Brunchy")));
  assert.ok(result.warnings.some((warning) => warning.includes('"Vegetarian" conflicts with the ingredients')), "existing dietary conflicts are surfaced");

  const meatFree = { ...recipe, ingredients: (recipe.ingredients as Array<{ name: string }>).filter((item) => !/chicken|fish/i.test(item.name)), dietary_tags: ["Vegetarian"] };
  const meatFreeOutput = { ...agentOutput, ingredients: agentOutput.ingredients.filter((item) => !/chicken|fish/.test(item.name)), metadata: { dietary_tags: ["Vegan"], course_type: ["Appetizer"] } };
  const meatFreeResult = await normalizeRecipeWithMistralAgent(meatFree, { apiKey: "k", agentId: "ag", fetchImpl: (async () => completion(JSON.stringify(meatFreeOutput))) as unknown as typeof fetch });
  assert.equal("dietary_tags" in meatFreeResult.metadata, false, "non-conflicting existing metadata is never overwritten");
  assert.ok(meatFreeResult.warnings.some((warning) => warning.includes("left these blank fields empty: meal type, food category")), "skipped required fields are reported");
  assert.equal(result.metadataEvidence.region.reasoning, "Culinary inference by the AI agent; no evidence was returned.");

  const keepExisting = await normalizeRecipeWithMistralAgent({ ...recipe, cooking_time: "15", servings: "2" }, { apiKey: "k", agentId: "ag", fetchImpl: (async () => completion(JSON.stringify(agentOutput))) as unknown as typeof fetch });
  assert.equal(keepExisting.proposed.cooking_time, "15");
  assert.equal(keepExisting.proposed.servings, "2");

  const vegRecipe = { ...recipe, dietary_tags: [] };
  const vegResult = await normalizeRecipeWithMistralAgent(vegRecipe, { apiKey: "k", agentId: "ag", fetchImpl: (async () => completion(JSON.stringify(agentOutput))) as unknown as typeof fetch });
  assert.equal("dietary_tags" in vegResult.metadata, false, "Vegetarian is dropped when chicken is present");

  const dropped = await normalizeRecipeWithMistralAgent(recipe, { apiKey: "k", agentId: "ag", fetchImpl: (async () => completion(JSON.stringify({ ...agentOutput, ingredients: agentOutput.ingredients.slice(0, 2).concat({ name: "peanuts", quantity: 1, unit: null, preparation: null }) }))) as unknown as typeof fetch });
  assert.ok(dropped.warnings.some((warning) => warning.includes("Possibly dropped") && warning.includes("Lettuce")));
  assert.ok(dropped.warnings.some((warning) => warning.includes("not found in the original") && warning.includes("peanuts")));

  const invalidCases = [
    JSON.stringify({ ...agentOutput, ingredients: [] }),
    JSON.stringify({ ...agentOutput, instructions: [] }),
    JSON.stringify({ ...agentOutput, ingredients: [{ quantity: 1 }] }),
    "not json",
  ];
  for (const content of invalidCases) {
    await assert.rejects(() => normalizeRecipeWithMistralAgent(recipe, { apiKey: "k", agentId: "ag", fetchImpl: (async () => completion(content)) as unknown as typeof fetch }),
      (error: unknown) => error instanceof MistralGenerationError && error.kind === "invalid_response");
  }
  await assert.rejects(() => normalizeRecipeWithMistralAgent(recipe, { apiKey: "k", agentId: "ag", fetchImpl: (async () => completion("", 429)) as unknown as typeof fetch }),
    (error: unknown) => error instanceof MistralGenerationError && error.kind === "rate_limited");

  if (previousFlag === undefined) delete process.env.METADATA_AI_ENABLED;
  else process.env.METADATA_AI_ENABLED = previousFlag;
  console.log("Mistral recipe normalizer tests passed.");
};

run().catch((error) => { console.error(error); process.exitCode = 1; });
