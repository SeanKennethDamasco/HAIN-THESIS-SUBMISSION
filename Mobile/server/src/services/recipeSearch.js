/**
 * Recipe retrieval for AI meal suggestions: Mistral embeddings, the Pinecone
 * vector search (with allergen/dietary filters) and an in-memory embedding
 * cache. Moved out of routes/meals.js unchanged.
 */
import { query } from "../../db.js";
import { Pinecone } from "@pinecone-database/pinecone";

// ─── Pinecone Setup ───

const pinecone = new Pinecone({
  apiKey: process.env.PINECONE_API_KEY,
});

const pineconeIndex = pinecone.index(
  process.env.PINECONE_INDEX || "hain-recipes",
);

// ─── Helpers ───

export async function getMistralEmbedding(text) {
  const res = await fetch("https://api.mistral.ai/v1/embeddings", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.MISTRAL_API_KEY}`,
    },
    body: JSON.stringify({
      model: "mistral-embed",
      input: [text],
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Mistral embeddings error ${res.status}: ${err}`);
  }

  const data = await res.json();
  return data.data[0].embedding;
}

export async function searchRecipesPinecone(embedding, limit = 30, filters = {}) {
  // Build Pinecone filter object
  const pineconeFilter = {};

  if (filters.region) {
    pineconeFilter.region = { $eq: filters.region };
  }

  // One cuisine, or several (the user's interests: ["Japanese", "Korean"]).
  if (Array.isArray(filters.cuisine) && filters.cuisine.length > 0) {
    pineconeFilter.cuisine = { $in: filters.cuisine };
  } else if (filters.cuisine && !Array.isArray(filters.cuisine)) {
    pineconeFilter.cuisine = { $eq: filters.cuisine };
  }

  // Exclude recipes whose indexed allergens overlap the user's allergens —
  // pushed into the vector query so the candidate pool is already safe,
  // instead of filtering allergens out of a small post-hoc pool. Records
  // store canonical keys ("milk", "soybean"…) from utils/allergens.js, and
  // excludeAllergens carries the same keys (see userAllergenFilterValues).
  if (Array.isArray(filters.excludeAllergens) && filters.excludeAllergens.length > 0) {
    pineconeFilter.allergens = { $nin: filters.excludeAllergens };
  }

  // Require every one of the user's dietary tags to be present on the
  // recipe. Pinecone's $eq on a list-type field checks membership, so
  // requiring ALL tags means ANDing one $eq per tag.
  if (Array.isArray(filters.requireDietaryTags) && filters.requireDietaryTags.length > 0) {
    pineconeFilter.$and = [
      ...(pineconeFilter.$and || []),
      ...filters.requireDietaryTags.map((tag) => ({ dietary_tags: { $eq: tag } })),
    ];
  }

  // Query Pinecone for similar recipes
  const queryOptions = {
    vector: embedding,
    topK: limit,
    includeMetadata: true,
  };

  if (Object.keys(pineconeFilter).length > 0) {
    queryOptions.filter = pineconeFilter;
  }

  const queryResponse = await pineconeIndex.query(queryOptions);

  if (queryResponse.matches.length === 0) {
    return [];
  }

  // Records embedded from the DB carry the row's recipe_id — joined on that,
  // so two recipes with the same title ("Cassava Cake" from Visayas and
  // from Luzon) stay separate. Older records without it fall back to title.
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const recipeIdOf = (m) => (UUID_RE.test(m.metadata?.recipe_id || "") ? m.metadata.recipe_id : null);
  const matches = queryResponse.matches.filter((m) => recipeIdOf(m) || m.metadata?.title);

  const ids = [...new Set(matches.map(recipeIdOf).filter(Boolean))];
  const titles = [...new Set(matches.filter((m) => !recipeIdOf(m)).map((m) => m.metadata.title))];

  if (ids.length === 0 && titles.length === 0) return [];

  const result = await query(
    `SELECT
       recipe_id, title, cuisine, region, ingredients, instructions,
       cooking_time, servings, allergens, dietary_tags,
       meal_type, course_type, food_category, substitution, food_image
     FROM recipes
     WHERE recipe_id = ANY($1::uuid[]) OR title = ANY($2::text[])`,
    [ids, titles],
  );

  console.log(`DB returned ${result.rows.length} rows for ${matches.length} Pinecone matches`);

  const byId = new Map(result.rows.map((r) => [r.recipe_id, r]));
  const byTitle = new Map(result.rows.map((r) => [r.title.toLowerCase(), r]));

  // Return in Pinecone score order, attach English ingredient_names from Pinecone metadata
  return matches
    .map((match) => {
      const id = recipeIdOf(match);
      const recipe = id ? byId.get(id) : byTitle.get(match.metadata.title.toLowerCase());
      if (!recipe) return null;
      return {
        ...recipe,
        similarity: match.score,
        // English ingredient names (from NER during embed) — used for accurate pantry matching
        pinecone_ingredient_names: Array.isArray(match.metadata.ingredient_names)
          ? match.metadata.ingredient_names
          : [],
        pinecone_canonical_ingredient_names: Array.isArray(match.metadata.canonical_ingredient_names)
          ? match.metadata.canonical_ingredient_names
          : [],
      };
    })
    .filter(Boolean);
}

// ─── Embedding cache ───
// No Redis/cache infra exists in this server — a plain in-memory Map is
// enough for a single-instance deployment. Trade-off: lost on restart, no
// invalidation when the pantry changes (acceptable for a short TTL).
const EMBEDDING_CACHE_TTL_MS = 15 * 60 * 1000;
const EMBEDDING_CACHE_MAX_ENTRIES = 300;
const embeddingCache = new Map();

export function embeddingCacheKey(prefix, ingredientNames) {
  const normalized = [...ingredientNames].map((n) => n.toLowerCase()).sort().join("|");
  return `${prefix}:${normalized}`;
}

export async function getCachedEmbedding(text, cacheKey) {
  const cached = embeddingCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.embedding;
  }

  const embedding = await getMistralEmbedding(text);

  if (embeddingCache.size >= EMBEDDING_CACHE_MAX_ENTRIES) {
    const oldestKey = embeddingCache.keys().next().value;
    embeddingCache.delete(oldestKey);
  }
  embeddingCache.set(cacheKey, { embedding, expiresAt: Date.now() + EMBEDDING_CACHE_TTL_MS });

  return embedding;
}

// Pinecone returns at most 1,000 matches per query when metadata is included.
// The recipe index is ~550 recipes, so this retrieves the WHOLE index, ranked
// by similarity to the pantry. If the dataset ever grows past 1,000 recipes,
// this becomes "the 1,000 most similar".
export const PINECONE_MAX_TOP_K = 1000;

/** Merges two Pinecone result lists, keeping the first copy of each recipe. */
export function mergeRecipesById(...lists) {
  const seen = new Set();
  return lists.flat().filter((r) => {
    if (seen.has(r.recipe_id)) return false;
    seen.add(r.recipe_id);
    return true;
  });
}
