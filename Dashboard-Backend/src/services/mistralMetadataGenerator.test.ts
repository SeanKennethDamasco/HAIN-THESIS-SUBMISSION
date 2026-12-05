import assert from "node:assert/strict";
import { generateRecipeMetadataSuggestions, isMetadataAiEnabled, MistralGenerationError, RecipeMetadataInput } from "./mistralMetadataGenerator";

const recipe: RecipeMetadataInput = {
  title: "Sinigang", ingredients: ["pork", "tamarind", "water", "fish sauce"], instructions: ["Boil until tender"],
  cuisine: "Filipino", region: null, dietary_tags: [], meal_type: null, food_category: null, allergens: null,
};
const completion = (content: string, status = 200) => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status, headers: { "Content-Type": "application/json" } });

const run = async () => {
  const previousFlag = process.env.METADATA_AI_ENABLED;
  let disabledFetchCalls = 0;
  const neverFetch = (async () => { disabledFetchCalls += 1; throw new Error("fetch should not run when disabled"); }) as unknown as typeof fetch;
  delete process.env.METADATA_AI_ENABLED;
  assert.equal(process.env.METADATA_AI_ENABLED, undefined, "unset flag uses the safe disabled default");
  assert.equal(isMetadataAiEnabled(), false);
  await assert.rejects(() => generateRecipeMetadataSuggestions(recipe, { apiKey: "mock-key", fetchImpl: neverFetch }),
    (error: unknown) => error instanceof MistralGenerationError && error.kind === "disabled");
  process.env.METADATA_AI_ENABLED = "false";
  await assert.rejects(() => generateRecipeMetadataSuggestions(recipe, { apiKey: "mock-key", fetchImpl: neverFetch }),
    (error: unknown) => error instanceof MistralGenerationError && error.kind === "disabled");
  assert.equal(disabledFetchCalls, 0, "disabled generation must make zero Mistral fetch calls");
  process.env.METADATA_AI_ENABLED = "true";
  let request: { url: string; init: RequestInit } | undefined;
  const fetchMock = (async (input: RequestInfo | URL, init?: RequestInit) => {
    request = { url: String(input), init: init! };
    return completion(JSON.stringify({
      suggestions: { region: "Ilocos Region", meal_type: ["Dinner"], food_category: ["Protein"], allergens: ["fish"] },
      evidence: {
        region: { reasoning: "Regional style likely based on dish name.", evidence: ["Sinigang"] },
        meal_type: { reasoning: "This is commonly served as a main evening dish.", evidence: ["Sinigang"] },
        food_category: { reasoning: "Pork is a protein ingredient.", evidence: ["pork"] },
        allergens: { reasoning: "Fish is a possible warning from ingredients.", evidence: ["fish sauce"] },
      },
    }));
  }) as typeof fetch;
  const result = await generateRecipeMetadataSuggestions(recipe, { apiKey: "mock-key", model: "test-model", fetchImpl: fetchMock });
  assert.equal(request?.url, "https://api.mistral.ai/v1/chat/completions");
  assert.equal((request?.init.headers as Record<string, string>).Authorization, "Bearer mock-key");
  const sent = JSON.parse(String(request?.init.body));
  assert.equal(sent.model, "test-model");
  assert.deepEqual(sent.response_format, { type: "json_object" });
  const userPrompt = JSON.parse(sent.messages[1].content);
  assert.deepEqual(userPrompt.fields_to_suggest, ["dietary_tags", "meal_type", "food_category", "region", "allergens"]);
  assert.equal("cuisine" in result.suggestions, false, "nonempty metadata is excluded from the AI output");
  assert.equal(result.evidence.allergens.evidence[0], "fish sauce");

  const invalidFetch = (async () => completion(JSON.stringify({ suggestions: { allergens: ["pollen"] }, evidence: {} }))) as unknown as typeof fetch;
  await assert.rejects(() => generateRecipeMetadataSuggestions(recipe, { apiKey: "mock-key", fetchImpl: invalidFetch }),
    (error: unknown) => error instanceof MistralGenerationError && error.kind === "invalid_response");
  const rateLimitedFetch = (async () => completion("", 429)) as unknown as typeof fetch;
  await assert.rejects(() => generateRecipeMetadataSuggestions(recipe, { apiKey: "mock-key", fetchImpl: rateLimitedFetch }),
    (error: unknown) => error instanceof MistralGenerationError && error.kind === "rate_limited");
  const upstreamFailureFetch = (async () => completion("", 500)) as unknown as typeof fetch;
  await assert.rejects(() => generateRecipeMetadataSuggestions(recipe, { apiKey: "mock-key", fetchImpl: upstreamFailureFetch }),
    (error: unknown) => error instanceof MistralGenerationError && error.kind === "upstream");
  const emptyAllergenFetch = (async () => completion(JSON.stringify({ suggestions: { allergens: [] }, evidence: { allergens: { reasoning: "None found", evidence: [] } } }))) as unknown as typeof fetch;
  await assert.rejects(() => generateRecipeMetadataSuggestions(recipe, { apiKey: "mock-key", fetchImpl: emptyAllergenFetch }),
    (error: unknown) => error instanceof MistralGenerationError && error.kind === "invalid_response");
  const timeoutFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(Object.assign(new Error(), { name: "AbortError" })));
  })) as unknown as typeof fetch;
  await assert.rejects(() => generateRecipeMetadataSuggestions(recipe, { apiKey: "mock-key", timeoutMs: 1000, fetchImpl: timeoutFetch }),
    (error: unknown) => error instanceof MistralGenerationError && error.kind === "timeout");
  await assert.rejects(() => generateRecipeMetadataSuggestions(recipe, { apiKey: "", fetchImpl: fetchMock }),
    (error: unknown) => error instanceof MistralGenerationError && error.kind === "not_configured");
  if (previousFlag === undefined) delete process.env.METADATA_AI_ENABLED;
  else process.env.METADATA_AI_ENABLED = previousFlag;
  console.log("Mistral metadata generator tests passed.");
};
run().catch((error) => { console.error(error); process.exitCode = 1; });
