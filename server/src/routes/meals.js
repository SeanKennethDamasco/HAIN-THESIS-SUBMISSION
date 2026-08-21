import { Router } from "express";
import { query } from "../../db.js";
import { authMiddleware } from "../middleware/auth.js";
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

  if (filters.difficulty) {
    pineconeFilter.difficulty = { $eq: filters.difficulty };
  }

  if (filters.cuisine) {
    pineconeFilter.cuisine = { $eq: filters.cuisine };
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

  // Build a map of title → pinecone metadata (English ingredient_names from NER)
  const pineconeMetaMap = new Map(
    queryResponse.matches
      .filter((m) => m.metadata?.title)
      .map((m) => [
        m.metadata.title.toLowerCase(),
        {
          score: m.score,
          ingredient_names: Array.isArray(m.metadata.ingredient_names)
            ? m.metadata.ingredient_names
            : [],
        },
      ]),
  );

  const titles = queryResponse.matches
    .map((m) => m.metadata?.title)
    .filter(Boolean);

  if (titles.length === 0) return [];

  const placeholders = titles.map((_, i) => `$${i + 1}`).join(",");
  const result = await query(
    `SELECT
       recipe_id, title, cuisine, region, ingredients, instructions,
       cooking_time, servings, allergens, dietary_tags,
       meal_type, substitution, food_image
     FROM recipes
     WHERE title IN (${placeholders})`,
    titles,
  );

  console.log(`DB returned ${result.rows.length} rows for ${titles.length} Pinecone titles`);

  const recipeMap = new Map(result.rows.map((r) => [r.title.toLowerCase(), r]));

  // Return in Pinecone score order, attach English ingredient_names from Pinecone metadata
  return queryResponse.matches
    .map((match) => {
      const title = match.metadata?.title;
      if (!title) return null;
      const recipe = recipeMap.get(title.toLowerCase());
      if (!recipe) return null;
      const meta = pineconeMetaMap.get(title.toLowerCase()) || {};
      return {
        ...recipe,
        similarity: match.score,
        // English ingredient names (from NER during embed) — used for accurate pantry matching
        pinecone_ingredient_names: meta.ingredient_names || [],
      };
    })
    .filter(Boolean);
}

