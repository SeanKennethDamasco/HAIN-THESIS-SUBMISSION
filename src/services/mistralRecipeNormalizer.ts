import {
  CANONICAL_ALLERGENS, RECIPE_COURSE_TYPES, RECIPE_CUISINES, RECIPE_FOOD_CATEGORIES, RECIPE_MEAL_TYPES,
  RECIPE_REGIONS, RECOMMENDATION_DIETARY_TAGS,
} from "./recipeMetadataTaxonomy";
import { isMetadataAiEnabled, MistralFetch, MistralGenerationError } from "./mistralMetadataGenerator";
import { MetadataSuggestion, MetadataSuggestionEvidence, validateMetadataSuggestion } from "./recipeMetadataSuggestions";
import { extractRecipeIngredientNames, normalizeRecipeIngredientName } from "./recipeRuleBasedMetadata";

export const MISTRAL_AGENTS_URL = "https://api.mistral.ai/v1/agents/completions";

export interface RecipeNormalizationInput {
  title: string;
  ingredients: unknown;
  instructions: unknown;
  cooking_time: unknown;
  servings: unknown;
  substitutions: unknown;
  cuisine: unknown;
  region: unknown;
  dietary_tags: unknown;
  meal_type: unknown;
  course_type: unknown;
  food_category: unknown;
  allergens: unknown;
}

/** Matches the dominant shape already stored for official recipes. */
export interface NormalizedRecipeIngredient {
  name: string;
  quantity: number | string | null;
  unit: string | null;
  preparation: string | null;
}
export interface RecipeSubstitution { name: string; substitutions: string[] }

export interface ProposedRecipeContent {
  ingredients: NormalizedRecipeIngredient[];
  instructions: string[];
  cooking_time: string | null;
  servings: string | null;
  substitutions: RecipeSubstitution[];
}

export interface RecipeNormalizationResult {
  proposed: ProposedRecipeContent;
  metadata: MetadataSuggestion;
  metadataEvidence: MetadataSuggestionEvidence;
  changes: string[];
  warnings: string[];
}

const metadataFields = ["dietary_tags", "meal_type", "course_type", "food_category", "cuisine", "region", "allergens"] as const;
type MetadataField = typeof metadataFields[number];
const allowedMetadataValues: Record<MetadataField, readonly string[]> = {
  dietary_tags: RECOMMENDATION_DIETARY_TAGS,
  meal_type: RECIPE_MEAL_TYPES,
  course_type: RECIPE_COURSE_TYPES,
  food_category: RECIPE_FOOD_CATEGORIES,
  cuisine: RECIPE_CUISINES,
  region: RECIPE_REGIONS,
  allergens: CANONICAL_ALLERGENS,
};
const scalarMetadataFields = new Set<MetadataField>(["cuisine", "region"]);
// Every dish has these; region (Philippine only) and allergens/dietary tags
// (evidence only) may legitimately stay blank.
const requiredWhenMissing: MetadataField[] = ["meal_type", "course_type", "food_category", "cuisine"];

// Ingredients that contradict meat-free dietary tags. Kept short and explicit;
// the agent is the primary check and this is a server-side backstop.
const meatTerms = ["chicken", "beef", "pork", "lamb", "goat", "bacon", "ham", "sausage", "turkey", "duck", "veal", "chorizo", "prosciutto", "pancetta", "mince", "manok", "baboy", "baka", "kambing"];
const seafoodTerms = ["fish", "fish sauce", "anchovy", "shrimp", "prawn", "crab", "oyster", "mussel", "clam", "squid", "salmon", "tuna", "sardine", "patis", "bagoong"];

export const hasValue = (value: unknown) => {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "object") return Object.keys(value as object).length > 0;
  return true;
};
const serialize = (value: unknown, limit = 12000) => {
  const raw = typeof value === "string" ? value : JSON.stringify(value ?? null);
  return raw.length > limit ? `${raw.slice(0, limit)} [truncated]` : raw;
};
const cleanString = (value: unknown, max: number) => {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim();
  return text ? text.slice(0, max) : null;
};
const containsTerm = (haystack: string, term: string) =>
  new RegExp(`(^| )${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}s?( |$)`).test(haystack);

const invalid = (): never => { throw new MistralGenerationError("invalid_response"); };

