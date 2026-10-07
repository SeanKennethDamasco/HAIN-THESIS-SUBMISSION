import { Router } from "express";
import { query } from "../../db.js";
import { authMiddleware } from "../middleware/auth.js";
import { normalizeIngredients } from "../utils/recipeIngredients.js";
import { createTtlCache } from "../utils/ttlCache.js";
import { isStandardMealType, recipeSupportsMealType } from "../utils/mealTypes.js";
import { hasWordOverlap, isSameIngredient } from "../utils/ingredientMatch.js";
import {
  recipeAllergenConflicts,
  userAllergenFilterValues,
  wordMatchedAllergens,
} from "../utils/allergens.js";
import { Pinecone } from "@pinecone-database/pinecone";
import {
  getUserTier,
  getLimits,
  checkWeeklyLimit,
  checkMonthlyLimit,
  checkDistinctLimit,
  trackUsage,
} from "../utils/subscriptionLimits.js";

const router = Router();

router.use(authMiddleware);

// ─── Pinecone Setup ───

const pinecone = new Pinecone({
  apiKey: process.env.PINECONE_API_KEY,
});

const pineconeIndex = pinecone.index(
  process.env.PINECONE_INDEX || "hain-recipes",
);

// ─── Helpers ───

async function getEmbedding(text) {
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

async function searchRecipesPinecone(embedding, limit = 30, filters = {}) {
  // Build Pinecone filter object
  const pineconeFilter = {};

  if (filters.region) {
    pineconeFilter.region = { $eq: filters.region };
  }

  if (filters.cuisine) {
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
       meal_type, course_type, substitution, food_image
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
      };
    })
    .filter(Boolean);
}

// Understands both raw DB values ("310 minutes", "310") and the hour-based
// display format produced by formatCookingTimeDisplay ("5 hr 10 min"), so
// reformatting cooking_time for display doesn't break the total-minutes
// figure persisted to the DB.
function parseMinutes(value) {
  if (typeof value === "number" && Number.isFinite(value)) return Math.round(value);
  const str = String(value || "").toLowerCase();
  if (!str) return null;

  const hourMatch = str.match(/(\d+(?:\.\d+)?)\s*(?:hr|hour)/);
  const minMatch = str.match(/(\d+)\s*min/);
  if (hourMatch || minMatch) {
    const hours = hourMatch ? parseFloat(hourMatch[1]) : 0;
    const mins = minMatch ? parseInt(minMatch[1], 10) : 0;
    return Math.round(hours * 60 + mins);
  }

  const plainMatch = str.match(/\d+/);
  return plainMatch ? parseInt(plainMatch[0], 10) : null;
}

// "5 hr 10 min" / "1 hr" / "45 min" style, matching the mobile app's
// formatDuration convention. Falls back to the raw value if it can't be
// parsed as a duration at all (e.g. an already-odd DB value).
function formatCookingTimeDisplay(rawCookingTime) {
  const totalMinutes = parseMinutes(rawCookingTime);
  if (totalMinutes == null || totalMinutes <= 0) return rawCookingTime;

  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours === 0) return `${mins} min`;
  if (mins === 0) return `${hours} hr`;
  return `${hours} hr ${mins} min`;
}

function formatInstructions(instructions, fallback) {
  if (Array.isArray(instructions) && instructions.length > 0) {
    return instructions.map((step, i) => `${i + 1}. ${String(step)}`).join("\n");
  }
  return fallback || "Follow the recipe details shown in the app.";
}