async function callMistralAgent(message) {
  const res = await fetch("https://api.mistral.ai/v1/agents/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.MISTRAL_API_KEY}`,
    },
    body: JSON.stringify({
      agent_id: process.env.MISTRAL_AGENT_ID,
      messages: [
        {
          role: "user",
          content: message,
        },
      ],
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Mistral Agent error ${res.status}: ${err}`);
  }

  const data = await res.json();
  return data.choices?.[0]?.message?.content || "";
}

function parseMinutes(value) {
  if (typeof value === "number" && Number.isFinite(value)) return Math.round(value);
  const match = String(value || "").match(/\d+/);
  return match ? parseInt(match[0], 10) : null;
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
  if (!requestId || suggestions.length === 0) return requestId;

  await Promise.all(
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
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8, $9, $10, $11, $12, $13)`,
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

  return requestId;
}

// ─── Route ───ok this is route ok ok ok ahahahaha

// POST /meals/suggest — RAG-powered meal suggestions (DB-verified, no hallucinations)
router.post("/suggest", async (req, res) => {
  const startedAt = Date.now();

  try {
    const { region, source, ingredientNames: explicitIngredientNames } = req.body;
    // source: "pantry" (default) suggests from what's already in stock;
    // "grocery" suggests from the user's grocery (shopping) list instead.
    // explicitIngredientNames, when provided, overrides both — used to scope
    // a suggestion to a single grocery folder's items instead of the whole list.
    const useGrocery = source === "grocery";
    const hasExplicitIngredients = Array.isArray(explicitIngredientNames) && explicitIngredientNames.length > 0;

    // 1. Fetch the user's pantry/grocery ingredients AND user profile (food preferences + dietary restrictions)
    const [ingredientsResult, userProfileResult] = await Promise.all([
      hasExplicitIngredients
        ? Promise.resolve({ rows: explicitIngredientNames.map((name_en) => ({ name_en })) })
        : useGrocery
        ? query(
            `SELECT i.name_en
             FROM grocery_lists gl
             JOIN ingredients i ON i.ingredient_id = gl.ingredient_id
             WHERE gl.user_id = $1`,
            [req.user.user_id],
          )
        : query(
            `SELECT i.name_en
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

    // Dedupe — a user can have multiple pantry/grocery rows with the same
    // ingredient (e.g. added "Chicken" twice); without this, matching logic
    // below counts and displays that single ingredient as if it were two.
    const ingredientNames = [...new Set(ingredientsResult.rows.map((r) => r.name_en))];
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

    console.log(`User ${hasExplicitIngredients ? "folder" : useGrocery ? "grocery" : "pantry"} ingredients:`, ingredientNames);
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

    // 2. Embed the user's pantry ingredients (richer text = better vector match)
    const pantryText = ingredientNames.length > 0
      ? `Filipino recipe ingredients: ${ingredientNames.join(", ")}. Cook a traditional Filipino dish using these ingredients.`
      : "Popular traditional Filipino home-cooked cuisine recipes";
    const pantryEmbedding = await getEmbedding(pantryText);

    // 3. Vector search Pinecone — ONLY Filipino cuisine, fetch 30 candidates
    const filters = { cuisine: "Filipino" };
    if (region) filters.region = region;

    const matchedRecipes = await searchRecipesPinecone(pantryEmbedding, 30, filters);

    console.log(`Pinecone returned ${matchedRecipes.length} Filipino recipes`);

    // 4. Build suggestions using English ingredient_names from Pinecone metadata for accurate matching

    // Tagalog → English lookup (for pantry items the user may have stored in Tagalog)
    const tagalogToEnglish = {
      manok: "chicken",
      "manok (chicken)": "chicken",
      baboy: "pork",
      karne: "meat",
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
        if (p.includes(eng) || eng.includes(p)) pantryEnglishSet.add(tag);
      }
    }

    const suggestions = matchedRecipes.map((r) => {
      // Use Pinecone's English ingredient_names for matching (accurate, no Tagalog confusion)
      const recipeEnglishIngs = r.pinecone_ingredient_names.map((n) => n.toLowerCase());

      // Also parse DB ingredients for display purposes
      const dbIngredients = Array.isArray(r.ingredients) ? r.ingredients : [];
      const structuredIngredients = dbIngredients.map((ing) => {
        if (typeof ing === "object" && ing !== null) {
          return { name: ing.name || String(ing), amount: ing.quantity || ing.amount || 1, unit: ing.unit || "pc" };
        }
        return { name: String(ing), amount: 1, unit: "pc" };
      });

      // Match: which pantry items appear in this recipe's English ingredient list
      const matched = ingredientNames.filter((pantryItem) => {
        const p = pantryItem.toLowerCase();
        const pEng = tagalogToEnglish[p] || p; // translate if Tagalog

        return recipeEnglishIngs.some((ri) =>
          ri.includes(p) || p.includes(ri) ||
          ri.includes(pEng) || pEng.includes(ri),
        );
      });

      // Missing: recipe English ingredients not covered by any pantry item
      const missing = recipeEnglishIngs.filter((ri) =>
        !pantryEnglishSet.has(ri) &&
        !Array.from(pantryEnglishSet).some((p) => ri.includes(p) || p.includes(ri)),
      );

      const totalIngs = recipeEnglishIngs.length || 1;
      const matchPercent = parseFloat(((matched.length / totalIngs) * 100).toFixed(1));

      return {
        recipe_id: r.recipe_id,
        name: r.title,
        description: `A ${r.region || "Filipino"} dish (${r.cooking_time || "varies"}).`,
        matched_ingredients: matched,
        missing_ingredients: missing,
        cooking_time: r.cooking_time || "30-45 minutes",
        servings: parseInt(r.servings) || 4,
        region: r.region || "Filipino",
        match_count: matched.length,
        match_percent: matchPercent,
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

    let filtered = suggestions;

    // 5a. Filter out recipes that contain ANY disliked food or allergen.
    //     Checks: recipe allergens + DB ingredient names + Pinecone English ingredient names.
    //     This runs REGARDLESS of whether the ingredient is in the user's pantry.
    if (userFoodsToAvoid.length > 0) {
      filtered = filtered.filter((s) => {
        const recipeAllergens = s._allergens.map((a) => a.toLowerCase());
        const dbIngNames = s.ingredients.map((i) => (i.name || "").toLowerCase());
        const englishIngNames = s._englishIngs; // accurate English names from Pinecone NER
        const allTerms = [...recipeAllergens, ...dbIngNames, ...englishIngNames];
        return !userFoodsToAvoid.some((avoid) =>
          allTerms.some((term) => term.includes(avoid) || avoid.includes(term)),
        );
      });
    }

    // 5b. Filter by dietary restrictions
    if (userDietaryRestrictions.length > 0) {
      const requiredTags = userDietaryRestrictions
        .map((r) => dietaryTagMap[r.toLowerCase()] || r)
        .filter(Boolean);

      if (requiredTags.length > 0) {
        filtered = filtered.filter((s) => {
          const recipeTags = s._dietaryTags.map((t) => t.toLowerCase());
          return requiredTags.every((tag) =>
            recipeTags.some((rt) => rt.includes(tag.toLowerCase()) || tag.toLowerCase().includes(rt)),
          );
        });
      }
    }

    // 6. If pantry has items, keep only recipes with at least 1 matched ingredient
    const withMatches = ingredientNames.length > 0
      ? filtered.filter((s) => s.match_count > 0)
      : filtered;

    // 7. Sort: if pantry has items → by match_percent then similarity; if empty → by similarity only
    withMatches.sort((a, b) => {
      if (ingredientNames.length > 0) {
        if (b.match_percent !== a.match_percent) return b.match_percent - a.match_percent;
      }
      return (b.similarity_score || 0) - (a.similarity_score || 0);
    });

    // Fall back to unfiltered if preferences filtered out too many results
    const finalPool = withMatches.length >= 3 ? withMatches : (
      ingredientNames.length > 0
        ? suggestions.filter((s) => s.match_count > 0)
        : suggestions
    );

    // Sample 10 from the top of the ranked pool rather than always returning
    // the exact same top-10 slice — otherwise every "refresh" call is fully
    // deterministic (same pantry in → same recipes out, same order) and looks
    // like nothing happened. Sampling from a wider quality-ranked window keeps
    // relevance high while giving repeated refreshes real variety.
    const candidatePool = finalPool.slice(0, 20);
    for (let i = candidatePool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [candidatePool[i], candidatePool[j]] = [candidatePool[j], candidatePool[i]];
    }
    const finalSuggestions = candidatePool.slice(0, 10);

    // 7. Generate richer descriptions from recipe metadata (fast, no external call)
    for (const s of finalSuggestions) {
      const matchHint = s.match_count > 0
        ? `Uses ${s.match_count} ingredient${s.match_count > 1 ? "s" : ""} from ${hasExplicitIngredients ? "this list" : useGrocery ? "your grocery list" : "your pantry"}.`
        : "";
      s.description = `A traditional ${s.region || "Filipino"} dish that takes ${s.cooking_time || "30-45 minutes"} to prepare. ${matchHint}`.trim();
    }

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
      const allTerms = [...(_allergens.map((a) => a.toLowerCase())), ...rest.ingredients.map((i) => (i.name || "").toLowerCase()), ..._englishIngs];
      const dislikedFound = userFoodsToAvoid.filter((avoid) =>
        allTerms.some((term) => term.includes(avoid) || avoid.includes(term)),
      );
      return {
        ...rest,
        disliked_warning: dislikedFound.length > 0 ? dislikedFound : undefined,
      };
    });

    await persistMealSuggestions({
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
    });

    // Track usage before responding so getLimits immediately reflects the new count
    await trackUsage(req.user.user_id, "ai_suggestions").catch(() => {});

    res.json({ suggestions: cleanSuggestions });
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

// GET /meals/browse — Browse all recipes from DB (for meal plan selection)
router.get("/browse", async (req, res) => {
  try {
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

    if (search) {
      sql += ` AND LOWER(title) LIKE $${paramIndex}`;
      params.push(`%${search.toLowerCase()}%`);
      paramIndex++;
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

    sql += ` ORDER BY cuisine, title ASC LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`;
    params.push(parseInt(limit), parseInt(offset));

    const result = await query(sql, params);

    // Transform to a consistent shape for the mobile app
    const recipes = result.rows.map((r) => {
      const ingList = Array.isArray(r.ingredients) ? r.ingredients : [];
      const timeMatch = r.cooking_time?.match(/(\d+)/);
      const totalMinutes = timeMatch ? parseInt(timeMatch[1]) : 30;

      return {
        id: r.recipe_id,
        recipeNo: r.recipe_no,
        title: r.title,
        description: `${r.region || "Filipino"} ${r.cuisine || ""} dish`,
        ingredients: ingList.map((ing) =>
          typeof ing === "object"
            ? {
                name: ing.name || ing,
                amount: ing.quantity || 1,
                unit: ing.unit || "pc",
              }
            : { name: ing, amount: 1, unit: "pc" },
        ),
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
    const { recipe_id, recipe_title } = req.body;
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

    return res.json({ allowed: true, recipe_id, recipe_title });
  } catch (err) {
    console.error("POST /meals/start-cooking error:", err);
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
    const result = await query(
      `SELECT recipe_id, title, cuisine, region, food_image, cooking_time, servings,
              COALESCE(to_jsonb(instructions), '[]'::jsonb) AS instructions,
              COALESCE(source, 'official') AS source,
              COALESCE(
                (SELECT json_agg(json_build_object(
                  'name', elem->>'name',
                  'quantity', (elem->>'quantity')::numeric,
                  'unit', elem->>'unit',
                  'preparation', elem->>'preparation'
                ))
                FROM jsonb_array_elements(COALESCE(ingredients, '[]'::jsonb)) elem
                WHERE elem->>'name' IS NOT NULL AND elem->>'name' != ''),
                '[]'::json
              ) AS ingredients
       FROM recipes
       WHERE recipe_id = $1`,
      [id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "Recipe not found." });
    }

    const row = result.rows[0];
    const rawIngredients = Array.isArray(row.ingredients) ? row.ingredients : [];
    const ingredients = rawIngredients.map((ing) => ({
      name: ing.name || "",
      amount: ing.quantity ?? 1,
      unit: ing.unit || "pc",
      preparation: ing.preparation || undefined,
    }));

    return res.json({
      id:           row.recipe_id,
      title:        row.title,
      cuisine:      row.cuisine || "",
      region:       row.region  || "",
      image:        row.food_image,
      cookingTime:  row.cooking_time || "",
      servings:     row.servings || 0,
      tags:         row.dietary_tags || [],
      ingredients,
      instructions: row.instructions || [],
      source:       row.source,
    });
  } catch (err) {
    console.error("GET /meals/:id error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

export default router;