const parseIngredient = (raw: unknown): NormalizedRecipeIngredient => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return invalid();
  const record = raw as Record<string, unknown>;
  const name = cleanString(record.name, 120);
  if (!name) return invalid();
  let quantity: number | string | null = null;
  if (typeof record.quantity === "number") {
    if (!Number.isFinite(record.quantity) || record.quantity < 0 || record.quantity > 10000) return invalid();
    quantity = record.quantity;
  } else if (typeof record.quantity === "string" && record.quantity.trim()) {
    quantity = record.quantity.trim().slice(0, 20);
  } else if (record.quantity !== null && record.quantity !== undefined) return invalid();
  return { name, quantity, unit: cleanString(record.unit, 30), preparation: cleanString(record.preparation, 120) };
};

const parseSubstitution = (raw: unknown): RecipeSubstitution | null => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const name = cleanString(record.name, 120);
  const options = Array.isArray(record.substitutions)
    ? record.substitutions.map((item) => cleanString(item, 120)).filter((item): item is string => !!item).slice(0, 5)
    : [];
  return name && options.length ? { name, substitutions: options } : null;
};

const parsePositiveInt = (value: unknown, max: number) => {
  const number = typeof value === "string" ? Number(value.trim()) : value;
  return typeof number === "number" && Number.isInteger(number) && number >= 1 && number <= max ? number : null;
};

const stringList = (value: unknown, maxItems: number, maxLength: number) =>
  Array.isArray(value) ? value.map((item) => cleanString(item, maxLength)).filter((item): item is string => !!item).slice(0, maxItems) : [];

/** Flags ingredients the agent dropped or invented so a reviewer sees them before approval. */
export const compareIngredientCoverage = (original: unknown, proposed: NormalizedRecipeIngredient[]) => {
  const before = extractRecipeIngredientNames(original).map((name) => ({ name, key: normalizeRecipeIngredientName(name) })).filter((item) => item.key);
  const after = proposed.map((item) => ({ name: item.name, key: normalizeRecipeIngredientName(item.name) }));
  const matches = (left: string, right: string) => left === right || containsTerm(left, right) || containsTerm(right, left);
  return {
    dropped: before.filter((item) => !after.some((candidate) => matches(item.key, candidate.key))).map((item) => item.name),
    added: after.filter((item) => !before.some((candidate) => matches(item.key, candidate.key))).map((item) => item.name),
  };
};

const dietaryConflicts = (tags: string[], ingredientNames: string[]) => {
  const keys = ingredientNames.map(normalizeRecipeIngredientName);
  const meat = keys.find((key) => meatTerms.some((term) => containsTerm(key, term)));
  const seafood = keys.find((key) => seafoodTerms.some((term) => containsTerm(key, term)));
  const conflicts: Array<{ tag: string; ingredient: string }> = [];
  for (const tag of tags) {
    if ((tag === "Vegetarian" || tag === "Vegan" || tag === "Pescatarian") && meat) conflicts.push({ tag, ingredient: meat });
    else if ((tag === "Vegetarian" || tag === "Vegan") && seafood) conflicts.push({ tag, ingredient: seafood });
  }
  return conflicts;
};

export const buildNormalizationRequest = (recipe: RecipeNormalizationInput) => {
  const missingMetadata = metadataFields.filter((field) => !hasValue(recipe[field]));
  return {
    task: "normalize_recipe",
    recipe: {
      title: recipe.title,
      ingredients: serialize(recipe.ingredients),
      instructions: serialize(recipe.instructions),
      cooking_time_minutes: hasValue(recipe.cooking_time) ? recipe.cooking_time : null,
      servings: hasValue(recipe.servings) ? recipe.servings : null,
      substitutions: hasValue(recipe.substitutions) ? recipe.substitutions : null,
      current_metadata: Object.fromEntries(metadataFields.filter((field) => hasValue(recipe[field])).map((field) => [field, recipe[field]])),
    },
    fill_cooking_time: !hasValue(recipe.cooking_time),
    fill_servings: !hasValue(recipe.servings),
    fill_substitutions: !hasValue(recipe.substitutions),
    missing_metadata_fields: missingMetadata,
    required_metadata_fields: missingMetadata.filter((field) => requiredWhenMissing.includes(field)),
    allowed_values: Object.fromEntries(missingMetadata.map((field) => [field, allowedMetadataValues[field]])),
  };
};