function uniqueSuggestionsByName(suggestions) {
  const seen = new Set();
  return suggestions.filter((suggestion) => {
    const key = String(suggestion.name || "").trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Rank suggestions by how many pantry ingredients they use FIRST — a recipe
// using 3 of your ingredients should always outrank one using 1, regardless
// of category. Ties (same match_count) break by ingredient-importance weight
// (a matched protein outranks a same-count match of low-value staples like
// onion/salt), then match percent, then vector similarity as a final tiebreaker.
function rankByRelevance(suggestions, hasPantryItems) {
  return [...suggestions].sort((a, b) => {
    if (hasPantryItems) {
      if (b.match_count !== a.match_count) return b.match_count - a.match_count;
      if (b.match_weight !== a.match_weight) return b.match_weight - a.match_weight;
      if (b.match_percent !== a.match_percent) return b.match_percent - a.match_percent;
    }
    return (b.similarity_score || 0) - (a.similarity_score || 0);
  });
}

// Ingredient-importance weights for ranking — a matched protein counts for
// more than a matched condiment/staple.
const CATEGORY_WEIGHT = {
  meat: 3,
  poultry: 3,
  seafood: 3,
  dairy: 2,
  vegetable: 2,
  fruit: 2,
  grain: 2,
  pasta: 2,
  condiments: 1,
  other: 1,
};

// ─── Embedding cache ───
// No Redis/cache infra exists in this server — a plain in-memory Map is
// enough for a single-instance deployment. Trade-off: lost on restart, no
// invalidation when the pantry changes (acceptable for a short TTL).
const EMBEDDING_CACHE_TTL_MS = 15 * 60 * 1000;
const EMBEDDING_CACHE_MAX_ENTRIES = 300;
const embeddingCache = new Map();

function embeddingCacheKey(prefix, ingredientNames) {
  const normalized = [...ingredientNames].map((n) => n.toLowerCase()).sort().join("|");
  return `${prefix}:${normalized}`;
}

async function getCachedEmbedding(text, cacheKey) {
  const cached = embeddingCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.embedding;
  }

  const embedding = await getEmbedding(text);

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
const PINECONE_MAX_TOP_K = 1000;

// Final list rules (the meal agent's picks decide ties and add descriptions;
// see step 7). MAX_SUGGESTIONS dishes:
//   1. the first FILIPINO_FIRST are Filipino dishes using the most pantry items;
//   2. every pantry item is used by at least one dish (so with pork + rice,
//      rice dishes appear too, not only pork dishes);
//   3. the rest are the dishes using the most pantry items, any cuisine.
const FILIPINO_FIRST = 5;
const MAX_SUGGESTIONS = 15;

// After code has matched and ranked every retrieved recipe against the
// pantry, a shortlist goes to the AI to choose from: the best Filipino
// dishes, the best other matches, and the best few dishes for EACH pantry
// item. Sending all ~565 recipes would be a very long prompt — slow, costly,
// and small models choose worse from long lists.
const AI_CANDIDATES_PER_GROUP = 15;
const AI_CANDIDATES_PER_PANTRY_ITEM = 3;
const AI_CANDIDATE_MAX = 60;

const isFilipinoDish = (s) => String(s?.cuisine || "").trim().toLowerCase() === "filipino";

const uniqueList = (list) => [...new Set(list.filter(Boolean))];

/** Dishes using more pantry items first; ties keep their current order. */
const byPantryUse = (list) => [...list].sort((a, b) => b.match_count - a.match_count);

/** Whether a dish uses this pantry item (matched_ingredients holds pantry names). */
const usesPantryItem = (s, item) =>
  s.matched_ingredients.some((m) => m.toLowerCase() === item.toLowerCase());

/**
 * The shortlist sent to the AI: the best Filipino dishes, the best few
 * dishes for each pantry item, then the best other matches.
 */
function buildAiCandidates(ranked, pantryNames) {
  const filipino = ranked.filter(isFilipinoDish).slice(0, AI_CANDIDATES_PER_GROUP);
  const perPantryItem = pantryNames.flatMap((item) =>
    ranked.filter((s) => usesPantryItem(s, item)).slice(0, AI_CANDIDATES_PER_PANTRY_ITEM),
  );
  const others = ranked.filter((s) => !isFilipinoDish(s)).slice(0, AI_CANDIDATES_PER_GROUP);
  return uniqueList([...filipino, ...perPantryItem, ...others]).slice(0, AI_CANDIDATE_MAX);
}

/**
 * Orders dishes so every pantry item gets its share: dishes using 2+ pantry
 * items first (most items first), then the single-item dishes taken in
 * turns — best pork dish, best rice dish, next pork dish, next rice dish, …
 * — so one ingredient can't crowd out the others. `list` must already be
 * in preference order.
 */
function balancedOrder(list, pantryNames) {
  const out = list.filter((s) => s.match_count >= 2);
  const taken = new Set(out);
  const queues = pantryNames.map((item) =>
    list.filter((s) => s.match_count < 2 && usesPantryItem(s, item)),
  );
  let added = true;
  while (added) {
    added = false;
    for (const queue of queues) {
      while (queue.length > 0 && taken.has(queue[0])) queue.shift();
      if (queue.length > 0) {
        const next = queue.shift();
        out.push(next);
        taken.add(next);
        added = true;
      }
    }
  }
  for (const s of list) if (!taken.has(s)) out.push(s);
  return out;
}

/**
 * Builds the final list (see "Result shape" above). Among dishes using the
 * same number of pantry items, the AI's picks come first (in the AI's
 * order), then the code ranking. The rules hold even if the AI doesn't
 * follow them.
 */
function composeFinalSuggestions(aiOrder, ranked, pantryNames) {
  const preference = byPantryUse(uniqueList([...aiOrder, ...ranked]));

  // 1. Filipino dishes using the most pantry items, shared across items.
  const filipinoFirst = balancedOrder(preference.filter(isFilipinoDish), pantryNames)
    .slice(0, FILIPINO_FIRST);
  const remaining = preference.filter((s) => !filipinoFirst.includes(s));

  // 2. For each pantry item no chosen dish uses yet, add the dish that
  //    uses it best.
  const rest = [];
  const chosen = () => [...filipinoFirst, ...rest];
  for (const item of pantryNames) {
    if (chosen().length >= MAX_SUGGESTIONS) break;
    if (chosen().some((s) => usesPantryItem(s, item))) continue;
    const best = remaining.find((s) => !rest.includes(s) && usesPantryItem(s, item));
    if (best) rest.push(best);
  }

  // 3. Fill up: dishes using the most pantry items, then turns per item.
  for (const s of balancedOrder(remaining, pantryNames)) {
    if (chosen().length >= MAX_SUGGESTIONS) break;
    if (!rest.includes(s)) rest.push(s);
  }

  // After the Filipino dishes: most pantry items first (ties keep the turns).
  return [...filipinoFirst, ...byPantryUse(rest)];
}

/** Merges two Pinecone result lists, keeping the first copy of each recipe. */
function mergeRecipesById(...lists) {
  const seen = new Set();
  return lists.flat().filter((r) => {
    if (seen.has(r.recipe_id)) return false;
    seen.add(r.recipe_id);
    return true;
  });
}

// Meal selection runs on the HAIN meal-suggestion agent built in Mistral AI
// Studio — the agent's Instructions there define how it chooses dishes and
// the JSON it returns. MISTRAL_MEAL_AGENT_ID lets meal suggestions use their
// own agent; otherwise the existing MISTRAL_AGENT_ID is used.
const MEAL_AGENT_ID = process.env.MISTRAL_MEAL_AGENT_ID || process.env.MISTRAL_AGENT_ID;

/**
 * Sends the pantry + ranked candidate recipes to the HAIN meal agent and
 * returns its picks as [{ recipe_id, description }] in the agent's order, or
 * null if the call fails or returns nothing usable — the caller then uses
 * the code ranking, so suggestions never depend on the AI.
 */
async function selectSuggestionsWithAi({ candidates, pantryNames, mealType }) {
  if (!process.env.MISTRAL_API_KEY || !MEAL_AGENT_ID || candidates.length === 0) return null;

  const context = {
    pantry: pantryNames,
    meal_type: mealType || null,
    candidates: candidates.map((s) => ({
      recipe_id: s.recipe_id,
      name: s.name,
      cuisine: s.cuisine,
      region: s.region,
      meal_type: s.meal_type,
      cooking_time: s.cooking_time,
      matched_ingredients: s.matched_ingredients,
      missing_ingredients: s.missing_ingredients.slice(0, 8),
      match_count: s.match_count,
      // How close the dish is to the pantry in the Pinecone vector search (0-100).
      vector_similarity: s.similarity_score,
    })),
  };

  const controller = new AbortController();
  // A bigger model choosing from up to 60 candidates can take a while.
  const timeout = setTimeout(() => controller.abort(), 30000);

  try {
    const res = await fetch("https://api.mistral.ai/v1/agents/completions", {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.MISTRAL_API_KEY}`,
      },
      body: JSON.stringify({
        agent_id: MEAL_AGENT_ID,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "user",
            content:
              `Choose meals for this user. Pantry, meal type and context recipes (JSON):\n` +
              JSON.stringify(context),
          },
        ],
      }),
    });

    if (!res.ok) {
      console.error("Meal agent error:", res.status, await res.text().catch(() => ""));
      return null;
    }

    const data = await res.json();
    const content = data.choices?.[0]?.message?.content;
    if (!content) return null;

    // Expected: {"dishes":[...]}. A bare array is accepted too, in case the
    // agent's instructions still describe the older array format.
    const parsed = JSON.parse(String(content).replace(/^```(?:json)?\s*|\s*```$/g, ""));
    const dishes = Array.isArray(parsed) ? parsed : parsed?.dishes;
    if (!Array.isArray(dishes)) return null;

    // Keep only real candidates (matched by recipe_id, or by exact name for
    // the older format), each once, with a usable description.
    const byId = new Map(candidates.map((s) => [String(s.recipe_id), s]));
    const byName = new Map(candidates.map((s) => [s.name.trim().toLowerCase(), s]));
    const seen = new Set();
    const picks = [];
    for (const item of dishes) {
      if (!item || typeof item !== "object") continue;
      const candidate =
        byId.get(String(item.recipe_id)) ||
        byName.get(String(item.name || "").trim().toLowerCase());
      if (!candidate || seen.has(candidate.recipe_id)) continue;
      const description = typeof item.description === "string" ? item.description.trim() : "";
      seen.add(candidate.recipe_id);
      picks.push({
        recipe_id: candidate.recipe_id,
        description: description && description.length < 400 ? description : null,
      });
    }

    return picks.length > 0 ? picks : null;
  } catch (err) {
    console.error("AI meal selection failed, using ranked fallback:", err.message);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function persistMealSuggestions({
  userId,
  requestPayload,
  aiPrompt,
  suggestions,
  responseTimeMs,
}) {
  const requestResult = await query(
    `INSERT INTO ai_requests (
       user_id,
       request_type,
       request_payload,
       ai_prompt,
       ai_response,
       model_version,
       response_time_ms,
       is_successful
     )
     VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, true)
     RETURNING request_id`,
    [
      userId,
      "meal_suggestion",
      JSON.stringify(requestPayload),
      aiPrompt,
      JSON.stringify({ suggestions }),
      "mistral-embed+pinecone-rag",
      responseTimeMs,
    ],
  );

  const requestId = requestResult.rows[0]?.request_id;
  if (!requestId || suggestions.length === 0) return { requestId, suggestionIds: [] };

  const insertResults = await Promise.all(
    suggestions.map((suggestion, index) =>
      query(
        `INSERT INTO ai_suggestions (
           request_id,
           user_id,
           recipe_title,
           recipe_description,
           ingredients_list,
           missing_ingredients,
           available_ingredients,
           cooking_instructions,
           cook_time_minutes,
           servings,
           cuisine_type,
           confidence_score,
           display_order
         )
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8, $9, $10, $11, $12, $13)
         RETURNING suggestion_id`,
        [
          requestId,
          userId,
          suggestion.name,
          suggestion.description || null,
          JSON.stringify(suggestion.ingredients || []),
          JSON.stringify(suggestion.missing_ingredients || []),
          JSON.stringify(suggestion.matched_ingredients || []),
          formatInstructions(suggestion.instructions, suggestion.description),
          parseMinutes(suggestion.cooking_time),
          suggestion.servings || 1,
          suggestion.region || "Filipino",
          typeof suggestion.similarity_score === "number"
            ? suggestion.similarity_score / 100
            : null,
          index + 1,
        ],
      ),
    ),
  );

  return {
    requestId,
    suggestionIds: insertResults.map((r) => r.rows[0]?.suggestion_id || null),
  };
}

// ─── Route ───ok this is route ok ok ok ahahahaha

// POST /meals/suggest — RAG-powered meal suggestions (DB-verified, no hallucinations)
router.post("/suggest", async (req, res) => {
  const startedAt = Date.now();

  try {
    const { region } = req.body;
    // Optional: only suggest dishes for this meal ("Breakfast", "Lunch", ...),
    // e.g. when picking a dish for a meal plan slot.
    const mealType =
      typeof req.body.mealType === "string" && isStandardMealType(req.body.mealType)
        ? req.body.mealType.trim()
        : null;
    // Recipe names the client has already shown this session — excluded so a
    // refresh surfaces new dishes instead of re-ranking the same top matches.
    const excludeNames = new Set(
      (Array.isArray(req.body.excludeNames) ? req.body.excludeNames : [])
        .map((n) => String(n).toLowerCase()),
    );

    // Optional: suggest from an explicit ingredient list (e.g. a grocery
    // folder's contents) instead of the user's pantry.
    const explicitIngredientNames = Array.isArray(req.body.ingredientNames)
      ? req.body.ingredientNames.map((n) => String(n).trim()).filter(Boolean)
      : null;

    // 1. Fetch the user's pantry ingredients AND user profile (food preferences + dietary restrictions)
    const [pantryResult, userProfileResult] = await Promise.all([
      explicitIngredientNames
        ? Promise.resolve({ rows: explicitIngredientNames.map((name_en) => ({ name_en, category: null })) })
        : query(
            `SELECT i.name_en, i.category
             FROM user_pantry up
             JOIN ingredients i ON i.ingredient_id = up.ingredient_id
             WHERE up.user_id = $1`,
            [req.user.user_id],
          ),
      query(
        `SELECT dietary_restrictions, food_preferences, disliked_foods, allergen_profile FROM users WHERE user_id = $1`,
        [req.user.user_id],
      ),
    ]);

    // Dedupe ingredients by name (case-insensitive) — the pantry (and a
    // grocery folder) can hold multiple rows with the same ingredient name
    // (e.g. two separate "Onion" entries), and without this a single
    // ingredient match would be counted once per duplicate row, inflating
    // match scores and showing the same ingredient twice in matched_ingredients.
    const ingredientCategoryByName = new Map();
    const ingredientNames = [];
    for (const row of pantryResult.rows) {
      const key = row.name_en.toLowerCase();
      if (!ingredientCategoryByName.has(key)) {
        ingredientCategoryByName.set(key, row.category || null);
        ingredientNames.push(row.name_en);
      }
    }
    const userProfile = userProfileResult.rows[0] || {};
    // dietary_restrictions = diet types to follow (Vegetarian, Vegan, Low-Carb, etc.)
    // disliked_foods       = specific foods to AVOID — saved by the "Not to my liking" screen
    // food_preferences     = fallback (older field, same purpose)
    // allergen_profile     = user's allergens — also must be excluded from suggestions
    const userDietaryRestrictions = Array.isArray(userProfile.dietary_restrictions)
      ? userProfile.dietary_restrictions
      : [];
    const dislikedFoodsRaw = Array.isArray(userProfile.disliked_foods) && userProfile.disliked_foods.length > 0
      ? userProfile.disliked_foods
      : (Array.isArray(userProfile.food_preferences) ? userProfile.food_preferences : []);
    const userAllergens = Array.isArray(userProfile.allergen_profile)
      ? userProfile.allergen_profile.map((a) => a.toLowerCase())
      : [];
    // Combine disliked foods + allergens — both must be excluded from suggestions
    const userFoodsToAvoid = [
      ...dislikedFoodsRaw.map((f) => f.toLowerCase()),
      ...userAllergens,
    ];
    // Matched word by word; allergen categories ("milk", "soybean") are
    // matched by meaning instead (recipeAllergenConflicts).
    const wordMatchAvoid = [
      ...dislikedFoodsRaw.map((f) => f.toLowerCase()),
      ...wordMatchedAllergens(userAllergens),
    ];

    // Canonical dietary tag vocabulary — computed up front so it can both
    // filter the Pinecone query (retrieval time) and re-check the DB-verified
    // recipe rows afterward (defense in depth).
    const dietaryTagMap = {
      vegetarian: "Vegetarian",
      vegan: "Vegan",
      "low-carb": "Low-Carb",
      "dairy-free": "Dairy-Free",
      "soy-free": "Soy-Free",
      "gluten-free": "Gluten-Free",
      pescatarian: "Pescatarian",
      halal: "Halal",
    };
    const requiredDietaryTags = userDietaryRestrictions
      .map((r) => dietaryTagMap[r.toLowerCase()] || r)
      .filter(Boolean);

    console.log("User pantry ingredients:", ingredientNames);
    console.log("User dietary restrictions:", userDietaryRestrictions);
    console.log("User foods to avoid:", userFoodsToAvoid);

    // ── Subscription limit: weekly AI suggestions ─────────────────────────
    const tier = await getUserTier(req.user.user_id);
    const weeklyCheck = await checkWeeklyLimit(
      req.user.user_id,
      tier,
      "ai_suggestions",
      "ai_suggestions_per_week",
    );
    if (!weeklyCheck.allowed) {
      return res.status(403).json({
        error: `Weekly AI suggestion limit reached (${weeklyCheck.cap}/week). Upgrade for more.`,
        limit_reached: true,
        limit: weeklyCheck.cap,
        used: weeklyCheck.used,
        feature: "ai_suggestions",
      });
    }
    // ─────────────────────────────────────────────────────────────────────

    // 2. Embed ALL of the user's pantry ingredients into one query vector.
    const pantryText = ingredientNames.length > 0
      ? `Recipe ingredients: ${ingredientNames.join(", ")}. A home-cooked dish using these ingredients.`
      : "Popular home-cooked recipes, especially Filipino dishes";
    const pantryEmbedding = await getCachedEmbedding(
      pantryText,
      embeddingCacheKey(explicitIngredientNames ? "explicit" : "pantry", ingredientNames),
    );

    // 3. Two vector searches, run in parallel and ranked by similarity to
    // the pantry: one over Filipino cuisine only (for the Filipino-first
    // dishes) and one over the WHOLE index, every cuisine (for the best
    // matches after them). Allergen/dietary safety filters are pushed into
    // both queries so unsafe recipes never enter the pool.
    const filters = {};
    if (region) filters.region = region;
    if (userAllergens.length > 0) filters.excludeAllergens = userAllergenFilterValues(userAllergens);
    if (requiredDietaryTags.length > 0) filters.requireDietaryTags = requiredDietaryTags;

    const searchFilipinoAndAll = async (f) =>
      mergeRecipesById(
        ...(await Promise.all([
          searchRecipesPinecone(pantryEmbedding, PINECONE_MAX_TOP_K, { ...f, cuisine: "Filipino" }),
          searchRecipesPinecone(pantryEmbedding, PINECONE_MAX_TOP_K, f),
        ])),
      );

    let matchedRecipes = await searchFilipinoAndAll(filters);

    // A rare combination of restrictions can over-constrain the vector query
    // and starve the pool — fall back to the region filter only. The JS-side
    // safety filter below still runs as a second pass regardless (defense in
    // depth, in case Pinecone metadata has drifted from the DB).
    if (matchedRecipes.length < 5 && (filters.excludeAllergens || filters.requireDietaryTags)) {
      const broadFilters = {};
      if (region) broadFilters.region = region;
      matchedRecipes = await searchFilipinoAndAll(broadFilters);
    }

    console.log(
      `Pinecone returned ${matchedRecipes.length} recipes (${matchedRecipes.filter(isFilipinoDish).length} Filipino)`,
    );

    // 3b. Meal type — keep only dishes tagged for the requested meal (checked
    // on the DB rows, so every later step, fallbacks included, respects it).
    if (mealType) {
      matchedRecipes = matchedRecipes.filter((r) => recipeSupportsMealType(r, mealType));
      console.log(`${matchedRecipes.length} recipes fit meal type "${mealType}"`);
    }

    // 4. Build suggestions using English ingredient_names from Pinecone metadata for accurate matching

    // Tagalog → English lookup (for pantry items the user may have stored in Tagalog)
    const tagalogToEnglish = {
      manok: "chicken",
      "manok (chicken)": "chicken",
      baboy: "pork",
      baka: "beef",
      karne: "meat",
      karot: "carrot",
      kalabasa: "squash",
      sili: "chili pepper",
      keso: "cheese",
      mantikilya: "butter",
      harina: "flour",
      niyog: "coconut",
      gata: "coconut milk",
      monggo: "mung beans",
      sayote: "chayote",
      singkamas: "turnip",
      toge: "bean sprouts",
      sardinas: "sardines",
      patatas: "potato",
      kamote: "sweet potato",
      hotdog: "hotdog",
      itlog: "egg",
      kamatis: "tomato",
      sibuyas: "onion",
      bawang: "garlic",
      luya: "ginger",
      mantika: "oil",
      toyo: "soy sauce",
      suka: "vinegar",
      asin: "salt",
      asukal: "sugar",
      paminta: "pepper",
      "pamintang buo": "pepper",
      "pamintang durog": "pepper",
      patis: "fish sauce",
      tubig: "water",
      bigas: "rice",
      gatas: "milk",
      repolyo: "cabbage",
      kangkong: "water spinach",
      talong: "eggplant",
      ampalaya: "bitter gourd",
      labanos: "radish",
      sitaw: "string beans",
      mais: "corn",
      saging: "banana",
      mangga: "mango",
      "dahon ng laurel": "bay leaf",
      "sibuyas dahon": "green onion",
      "atay ng manok": "chicken liver",
      "atay ng baboy": "pork liver",
      kasim: "pork shoulder",
      liempo: "pork belly",
      pechay: "bok choy",
      sotanghon: "glass noodles",
      misua: "rice noodles",
      "tokwa": "tofu",
      "tahong": "mussels",
      "hipon": "shrimp",
      "isda": "fish",
      "bangus": "milkfish",
      "tilapia": "tilapia",
      "galunggong": "mackerel",
    };

    // Build a set of pantry terms in lowercase (including Tagalog → English mappings)
    const pantryLower = ingredientNames.map((n) => n.toLowerCase());

    // For each pantry item, also collect its English equivalent if it's Tagalog
    const pantryEnglishSet = new Set(pantryLower);
    for (const p of pantryLower) {
      // If pantry item is a Tagalog word, add its English equivalent
      if (tagalogToEnglish[p]) pantryEnglishSet.add(tagalogToEnglish[p]);
      // If pantry item is English, add Tagalog keys that map to it
      for (const [tag, eng] of Object.entries(tagalogToEnglish)) {
        if (isSameIngredient(p, eng)) pantryEnglishSet.add(tag);
      }
    }

    const suggestions = matchedRecipes.map((r) => {
      // Use Pinecone's English ingredient_names for matching (accurate, no Tagalog confusion)
      const recipeEnglishIngs = r.pinecone_ingredient_names.map((n) => n.toLowerCase());

      // Also parse DB ingredients for display (and the allergen/dislike
      // check below) — normalized, since the column holds several shapes.
      const structuredIngredients = normalizeIngredients(r.ingredients).map(({ name, amount, unit }) => ({ name, amount, unit }));

      // Match: which pantry items appear in this recipe's English ingredient
      // list — whole-word overlap, not substring, so "egg" doesn't match
      // "eggplant" and "oil" doesn't match "boiled".
      const matched = ingredientNames.filter((pantryItem) => {
        const p = pantryItem.toLowerCase();
        // The pantry name, its English translation if it's Tagalog, and its
        // Tagalog names if it's English ("carrot" also matches "karot").
        const variants = [
          p,
          tagalogToEnglish[p] || p,
          ...Object.keys(tagalogToEnglish).filter((tag) => tagalogToEnglish[tag] === p),
        ];

        return recipeEnglishIngs.some((ri) =>
          variants.some((v) => isSameIngredient(ri, v)),
        );
      });

      // Missing: recipe English ingredients not covered by any pantry item
      const missing = recipeEnglishIngs.filter((ri) =>
        !Array.from(pantryEnglishSet).some((p) => isSameIngredient(ri, p)),
      );

      const totalIngs = recipeEnglishIngs.length || 1;
      const matchPercent = parseFloat(((matched.length / totalIngs) * 100).toFixed(1));

      // Weight matches by ingredient importance (protein > vegetable/staple >
      // condiment) using the matched PANTRY item's own category — recipe-side
      // ingredients are free text with no category link, so weighting has to
      // come from the pantry side. Fixes low-value single matches (e.g. only
      // "onion") outranking better recipes via the fallback tiers below.
      const matchedWeight = matched.reduce((sum, name) => {
        const category = ingredientCategoryByName.get(name.toLowerCase());
        return sum + (CATEGORY_WEIGHT[category] || 1);
      }, 0);

      return {
        recipe_id: r.recipe_id,
        name: r.title,
        description: `A ${r.region || "Filipino"} dish (${r.cooking_time || "varies"}).`,
        matched_ingredients: matched,
        missing_ingredients: missing,
        cooking_time: formatCookingTimeDisplay(r.cooking_time || "30-45 minutes"),
        servings: parseInt(r.servings) || 4,
        region: r.region || "Filipino",
        cuisine: r.cuisine || null,
        meal_type: Array.isArray(r.meal_type) ? r.meal_type : [],
        match_count: matched.length,
        match_percent: matchPercent,
        match_weight: matchedWeight,
        food_image: r.food_image || null,
        similarity_score: parseFloat((r.similarity * 100).toFixed(1)),
        ingredients: structuredIngredients,
        instructions: Array.isArray(r.instructions) ? r.instructions : [],
        _allergens: Array.isArray(r.allergens) ? r.allergens : [],
        _dietaryTags: Array.isArray(r.dietary_tags) ? r.dietary_tags : [],
        _englishIngs: recipeEnglishIngs,
      };
    });

    // 5. Apply user preference filters

    let filtered = suggestions;

    // 5a. Filter out recipes that contain ANY disliked food or allergen.
    //     Checks: recipe allergens + DB ingredient names + Pinecone English
    //     ingredient names, using whole-word overlap (not substring) so
    //     avoiding "nut" doesn't wrongly exclude "coconut"/"nutmeg".
    //     This runs REGARDLESS of whether the ingredient is in the user's pantry.
    //     (Defense-in-depth — the Pinecone query already excludes allergens,
    //     this re-checks the DB-verified rows in case metadata drifted.)
    //     Allergen categories are also matched by meaning (utils/allergens.js),
    //     so "Milk" excludes a recipe tagged "dairy" and "Soybean" one using toyo.
    if (userFoodsToAvoid.length > 0) {
      filtered = filtered.filter((s) => {
        const recipeAllergens = s._allergens.map((a) => String(a).toLowerCase());
        const dbIngNames = s.ingredients.map((i) => (i.name || "").toLowerCase());
        const englishIngNames = s._englishIngs; // accurate English names from Pinecone NER
        const allTerms = [...recipeAllergens, ...dbIngNames, ...englishIngNames];
        if (recipeAllergenConflicts(userAllergens, allTerms).length > 0) return false;
        return !wordMatchAvoid.some((avoid) =>
          allTerms.some((term) => hasWordOverlap(term, avoid)),
        );
      });
    }

    // 5b. Filter by dietary restrictions — exact tag equality (closed
    // vocabulary from dietaryTagMap), not substring: a recipe tagged just
    // "Dairy" must NOT satisfy a "Dairy-Free" requirement, which the old
    // bidirectional .includes() check incorrectly allowed.
    if (requiredDietaryTags.length > 0) {
      filtered = filtered.filter((s) => {
        const recipeTags = s._dietaryTags.map((t) => t.trim().toLowerCase());
        return requiredDietaryTags.every((tag) => recipeTags.includes(tag.trim().toLowerCase()));
      });
    }

    // 6. If pantry has items, keep only recipes with at least 1 matched
    // ingredient, then rank by ingredient-importance weight.
    const withMatches = rankByRelevance(
      ingredientNames.length > 0 ? filtered.filter((s) => s.match_count > 0) : filtered,
      ingredientNames.length > 0,
    );

    // Fall back to unfiltered if preferences filtered out too many results
    const finalPool = withMatches.length >= 3 ? withMatches : rankByRelevance(
      ingredientNames.length > 0 ? suggestions.filter((s) => s.match_count > 0) : suggestions,
      ingredientNames.length > 0,
    );

    // Prefer dishes not already shown this session (variety on refresh), but
    // fall back to repeats if excluding them would leave too few results.
    const unseenPool = excludeNames.size > 0
      ? finalPool.filter((s) => !excludeNames.has(s.name.toLowerCase()))
      : finalPool;
    const rankedPool = unseenPool.length >= 5 ? unseenPool : finalPool;

    // Code ranking (best first), then the candidates handed to the AI: the
    // best Filipino dishes plus the best other matches from the whole index.
    const ranked = uniqueSuggestionsByName(rankedPool);
    const candidatePool = buildAiCandidates(ranked, ingredientNames);

    // Template description first — kept for any dish the AI doesn't describe.
    for (const s of ranked) {
      const matchHint = s.match_count > 0
        ? `Uses ${s.match_count} ingredient${s.match_count > 1 ? "s" : ""} from your pantry.`
        : "";
      s.description = `A ${s.region || s.cuisine || "home-cooked"} dish that takes ${s.cooking_time || "30-45 minutes"} to prepare. ${matchHint}`.trim();
    }

    // 7. AI chooses — the HAIN meal agent (Mistral AI Studio) picks and
    // orders dishes from the candidates and describes each one. Then the
    // final list is built Filipino-first (composeFinalSuggestions). If the AI
    // fails or returns nothing usable, the code ranking is used, so
    // suggestions never depend on the AI call succeeding.
    const aiPicks = await selectSuggestionsWithAi({
      candidates: candidatePool,
      pantryNames: ingredientNames,
      mealType,
    });

    const byId = new Map(candidatePool.map((s) => [s.recipe_id, s]));
    const aiOrder = (aiPicks || []).map((pick) => {
      const suggestion = byId.get(pick.recipe_id);
      if (pick.description) suggestion.description = pick.description;
      return suggestion;
    });
    // Final list keeps the app's rules (Filipino first, most pantry items
    // first, every pantry item used — see composeFinalSuggestions). The meal
    // agent improves it: among dishes the rules rank equally, its picks (made
    // with the vector-search scores) come first, and its descriptions are
    // used. Without the agent, the code ranking and template text are used.
    const finalSuggestions = composeFinalSuggestions(aiOrder, ranked, ingredientNames);
    console.log(
      aiOrder.length > 0
        ? `Meal agent analyzed the candidates and picked ${aiOrder.length} dishes`
        : "Meal agent unavailable — using code ranking",
    );

    console.log(
      "Final suggestions (all DB-verified):",
      finalSuggestions.map((s) => ({
        name: s.name,
        region: s.region,
        score: s.similarity_score,
        matched: s.match_count,
        match_percent: s.match_percent,
        food_image: s.food_image || "NULL",
      })),
    );

    // Strip internal filter fields; attach warning if meal contains disliked/allergen ingredients
    const cleanSuggestions = finalSuggestions.map(({ _allergens, _dietaryTags, _englishIngs, ...rest }) => {
      const allTerms = [...(_allergens.map((a) => String(a).toLowerCase())), ...rest.ingredients.map((i) => (i.name || "").toLowerCase()), ..._englishIngs];
      const dislikedFound = [...new Set([
        ...wordMatchAvoid.filter((avoid) =>
          allTerms.some((term) => hasWordOverlap(term, avoid)),
        ),
        ...recipeAllergenConflicts(userAllergens, allTerms),
      ])];
      return {
        ...rest,
        disliked_warning: dislikedFound.length > 0 ? dislikedFound : undefined,
      };
    });

    const persistResult = await persistMealSuggestions({
      userId: req.user.user_id,
      requestPayload: {
        region: region || null,
        excludeNames: Array.from(excludeNames),
        ingredientNames,
        explicitIngredientNames: explicitIngredientNames || null,
        dietaryRestrictions: userDietaryRestrictions,
        foodsToAvoid: userFoodsToAvoid,
      },
      aiPrompt: pantryText,
      suggestions: cleanSuggestions,
      responseTimeMs: Date.now() - startedAt,
    }).catch((persistErr) => {
      console.error("Failed to persist AI meal suggestions:", persistErr);
      return null;
    });

    // Attach suggestion_id so mobile can later record accept/cook feedback
    // against this exact row — best-effort, left undefined if persistence failed.
    if (persistResult?.suggestionIds) {
      cleanSuggestions.forEach((s, i) => {
        s.suggestion_id = persistResult.suggestionIds[i] || undefined;
      });
    }

    // Track usage before responding so getLimits immediately reflects the new count
    await trackUsage(req.user.user_id, "ai_suggestions").catch(() => {});

    res.json({ suggestions: cleanSuggestions, request_id: persistResult?.requestId || null });
  } catch (err) {
    console.error("POST /meals/suggest error:", err);
    res.status(500).json({ error: "Failed to generate meal suggestions." });
  }
});

// ─── Meal Plan Routes ────────────────────────────────────────────────────────

// Helper: safely format a pg DATE value (Date object or "YYYY-MM-DD" string) as "YYYY-MM-DD"
function toDateString(val) {
  if (!val) return null;
  if (val instanceof Date) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, "0");
    const d = String(val.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  return String(val).split("T")[0];
}

// Helper: build MealPlan response shape from a group row + items rows
function buildMealPlanResponse(group, items) {
  // Group items by date
  const dayMap = {};
  for (const item of items) {
    const dateKey = toDateString(item.scheduled_date);

    if (!dayMap[dateKey]) {
      dayMap[dateKey] = {
        date: dateKey,
        breakfast: [],
        lunch: [],
        dinner: [],
        customMeals: [],
      };
    }

    const recipe = item.recipe_id
      ? {
          id: item.recipe_id,
          title: item.title,
          food_image: item.food_image || null,
          cooking_time: item.cooking_time || null,
          servings: item.servings,
          cuisine: item.cuisine || null,
          region: item.region || null,
          ingredients: [],
          instructions: item.instructions || [],
          meal_type: item.recipe_meal_type || [],
          dietary_tags: item.dietary_tags || [],
          food_category: item.food_category || [],
          course_type: item.course_type || [],
        }
      : null;

    if (!recipe) continue;

    const label = (item.meal_type || "").toLowerCase();
    if (label === "breakfast") {
      dayMap[dateKey].breakfast.push(recipe);
    } else if (label === "lunch") {
      dayMap[dateKey].lunch.push(recipe);
    } else if (label === "dinner") {
      dayMap[dateKey].dinner.push(recipe);
    } else {
      dayMap[dateKey].customMeals.push({ label: item.meal_type, recipe });
    }
  }

  return {
    id: group.group_id,
    userId: group.user_id,
    title: group.title,
    startDate: toDateString(group.start_date),
    endDate: toDateString(group.end_date),
    isActive: group.is_active,
    days: Object.values(dayMap).sort((a, b) => a.date.localeCompare(b.date)),
    createdAt: group.created_at,
    updatedAt: group.created_at,
  };
}

// GET /meals/plan — get the most recent active meal plan for the user
router.get("/plan", async (req, res) => {
  try {
    const groupResult = await query(
      `SELECT * FROM meal_plan_groups
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 1`,
      [req.user.user_id],
    );

    if (groupResult.rows.length === 0) {
      return res.json(null);
    }

    const group = groupResult.rows[0];

    const itemsResult = await query(
      `SELECT mpi.*,
              r.title, r.food_image, r.cooking_time,
              r.cuisine, r.region, r.instructions,
              r.meal_type AS recipe_meal_type,
              r.dietary_tags, r.food_category, r.course_type
       FROM meal_plan_items mpi
       LEFT JOIN recipes r ON r.recipe_id = mpi.recipe_id
       WHERE mpi.group_id = $1
       ORDER BY mpi.scheduled_date, mpi.meal_type`,
      [group.group_id],
    );

    res.json(buildMealPlanResponse(group, itemsResult.rows));
  } catch (err) {
    console.error("GET /meals/plan error:", err);
    res.status(500).json({ error: "Failed to fetch meal plan." });
  }
});

// POST /meals/plan — create a new meal plan group + items
router.post("/plan", async (req, res) => {
  try {
    const { title, startDate, endDate, usePantry, entries } = req.body;

    if (!entries || entries.length === 0) {
      return res.status(400).json({ error: "No entries provided." });
    }

    // ── Subscription limit: dishes per meal slot ───────────────────────────
    const tier = await getUserTier(req.user.user_id);
    const limits = getLimits(tier);
    const slotCap = limits.meal_slot_dishes;
    if (slotCap !== Infinity) {
      // Count entries per (date + meal_type) slot
      const slotCounts = {};
      for (const e of entries) {
        const key = `${e.scheduled_date}|${(e.meal_type || "").toLowerCase()}`;
        slotCounts[key] = (slotCounts[key] || 0) + 1;
      }
      const overLimit = Object.entries(slotCounts).find(([, count]) => count > slotCap);
      if (overLimit) {
        return res.status(403).json({
          error: `Free accounts can only assign ${slotCap} dish per meal slot. Upgrade for more.`,
          limit_reached: true,
          limit: slotCap,
          feature: "meal_slot_dishes",
        });
      }
    }
    // ─────────────────────────────────────────────────────────────────────

    // Derive dates from entries if not provided
    const dates = entries.map((e) => e.scheduled_date).sort();
    const resolvedStart = startDate || dates[0];
    const resolvedEnd = endDate || dates[dates.length - 1];
    const resolvedTitle =
      title ||
      (() => {
        const s = new Date(resolvedStart);
        const e = new Date(resolvedEnd);
        const fmt = (d) =>
          d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
        return `${fmt(s)} – ${fmt(e)}`;
      })();

    // Create the group
    const groupResult = await query(
      `INSERT INTO meal_plan_groups (user_id, title, start_date, end_date, use_pantry)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [req.user.user_id, resolvedTitle, resolvedStart, resolvedEnd, usePantry || false],
    );

    const group = groupResult.rows[0];

    // Insert items
    for (const entry of entries) {
      await query(
        `INSERT INTO meal_plan_items (group_id, recipe_id, scheduled_date, meal_type, servings)
         VALUES ($1, $2, $3, $4, $5)`,
        [group.group_id, entry.recipe_id, entry.scheduled_date, entry.meal_type, entry.servings || 1],
      );
    }

    res.json({ saved: entries.length, groupId: group.group_id });
  } catch (err) {
    console.error("POST /meals/plan error:", err);
    res.status(500).json({ error: "Failed to save meal plan." });
  }
});