/** Validates the agent's JSON. Content is bounded; categorical metadata is filtered to the taxonomy. */
export const parseNormalizationResponse = (recipe: RecipeNormalizationInput, parsed: unknown): RecipeNormalizationResult => {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return invalid();
  const body = parsed as Record<string, unknown>;
  if (!Array.isArray(body.ingredients) || !body.ingredients.length || body.ingredients.length > 80) return invalid();
  const ingredients = (body.ingredients as unknown[]).map(parseIngredient);
  if (!Array.isArray(body.instructions)) return invalid();
  const instructions = stringList(body.instructions, 40, 1200).filter((step) => step.length >= 3);
  if (!instructions.length) return invalid();

  const warnings = stringList(body.warnings, 10, 300);
  const changes = stringList(body.changes, 20, 300);

  // Existing values are authoritative; the agent only fills blanks.
  const cookingTime = hasValue(recipe.cooking_time) ? String(recipe.cooking_time) : parsePositiveInt(body.cooking_time_minutes, 1440)?.toString() ?? null;
  const servings = hasValue(recipe.servings) ? String(recipe.servings) : parsePositiveInt(body.servings, 100)?.toString() ?? null;
  const substitutions = hasValue(recipe.substitutions)
    ? (recipe.substitutions as RecipeSubstitution[])
    : (Array.isArray(body.substitutions) ? body.substitutions.map(parseSubstitution).filter((item): item is RecipeSubstitution => !!item).slice(0, 10) : []);

  const coverage = compareIngredientCoverage(recipe.ingredients, ingredients);
  if (coverage.dropped.length) warnings.push(`Possibly dropped ingredients — verify before approving: ${coverage.dropped.join(", ")}.`);
  if (coverage.added.length) warnings.push(`Ingredients not found in the original — verify before approving: ${coverage.added.join(", ")}.`);

  const ingredientNames = ingredients.map((item) => item.name);
  const missing = new Set(metadataFields.filter((field) => !hasValue(recipe[field])));
  const rawMetadata = body.metadata && typeof body.metadata === "object" && !Array.isArray(body.metadata) ? body.metadata as Record<string, unknown> : {};
  const rawEvidence = body.metadata_evidence && typeof body.metadata_evidence === "object" && !Array.isArray(body.metadata_evidence) ? body.metadata_evidence as Record<string, any> : {};
  const candidate: Record<string, string | string[]> = {};

  // A filled-in but contradicted tag (e.g. "Vegetarian" with pork) is the one
  // existing value the server corrects, by removing only the conflicting tags.
  const existingTags = Array.isArray(recipe.dietary_tags) ? recipe.dietary_tags.filter((tag): tag is string => typeof tag === "string") : [];
  const existingConflicts = dietaryConflicts(existingTags, ingredientNames);
  if (existingConflicts.length) {
    const conflicting = new Set(existingConflicts.map((conflict) => conflict.tag));
    candidate.dietary_tags = existingTags.filter((tag) => !conflicting.has(tag));
    rawEvidence.dietary_tags = {
      reasoning: `Removes ${[...conflicting].join(", ")} because the recipe contains ${[...new Set(existingConflicts.map((conflict) => conflict.ingredient))].join(", ")}.`,
      evidence: [...new Set(existingConflicts.map((conflict) => conflict.ingredient))],
    };
    warnings.push(`Existing dietary tag ${[...conflicting].map((tag) => `"${tag}"`).join(", ")} conflicts with the ingredients and will be removed on approval.`);
  }
  for (const field of metadataFields) {
    if (!missing.has(field) || !(field in rawMetadata)) continue;
    const allowed = allowedMetadataValues[field];
    const values = (Array.isArray(rawMetadata[field]) ? rawMetadata[field] as unknown[] : [rawMetadata[field]])
      .filter((item): item is string => typeof item === "string").map((item) => item.trim());
    const kept = [...new Set(values.filter((item) => allowed.includes(item)))];
    const rejected = values.filter((item) => item && !allowed.includes(item));
    if (rejected.length) warnings.push(`Dropped ${field.replace(/_/g, " ")} values outside the taxonomy: ${rejected.join(", ")}.`);
    if (field === "dietary_tags") {
      for (const conflict of dietaryConflicts(kept, ingredientNames)) {
        kept.splice(kept.indexOf(conflict.tag), 1);
        warnings.push(`Dropped suggested dietary tag "${conflict.tag}" because the recipe contains "${conflict.ingredient}".`);
      }
    }
    const evidence = rawEvidence[field];
    const hasEvidence = evidence && typeof evidence.reasoning === "string" && evidence.reasoning.trim();
    if (!kept.length || (field === "allergens" && !hasEvidence)) continue;
    candidate[field] = scalarMetadataFields.has(field) ? kept[0] : kept;
  }

  let metadata: MetadataSuggestion = {};
  if (Object.keys(candidate).length) {
    try { metadata = validateMetadataSuggestion(candidate); } catch { return invalid(); }
  }
  const skipped = requiredWhenMissing.filter((field) => missing.has(field) && !(field in metadata));
  if (skipped.length) warnings.push(`The AI agent left these blank fields empty: ${skipped.map((field) => field.replace(/_/g, " ")).join(", ")}. Generate again or fill them manually.`);
  const metadataEvidence: MetadataSuggestionEvidence = {};
  for (const field of Object.keys(metadata)) {
    const item = rawEvidence[field];
    metadataEvidence[field] = {
      reasoning: typeof item?.reasoning === "string" && item.reasoning.trim() ? item.reasoning.trim().slice(0, 1000) : "Culinary inference by the AI agent; no evidence was returned.",
      evidence: Array.isArray(item?.evidence) ? item.evidence.filter((quote: unknown) => typeof quote === "string").slice(0, 5).map((quote: string) => quote.trim().slice(0, 500)) : [],
    };
  }

  return {
    proposed: { ingredients, instructions, cooking_time: cookingTime, servings, substitutions },
    metadata,
    metadataEvidence,
    changes,
    warnings,
  };
};