// GET /meals/filters — Get available filter options (regions, difficulties, cuisines)
router.get("/filters", async (req, res) => {
  try {
    const result = await query(`
      SELECT
        ARRAY_AGG(DISTINCT region) FILTER (WHERE region IS NOT NULL) AS regions,
        ARRAY_AGG(DISTINCT cuisine) FILTER (WHERE cuisine IS NOT NULL) AS cuisines
      FROM recipes
    `);

    const filters = result.rows[0] || {};

    res.json({
      regions: filters.regions || [],
      cuisines: filters.cuisines || [],
    });
  } catch (err) {
    console.error("GET /meals/filters error:", err);
    res.status(500).json({ error: "Failed to fetch filter options." });
  }
});

// The recipe dataset is the same for every user and changes rarely (seeding,
// or a new recipe post synced in), so browse/search results and recipe
// details are cached briefly in memory to skip repeat database round-trips.
const recipeListCache = createTtlCache({ ttlMs: 5 * 60 * 1000, maxEntries: 300 });
const recipeDetailCache = createTtlCache({ ttlMs: 15 * 60 * 1000, maxEntries: 1000 });

// GET /meals/browse — Browse all recipes from DB (for meal plan selection)
router.get("/browse", async (req, res) => {
  try {
    const cacheKey = JSON.stringify(
      ["search", "cuisine", "region", "meal_type", "limit", "offset"].map((k) =>
        String(req.query[k] ?? "").trim().toLowerCase(),
      ),
    );
    const cached = recipeListCache.get(cacheKey);
    if (cached) return res.json(cached);

    const {
      search,
      cuisine,
      region,
      meal_type,
      limit = 100,
      offset = 0,
    } = req.query;

    let sql = `
      SELECT recipe_id, recipe_no, title, cuisine, region, ingredients, instructions,
             cooking_time, servings, allergens, dietary_tags,
             meal_type, substitution, ner, food_image, food_category, course_type, created_at
      FROM recipes
      WHERE 1=1
    `;
    const params = [];
    let paramIndex = 1;

    // Search ranks by relevance (exact → starts with → word starts with →
    // contains). 1–2 letter queries only match at the start of a word, so
    // "a" doesn't return nearly every recipe.
    let orderBy = "cuisine, title ASC";
    const term = String(search ?? "").trim().toLowerCase();
    if (term) {
      const escapedRe = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const escapedLike = term.replace(/[\\%_]/g, "\\$&");
      sql += ` AND LOWER(title) ~ $${paramIndex}`;
      params.push(term.length < 3 ? `(^|[^a-z0-9])${escapedRe}` : escapedRe);
      orderBy = `CASE
          WHEN LOWER(title) = $${paramIndex + 1} THEN 0
          WHEN LOWER(title) LIKE $${paramIndex + 2} THEN 1
          WHEN LOWER(title) ~ $${paramIndex + 3} THEN 2
          ELSE 3
        END, title ASC`;
      params.push(term, `${escapedLike}%`, `(^|[^a-z0-9])${escapedRe}`);
      paramIndex += 4;
    }

    if (cuisine) {
      sql += ` AND LOWER(cuisine) = $${paramIndex}`;
      params.push(cuisine.toLowerCase());
      paramIndex++;
    }

    if (region) {
      sql += ` AND LOWER(region) = $${paramIndex}`;
      params.push(region.toLowerCase());
      paramIndex++;
    }

    if (meal_type) {
      sql += ` AND meal_type @> $${paramIndex}::jsonb`;
      params.push(JSON.stringify([meal_type]));
      paramIndex++;
    }

    sql += ` ORDER BY ${orderBy} LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`;
    params.push(parseInt(limit), parseInt(offset));

    const result = await query(sql, params);

    // Transform to a consistent shape for the mobile app
    const recipes = result.rows.map((r) => {
      const timeMatch = r.cooking_time?.match(/(\d+)/);
      const totalMinutes = timeMatch ? parseInt(timeMatch[1]) : 30;

      return {
        id: r.recipe_id,
        recipeNo: r.recipe_no,
        title: r.title,
        description: `${r.region || "Filipino"} ${r.cuisine || ""} dish`,
        ingredients: normalizeIngredients(r.ingredients).map(({ name, amount, unit }) => ({ name, amount, unit })),
        instructions: Array.isArray(r.instructions) ? r.instructions : [],
        prepTime: Math.floor(totalMinutes * 0.3),
        cookTime: Math.floor(totalMinutes * 0.7),
        servings: parseInt(r.servings) || 4,
        cuisine: r.cuisine,
        region: r.region,
        tags: [...(r.dietary_tags || []), r.cuisine, r.region].filter(Boolean),
        food_image: r.food_image || null,
        food_category: r.food_category || [],
        course_type: r.course_type || [],
        mealType: r.meal_type || [],
        cookingTime: r.cooking_time,
        createdAt: r.created_at,
      };
    });

    recipeListCache.set(cacheKey, recipes);
    res.json(recipes);
  } catch (err) {
    console.error("GET /meals/browse error:", err);
    res.status(500).json({ error: "Failed to browse recipes." });
  }
});