export const normalizeRecipeWithMistralAgent = async (
  recipe: RecipeNormalizationInput,
  options: { apiKey?: string; agentId?: string; timeoutMs?: number; fetchImpl?: MistralFetch } = {},
): Promise<RecipeNormalizationResult> => {
  if (!isMetadataAiEnabled()) throw new MistralGenerationError("disabled");
  const apiKey = options.apiKey ?? process.env.MISTRAL_API_KEY;
  const agentId = options.agentId ?? process.env.MISTRAL_NORMALIZER_AGENT_ID;
  if (!apiKey?.trim() || !agentId?.trim()) throw new MistralGenerationError("not_configured");
  const configuredTimeout = Number(process.env.MISTRAL_NORMALIZER_TIMEOUT_MS ?? 45000);
  const timeoutMs = options.timeoutMs ?? (Number.isFinite(configuredTimeout) && configuredTimeout > 0 ? configuredTimeout : 45000);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(Math.max(timeoutMs, 1000), 120000));
  const fetchImpl = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(MISTRAL_AGENTS_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        agent_id: agentId,
        max_tokens: 4000,
        response_format: { type: "json_object" },
        messages: [{ role: "user", content: JSON.stringify(buildNormalizationRequest(recipe)) }],
      }),
      signal: controller.signal,
    });
  } catch (error) {
    clearTimeout(timer);
    if ((error as Error)?.name === "AbortError") throw new MistralGenerationError("timeout");
    throw new MistralGenerationError("upstream");
  }
  if (response.status === 429) { clearTimeout(timer); throw new MistralGenerationError("rate_limited", 429); }
  if (!response.ok) { clearTimeout(timer); throw new MistralGenerationError("upstream", response.status); }
  let payload: any;
  try { payload = await response.json(); } catch { clearTimeout(timer); throw new MistralGenerationError("invalid_response"); }
  clearTimeout(timer);
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content !== "string") throw new MistralGenerationError("invalid_response");
  let parsed: unknown;
  try { parsed = JSON.parse(content.replace(/^```(?:json)?\s*|\s*```$/g, "")); } catch { throw new MistralGenerationError("invalid_response"); }
  return parseNormalizationResponse(recipe, parsed);
};