// GET /meals/youtube-video?name=Menudo — fetch first YouTube cooking tutorial video ID
router.get("/youtube-video", async (req, res) => {
  try {
    const { name } = req.query;
    if (!name) return res.status(400).json({ error: "name is required" });

    const apiKey = process.env.YOUTUBE_API_KEY;
    if (!apiKey)
      return res.status(500).json({ error: "YouTube API not configured" });

    const query = encodeURIComponent(`${name} cooking tutorial Filipino`);
    const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&maxResults=5&q=${query}&type=video&videoEmbeddable=true&key=${apiKey}`;

    const response = await fetch(url);
    const data = await response.json();

    console.log("YouTube API response:", JSON.stringify(data).slice(0, 300));

    if (data.error) {
      console.error("YouTube API error:", data.error);
      return res.status(500).json({ error: data.error.message });
    }

    const videoId = data.items?.[0]?.id?.videoId || null;
    console.log("YouTube videoId found:", videoId);
    res.json({ videoId });
  } catch (err) {
    console.error("GET /meals/youtube-video error:", err);
    res.status(500).json({ error: "Failed to fetch YouTube video." });
  }
});

/**
 * POST /meals/start-cooking
 * Called when a user opens the step-by-step cooking mode for a recipe.
 * Enforces the "View cooking instructions for up to 5 recipes" free tier limit.
 */
router.post("/start-cooking", async (req, res) => {
  try {
    const { recipe_id, recipe_title, suggestion_id } = req.body;
    if (!recipe_id) {
      return res.status(400).json({ error: "recipe_id is required." });
    }

    const tier = await getUserTier(req.user.user_id);
    const check = await checkDistinctLimit(
      req.user.user_id,
      tier,
      "cook_instruction",
      "cooking_instruction_recipes",
      recipe_id,
    );

    if (!check.allowed) {
      return res.status(403).json({
        error: `Free accounts can view cooking instructions for up to ${check.cap} recipes. Upgrade to cook unlimited recipes.`,
        limit_reached: true,
        limit: check.cap,
        used: check.used,
        feature: "cooking_instruction_recipes",
      });
    }

    // Track this recipe (no-op if already tracked for this user)
    if (!check.alreadySeen) {
      trackUsage(req.user.user_id, "cook_instruction", recipe_id).catch(() => {});
    }

    // If this recipe came from an AI suggestion, record that the user
    // actually cooked it — feedback signal for future ranking/evaluation.
    if (suggestion_id) {
      query(
        `UPDATE ai_suggestions SET user_cooked = true WHERE suggestion_id = $1 AND user_id = $2`,
        [suggestion_id, req.user.user_id],
      ).catch((err) => console.error("Failed to record user_cooked:", err.message));
    }

    return res.json({ allowed: true, recipe_id, recipe_title });
  } catch (err) {
    console.error("POST /meals/start-cooking error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * POST /meals/suggestions/:id/accept
 * Called when a user opens a specific AI suggestion's detail view — records
 * that the suggestion was accepted (vs. just shown), a feedback signal for
 * future ranking/evaluation.
 */
router.post("/suggestions/:id/accept", async (req, res) => {
  try {
    const { id } = req.params;
    await query(
      `UPDATE ai_suggestions SET user_accepted = true WHERE suggestion_id = $1 AND user_id = $2`,
      [id, req.user.user_id],
    );
    return res.json({ ok: true });
  } catch (err) {
    console.error("POST /meals/suggestions/:id/accept error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * GET /meals/:id
 * Fetch a single official recipe by recipe_id (used by OfficialRecipeDetailScreen).
 */
router.get("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    res.setHeader("Cache-Control", "no-store");

    const cached = recipeDetailCache.get(id);
    if (cached) return res.json(cached);

    // Ingredients are read raw and normalized in JS — the column holds
    // several shapes, and parsing them in SQL errored (→ "Recipe not found").
    const result = await query(
      `SELECT recipe_id, title, cuisine, region, food_image, cooking_time, servings,
              dietary_tags, ingredients,
              COALESCE(to_jsonb(instructions), '[]'::jsonb) AS instructions,
              COALESCE(source, 'official') AS source
       FROM recipes
       WHERE recipe_id = $1`,
      [id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "Recipe not found." });
    }

    const row = result.rows[0];
    const recipe = {
      id:           row.recipe_id,
      title:        row.title,
      cuisine:      row.cuisine || "",
      region:       row.region  || "",
      image:        row.food_image,
      cookingTime:  row.cooking_time || "",
      servings:     row.servings || 0,
      tags:         row.dietary_tags || [],
      ingredients:  normalizeIngredients(row.ingredients),
      instructions: row.instructions || [],
      source:       row.source,
    };

    recipeDetailCache.set(id, recipe);
    return res.json(recipe);
  } catch (err) {
    console.error("GET /meals/:id error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

export default router;
